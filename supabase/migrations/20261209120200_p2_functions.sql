-- P2 M3: staff alerts, escalation and send-back functions (docs/specs/shop-partner-p2-staff-alerts-escalation.md
-- §4.3-§4.6). New functions: security definer, empty search_path, revoke from every role, then the stated
-- grant. Replaced P1 functions keep their signatures and return types; each is the P1 body with only the
-- P2 edits marked "-- P2". Rollback: a new migration restoring the P1 bodies (20261207120400/120500).

-- ---------------------------------------------------------------------------------------------
-- Who may decide (internal, §4.3)
-- ---------------------------------------------------------------------------------------------
create function public.shop_is_senior()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.has_permission('partner.escalations.decide') $$;
comment on function public.shop_is_senior() is 'P2 §4.3: the caller (with their staff session) is a senior reviewer.';
revoke execute on function public.shop_is_senior() from public, anon, authenticated, service_role;

create function public.shop_senior_available(p_partner uuid, p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_role_assignments a
    join public.staff_role_permissions sp on sp.role_key = a.role_key and sp.permission_key = 'partner.escalations.decide'
    join public.staff_role_permissions dp on dp.role_key = a.role_key and dp.permission_key = 'partner.shop.decide'
    where a.revoked_at is null
      and a.user_id <> p_except
      and a.user_id <> (select p.owner_user_id from public.partners p where p.id = p_partner)
      and public.staff_record_usable(a.user_id)
  );
$$;
comment on function public.shop_senior_available(uuid, uuid) is 'P2 §4.3 (E7): a usable staff member other than p_except and the shop owner holds an active role granting both partner.shop.decide and partner.escalations.decide.';
revoke execute on function public.shop_senior_available(uuid, uuid) from public, anon, authenticated, service_role;

create function public.shop_escalation_reason(p_reason text)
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
revoke execute on function public.shop_escalation_reason(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Replaced P1 functions
-- ---------------------------------------------------------------------------------------------
create or replace function public.shop_staff_decisions_cap()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.staff_action_cap(
    array['shop.profile_state_changed', 'shop_change.approved', 'shop_change.rejected', 'shop.reverified',
          -- P2 (E9): escalations and send-backs count too
          'shop_change.escalated', 'shop_change.sent_back', 'shop.profile_escalated', 'shop.profile_sent_back'],
    'staff_shop_decisions_per_hour', 120);
$$;

create or replace function public.admin_decide_shop_profile(p_partner uuid, p_decision text, p_reason text)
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
  -- P2 (E2): while escalated only a senior reviewer approves or requests changes (pause is exempt).
  if v_row.escalated_at is not null and p_decision in ('approve', 'request_changes') and not public.shop_is_senior() then
    raise exception 'escalated_senior_only' using errcode = 'P0001';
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

create or replace function public.admin_decide_shop_change(p_id uuid, p_decision text, p_reason text)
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
  -- P2 (E2): an escalated request is decided by a senior reviewer only.
  if v_req.escalated_at is not null and not public.shop_is_senior() then
    raise exception 'escalated_senior_only' using errcode = 'P0001';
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

create or replace function public.admin_shop_get(p_partner uuid)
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
            'decided_by', case when r.decided_by is not null then public.shop_staff_name(r.decided_by, v_row.owner_user_id) end,
            -- P2: escalation (staff only)
            'escalated_at', r.escalated_at,
            'escalated_by', case when r.escalated_by is not null then public.shop_staff_name(r.escalated_by, v_row.owner_user_id) end,
            'escalation_reason', r.escalation_reason) as x
          from public.shop_change_requests r where r.partner_id = p_partner
          order by r.created_at desc limit 50) z), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
          select jsonb_build_object('kind', e.kind, 'from_state', e.from_state, 'to_state', e.to_state, 'reason', e.reason,
            'created_at', e.created_at, 'actor', public.shop_staff_name(e.actor_id, v_row.owner_user_id)) as x
          from public.partner_record_events e where e.partner_id = p_partner
          order by e.created_at desc limit 20) z), '[]'::jsonb),
      'owner_deletion_requested', exists (select 1 from public.account_deletion_requests d
          where d.account_id = v_row.owner_user_id and d.status = 'requested' and d.cancelled_at is null),
      -- P2: profile escalation (the reason is the latest 'escalated' event while escalated)
      'escalated_at', v_row.escalated_at,
      'escalated_by', case when v_row.escalated_by is not null then public.shop_staff_name(v_row.escalated_by, v_row.owner_user_id) end,
      'escalation_reason', case when v_row.escalated_at is not null then (select e.reason from public.partner_record_events e
          where e.partner_id = p_partner and e.kind = 'escalated' order by e.created_at desc, e.id desc limit 1) end,
      'can_decide_escalated', public.shop_is_senior(),
      'can_decide', public.has_permission(public.partner_permission_key(v_row.partner_type, 'decide'))
                    and v_row.owner_user_id <> v_uid,
      'is_self', v_row.owner_user_id = v_uid);
