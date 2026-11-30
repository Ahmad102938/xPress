-- A2 M2: staff review reads, the audited PAN/GSTIN reveal, the audited document open, internal notes,
-- and the staff storage policy gated by the audited open (docs/specs/admin-a2-review-queues.md §8).
-- Every function: SECURITY DEFINER, search_path '', explicit revoke, then exact grants.
-- Functions that take an id raise the same not_found for a missing row, a row that is not
-- staff-visible, and a type the caller cannot read, so ids cannot be probed.

-- ---------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------

create function public.partner_staff_visible(p_status public.partner_application_status, p_submitted_at timestamptz)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(p_status <> 'draft' and p_submitted_at is not null, false);
$$;
comment on function public.partner_staff_visible(public.partner_application_status, timestamptz) is 'Internal: an application staff may see (A2 glossary): not a draft and submitted at least once. Excludes drafts the applicant withdrew (rejected with submitted_at null).';
revoke execute on function public.partner_staff_visible(public.partner_application_status, timestamptz) from public, anon, authenticated, service_role;

create function public.partner_allowed_transitions(p_status public.partner_application_status)
returns public.partner_application_status[]
language sql
immutable
security definer
set search_path = ''
as $$
  select case p_status
    when 'submitted' then array['under_review', 'needs_changes', 'approved', 'rejected']::public.partner_application_status[]
    when 'under_review' then array['needs_changes', 'approved', 'rejected']::public.partner_application_status[]
    when 'needs_changes' then array['rejected']::public.partner_application_status[]
    when 'approved' then array['suspended']::public.partner_application_status[]
    when 'suspended' then array['approved', 'rejected']::public.partner_application_status[]
    else '{}'::public.partner_application_status[]
  end;
$$;
comment on function public.partner_allowed_transitions(public.partner_application_status) is 'Internal: the staff decisions review_partner_application accepts from a status (A2 §8.1.1). suspended -> approved is the restore. Used by the review function and by admin_partner_application.';
revoke execute on function public.partner_allowed_transitions(public.partner_application_status) from public, anon, authenticated, service_role;

create function public.staff_cap_lock()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('staff_cap:' || coalesce((select auth.uid())::text, ''), 0));
$$;
comment on function public.staff_cap_lock() is 'Internal: transaction-scoped advisory lock per staff member, taken before counting an hourly cap (A2 TD9), so concurrent calls cannot overshoot.';
revoke execute on function public.staff_cap_lock() from public, anon, authenticated, service_role;

create function public.staff_action_cap(p_actions text[], p_setting text, p_default integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.staff_cap_lock();
  if public.staff_actions_last_hour((select auth.uid()), p_actions) >= public.staff_setting(p_setting, p_default) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.staff_action_cap(text[], text, integer) is 'Internal: raises rate_limited when the caller already has app_settings[p_setting] audit rows with these actions in the last hour (A2 TD9). Takes the per-staff cap lock first.';
revoke execute on function public.staff_action_cap(text[], text, integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Storage: staff read, gated by the caller's own audited open of that document (A2 TD2)
-- ---------------------------------------------------------------------------------------------

create function public.partner_document_staff_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.partner_documents d
    join public.partner_applications a on a.id = d.application_id
    where d.storage_path = p_name
      and d.deleted_at is null
      and d.review_state in ('uploaded', 'needs_replacement')
      and public.partner_staff_visible(a.status, a.submitted_at)
      and exists (
        select 1 from public.audit_log l
        where l.actor_id = (select auth.uid())
          and l.action = 'partner_document.opened'
          and l.subject_id = d.id
          and l.created_at > now() - interval '2 minutes'
      )
      and public.has_permission(public.partner_permission_key(a.partner_type, 'read'))
  );
$$;
comment on function public.partner_document_staff_readable(text) is 'Storage policy helper (A2 TD2): an openable document of a staff-visible application with this object name, the caller has partner.<type>.read, and the caller wrote a partner_document.opened audit row for this document in the last 2 minutes.';
revoke execute on function public.partner_document_staff_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.partner_document_staff_readable(text) to authenticated;

create policy partner_documents_read_staff
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.partner_document_staff_readable(name));

-- ---------------------------------------------------------------------------------------------
-- admin_partner_queue (A2 §8.3)
-- ---------------------------------------------------------------------------------------------

create function public.admin_partner_queue(
  p_type public.partner_type,
  p_view text default 'hcq',
  p_search text default null,
  p_after_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 25
)
returns table (
  id uuid,
  business_name text,
  city text,
  state_code text,
  status public.partner_application_status,
  review_round integer,
  sort_at timestamptz,
  picked_up_by_name text,
  document_count integer,
  withdrawn boolean,
  is_self boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_statuses public.partner_application_status[];
  v_asc boolean;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text;
  v_hex boolean := false;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 101);
