-- P1 M6: staff reads and decisions for shop records (docs/specs/shop-partner-p1.md §8.6) and the staff
-- storage policy for shop files (§6.6). Permission keys are the existing partner.<type>.read/decide,
-- checked before any row lock; a missing id or one the caller may not see raises not_found (as A2).
-- Staff never act on their own shop (own_record) and never change a reviewed field directly (D13).
-- No index is added to any existing table: history reads use audit_log_subject_created_idx.
-- Rollback before any record exists: drop the policy and functions. After: revoke execute from authenticated.

-- ---------------------------------------------------------------------------------------------
-- Staff storage policy (§6.6)
-- ---------------------------------------------------------------------------------------------
create function public.shop_file_staff_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_files f
    join public.partners p on p.id = f.partner_id
    where f.storage_path = p_name
      and f.deleted_at is null
      and f.state = 'uploaded'
      and public.has_permission(public.partner_permission_key(p.partner_type, 'read'))
      and exists (
        select 1 from public.audit_log l
        where l.actor_id = (select auth.uid())
          and l.action = 'shop_file.opened'
          and l.subject_id = f.id
          and l.created_at > now() - interval '2 minutes'
      )
  );
$$;
comment on function public.shop_file_staff_readable(text) is 'Storage policy helper (P1 §6.6, A2 gate): an uploaded shop file with this object name, the caller has partner.<type>.read, and wrote shop_file.opened for it in the last 2 minutes.';
revoke execute on function public.shop_file_staff_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.shop_file_staff_readable(text) to authenticated;

create policy shop_files_read_staff
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.shop_file_staff_readable(name));

-- ---------------------------------------------------------------------------------------------
-- Helpers (internal)
-- ---------------------------------------------------------------------------------------------
create function public.shop_staff_record(p_partner uuid, p_verb text)
returns public.partners
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_row from public.partners p where p.id = p_partner and p.partner_type = 'shop';
  if v_row.id is null or not public.has_permission(public.partner_permission_key(v_row.partner_type, p_verb)) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_row;
end;
$$;
comment on function public.shop_staff_record(uuid, text) is 'P1 §8: staff access check for one record (partner.<type>.<verb>), without a lock. Missing and not permitted look the same (not_found).';
revoke execute on function public.shop_staff_record(uuid, text) from public, anon, authenticated, service_role;

create function public.shop_staff_decisions_cap()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.staff_action_cap(
    array['shop.profile_state_changed', 'shop_change.approved', 'shop_change.rejected', 'shop.reverified'],
    'staff_shop_decisions_per_hour', 120);
$$;
comment on function public.shop_staff_decisions_cap() is 'P1 §8.6: rate_limited at staff_shop_decisions_per_hour of the caller''s own decision audit rows.';
revoke execute on function public.shop_staff_decisions_cap() from public, anon, authenticated, service_role;