end;
$$;

create or replace function public.admin_shop_list(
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
  v_asc boolean := v_view in ('in_review', 'changes_requested', 'escalated');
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
                    'licence_expired', 'licence_due_soon', 'all', 'escalated') then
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
    select p.id, p.reference, s.display_name, s.city, s.state_code, p.state_changed_at, p.last_verified_at, p.escalated_at,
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
      when 'escalated' then b.eff = 'in_review' and b.escalated_at is not null  -- P2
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
           'escalated', n.escalated_at is not null,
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

create or replace function public.admin_shop_counts()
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
      where x.expires_on > v_today and x.expires_on <= v_due_by
    -- P2: escalated work
    union all
    select 'changes_escalated', count(*)::bigint, min(r.escalated_at)
      from public.shop_change_requests r join live l on l.id = r.partner_id
      where r.status = 'pending' and r.escalated_at is not null
    union all
    select 'profiles_escalated', count(*)::bigint, min(l.escalated_at)
      from live l where l.profile_state = 'in_review' and l.escalated_at is not null;
end;
$$;

create or replace function public.admin_change_requests(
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
  if coalesce(p_status, '') not in ('pending', 'decided', 'escalated') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_pending := p_status in ('pending', 'escalated');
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
        'escalated', r.escalated_at is not null,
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
      and (p_status <> 'escalated' or r.escalated_at is not null)  -- P2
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

create or replace function public.shop_changes_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
      'kind', k.kind,
      'open', (select jsonb_build_object('id', r.id, 'proposed', r.proposed, 'created_at', r.created_at,
                 'escalated', r.escalated_at is not null,  -- P2: a flag only, never the reason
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

create or replace function public.shop_profile_json(p_partner uuid)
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
    'escalated', p.escalated_at is not null,  -- P2
    'limits', jsonb_build_object('max_pending_changes', public.shop_setting('shop_max_pending_changes', 5))
  )
  from public.partners p
  join public.shop_profiles s on s.partner_id = p.id
  join public.partner_applications a on a.id = p.application_id
  where p.id = p_partner;
$$;

create or replace function public.my_shop_dashboard(p_partner uuid)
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
    'escalated', v_row.escalated_at is not null,  -- P2
    'can_submit', v_state in ('draft', 'changes_requested') and cardinality(public.shop_checklist_missing(p_partner)) = 0,
    'today', v_today,
    'licences', public.shop_licences_json(p_partner),
    'notifications', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(v_notes) e limit 3) z));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Escalate and send back (§4.4). Check order: not_authenticated, not_found (record or permission),