begin
  if p_type is null or not public.has_permission(public.partner_permission_key(p_type, 'read')) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;

  case coalesce(p_view, 'hcq')
    when 'hcq' then v_statuses := array['submitted', 'under_review']::public.partner_application_status[]; v_asc := true;
    when 'applicant' then v_statuses := array['needs_changes']::public.partner_application_status[]; v_asc := true;
    when 'approved' then v_statuses := array['approved']::public.partner_application_status[]; v_asc := false;
    when 'rejected' then v_statuses := array['rejected']::public.partner_application_status[]; v_asc := false;
    when 'suspended' then v_statuses := array['suspended']::public.partner_application_status[]; v_asc := false;
    else raise exception 'invalid_input' using errcode = 'P0001';
  end case;

  if (p_after_at is null) <> (p_after_id is null) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  if v_search is not null then
    if char_length(v_search) not between 2 and 100 then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_hex := v_search ~* '^[0-9a-f]{8}$';
  end if;

  return query
  with base as (
    select
      a.id as app_id,
      a.business_name as app_business_name,
      a.city as app_city,
      a.state_code as app_state_code,
      a.status as app_status,
      a.review_round as app_round,
      case when a.status in ('submitted', 'under_review') then a.submitted_at
           else coalesce(a.reviewed_at, a.updated_at) end as app_sort_at,
      a.reviewed_by as app_reviewed_by,
      a.owner_user_id as app_owner
    from public.partner_applications a
    where a.partner_type = p_type
      and a.status = any (v_statuses)
      and public.partner_staff_visible(a.status, a.submitted_at)
      and (
        v_search is null
        or a.business_name ilike v_like escape '\'
        or a.city ilike v_like escape '\'
        or (v_hex and a.id::text like lower(v_search) || '%')
      )
  )
  select
    b.app_id,
    b.app_business_name,
    b.app_city,
    b.app_state_code,
    b.app_status,
    b.app_round,
    b.app_sort_at,
    case when b.app_status = 'under_review'
         then (select m.display_name from public.staff_members m where m.user_id = b.app_reviewed_by) end,
    (select count(*)::integer from public.partner_documents d
      where d.application_id = b.app_id and d.deleted_at is null
        and d.review_state in ('uploaded', 'needs_replacement')),
    exists (select 1 from public.partner_decisions x where x.application_id = b.app_id and x.withdrawn),
    b.app_owner = v_uid
  from base b
  where p_after_at is null
     or (v_asc and (b.app_sort_at, b.app_id) > (p_after_at, p_after_id))
     or (not v_asc and (b.app_sort_at, b.app_id) < (p_after_at, p_after_id))
  order by
    case when v_asc then b.app_sort_at end asc,
    case when v_asc then b.app_id end asc,
    case when not v_asc then b.app_sort_at end desc,
    case when not v_asc then b.app_id end desc
  limit v_limit;
