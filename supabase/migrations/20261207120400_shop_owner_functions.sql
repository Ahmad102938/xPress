-- P1 M5: shop owner reads and writes (docs/specs/shop-partner-p1.md §8.0, §8.2-§8.5).
-- Every function: security definer, empty search_path, revoke from every role, then the stated grant.
-- Owner access check first and without a lock (missing, foreign and suspended ids all raise not_found);
-- writes then lock the partners row (partner_lock) and re-check. Errors are keys without values.
-- Rollback before any record exists: drop the functions. After records exist: revoke execute from
-- authenticated (the shop pages then show the load-error state).

-- ---------------------------------------------------------------------------------------------
-- Access helpers (internal)
-- ---------------------------------------------------------------------------------------------
create function public.shop_owner_access(p_partner uuid)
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
  if v_row.id is null or not public.is_partner_member(v_row.id, 'owner')
     or public.partner_effective_state(v_row.id) = 'suspended' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_row;
end;
$$;
comment on function public.shop_owner_access(uuid) is 'P1 §8: the owner access check. Takes no lock, so a non-member cannot lock or time another shop''s row.';
revoke execute on function public.shop_owner_access(uuid) from public, anon, authenticated, service_role;

create function public.shop_owner_lock(p_partner uuid)
returns public.partners
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype;
begin
  perform public.shop_owner_access(p_partner);
  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) = 'suspended' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_row;
end;
$$;
comment on function public.shop_owner_lock(uuid) is 'P1 §8: access check, then the partner lock, then a re-check of the effective state.';
revoke execute on function public.shop_owner_lock(uuid) from public, anon, authenticated, service_role;

create function public.shop_owner_write_actions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['shop.details_updated', 'shop.hours_saved', 'shop.special_day_saved', 'shop.special_day_removed',
               'shop.closure_set', 'shop.closure_ended', 'shop_change.requested', 'shop_change.withdrawn'];
$$;
comment on function public.shop_owner_write_actions() is 'P1 §8.3: audit actions counted by shop_owner_write_cap. File uploads have their own caps.';
revoke execute on function public.shop_owner_write_actions() from public, anon, authenticated, service_role;