create function public.shop_staff_name(p_actor uuid, p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_actor is null then jsonb_build_object('kind', 'system', 'name', null)
    when p_actor = p_owner then jsonb_build_object('kind', 'owner', 'name', null)
    else jsonb_build_object('kind', 'staff', 'name', (select m.display_name from public.staff_members m where m.user_id = p_actor))
  end;
$$;
revoke execute on function public.shop_staff_name(uuid, uuid) from public, anon, authenticated, service_role;

create function public.shop_optional_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v is not null and char_length(v) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return v;
end;
$$;
revoke execute on function public.shop_optional_reason(text) from public, anon, authenticated, service_role;

create function public.shop_required_reason(p_reason text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  return btrim(p_reason);
end;
$$;
revoke execute on function public.shop_required_reason(text) from public, anon, authenticated, service_role;

create function public.shop_like_prefix(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(replace(replace(lower(p_text), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;
revoke execute on function public.shop_like_prefix(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff reads
-- ---------------------------------------------------------------------------------------------
create function public.admin_shop_list(
  p_view text default 'in_review',
  p_search text default null,
  p_after jsonb default null,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_view text := coalesce(p_view, 'in_review');
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_licence boolean := v_view in ('licence_expired', 'licence_due_soon');
  v_asc boolean := v_view in ('in_review', 'changes_requested');
  v_after_at timestamptz;
  v_after_on date;
  v_after_id uuid;
  v_rows jsonb;
  v_count integer;
  v_last jsonb;
  v_today date := public.ist_today();
  v_due_by date := public.ist_today() + public.shop_setting('shop_licence_reminder_days', 60);
begin
  perform public.staff_require('partner.shop.read');
  if v_view not in ('in_review', 'changes_requested', 'paused', 'approved', 'draft', 'suspended',
                    'licence_expired', 'licence_due_soon', 'all') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_q is not null and char_length(v_q) not between 2 and 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_after is not null then
    begin
      v_after_id := (p_after ->> 'id')::uuid;
      if v_licence then v_after_on := (p_after ->> 'on')::date; else v_after_at := (p_after ->> 'at')::timestamptz; end if;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_after_id is null or (v_licence and v_after_on is null) or (not v_licence and v_after_at is null) then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;

  with base as (
    select p.id, p.reference, s.display_name, s.city, s.state_code, p.state_changed_at, p.last_verified_at,
           p.profile_state,
           case when a.status = 'approved' then p.profile_state::text else 'suspended' end as eff,
           (select min(l.expires_on) from public.shop_licences l where l.partner_id = p.id
              and l.expires_on <= v_today) as expired_on,
           -- Same windows as shop_licence_status, computed once per call.
           (select min(l.expires_on) from public.shop_licences l where l.partner_id = p.id
              and l.expires_on > v_today and l.expires_on <= v_due_by) as due_on,
           (select count(*) from public.shop_change_requests r where r.partner_id = p.id and r.status = 'pending') as open_changes
    from public.partners p
    join public.shop_profiles s on s.partner_id = p.id
    join public.partner_applications a on a.id = p.application_id
    where p.partner_type = 'shop'
      and (v_q is null
           or (v_q ~* '^SHP-[A-Z2-9]{6}$' and p.reference = upper(v_q))
           or (v_q !~* '^SHP-[A-Z2-9]{6}$' and lower(s.display_name) like public.shop_like_prefix(v_q)))
  ),
  filtered as (
    select b.*, case v_view when 'licence_expired' then b.expired_on when 'licence_due_soon' then b.due_on end as k_on
    from base b
    where case v_view
      when 'all' then true
      when 'suspended' then b.eff = 'suspended'
      when 'licence_expired' then b.eff <> 'suspended' and b.expired_on is not null
      when 'licence_due_soon' then b.eff <> 'suspended' and b.due_on is not null
      else b.eff = v_view end
  ),
  paged as (
    select f.* from filtered f
    where p_after is null
       or (v_licence and (f.k_on, f.id) > (v_after_on, v_after_id))
       or (not v_licence and v_asc and (f.state_changed_at, f.id) > (v_after_at, v_after_id))
       or (not v_licence and not v_asc and (f.state_changed_at, f.id) < (v_after_at, v_after_id))
    order by case when v_licence then f.k_on end asc,
             case when not v_licence and v_asc then f.state_changed_at end asc,
             case when not v_licence and not v_asc then f.state_changed_at end desc,
             case when v_licence or v_asc then f.id end asc,
             case when not v_licence and not v_asc then f.id end desc
    limit v_limit + 1
  ),
  numbered as (
    select p.*, row_number() over (
      order by case when v_licence then p.k_on end asc,
               case when not v_licence and v_asc then p.state_changed_at end asc,
               case when not v_licence and not v_asc then p.state_changed_at end desc,
               case when v_licence or v_asc then p.id end asc,
               case when not v_licence and not v_asc then p.id end desc) as rn
    from paged p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id, 'reference', n.reference, 'display_name', n.display_name, 'city', n.city,
           'state_code', n.state_code, 'effective_state', n.eff,
           'licence_status', case when n.expired_on is not null then 'expired' when n.due_on is not null then 'due_soon' else 'valid' end,
           'open_changes', n.open_changes, 'state_changed_at', n.state_changed_at,
           'verified_on', case when n.profile_state = 'approved' then public.shop_date_ist(n.last_verified_at) end,
           '_cursor', case when v_licence then jsonb_build_object('on', n.k_on, 'id', n.id)
                           else jsonb_build_object('at', n.state_changed_at, 'id', n.id) end
         ) order by n.rn) filter (where n.rn <= v_limit), '[]'::jsonb),
         count(*)
  into v_rows, v_count
  from numbered n;

  v_last := case when v_count > v_limit then v_rows -> (v_limit - 1) -> '_cursor' end;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r - '_cursor'), '[]'::jsonb) from jsonb_array_elements(v_rows) r),
    'next', v_last);
end;
$$;
comment on function public.admin_shop_list(text, text, jsonb, integer) is 'P1 §8.6: keyset list of shop records for partner.shop.read. Views in_review, changes_requested (oldest first), paused, approved, draft, suspended, all (newest first), licence_expired, licence_due_soon (earliest expiry first). Every view except suspended and all excludes suspended records. Search: SHP- reference (exact) or display-name prefix. Returns {rows, next}.';
revoke execute on function public.admin_shop_list(text, text, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_shop_list(text, text, jsonb, integer) to authenticated;

create function public.admin_shop_counts()
returns table (view_name text, item_count bigint, oldest_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.ist_today();
  v_due_by date := public.ist_today() + public.shop_setting('shop_licence_reminder_days', 60);
begin
  if not public.has_permission('partner.shop.read') then
    return;
  end if;
  return query
    with live as (
      select p.* from public.partners p
      join public.partner_applications a on a.id = p.application_id
      where p.partner_type = 'shop' and a.status = 'approved'
    )
    select 'profiles_in_review'::text, count(*)::bigint, min(l.state_changed_at) from live l where l.profile_state = 'in_review'
    union all
    select 'changes_pending', count(*)::bigint, min(r.created_at)
      from public.shop_change_requests r join live l on l.id = r.partner_id where r.status = 'pending'
    union all
    select 'licences_expired', count(distinct l.id)::bigint, null::timestamptz
      from live l join public.shop_licences x on x.partner_id = l.id
      where x.expires_on <= v_today
    union all
    select 'licences_due_soon', count(distinct l.id)::bigint, null::timestamptz
      from live l join public.shop_licences x on x.partner_id = l.id
      where x.expires_on > v_today and x.expires_on <= v_due_by;
end;
$$;
comment on function public.admin_shop_counts() is 'P1 §8.6 (D15): dashboard counts for shop records (profiles in review, pending change requests, shops with an expired or due-soon licence; suspended excluded). Empty without partner.shop.read. admin_queue_counts is unchanged.';
revoke execute on function public.admin_shop_counts() from public, anon, authenticated, service_role;
grant execute on function public.admin_shop_counts() to authenticated;

create function public.admin_shop_get(p_partner uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.partners%rowtype := public.shop_staff_record(p_partner, 'read');
  v_app public.partner_applications%rowtype;
begin
  select * into v_app from public.partner_applications where id = v_row.application_id;
  if not exists (select 1 from public.audit_log l
                 where l.actor_id = v_uid and l.action = 'shop.viewed' and l.subject_id = p_partner
                   and l.created_at > now() - make_interval(mins => public.staff_setting('partner_view_audit_minutes', 60))) then
    perform public.write_audit(v_uid, 'shop.viewed', 'shop', p_partner, '{}'::jsonb);
  end if;
  return public.shop_profile_json(p_partner)
    || (public.shop_hours_json(p_partner) - 'effective_state' - 'limits')
    || jsonb_build_object(
      'id', p_partner,
      'checklist', public.shop_checklist(p_partner),
      'application', jsonb_build_object('id', v_app.id, 'status', v_app.status),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'purpose', f.purpose, 'state', f.state,
          'declared_mime', f.declared_mime, 'size_bytes', f.size_bytes, 'uploaded_at', f.uploaded_at,
          'carried_over', f.source_document_id is not null) order by f.created_at desc)
        from public.shop_files f where f.partner_id = p_partner and f.deleted_at is null and f.state = 'uploaded'), '[]'::jsonb),
      'change_requests', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
          select jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'proposed', r.proposed,
            'previous', r.previous, 'current', case when r.status = 'pending' then public.shop_change_current(p_partner, r.kind) end,
            'file_id', r.file_id, 'owner_reason', r.owner_reason, 'decision_reason', r.decision_reason,
            'created_at', r.created_at, 'decided_at', r.decided_at, 'withdrawn_at', r.withdrawn_at,
            'decided_by', case when r.decided_by is not null then public.shop_staff_name(r.decided_by, v_row.owner_user_id) end) as x
          from public.shop_change_requests r where r.partner_id = p_partner
          order by r.created_at desc limit 50) z), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
          select jsonb_build_object('kind', e.kind, 'from_state', e.from_state, 'to_state', e.to_state, 'reason', e.reason,
            'created_at', e.created_at, 'actor', public.shop_staff_name(e.actor_id, v_row.owner_user_id)) as x
          from public.partner_record_events e where e.partner_id = p_partner
          order by e.created_at desc limit 20) z), '[]'::jsonb),
      'owner_deletion_requested', exists (select 1 from public.account_deletion_requests d
          where d.account_id = v_row.owner_user_id and d.status = 'requested' and d.cancelled_at is null),
      'can_decide', public.has_permission(public.partner_permission_key(v_row.partner_type, 'decide'))
                    and v_row.owner_user_id <> v_uid,
      'is_self', v_row.owner_user_id = v_uid);