end;
$$;
comment on function public.admin_partner_queue(public.partner_type, text, text, timestamptz, uuid, integer) is 'A2 §8.3: one page of staff-visible applications of a type for a queue view (hcq, applicant, approved, rejected, suspended), keyset on (sort_at, id). Needs partner.<type>.read, else not_authorised. No PAN/GSTIN, no applicant contact data.';
revoke execute on function public.admin_partner_queue(public.partner_type, text, text, timestamptz, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_partner_queue(public.partner_type, text, text, timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- admin_partner_queue_summary (A2 §8.4)
-- ---------------------------------------------------------------------------------------------

create function public.admin_partner_queue_summary(p_type public.partner_type)
returns table (view_name text, app_count integer, oldest_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_type is null or not public.has_permission(public.partner_permission_key(p_type, 'read')) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  return query
  select
    v.name,
    count(a.id)::integer,
    case when v.name = 'hcq' then min(a.submitted_at)
         when v.name = 'applicant' then min(coalesce(a.reviewed_at, a.updated_at)) end
  from (values
    (1, 'hcq', array['submitted', 'under_review']::public.partner_application_status[]),
    (2, 'applicant', array['needs_changes']::public.partner_application_status[]),
    (3, 'approved', array['approved']::public.partner_application_status[]),
    (4, 'rejected', array['rejected']::public.partner_application_status[]),
    (5, 'suspended', array['suspended']::public.partner_application_status[])
  ) as v(ord, name, statuses)
  left join public.partner_applications a
    on a.partner_type = p_type
   and a.status = any (v.statuses)
   and public.partner_staff_visible(a.status, a.submitted_at)
  group by v.ord, v.name
  order by v.ord;
end;
$$;
comment on function public.admin_partner_queue_summary(public.partner_type) is 'A2 §8.4: per queue view, the count of staff-visible applications of a type, and the oldest waiting time for the hcq and applicant views. Needs partner.<type>.read.';
revoke execute on function public.admin_partner_queue_summary(public.partner_type) from public, anon, authenticated, service_role;
grant execute on function public.admin_partner_queue_summary(public.partner_type) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- admin_partner_application (A2 §8.5)
-- ---------------------------------------------------------------------------------------------

create function public.admin_partner_application(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  a public.partner_applications%rowtype;
  v_self boolean;
  v_decide boolean;
  v_items_round integer;
begin
  select * into a from public.partner_applications where id = p_id;
  if a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_self := a.owner_user_id = v_uid;
  v_decide := public.has_permission(public.partner_permission_key(a.partner_type, 'decide')) and not v_self;

  -- Detail views are audited at most once per staff member per application per window (Q1).
  if not exists (
    select 1 from public.audit_log l
    where l.actor_id = v_uid
      and l.action = 'partner_application.viewed'
      and l.subject_id = p_id
      and l.created_at > now() - make_interval(mins => public.staff_setting('partner_view_audit_minutes', 60))
  ) then
    perform public.write_audit(v_uid, 'partner_application.viewed', 'partner_application', p_id,
      jsonb_build_object('round', a.review_round));
  end if;

  select max(i.review_round) into v_items_round from public.partner_review_items i where i.application_id = p_id;

  return jsonb_build_object(
    'application', jsonb_build_object(
      'id', a.id,
      'partner_type', a.partner_type,
      'status', a.status,
      'review_round', a.review_round,
      'business_name', a.business_name,
      'description', a.description,
      'website', a.website,
      'contact_name', a.contact_name,
      'contact_designation', a.contact_designation,
      'business_mobile', a.business_mobile,
      'business_email', a.business_email,
      'pan_last4', a.pan_last4,
      'gstin_last4', a.gstin_last4,
      'address_line1', a.address_line1,
      'address_line2', a.address_line2,
      'landmark', a.landmark,
      'city', a.city,
      'state_code', a.state_code,
      'pincode', a.pincode,
      'requested_capabilities', to_jsonb(a.requested_capabilities),
      'type_details', a.type_details,
      'submitted_at', a.submitted_at,
      'reviewed_at', a.reviewed_at,
      'decision_reason', a.decision_reason,
      'created_at', a.created_at,
      'updated_at', a.updated_at
    ),
    'picked_up_by_name', case when a.status = 'under_review'
      then (select m.display_name from public.staff_members m where m.user_id = a.reviewed_by) end,
    'is_self', v_self,
    'can_decide', v_decide,
    'allowed_decisions', case when v_decide then coalesce((
        select jsonb_agg(t order by ord)
        from unnest(public.partner_allowed_transitions(a.status)) with ordinality as u(t, ord)
        where t <> 'suspended' and not (a.status = 'suspended' and t = 'approved')
      ), '[]'::jsonb) else '[]'::jsonb end,
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'doc_type', d.doc_type,
          'declared_mime', d.declared_mime,
          'size_bytes', d.size_bytes,
          'review_state', d.review_state,
          'uploaded_at', d.uploaded_at
        ) order by d.doc_type, d.uploaded_at)
      from public.partner_documents d
      where d.application_id = p_id and d.deleted_at is null
        and d.review_state in ('uploaded', 'needs_replacement')
    ), '[]'::jsonb),
    'missing_documents', to_jsonb(coalesce(public.partner_documents_missing(p_id), '{}'::text[])),
    'decisions', coalesce((
      select jsonb_agg(jsonb_build_object(
          'review_round', x.review_round,
          'from_status', x.from_status,
          'to_status', x.to_status,
          'reason', x.reason,
          'withdrawn', x.withdrawn,
          'created_at', x.created_at,
          'actor_kind', case when m.user_id is not null then 'staff'
                             when x.actor_id = a.owner_user_id then 'applicant'
                             else 'unknown' end,
          'actor_name', m.display_name
        ) order by x.created_at, x.id)
      from public.partner_decisions x
      left join public.staff_members m on m.user_id = x.actor_id
      where x.application_id = p_id
    ), '[]'::jsonb),
    'review_items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'review_round', i.review_round,
          'target_type', i.target_type,
          'target_key', i.target_key,
          'partner_note', i.partner_note,
          'doc_type', d.doc_type
        ) order by i.created_at, i.id)
      from public.partner_review_items i
      left join public.partner_documents d on i.target_type = 'document' and d.id::text = i.target_key
      where i.application_id = p_id and i.review_round = v_items_round
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', n.id,
          'body', n.body,
          'author_name', n.author_name,
          'created_at', n.created_at,
          'decision_id', n.decision_id
        ) order by n.created_at desc, n.id desc)
      from (
        select rn.id, rn.body, rn.created_at, rn.decision_id, m.display_name as author_name
        from public.partner_review_notes rn
        left join public.staff_members m on m.user_id = rn.author_id
        where rn.application_id = p_id
        order by rn.created_at desc, rn.id desc
        limit 200
      ) n
    ), '[]'::jsonb),
    'notes_total', (select count(*)::integer from public.partner_review_notes rn where rn.application_id = p_id)
  );