create function public.shop_owner_write_cap(p_partner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.audit_log l
      where l.subject_id = p_partner and l.actor_id = (select auth.uid())
        and l.action = any (public.shop_owner_write_actions())
        and l.created_at > now() - interval '1 hour')
     >= public.shop_setting('shop_owner_writes_per_hour', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.shop_owner_write_cap(uuid) is 'P1 §8.0: raises rate_limited at shop_owner_writes_per_hour audited owner writes for this shop in the last hour. Call under the partner lock.';
revoke execute on function public.shop_owner_write_cap(uuid) from public, anon, authenticated, service_role;

create function public.shop_audit(p_action text, p_partner uuid, p_metadata jsonb default '{}'::jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.write_audit((select auth.uid()), p_action, 'shop', p_partner, coalesce(p_metadata, '{}'::jsonb));
$$;
revoke execute on function public.shop_audit(text, uuid, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Computed values (internal)
-- ---------------------------------------------------------------------------------------------
create function public.shop_current_week(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select v.week from public.shop_hours_versions v
  where v.partner_id = p_partner
  order by v.created_at desc, v.id desc
  limit 1;
$$;
revoke execute on function public.shop_current_week(uuid) from public, anon, authenticated, service_role;

create function public.shop_current_closure(p_partner uuid)
returns public.shop_temporary_closures
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.shop_temporary_closures c
  where c.partner_id = p_partner and c.ended_at is null
    and (c.ends_on is null or c.ends_on >= public.ist_today())
  order by c.starts_on desc, c.created_at desc
  limit 1;
$$;
comment on function public.shop_current_closure(uuid) is 'P1 §6.4: the current or scheduled closure, or null.';
revoke execute on function public.shop_current_closure(uuid) from public, anon, authenticated, service_role;

create function public.shop_checklist(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with p as (select * from public.shop_profiles where partner_id = p_partner),
  steps(ord, key, done, required) as (
    values
      (1, 'shop_profile',
          -- Only the name and phone rules matter here; the other arguments are fixed valid values.
          (select public.shop_profile_value_error(p.display_name, null, p.primary_phone, null, null,
             'xxx', null, null, 'xx', 'MP', '462001') is null from p),
          public.shop_setting('shop_checklist_required_shop_profile', 1) = 1),
      (2, 'address', true, true),
      (3, 'hours',
          coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(public.shop_current_week(p_partner))), false),
          public.shop_setting('shop_checklist_required_hours', 1) = 1),
      (4, 'documents',
          coalesce((select bool_and((l.source_document_id is not null or l.current_file_id is not null)
                                    and public.shop_licence_status(l.expires_on) <> 'expired')
                    from public.shop_licences l where l.partner_id = p_partner), false),
          public.shop_setting('shop_checklist_required_documents', 1) = 1),
      (5, 'photo',
          coalesce((select p.logo_file_id is not null from p), false),
          public.shop_setting('shop_checklist_required_photo', 0) = 1)
  )
  select jsonb_agg(jsonb_build_object('key', key, 'done', coalesce(done, false), 'required', required) order by ord)
  from steps;
$$;
comment on function public.shop_checklist(uuid) is 'P1 §8.0 (P-11): [{key, done, required}] for shop_profile, address (always done), hours, documents, photo. required from shop_checklist_required_<key>.';
revoke execute on function public.shop_checklist(uuid) from public, anon, authenticated, service_role;

create function public.shop_checklist_missing(p_partner uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s ->> 'key' order by ord), '{}')
  from jsonb_array_elements(public.shop_checklist(p_partner)) with ordinality as t(s, ord)
  where (s ->> 'required')::boolean and not (s ->> 'done')::boolean;
$$;
revoke execute on function public.shop_checklist_missing(uuid) from public, anon, authenticated, service_role;

create function public.shop_day_intervals(p_partner uuid, p_day date)
returns table (source text, intervals jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_special public.shop_special_days%rowtype;
  v_week jsonb;
begin
  select * into v_special from public.shop_special_days s
  where s.partner_id = p_partner and s.on_date = p_day and s.removed_at is null;
  if v_special.id is not null then
    return query select 'special_day'::text, case when v_special.closed then '[]'::jsonb else v_special.intervals end;
    return;
  end if;
  v_week := public.shop_current_week(p_partner);
  if v_week is null then
    return query select 'none'::text, '[]'::jsonb;
    return;
  end if;
  return query select 'weekly'::text, coalesce(v_week -> extract(isodow from p_day)::int::text, '[]'::jsonb);
end;
$$;
comment on function public.shop_day_intervals(uuid, date) is 'P1 §8.4: the intervals that apply to a date (special day first, then the current week), ignoring closures.';
revoke execute on function public.shop_day_intervals(uuid, date) from public, anon, authenticated, service_role;

create function public.shop_open_state(p_partner uuid, p_at timestamptz)
returns table (is_open boolean, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Asia/Kolkata';
  v_day date := v_local::date;
  v_time time := v_local::time;
  v_source text;
  v_intervals jsonb;
begin
  if exists (select 1 from public.shop_temporary_closures c
             where c.partner_id = p_partner and c.starts_on <= v_day
               and (c.ends_on is null or c.ends_on >= v_day)
               and (c.ended_at is null or c.ended_at > p_at)) then
    return query select false, 'temporary_closure'::text;
    return;
  end if;
  select d.source, d.intervals into v_source, v_intervals from public.shop_day_intervals(p_partner, v_day) d;
  return query select coalesce((
      select bool_or((i ->> 0)::time <= v_time and v_time < (i ->> 1)::time)
      from jsonb_array_elements(v_intervals) i), false),
    v_source;
end;
$$;
comment on function public.shop_open_state(uuid, timestamptz) is 'P1 §8.4 (P-5): the one open/closed answer. Precedence: temporary closure, then special day, then weekly hours. opens inclusive, closes exclusive, 24:00 = end of day; local time Asia/Kolkata.';
revoke execute on function public.shop_open_state(uuid, timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- JSON builders (internal; also used by the staff reads in M6)
-- ---------------------------------------------------------------------------------------------
create function public.shop_date_ist(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$ select (p_at at time zone 'Asia/Kolkata')::date $$;
revoke execute on function public.shop_date_ist(timestamptz) from public, anon, authenticated, service_role;

create function public.shop_licences_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', l.kind,
      'number', l.number,
      'issuing_authority', l.issuing_authority,
      'issued_on', l.issued_on,
      'expires_on', l.expires_on,
      'status', public.shop_licence_status(l.expires_on),
      'last_verified_on', public.shop_date_ist(l.last_verified_at),
      'has_file', l.source_document_id is not null or l.current_file_id is not null,
      'file_state', case when l.current_file_id is not null then (select f.state::text from public.shop_files f where f.id = l.current_file_id)
                         when l.source_document_id is not null then 'uploaded' end
    ) order by l.kind), '[]'::jsonb)
  from public.shop_licences l where l.partner_id = p_partner;
$$;
revoke execute on function public.shop_licences_json(uuid) from public, anon, authenticated, service_role;

create function public.shop_change_current(p_partner uuid, p_kind public.shop_change_kind)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'display_name' then (select jsonb_build_object('display_name', display_name) from public.shop_profiles where partner_id = p_partner)
    when 'primary_phone' then (select jsonb_build_object('primary_phone', primary_phone) from public.shop_profiles where partner_id = p_partner)
    when 'logo' then (select jsonb_build_object('logo_file_id', logo_file_id) from public.shop_profiles where partner_id = p_partner)
    when 'address' then (select jsonb_build_object('address_line1', address_line1, 'address_line2', address_line2,
        'landmark', landmark, 'city', city, 'state_code', state_code, 'pincode', pincode)
        from public.shop_profiles where partner_id = p_partner)
    else (select jsonb_build_object('number', number, 'issuing_authority', issuing_authority,
        'issued_on', issued_on, 'expires_on', expires_on)
        from public.shop_licences where partner_id = p_partner and kind::text = p_kind::text)
  end;
$$;
comment on function public.shop_change_current(uuid, public.shop_change_kind) is 'P1 §6.5: the current values of a reviewed field, in the proposed shape (logo: the current file id).';
revoke execute on function public.shop_change_current(uuid, public.shop_change_kind) from public, anon, authenticated, service_role;

create function public.shop_changes_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
      'kind', k.kind,
      'open', (select jsonb_build_object('id', r.id, 'proposed', r.proposed, 'created_at', r.created_at,
                 'file', case when r.file_id is not null then jsonb_build_object('file_id', r.file_id) end)
               from public.shop_change_requests r
               where r.partner_id = p_partner and r.kind = k.kind and r.status = 'pending'),
      'last_decided', (select jsonb_build_object('status', r.status, 'decision_reason', r.decision_reason,
                 'decided_at', coalesce(r.decided_at, r.withdrawn_at))
               from public.shop_change_requests r
               where r.partner_id = p_partner and r.kind = k.kind and r.status <> 'pending'
               order by coalesce(r.decided_at, r.withdrawn_at) desc, r.id desc limit 1)
    ) order by k.ord)
  from unnest(enum_range(null::public.shop_change_kind)) with ordinality as k(kind, ord);
$$;
revoke execute on function public.shop_changes_json(uuid) from public, anon, authenticated, service_role;

create function public.shop_profile_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'effective_state', public.partner_effective_state(p.id),
    'state_reason', p.state_reason,
    'verified_on', public.partner_verified_on(p.id),
    'reference', p.reference,
    'display_name', s.display_name,
    'description', s.description,
    'primary_phone', s.primary_phone,
    'alternate_phone', s.alternate_phone,
    'business_email', s.business_email,
    'logo', (select jsonb_build_object('file_id', f.id, 'state', f.state) from public.shop_files f
             where f.id = s.logo_file_id and f.deleted_at is null),
    'address', jsonb_build_object('address_line1', s.address_line1, 'address_line2', s.address_line2,
      'landmark', s.landmark, 'city', s.city, 'state_code', s.state_code, 'pincode', s.pincode),
    'licences', public.shop_licences_json(p.id),
    'changes', public.shop_changes_json(p.id),
    'gstin_last4', a.gstin_last4,
    'agreement', (select jsonb_build_object('version', c.document_version, 'signed_on', public.shop_date_ist(c.created_at))
                  from public.consents c
                  where c.user_id = p.owner_user_id and c.consent_type = 'partner_agreement' and c.granted
                  order by c.created_at desc limit 1),
    'limits', jsonb_build_object('max_pending_changes', public.shop_setting('shop_max_pending_changes', 5))
  )
  from public.partners p
  join public.shop_profiles s on s.partner_id = p.id
  join public.partner_applications a on a.id = p.application_id
  where p.id = p_partner;