end;
$$;
comment on function public.admin_shop_get(uuid) is 'P1 §8.6: one shop record for partner.<type>.read: profile, hours, licences, checklist, files, change requests (latest 50), record events (latest 20), application id and status, owner_deletion_requested (D3). Audits shop.viewed at most once per partner_view_audit_minutes. Never returns owner_user_id, PAN or GSTIN.';
revoke execute on function public.admin_shop_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_shop_get(uuid) to authenticated;

create function public.admin_shop_history(p_partner uuid, p_before jsonb default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype := public.shop_staff_record(p_partner, 'read');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_at timestamptz;
  v_id uuid;
  v_rows jsonb;
begin
  if p_before is not null then
    begin
      v_at := (p_before ->> 'at')::timestamptz;
      v_id := (p_before ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_at is null or v_id is null then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_rows from (
    select jsonb_build_object(
        'id', l.id, 'action', l.action, 'created_at', l.created_at,
        'actor', public.shop_staff_name(l.actor_id, v_row.owner_user_id),
        'metadata', public.audit_metadata_visible(l.metadata) - 'ref',
        'reason', case when (l.metadata ->> 'ref') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then coalesce(
            (select e.reason from public.partner_record_events e where e.id = (l.metadata ->> 'ref')::uuid and e.partner_id = p_partner),
            (select case when l.action = 'shop_change.requested' then r.owner_reason
                         when l.action in ('shop_change.approved', 'shop_change.rejected') then r.decision_reason end
             from public.shop_change_requests r where r.id = (l.metadata ->> 'ref')::uuid and r.partner_id = p_partner)) end
      ) as x,
      row_number() over (order by l.created_at desc, l.id desc) as ord
    from public.audit_log l
    where (l.subject_id = p_partner
           or (l.subject_type = 'shop_file' and l.subject_id in (select f.id from public.shop_files f where f.partner_id = p_partner)))
      and l.action <> 'shop.viewed'
      and (p_before is null or (l.created_at, l.id) < (v_at, v_id))
    order by l.created_at desc, l.id desc
    limit v_limit
  ) t;
  return jsonb_build_object('rows', v_rows,
    'next', case when jsonb_array_length(v_rows) = v_limit then jsonb_build_object(
      'at', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id') end);
end;
$$;
comment on function public.admin_shop_history(uuid, jsonb, integer) is 'P1 §8.6: keyset page (newest first) of the audit rows about one shop record and its files, without shop.viewed. Each row''s reason is looked up through metadata.ref (D14); ref itself is not returned.';
revoke execute on function public.admin_shop_history(uuid, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_shop_history(uuid, jsonb, integer) to authenticated;

create function public.admin_change_requests(
  p_status text default 'pending',
  p_kind public.shop_change_kind default null,
  p_after jsonb default null,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_pending boolean;
  v_at timestamptz;
  v_id uuid;
  v_rows jsonb;
begin
  perform public.staff_require('partner.shop.read');
  if coalesce(p_status, '') not in ('pending', 'decided') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_pending := p_status = 'pending';
  if p_after is not null then
    begin
      v_at := (p_after ->> 'at')::timestamptz;
      v_id := (p_after ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_at is null or v_id is null then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('id', r.id, 'partner_id', p.id, 'reference', p.reference, 'display_name', s.display_name,
        'kind', r.kind, 'status', r.status, 'created_at', r.created_at,
        'closed_at', coalesce(r.decided_at, r.withdrawn_at),
        '_at', case when v_pending then r.created_at else coalesce(r.decided_at, r.withdrawn_at) end) as x,
      row_number() over (order by
        case when v_pending then r.created_at end asc, case when v_pending then r.id end asc,
        case when not v_pending then coalesce(r.decided_at, r.withdrawn_at) end desc,
        case when not v_pending then r.id end desc) as ord
    from public.shop_change_requests r
    join public.partners p on p.id = r.partner_id
    join public.shop_profiles s on s.partner_id = p.id
    where (case when v_pending then r.status = 'pending' else r.status <> 'pending' end)
      and (p_kind is null or r.kind = p_kind)
      and (p_after is null
           or (v_pending and (r.created_at, r.id) > (v_at, v_id))
           or (not v_pending and (coalesce(r.decided_at, r.withdrawn_at), r.id) < (v_at, v_id)))
    order by case when v_pending then r.created_at end asc, case when v_pending then r.id end asc,
             case when not v_pending then coalesce(r.decided_at, r.withdrawn_at) end desc,
             case when not v_pending then r.id end desc
    limit v_limit
  ) t;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r - '_at'), '[]'::jsonb) from jsonb_array_elements(v_rows) r),
    'next', case when jsonb_array_length(v_rows) = v_limit then jsonb_build_object(
      'at', v_rows -> (v_limit - 1) ->> '_at', 'id', v_rows -> (v_limit - 1) ->> 'id') end);
end;
$$;
comment on function public.admin_change_requests(text, public.shop_change_kind, jsonb, integer) is 'P1 §8.6: keyset list of change requests for partner.shop.read. pending: oldest first; decided (approved, rejected, withdrawn): newest first. Returns {rows, next}.';
revoke execute on function public.admin_change_requests(text, public.shop_change_kind, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_change_requests(text, public.shop_change_kind, jsonb, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Staff decisions
-- ---------------------------------------------------------------------------------------------
create function public.admin_decide_shop_profile(p_partner uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.partners%rowtype;
  v_to public.partner_profile_state;
  v_reason text;
  v_missing text[];
  v_event uuid;
  v_kind public.partner_notification_kind;
begin
  v_row := public.shop_staff_record(p_partner, 'decide');
  if v_row.owner_user_id = v_uid then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'request_changes', 'pause', 'resume') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_reason := case when p_decision = 'approve' then public.shop_optional_reason(p_reason)
                   else public.shop_required_reason(p_reason) end;
  perform public.shop_staff_decisions_cap();

  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  v_to := case
    when p_decision = 'approve' and v_row.profile_state = 'in_review' then 'approved'
    when p_decision = 'request_changes' and v_row.profile_state = 'in_review' then 'changes_requested'
    when p_decision = 'pause' and v_row.profile_state in ('draft', 'in_review', 'changes_requested', 'approved') then 'paused'
    when p_decision = 'resume' and v_row.profile_state = 'paused' then v_row.state_before_pause
  end;
  if v_to is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_decision = 'approve' then
    v_missing := public.shop_checklist_missing(p_partner);
    if cardinality(v_missing) > 0 then
      raise exception 'checklist_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
    end if;
  end if;

  update public.partners set
    profile_state = v_to,
    state_before_pause = case when p_decision = 'pause' then v_row.profile_state end,
    state_reason = case when p_decision in ('request_changes', 'pause') then v_reason end,
    state_changed_at = now(),
    last_verified_at = case when p_decision = 'approve' then now() else last_verified_at end
  where id = p_partner;
  insert into public.partner_record_events (partner_id, kind, from_state, to_state, actor_id, reason)
  values (p_partner, 'state_changed', v_row.profile_state, v_to, v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop.profile_state_changed', 'shop', p_partner,
    jsonb_build_object('from', v_row.profile_state, 'to', v_to, 'ref', v_event));
  v_kind := case p_decision when 'approve' then 'profile_approved' when 'request_changes' then 'profile_changes_requested'
                            when 'pause' then 'profile_paused' else 'profile_resumed' end::public.partner_notification_kind;
  perform public.partner_notify(p_partner, v_kind);
end;
$$;
comment on function public.admin_decide_shop_profile(uuid, text, text) is 'P1 §7.1, §8.6: approve (checklist re-checked; sets last_verified_at), request_changes, pause, resume, for partner.<type>.decide. Reasons required except for approve (staff_reason_ok). own_record, not_editable when suspended, capped by staff_shop_decisions_per_hour. Writes the event, audit (ref) and notification.';
revoke execute on function public.admin_decide_shop_profile(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_decide_shop_profile(uuid, text, text) to authenticated;

create function public.admin_decide_shop_change(p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_row public.partners%rowtype;
  v_req public.shop_change_requests%rowtype;
  v_reason text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select r.partner_id into v_partner from public.shop_change_requests r where r.id = p_id;
  if v_partner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_row := public.shop_staff_record(v_partner, 'decide');
  if v_row.owner_user_id = v_uid then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_reason := case when p_decision = 'approve' then public.shop_optional_reason(p_reason)
                   else public.shop_required_reason(p_reason) end;
  perform public.shop_staff_decisions_cap();

  perform public.partner_lock(v_partner);
  if public.partner_effective_state(v_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select * into v_req from public.shop_change_requests where id = p_id for update;
  if v_req.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;

  if p_decision = 'approve' then
    perform public.shop_apply_change(p_id);
  end if;
  update public.shop_change_requests
    set status = case when p_decision = 'approve' then 'approved'::public.shop_change_status else 'rejected'::public.shop_change_status end,
        decided_by = v_uid, decided_at = now(), decision_reason = v_reason
    where id = p_id;
  perform public.write_audit(v_uid, case when p_decision = 'approve' then 'shop_change.approved' else 'shop_change.rejected' end,
    'shop', v_partner, jsonb_build_object('fields', jsonb_build_array(v_req.kind), 'ref', p_id));
  perform public.partner_notify(v_partner,
    case when p_decision = 'approve' then 'change_approved'::public.partner_notification_kind else 'change_rejected'::public.partner_notification_kind end,
    jsonb_build_object('change_kind', v_req.kind));
end;
$$;
comment on function public.admin_decide_shop_change(uuid, text, text) is 'P1 §7.2, §8.6: approve (applies the change atomically, stale_request if it no longer holds) or reject (reason required) a pending change request, for partner.<type>.decide. Lock order: partner, then request. own_record; already_decided; capped.';
revoke execute on function public.admin_decide_shop_change(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_decide_shop_change(uuid, text, text) to authenticated;

create function public.admin_record_shop_reverification(p_partner uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.partners%rowtype;
  v_reason text;
  v_event uuid;
begin
  v_row := public.shop_staff_record(p_partner, 'decide');
  if v_row.owner_user_id = v_uid then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  v_reason := public.shop_required_reason(p_reason);
  perform public.shop_staff_decisions_cap();
  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) <> 'approved' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partners set last_verified_at = now() where id = p_partner;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (p_partner, 'reverified', v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop.reverified', 'shop', p_partner, jsonb_build_object('ref', v_event));
end;
$$;
comment on function public.admin_record_shop_reverification(uuid, text) is 'P1 §8.6 (P-8): records a staff re-verification with a reason; only while the profile is approved and the record not suspended. own_record; capped.';
revoke execute on function public.admin_record_shop_reverification(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_record_shop_reverification(uuid, text) to authenticated;

create function public.admin_open_shop_file(p_file uuid)
returns table (storage_path text, declared_mime text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  f public.shop_files%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into f from public.shop_files where id = p_file;
  if f.id is null or f.deleted_at is not null or f.state <> 'uploaded' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_staff_record(f.partner_id, 'read');
  if not public.shop_file_intact(p_file) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened', 'shop_file.opened'], 'staff_document_opens_per_hour', 120);
  -- Written before the link exists: the staff storage policy requires this row.
  perform public.write_audit((select auth.uid()), 'shop_file.opened', 'shop_file', p_file, jsonb_build_object('doc_type', f.purpose));
  return query select f.storage_path, f.declared_mime;
end;
$$;
comment on function public.admin_open_shop_file(uuid) is 'P1 §8.6 (D4): records a staff request to open one shop file (audit shop_file.opened, which unlocks shop_files_read_staff for 2 minutes) and returns its path and declared type for the admin server action. invalid_file when the stored object changed after finalise.';
revoke execute on function public.admin_open_shop_file(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_open_shop_file(uuid) to authenticated;