end;
$$;
comment on function public.admin_partner_application(uuid) is 'A2 §8.5: one staff-visible application for a reviewer with partner.<type>.read, as jsonb with an exact key set (never pan, gstin, owner_user_id, reviewed_by or storage paths). Writes a de-duplicated partner_application.viewed audit row. Missing, not visible and other types raise the same not_found.';
revoke execute on function public.admin_partner_application(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_partner_application(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- admin_reveal_partner_tax_ids (A2 §8.6)
-- ---------------------------------------------------------------------------------------------

create function public.admin_reveal_partner_tax_ids(p_id uuid)
returns table (pan text, gstin text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.partner_applications%rowtype;
begin
  select * into a from public.partner_applications where id = p_id;
  if a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_application.tax_ids_revealed'], 'staff_reveals_per_hour', 30);
  perform public.write_audit((select auth.uid()), 'partner_application.tax_ids_revealed', 'partner_application', p_id,
    jsonb_build_object('round', a.review_round));
  return query select a.pan, a.gstin;
end;
$$;
comment on function public.admin_reveal_partner_tax_ids(uuid) is 'A2 §8.6 (project-owner decision O2): the full PAN and GSTIN of one staff-visible application for a reviewer with partner.<type>.read. Capped by staff_reveals_per_hour; every call writes an audit row without the values.';
revoke execute on function public.admin_reveal_partner_tax_ids(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_reveal_partner_tax_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- admin_open_partner_document (A2 §8.7)
-- ---------------------------------------------------------------------------------------------

create function public.admin_open_partner_document(p_id uuid)
returns table (storage_path text, declared_mime text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d public.partner_documents%rowtype;
  a public.partner_applications%rowtype;
begin
  select * into d from public.partner_documents where id = p_id;
  if d.id is not null then
    select * into a from public.partner_applications where id = d.application_id;
  end if;
  if d.id is null
     or d.deleted_at is not null
     or d.review_state not in ('uploaded', 'needs_replacement')
     or a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened'], 'staff_document_opens_per_hour', 120);
  -- Written before the link exists: the staff storage policy requires this row (TD2, TD3).
  perform public.write_audit((select auth.uid()), 'partner_document.opened', 'partner_document', p_id,
    jsonb_build_object('doc_type', d.doc_type));
  return query select d.storage_path, d.declared_mime;
end;
$$;
comment on function public.admin_open_partner_document(uuid) is 'A2 §8.7: records a staff request to open one document (audit partner_document.opened) and returns its storage path and declared type to the admin server action, which type-checks the bytes and signs a 60 s download link. The audit row unlocks partner_documents_read_staff for 2 minutes.';
revoke execute on function public.admin_open_partner_document(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_open_partner_document(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- admin_add_partner_note (A2 §8.8)
-- ---------------------------------------------------------------------------------------------

create function public.admin_add_partner_note(p_id uuid, p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  a public.partner_applications%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  select * into a from public.partner_applications where id = p_id;
  if a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if a.owner_user_id = v_uid then
    raise exception 'own_application' using errcode = 'P0001';
  end if;
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  -- Standalone notes only: notes saved with a decision (decision_id set) do not count (A2 §8.8).
  perform public.staff_cap_lock();
  if (select count(*) from public.partner_review_notes n
      where n.author_id = v_uid and n.decision_id is null and n.created_at > now() - interval '1 hour')
     >= public.staff_setting('staff_notes_per_hour', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.partner_review_notes (application_id, author_id, body)
  values (p_id, v_uid, v_body)
  returning id into v_id;
  perform public.write_audit(v_uid, 'partner_application.note_added', 'partner_application', p_id,
    jsonb_build_object('round', a.review_round));
  return v_id;
end;
$$;
comment on function public.admin_add_partner_note(uuid, text) is 'A2 §8.8: adds a staff-only internal note to a staff-visible application (partner.<type>.read; not on your own application). Body trimmed, 1-2000 characters. Capped by staff_notes_per_hour over standalone notes. Audit row without the body.';
revoke execute on function public.admin_add_partner_note(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_add_partner_note(uuid, text) to authenticated;