$$;
comment on function public.shop_profile_json(uuid) is 'P1 §8.2: the my_shop_profile shape. Never includes owner_user_id, PAN or GSTIN (gstin_last4 only).';
revoke execute on function public.shop_profile_json(uuid) from public, anon, authenticated, service_role;

create function public.shop_hours_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'effective_state', public.partner_effective_state(p_partner),
    'week', public.shop_current_week(p_partner),
    'special_days', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'on_date', s.on_date, 'label', s.label,
        'closed', s.closed, 'intervals', s.intervals) order by s.on_date)
      from public.shop_special_days s
      where s.partner_id = p_partner and s.removed_at is null and s.on_date >= public.ist_today()), '[]'::jsonb),
    'closure', (select jsonb_build_object('id', c.id, 'starts_on', c.starts_on, 'ends_on', c.ends_on, 'note', c.note)
                from public.shop_current_closure(p_partner) c where c.id is not null),
    'open_now', (select jsonb_build_object('is_open', o.is_open, 'source', o.source) from public.shop_open_state(p_partner, now()) o),
    'limits', jsonb_build_object(
      'max_intervals_per_day', public.shop_setting('shop_max_intervals_per_day', 3),
      'max_special_days', public.shop_setting('shop_max_special_days', 60),
      'horizon_days', public.shop_setting('shop_special_day_horizon_days', 365))
  );
$$;
comment on function public.shop_hours_json(uuid) is 'P1 §8.2: the my_shop_hours shape.';
revoke execute on function public.shop_hours_json(uuid) from public, anon, authenticated, service_role;

create function public.shop_licence_due_item(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.shop_licences l where l.partner_id = p_partner
                           and public.shop_licence_status(l.expires_on) in ('due_soon', 'expired'))
    then jsonb_build_object('id', null, 'kind', 'licence_due', 'params', '{}'::jsonb, 'read_at', null, 'created_at', now())
  end;