-- own_record, reason, cap, partner lock then row lock, suspended (not_editable), state rules.
-- ---------------------------------------------------------------------------------------------
create function public.admin_escalate_shop_change(p_id uuid, p_reason text)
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
  v_reason := public.shop_escalation_reason(p_reason);
  perform public.shop_staff_decisions_cap();
  perform public.partner_lock(v_partner);
  if public.partner_effective_state(v_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select * into v_req from public.shop_change_requests where id = p_id for update;
  if v_req.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v_req.escalated_at is not null then
    raise exception 'already_escalated' using errcode = 'P0001';
  end if;
  if public.shop_is_senior() then
    raise exception 'invalid_transition' using errcode = 'P0001';   -- seniors decide or send back
  end if;
  if not public.shop_senior_available(v_partner, v_uid) then
    raise exception 'no_senior_available' using errcode = 'P0001';
  end if;
  update public.shop_change_requests
    set escalated_at = now(), escalated_by = v_uid, escalation_reason = v_reason
    where id = p_id;
  perform public.write_audit(v_uid, 'shop_change.escalated', 'shop', v_partner,
    jsonb_build_object('fields', jsonb_build_array(v_req.kind), 'ref', p_id));
  perform public.partner_notify(v_partner, 'change_escalated', jsonb_build_object('change_kind', v_req.kind));
end;
$$;
comment on function public.admin_escalate_shop_change(uuid, text) is 'P2 §3.1, §4.4: a reviewer (not a senior) passes a pending change request to the senior reviewers, with a staff-only reason. no_senior_available when no other usable senior (not the shop owner) exists. The partner gets change_escalated (no reason).';
revoke execute on function public.admin_escalate_shop_change(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_escalate_shop_change(uuid, text) to authenticated;

create function public.admin_send_back_shop_change(p_id uuid, p_reason text)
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
  v_event uuid;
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
  v_reason := public.shop_escalation_reason(p_reason);
  perform public.shop_staff_decisions_cap();
  perform public.partner_lock(v_partner);
  if public.partner_effective_state(v_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select * into v_req from public.shop_change_requests where id = p_id for update;
  if not public.shop_is_senior() then
    raise exception 'escalated_senior_only' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' or v_req.escalated_at is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.shop_change_requests
    set escalated_at = null, escalated_by = null, escalation_reason = null
    where id = p_id;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (v_partner, 'sent_back', v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop_change.sent_back', 'shop', v_partner,
    jsonb_build_object('fields', jsonb_build_array(v_req.kind), 'ref', v_event));
end;
$$;
comment on function public.admin_send_back_shop_change(uuid, text) is 'P2 §3.1.5, E7: a senior reviewer returns an escalated change request to all reviewers, with a reason (kept in a sent_back record event). The partner is not notified.';
revoke execute on function public.admin_send_back_shop_change(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_send_back_shop_change(uuid, text) to authenticated;

create function public.admin_escalate_shop_profile(p_partner uuid, p_reason text)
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
  v_reason := public.shop_escalation_reason(p_reason);
  perform public.shop_staff_decisions_cap();
  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if v_row.profile_state <> 'in_review' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if v_row.escalated_at is not null then
    raise exception 'already_escalated' using errcode = 'P0001';
  end if;
  if public.shop_is_senior() then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if not public.shop_senior_available(p_partner, v_uid) then
    raise exception 'no_senior_available' using errcode = 'P0001';
  end if;
  update public.partners set escalated_at = now(), escalated_by = v_uid where id = p_partner;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (p_partner, 'escalated', v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop.profile_escalated', 'shop', p_partner, jsonb_build_object('ref', v_event));
  perform public.partner_notify(p_partner, 'profile_escalated');
end;
$$;
comment on function public.admin_escalate_shop_profile(uuid, text) is 'P2 §3.2, §4.4: a reviewer (not a senior) passes a profile in review to the senior reviewers; the reason is kept in an escalated record event. The partner gets profile_escalated (no reason).';
revoke execute on function public.admin_escalate_shop_profile(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_escalate_shop_profile(uuid, text) to authenticated;

create function public.admin_send_back_shop_profile(p_partner uuid, p_reason text)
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
  v_reason := public.shop_escalation_reason(p_reason);
  perform public.shop_staff_decisions_cap();
  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if not public.shop_is_senior() then
    raise exception 'escalated_senior_only' using errcode = 'P0001';
  end if;
  if v_row.escalated_at is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partners set escalated_at = null, escalated_by = null where id = p_partner;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (p_partner, 'sent_back', v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop.profile_sent_back', 'shop', p_partner, jsonb_build_object('ref', v_event));
end;
$$;
comment on function public.admin_send_back_shop_profile(uuid, text) is 'P2 §3.2.5, E7: a senior reviewer returns an escalated profile review to all reviewers, with a reason (sent_back record event).';
revoke execute on function public.admin_send_back_shop_profile(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_send_back_shop_profile(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Alerts (§4.5, E6): derived from open items, never copied; "new" since the caller last looked.
-- ---------------------------------------------------------------------------------------------
create function public.my_staff_alerts(p_limit integer default 50)
returns table (kind text, partner_id uuid, ref_id uuid, shop_name text, reference text,
               change_kind public.shop_change_kind, since timestamptz, is_new boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_senior boolean;
  v_seen timestamptz;
begin
  if v_uid is null or not public.has_permission('partner.shop.decide') then
    return;
  end if;
  v_senior := public.shop_is_senior();
  select m.seen_at into v_seen from public.staff_alert_marks m where m.staff_user_id = v_uid;
  return query
    with live as (
      select p.id, p.reference, p.profile_state, p.submitted_at, p.escalated_at, s.display_name
      from public.partners p
      join public.partner_applications a on a.id = p.application_id and a.status = 'approved'
      join public.shop_profiles s on s.partner_id = p.id
      where p.partner_type = 'shop' and p.owner_user_id <> v_uid
    ), items as (
      select case when r.escalated_at is null then 'change_requested' else 'change_escalated' end as k,
             l.id as pid, r.id as rid, l.display_name, l.reference, r.kind as ck,
             coalesce(r.escalated_at, r.created_at) as at
      from public.shop_change_requests r join live l on l.id = r.partner_id
      where r.status = 'pending' and (r.escalated_at is null or v_senior)
      union all
      select case when l.escalated_at is null then 'profile_submitted' else 'profile_escalated' end,
             l.id, null::uuid, l.display_name, l.reference, null::public.shop_change_kind,
             coalesce(l.escalated_at, l.submitted_at)
      from live l
      where l.profile_state = 'in_review' and (l.escalated_at is null or v_senior)
    )
    select i.k, i.pid, i.rid, i.display_name, i.reference, i.ck, i.at,
           i.at > coalesce(v_seen, '-infinity'::timestamptz)
    from items i
    order by i.at desc, i.pid, i.rid nulls first
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
comment on function public.my_staff_alerts(integer) is 'P2 §4.5 (E6): open shop work the caller can act on: pending change requests and profiles in review (ordinary), plus escalated ones for senior reviewers only. Excludes the caller''s own shops and suspended shops. Empty without partner.shop.decide. Never returns reasons or values.';
revoke execute on function public.my_staff_alerts(integer) from public, anon, authenticated, service_role;
grant execute on function public.my_staff_alerts(integer) to authenticated;

create function public.my_staff_alert_counts()
returns table (open_count integer, new_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer, count(*) filter (where a.is_new)::integer
  from public.my_staff_alerts(200) a;
$$;
comment on function public.my_staff_alert_counts() is 'P2 §4.5: the bell numbers (open items, and items new since the caller last opened the list).';
revoke execute on function public.my_staff_alert_counts() from public, anon, authenticated, service_role;
grant execute on function public.my_staff_alert_counts() to authenticated;

create function public.mark_staff_alerts_seen()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.has_permission('partner.shop.decide') then
    return;
  end if;
  insert into public.staff_alert_marks (staff_user_id, seen_at) values (v_uid, clock_timestamp())
  on conflict (staff_user_id) do update set seen_at = excluded.seen_at;
end;
$$;
comment on function public.mark_staff_alerts_seen() is 'P2 §4.5: the caller opened the alert list now (items older than this are no longer "new").';
revoke execute on function public.mark_staff_alerts_seen() from public, anon, authenticated, service_role;
grant execute on function public.mark_staff_alerts_seen() to authenticated;