$$;
comment on function public.shop_licence_due_item(uuid) is 'P1 §8.7: the computed licence notification (never stored; id null), or null.';
revoke execute on function public.shop_licence_due_item(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Owner reads (§8.2)
-- ---------------------------------------------------------------------------------------------
create function public.my_partner_workspaces()
returns table (workspace_id uuid, partner_type public.partner_type, application_id uuid, display_name text,
               reference text, effective_state public.partner_effective_state)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  return query
    select p.id, p.partner_type, p.application_id, s.display_name, p.reference, public.partner_effective_state(p.id)
    from public.partners p
    join public.shop_profiles s on s.partner_id = p.id
    where p.owner_user_id = (select auth.uid())
    order by p.created_at, p.id;
end;
$$;
comment on function public.my_partner_workspaces() is 'P1 §8.2: the caller''s shop records, including suspended ones (callers skip those). Used by the partner guard and landing resolver.';
revoke execute on function public.my_partner_workspaces() from public, anon, authenticated, service_role;
grant execute on function public.my_partner_workspaces() to authenticated;

create function public.my_shop_shell(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype := public.shop_owner_access(p_partner);
begin
  return jsonb_build_object(
    'effective_state', public.partner_effective_state(v_row.id),
    'display_name', (select display_name from public.shop_profiles where partner_id = v_row.id),
    'reference', v_row.reference,
    'unread', (select count(*) from public.partner_notifications n
               where n.partner_id = v_row.id and n.user_id = (select auth.uid()) and n.read_at is null));
end;
$$;
comment on function public.my_shop_shell(uuid) is 'P1 §8.2: shell data for one shop page. unread excludes the computed licence item.';
revoke execute on function public.my_shop_shell(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_shell(uuid) to authenticated;

create function public.my_shop_dashboard(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype := public.shop_owner_access(p_partner);
  v_state public.partner_effective_state := public.partner_effective_state(p_partner);
  v_open record;
  v_today jsonb;
  v_closure public.shop_temporary_closures%rowtype;
  v_due jsonb := public.shop_licence_due_item(p_partner);
  v_notes jsonb;
begin
  select * into v_open from public.shop_open_state(p_partner, now());
  select * into v_closure from public.shop_current_closure(p_partner);
  v_today := jsonb_build_object(
    'is_open', v_open.is_open,
    'source', v_open.source,
    'intervals', case when v_open.source = 'temporary_closure' then '[]'::jsonb
                      else (select d.intervals from public.shop_day_intervals(p_partner, public.ist_today()) d) end,
    'closure', case when v_closure.id is not null and v_closure.starts_on <= public.ist_today()
                    then jsonb_build_object('starts_on', v_closure.starts_on, 'ends_on', v_closure.ends_on) end);
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_notes from (
    select v_due as x, 0 as ord where v_due is not null
    union all
    select jsonb_build_object('id', n.id, 'kind', n.kind, 'params', n.params, 'read_at', n.read_at, 'created_at', n.created_at),
           row_number() over (order by n.created_at desc, n.id desc)
    from public.partner_notifications n
    where n.partner_id = p_partner and n.user_id = (select auth.uid())
  ) t where ord <= 3;
  return jsonb_build_object(
    'effective_state', v_state,
    'state_reason', v_row.state_reason,
    'verified_on', public.partner_verified_on(p_partner),
    'submitted_at', v_row.submitted_at,
    'checklist', public.shop_checklist(p_partner),
    'can_submit', v_state in ('draft', 'changes_requested') and cardinality(public.shop_checklist_missing(p_partner)) = 0,
    'today', v_today,
    'licences', public.shop_licences_json(p_partner),
    'notifications', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(v_notes) e limit 3) z));
end;
$$;
comment on function public.my_shop_dashboard(uuid) is 'P1 §8.2: one call for the shop dashboard.';
revoke execute on function public.my_shop_dashboard(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_dashboard(uuid) to authenticated;

create function public.my_shop_profile(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_access(p_partner);
  return public.shop_profile_json(p_partner);
end;
$$;
comment on function public.my_shop_profile(uuid) is 'P1 §8.2: the profile and documents pages.';
revoke execute on function public.my_shop_profile(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_profile(uuid) to authenticated;

create function public.my_shop_hours(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_access(p_partner);
  return public.shop_hours_json(p_partner);
end;
$$;
comment on function public.my_shop_hours(uuid) is 'P1 §8.2: the hours page.';
revoke execute on function public.my_shop_hours(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_hours(uuid) to authenticated;

create function public.my_partner_notifications(p_partner uuid)
returns table (id uuid, kind text, params jsonb, read_at timestamptz, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_due jsonb;
begin
  perform public.shop_owner_access(p_partner);
  v_due := public.shop_licence_due_item(p_partner);
  if v_due is not null then
    return query select null::uuid, 'licence_due'::text, '{}'::jsonb, null::timestamptz, now();
  end if;
  return query
    select n.id, n.kind::text, n.params, n.read_at, n.created_at
    from public.partner_notifications n
    where n.partner_id = p_partner and n.user_id = (select auth.uid())
    order by n.created_at desc, n.id desc
    limit 50;
end;
$$;
comment on function public.my_partner_notifications(uuid) is 'P1 §8.2: the latest 50 notifications, after one computed licence_due row (id null) when a licence is due soon or expired.';
revoke execute on function public.my_partner_notifications(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_partner_notifications(uuid) to authenticated;

create function public.mark_partner_notifications_read(p_partner uuid, p_ids uuid[] default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_access(p_partner);
  if p_ids is not null and cardinality(p_ids) > 100 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.partner_notifications n
    set read_at = now()
    where n.partner_id = p_partner and n.user_id = (select auth.uid()) and n.read_at is null
      and (p_ids is null or n.id = any (p_ids));
end;
$$;
comment on function public.mark_partner_notifications_read(uuid, uuid[]) is 'P1 §8.3: marks the caller''s notifications of this shop read (all unread when p_ids is null). Not an audited event.';
revoke execute on function public.mark_partner_notifications_read(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.mark_partner_notifications_read(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Owner writes: details and hours (§8.3)
-- ---------------------------------------------------------------------------------------------
create function public.update_shop_details(p_partner uuid, p_description text, p_alternate_phone text, p_business_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old public.shop_profiles%rowtype;
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_alt text := nullif(btrim(coalesce(p_alternate_phone, '')), '');
  v_email text := nullif(btrim(coalesce(p_business_email, '')), '');
  v_fields text[] := '{}'::text[];
begin
  perform public.shop_owner_lock(p_partner);
  select * into v_old from public.shop_profiles where partner_id = p_partner for update;
  if v_desc is distinct from v_old.description then v_fields := array_append(v_fields, 'description'); end if;
  if v_alt is distinct from v_old.alternate_phone then v_fields := array_append(v_fields, 'alternate_phone'); end if;
  if v_email is distinct from v_old.business_email then v_fields := array_append(v_fields, 'business_email'); end if;
  if cardinality(v_fields) = 0 then
    return;
  end if;
  perform public.shop_owner_write_cap(p_partner);
  update public.shop_profiles
    set description = v_desc, alternate_phone = v_alt, business_email = v_email
    where partner_id = p_partner;
  perform public.shop_audit('shop.details_updated', p_partner, jsonb_build_object('fields', to_jsonb(v_fields)));
end;
$$;
comment on function public.update_shop_details(uuid, text, text, text) is 'P1 §8.3 (P-6): live fields. Empty or null clears an optional field; a call that changes nothing writes and counts nothing.';
revoke execute on function public.update_shop_details(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_shop_details(uuid, text, text, text) to authenticated;

create function public.shop_parse_date(p_value jsonb, p_field text)
returns date
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_value is null or p_value = 'null'::jsonb then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'invalid_field:%', p_field using errcode = '22023';
  end if;
  return (p_value #>> '{}')::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'invalid_field:%', p_field using errcode = '22023';
end;
$$;
revoke execute on function public.shop_parse_date(jsonb, text) from public, anon, authenticated, service_role;

create function public.shop_closure_set_internal(p_partner uuid, p_starts_on date, p_ends_on date, p_note text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_current public.shop_temporary_closures%rowtype := public.shop_current_closure(p_partner);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if p_starts_on is null or (p_starts_on < public.ist_today() and p_starts_on is distinct from v_current.starts_on) then
    raise exception 'invalid_field:starts_on' using errcode = '22023';
  end if;
  if p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'invalid_field:ends_on' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'invalid_field:note' using errcode = '22023';
  end if;
  if v_current.id is not null then
    update public.shop_temporary_closures set ended_at = now(), ended_by = (select auth.uid()) where id = v_current.id;
  end if;
  insert into public.shop_temporary_closures (partner_id, starts_on, ends_on, note, created_by)
  values (p_partner, p_starts_on, p_ends_on, v_note, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
comment on function public.shop_closure_set_internal(uuid, date, date, text) is 'P1 §8.3: replaces the current or scheduled closure. A start in the past is allowed only when it keeps the start of the closure being replaced. Call under the partner lock.';
revoke execute on function public.shop_closure_set_internal(uuid, date, date, text) from public, anon, authenticated, service_role;

create function public.save_shop_hours(p_partner uuid, p_week jsonb, p_closure jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fields text[] := '{}'::text[];
  v_current public.shop_temporary_closures%rowtype;
  v_on boolean;
  v_start date;
  v_end date;
  v_note text;
  v_ref uuid;
begin
  perform public.shop_owner_lock(p_partner);
  if p_week is not null then
    if not public.shop_week_ok(p_week, public.shop_setting('shop_max_intervals_per_day', 3)) then
      raise exception 'invalid_field:week' using errcode = '22023';
    end if;
    if public.shop_current_week(p_partner) is distinct from p_week then
      v_fields := array_append(v_fields, 'week');
    end if;
  end if;
  v_current := public.shop_current_closure(p_partner);
  if p_closure is not null then
    if jsonb_typeof(p_closure) <> 'object' or jsonb_typeof(p_closure -> 'on') <> 'boolean' then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    v_on := (p_closure ->> 'on')::boolean;
    if v_on then
      v_start := public.shop_parse_date(p_closure -> 'starts_on', 'starts_on');
      v_end := public.shop_parse_date(p_closure -> 'ends_on', 'ends_on');
      v_note := nullif(btrim(coalesce(p_closure ->> 'note', '')), '');
      if v_current.id is null or (v_current.starts_on, v_current.ends_on, v_current.note) is distinct from (v_start, v_end, v_note) then
        v_fields := array_append(v_fields, 'closure');
      end if;
    elsif v_current.id is not null then
      v_fields := array_append(v_fields, 'closure');
    end if;
  end if;
  if cardinality(v_fields) = 0 then
    return;
  end if;
  perform public.shop_owner_write_cap(p_partner);
  if 'week' = any (v_fields) then
    insert into public.shop_hours_versions (partner_id, week, created_by) values (p_partner, p_week, (select auth.uid()));
  end if;
  if 'closure' = any (v_fields) then
    if v_on then
      v_ref := public.shop_closure_set_internal(p_partner, v_start, v_end, v_note);
    else
      update public.shop_temporary_closures set ended_at = now(), ended_by = (select auth.uid()) where id = v_current.id;
      v_ref := v_current.id;
    end if;
  end if;
  perform public.shop_audit('shop.hours_saved', p_partner,
    jsonb_build_object('fields', to_jsonb(v_fields)) || case when v_ref is not null then jsonb_build_object('ref', v_ref) else '{}'::jsonb end);
end;
$$;
comment on function public.save_shop_hours(uuid, jsonb, jsonb) is 'P1 §8.3: the hours page sticky bar in one transaction. p_week: §6.4 shape or null (no change). p_closure: null (no change), {"on": false} (end the current closure) or {"on": true, starts_on, ends_on, note}. Nothing changed = nothing written or counted.';
revoke execute on function public.save_shop_hours(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_shop_hours(uuid, jsonb, jsonb) to authenticated;

create function public.set_shop_closure(p_partner uuid, p_starts_on date, p_ends_on date, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ref uuid;
begin
  perform public.shop_owner_lock(p_partner);
  perform public.shop_owner_write_cap(p_partner);
  v_ref := public.shop_closure_set_internal(p_partner, p_starts_on, p_ends_on, p_note);
  perform public.shop_audit('shop.closure_set', p_partner, jsonb_build_object('ref', v_ref));
end;
$$;
comment on function public.set_shop_closure(uuid, date, date, text) is 'P1 §8.3: sets the temporary closure (the dashboard Today switch). Replaces any current or scheduled one.';
revoke execute on function public.set_shop_closure(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.set_shop_closure(uuid, date, date, text) to authenticated;

create function public.end_shop_closure(p_partner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_current public.shop_temporary_closures%rowtype;
begin
  perform public.shop_owner_lock(p_partner);
  v_current := public.shop_current_closure(p_partner);
  if v_current.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_owner_write_cap(p_partner);
  update public.shop_temporary_closures set ended_at = now(), ended_by = (select auth.uid()) where id = v_current.id;
  perform public.shop_audit('shop.closure_ended', p_partner, jsonb_build_object('ref', v_current.id));
end;
$$;
comment on function public.end_shop_closure(uuid) is 'P1 §8.3: ends the current or scheduled closure.';
revoke execute on function public.end_shop_closure(uuid) from public, anon, authenticated, service_role;
grant execute on function public.end_shop_closure(uuid) to authenticated;

create function public.save_shop_special_day(p_partner uuid, p_id uuid, p_date date, p_label text, p_closed boolean, p_intervals jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old public.shop_special_days%rowtype;
  v_label text := btrim(coalesce(p_label, ''));
  v_intervals jsonb := case when coalesce(p_closed, false) then '[]'::jsonb else coalesce(p_intervals, '[]'::jsonb) end;
  v_id uuid;
begin
  perform public.shop_owner_lock(p_partner);
  if p_id is not null then
    select * into v_old from public.shop_special_days
      where id = p_id and partner_id = p_partner and removed_at is null for update;
    if v_old.id is null then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
  end if;
  if p_closed is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_date is null or p_date < public.ist_today()
     or p_date > public.ist_today() + public.shop_setting('shop_special_day_horizon_days', 365) then
    raise exception 'invalid_field:on_date' using errcode = '22023';
  end if;
  if char_length(v_label) not between 1 and 60 then
    raise exception 'invalid_field:label' using errcode = '22023';
  end if;
  if p_closed and p_intervals is not null and p_intervals <> '[]'::jsonb then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  if not p_closed and (jsonb_typeof(v_intervals) <> 'array' or jsonb_array_length(v_intervals) < 1
     or not public.shop_intervals_ok(v_intervals, public.shop_setting('shop_max_intervals_per_day', 3))) then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  if v_old.id is not null and (v_old.on_date, v_old.label, v_old.closed, v_old.intervals) = (p_date, v_label, p_closed, v_intervals) then
    return v_old.id;   -- nothing changed
  end if;
  if exists (select 1 from public.shop_special_days s where s.partner_id = p_partner and s.on_date = p_date
             and s.removed_at is null and s.id is distinct from p_id) then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  if v_old.id is null and (select count(*) from public.shop_special_days s where s.partner_id = p_partner
      and s.removed_at is null and s.on_date >= public.ist_today()) >= public.shop_setting('shop_max_special_days', 60) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.shop_owner_write_cap(p_partner);
  if v_old.id is not null then
    update public.shop_special_days set removed_at = now(), removed_by = (select auth.uid()) where id = v_old.id;
  end if;
  insert into public.shop_special_days (partner_id, on_date, label, closed, intervals, created_by)
  values (p_partner, p_date, v_label, p_closed, v_intervals, (select auth.uid()))
  returning id into v_id;
  perform public.shop_audit('shop.special_day_saved', p_partner, jsonb_build_object('ref', v_id));
  return v_id;
end;
$$;
comment on function public.save_shop_special_day(uuid, uuid, date, text, boolean, jsonb) is 'P1 §8.3: adds a special day (p_id null) or replaces a live one (old row marked removed, new row inserted). Date from today to today + shop_special_day_horizon_days; at most shop_max_special_days live days from today.';
revoke execute on function public.save_shop_special_day(uuid, uuid, date, text, boolean, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_shop_special_day(uuid, uuid, date, text, boolean, jsonb) to authenticated;

create function public.remove_shop_special_day(p_partner uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_lock(p_partner);
  if not exists (select 1 from public.shop_special_days where id = p_id and partner_id = p_partner and removed_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_owner_write_cap(p_partner);
  update public.shop_special_days set removed_at = now(), removed_by = (select auth.uid()) where id = p_id;
  perform public.shop_audit('shop.special_day_removed', p_partner, jsonb_build_object('ref', p_id));
end;
$$;
comment on function public.remove_shop_special_day(uuid, uuid) is 'P1 §8.3: marks a live special day removed (never deleted).';
revoke execute on function public.remove_shop_special_day(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_shop_special_day(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Owner writes: files (§8.3)
-- ---------------------------------------------------------------------------------------------
create function public.start_shop_file(p_partner uuid, p_purpose public.shop_file_purpose, p_mime text, p_size integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid := gen_random_uuid();
  v_path text;
  v_expires timestamptz;
begin
  perform public.shop_owner_lock(p_partner);
  if p_purpose is null or p_mime is null
     or not (p_mime = any (case p_purpose when 'logo' then array['image/jpeg', 'image/png']
                                          else array['application/pdf', 'image/jpeg', 'image/png'] end))
     or p_size is null or p_size < 1 or p_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '1 hour')
     >= public.shop_setting('partner_max_uploads_per_hour', 20)
     or (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.shop_setting('partner_max_uploads_per_day', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where partner_id = p_partner and purpose = p_purpose
      and state = 'pending_check' and deleted_at is null and pending_expires_at > now()) >= 3 then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_path := v_uid::text || '/' || v_id::text || '.' ||
    case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' else 'png' end;
  v_expires := now() + make_interval(hours => public.shop_setting('partner_pending_upload_hours', 3));
  insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, p_partner, v_uid, p_purpose, v_path, p_mime, p_size, v_expires);
  perform public.write_audit(v_uid, 'shop_file.upload_started', 'shop_file', v_id, jsonb_build_object('doc_type', p_purpose));
  return jsonb_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$$;
comment on function public.start_shop_file(uuid, public.shop_file_purpose, text, integer) is 'P1 §8.3: starts a shop file upload (path <owner>/<uuid>.<ext>). Caps partner_max_uploads_per_hour/_per_day over the caller''s shop files (rate_limited); 3 live pending files per purpose (too_many_files).';
revoke execute on function public.start_shop_file(uuid, public.shop_file_purpose, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.start_shop_file(uuid, public.shop_file_purpose, text, integer) to authenticated;

create function public.shop_file_partner(p_file uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select f.partner_id from public.shop_files f where f.id = p_file and f.owner_user_id = (select auth.uid());
$$;
revoke execute on function public.shop_file_partner(uuid) from public, anon, authenticated, service_role;

create function public.finalize_shop_file(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid := public.shop_file_partner(p_id);
  v_file public.shop_files%rowtype;
  v_mime text;
  v_size bigint;
  v_version text;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_partner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_owner_lock(v_partner);
  select * into v_file from public.shop_files where id = p_id for update;
  if v_file.state = 'uploaded' and v_file.deleted_at is null then
    return;   -- idempotent retry
  end if;
  if v_file.deleted_at is not null or v_file.state <> 'pending_check' or v_file.pending_expires_at <= now() then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint, o.version into v_mime, v_size, v_version
  from storage.objects o where o.bucket_id = 'partner-documents' and o.name = v_file.storage_path;
  if not found then
    raise exception 'upload_missing' using errcode = 'P0001';
  end if;
  if v_mime is distinct from v_file.declared_mime or v_size is null or v_size < 1 or v_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  update public.shop_files
    set state = 'uploaded', size_bytes = v_size, object_version = v_version, uploaded_at = now()
    where id = p_id;
  perform public.write_audit((select auth.uid()), 'shop_file.uploaded', 'shop_file', p_id, jsonb_build_object('doc_type', v_file.purpose));
end;
$$;
comment on function public.finalize_shop_file(uuid) is 'P1 §8.3: the stored object must exist with the declared MIME and 1 byte to 5 MB (from storage.objects metadata). Stores size and object version (re-checked before use, §6.6). Idempotent once uploaded.';
revoke execute on function public.finalize_shop_file(uuid) from public, anon, authenticated, service_role;
grant execute on function public.finalize_shop_file(uuid) to authenticated;

create function public.discard_shop_file(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid := public.shop_file_partner(p_id);
  v_file public.shop_files%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_partner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_owner_lock(v_partner);
  select * into v_file from public.shop_files where id = p_id for update;
  if v_file.deleted_at is not null then
    return;
  end if;
  if exists (select 1 from public.shop_profiles where logo_file_id = p_id)
     or exists (select 1 from public.shop_licences where current_file_id = p_id)
     or exists (select 1 from public.shop_change_requests where file_id = p_id and status in ('pending', 'approved')) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.shop_files set deleted_at = now() where id = p_id;
  perform public.write_audit((select auth.uid()), 'shop_file.discarded', 'shop_file', p_id, jsonb_build_object('doc_type', v_file.purpose));
end;
$$;
comment on function public.discard_shop_file(uuid) is 'P1 §8.3: soft-deletes a shop file that nothing uses (after a failed type check, or an abandoned upload).';
revoke execute on function public.discard_shop_file(uuid) from public, anon, authenticated, service_role;
grant execute on function public.discard_shop_file(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Change requests (§8.3, §8.5)
-- ---------------------------------------------------------------------------------------------
create function public.shop_change_normalise(p_partner uuid, p_kind public.shop_change_kind, p_proposed jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_keys text[];
  v_expected text[];
  v_p public.shop_profiles%rowtype;
  v_out jsonb;
  v_col text;
  v_num text;
  v_auth text;
  v_issued date;
  v_expires date;
  v_key text;
begin
  if p_kind is null or p_proposed is null or jsonb_typeof(p_proposed) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_expected := case p_kind
    when 'display_name' then array['display_name']
    when 'primary_phone' then array['primary_phone']
    when 'logo' then array[]::text[]
    when 'address' then array['address_line1', 'address_line2', 'city', 'landmark', 'pincode', 'state_code']
    else array['expires_on', 'issued_on', 'issuing_authority', 'number'] end;
  select coalesce(array_agg(k order by k), '{}') into v_keys from jsonb_object_keys(p_proposed) k;
  if v_keys <> v_expected then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  foreach v_key in array v_keys loop
    if jsonb_typeof(p_proposed -> v_key) not in ('string', 'null') then
      raise exception 'invalid_field:%', v_key using errcode = '22023';
    end if;
  end loop;
  select * into v_p from public.shop_profiles where partner_id = p_partner;

  if p_kind = 'display_name' then
    v_out := jsonb_build_object('display_name', regexp_replace(btrim(coalesce(p_proposed ->> 'display_name', '')), '\s+', ' ', 'g'));
    if char_length(v_out ->> 'display_name') not between 2 and 120 then
      raise exception 'invalid_field:display_name' using errcode = '22023';
    end if;
  elsif p_kind = 'primary_phone' then
    v_out := jsonb_build_object('primary_phone', btrim(coalesce(p_proposed ->> 'primary_phone', '')));
    if (v_out ->> 'primary_phone') !~ '^\+91[6-9][0-9]{9}$' then
      raise exception 'invalid_field:primary_phone' using errcode = '22023';
    end if;
  elsif p_kind = 'logo' then
    v_out := '{}'::jsonb;
  elsif p_kind = 'address' then
    v_out := jsonb_build_object(
      'address_line1', regexp_replace(btrim(coalesce(p_proposed ->> 'address_line1', '')), '\s+', ' ', 'g'),
      'address_line2', nullif(regexp_replace(btrim(coalesce(p_proposed ->> 'address_line2', '')), '\s+', ' ', 'g'), ''),
      'landmark', nullif(regexp_replace(btrim(coalesce(p_proposed ->> 'landmark', '')), '\s+', ' ', 'g'), ''),
      'city', regexp_replace(btrim(coalesce(p_proposed ->> 'city', '')), '\s+', ' ', 'g'),
      'state_code', btrim(coalesce(p_proposed ->> 'state_code', '')),
      'pincode', btrim(coalesce(p_proposed ->> 'pincode', '')));
    v_col := public.shop_profile_value_error(v_p.display_name, null, v_p.primary_phone, null, null,
      v_out ->> 'address_line1', v_out ->> 'address_line2', v_out ->> 'landmark', v_out ->> 'city',
      v_out ->> 'state_code', v_out ->> 'pincode');
    if v_col is not null and v_col not in ('display_name', 'primary_phone') then
      raise exception 'invalid_field:%', v_col using errcode = '22023';
    end if;
  else
    v_num := nullif(btrim(coalesce(p_proposed ->> 'number', '')), '');
    v_auth := nullif(regexp_replace(btrim(coalesce(p_proposed ->> 'issuing_authority', '')), '\s+', ' ', 'g'), '');
    v_issued := public.shop_parse_date(p_proposed -> 'issued_on', 'issued_on');
    v_expires := public.shop_parse_date(p_proposed -> 'expires_on', 'expires_on');
    if p_kind = 'drug_licence' then
      if v_num is null then raise exception 'invalid_field:number' using errcode = '22023'; end if;
      if v_auth is null then raise exception 'invalid_field:issuing_authority' using errcode = '22023'; end if;
      if v_expires is null then raise exception 'invalid_field:expires_on' using errcode = '22023'; end if;
    end if;
    if v_expires is not null and v_expires <= public.ist_today() then
      raise exception 'invalid_field:expires_on' using errcode = '22023';
    end if;
    v_col := public.shop_licence_value_error(p_kind::text::public.shop_licence_kind, v_num, v_auth, v_issued, v_expires);
    if v_col is not null then
      raise exception 'invalid_field:%', v_col using errcode = '22023';
    end if;
    v_out := jsonb_build_object('number', v_num, 'issuing_authority', v_auth, 'issued_on', v_issued, 'expires_on', v_expires);
  end if;
  return v_out;
end;
$$;
comment on function public.shop_change_normalise(uuid, public.shop_change_kind, jsonb) is 'P1 §6.5: validates a proposed value set for its kind (exact keys; per-kind rules) and returns it normalised. Raises invalid_input or invalid_field:<key>.';
revoke execute on function public.shop_change_normalise(uuid, public.shop_change_kind, jsonb) from public, anon, authenticated, service_role;

create function public.shop_file_intact(p_file uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_files f
    join storage.objects o on o.bucket_id = 'partner-documents' and o.name = f.storage_path
    where f.id = p_file and f.deleted_at is null and f.state = 'uploaded'
      and o.version is not distinct from f.object_version
      and (o.metadata ->> 'size')::bigint is not distinct from f.size_bytes::bigint
  );
$$;
comment on function public.shop_file_intact(uuid) is 'P1 §6.6: the file is live, uploaded, and its stored object still has the version and size recorded at finalise.';
revoke execute on function public.shop_file_intact(uuid) from public, anon, authenticated, service_role;

create function public.request_shop_change(p_partner uuid, p_kind public.shop_change_kind, p_proposed jsonb, p_reason text, p_file uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_proposed jsonb;
  v_file public.shop_files%rowtype;
  v_purpose public.shop_file_purpose;
  v_id uuid;
begin
  perform public.shop_owner_lock(p_partner);
  if not public.session_is_recent() then
    raise exception 'reauth_required' using errcode = 'P0001';
  end if;
  v_proposed := public.shop_change_normalise(p_partner, p_kind, p_proposed);
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  v_purpose := case p_kind when 'logo' then 'logo'::public.shop_file_purpose
                           when 'address' then 'address_proof'::public.shop_file_purpose
                           when 'drug_licence' then 'licence'::public.shop_file_purpose
                           when 'shop_registration' then 'licence'::public.shop_file_purpose end;
  if v_purpose is null and p_file is not null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_file is null and p_kind in ('logo', 'drug_licence', 'shop_registration') then
    raise exception 'file_required' using errcode = 'P0001';
  end if;
  if p_file is not null then
    select * into v_file from public.shop_files where id = p_file and partner_id = p_partner and owner_user_id = v_uid and deleted_at is null;
    if v_file.id is null then
      raise exception 'file_required' using errcode = 'P0001';
    end if;
    if v_file.purpose <> v_purpose or v_file.state <> 'uploaded' then
      raise exception 'invalid_file' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.shop_change_requests where file_id = p_file and status = 'pending') then
      raise exception 'invalid_file' using errcode = 'P0001';
    end if;
  end if;

  if (p_kind = 'logo' and p_file = (select logo_file_id from public.shop_profiles where partner_id = p_partner))
     or (p_kind in ('display_name', 'primary_phone', 'address') and v_proposed = public.shop_change_current(p_partner, p_kind)) then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.shop_change_requests where partner_id = p_partner and kind = p_kind and status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_change_requests where partner_id = p_partner and status = 'pending')
     >= public.shop_setting('shop_max_pending_changes', 5) then
    raise exception 'too_many_pending' using errcode = 'P0001';
  end if;
  perform public.shop_owner_write_cap(p_partner);

  insert into public.shop_change_requests (partner_id, kind, proposed, file_id, owner_reason, created_by)
  values (p_partner, p_kind, v_proposed, p_file, v_reason, v_uid)
  returning id into v_id;
  perform public.shop_audit('shop_change.requested', p_partner,
    jsonb_build_object('fields', jsonb_build_array(p_kind), 'ref', v_id));
  return v_id;
end;
$$;
comment on function public.request_shop_change(uuid, public.shop_change_kind, jsonb, text, uuid) is 'P1 §8.3 (P-6, P-7, P-9): a change request for a reviewed field. Needs a recent sign-in. Errors: reauth_required, invalid_input, invalid_field:<key>, reason_required, file_required, invalid_file, no_change, already_pending, too_many_pending, rate_limited.';
revoke execute on function public.request_shop_change(uuid, public.shop_change_kind, jsonb, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_shop_change(uuid, public.shop_change_kind, jsonb, text, uuid) to authenticated;

create function public.withdraw_shop_change(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_req public.shop_change_requests%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select r.partner_id into v_partner from public.shop_change_requests r
    join public.partners p on p.id = r.partner_id
    where r.id = p_id and p.owner_user_id = (select auth.uid());
  if v_partner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.shop_owner_lock(v_partner);
  select * into v_req from public.shop_change_requests where id = p_id for update;
  if v_req.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  perform public.shop_owner_write_cap(v_partner);
  update public.shop_change_requests set status = 'withdrawn', withdrawn_at = now() where id = p_id;
  perform public.shop_audit('shop_change.withdrawn', v_partner,
    jsonb_build_object('fields', jsonb_build_array(v_req.kind), 'ref', p_id));
end;
$$;
comment on function public.withdraw_shop_change(uuid) is 'P1 §8.3: the shop owner withdraws a pending request (already_decided otherwise).';
revoke execute on function public.withdraw_shop_change(uuid) from public, anon, authenticated, service_role;
grant execute on function public.withdraw_shop_change(uuid) to authenticated;

create function public.submit_shop_profile(p_partner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype;
  v_missing text[];
  v_event uuid;
begin
  v_row := public.shop_owner_lock(p_partner);
  if v_row.profile_state = 'in_review' then
    return;   -- double submit: no-op
  end if;
  if v_row.profile_state not in ('draft', 'changes_requested') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_missing := public.shop_checklist_missing(p_partner);
  if cardinality(v_missing) > 0 then
    raise exception 'checklist_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
  end if;
  update public.partners
    set profile_state = 'in_review', state_changed_at = now(), submitted_at = now(), state_reason = null
    where id = p_partner;
  insert into public.partner_record_events (partner_id, kind, from_state, to_state, actor_id)
  values (p_partner, 'state_changed', v_row.profile_state, 'in_review', (select auth.uid()))
  returning id into v_event;
  perform public.shop_audit('shop.profile_state_changed', p_partner,
    jsonb_build_object('from', v_row.profile_state, 'to', 'in_review', 'ref', v_event));
end;
$$;
comment on function public.submit_shop_profile(uuid) is 'P1 §8.3 (P-10): draft or changes_requested -> in_review when every required checklist step is done (checklist_incomplete with DETAIL = step keys). in_review is a no-op.';
revoke execute on function public.submit_shop_profile(uuid) from public, anon, authenticated, service_role;
grant execute on function public.submit_shop_profile(uuid) to authenticated;

create function public.shop_apply_change(p_request uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.shop_change_requests%rowtype;
  v_new jsonb;
  v_prev jsonb;
  v_profile_state public.partner_profile_state;
begin
  select * into v_req from public.shop_change_requests where id = p_request;
  if v_req.file_id is not null and not public.shop_file_intact(v_req.file_id) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  begin
    v_new := public.shop_change_normalise(v_req.partner_id, v_req.kind, v_req.proposed);
  exception when sqlstate '22023' or sqlstate 'P0001' then
    raise exception 'stale_request' using errcode = 'P0001';
  end;
  v_prev := public.shop_change_current(v_req.partner_id, v_req.kind);
  begin
    if v_req.kind = 'display_name' then
      update public.shop_profiles set display_name = v_new ->> 'display_name' where partner_id = v_req.partner_id;
    elsif v_req.kind = 'primary_phone' then
      update public.shop_profiles set primary_phone = v_new ->> 'primary_phone' where partner_id = v_req.partner_id;
    elsif v_req.kind = 'logo' then
      update public.shop_profiles set logo_file_id = v_req.file_id where partner_id = v_req.partner_id;
    elsif v_req.kind = 'address' then
      update public.shop_profiles
        set address_line1 = v_new ->> 'address_line1', address_line2 = v_new ->> 'address_line2',
            landmark = v_new ->> 'landmark', city = v_new ->> 'city', state_code = v_new ->> 'state_code',
            pincode = v_new ->> 'pincode'
        where partner_id = v_req.partner_id;
    else
      update public.shop_licences
        set number = v_new ->> 'number', issuing_authority = v_new ->> 'issuing_authority',
            issued_on = (v_new ->> 'issued_on')::date, expires_on = (v_new ->> 'expires_on')::date,
            current_file_id = v_req.file_id, last_verified_at = now()
        where partner_id = v_req.partner_id and kind::text = v_req.kind::text;
      select profile_state into v_profile_state from public.partners where id = v_req.partner_id;
      if v_profile_state = 'approved' then
        update public.partners set last_verified_at = now() where id = v_req.partner_id;
      end if;
    end if;
  exception when sqlstate '22023' then
    raise exception 'stale_request' using errcode = 'P0001';
  end;
  update public.shop_change_requests set previous = v_prev where id = p_request;
end;
$$;
comment on function public.shop_apply_change(uuid) is 'P1 §8.5: applies an approved request under the partner lock: re-validates values and the file (version and size), writes previous, updates the profile or licence (licence kinds also set last_verified_at; the record''s only while the profile is approved). stale_request when anything no longer holds.';
revoke execute on function public.shop_apply_change(uuid) from public, anon, authenticated, service_role;
