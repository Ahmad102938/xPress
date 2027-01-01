-- VID1c (docs/specs/consult-video-livekit.md §5, §6): who may join and when, the waiting room, check-ins, provider events, and
-- the connected-time arithmetic. Every rule is here; the apps only ask and show. Lock order: the consultation row only.
insert into public.app_settings (key, int_value) values
  ('online_join_before_minutes', 10), ('online_after_minutes', 15), ('online_min_connected_minutes', 3), ('online_doctor_grace_minutes', 10)
on conflict (key) do nothing;

create function public.consultation_opens_at(p_starts_at timestamptz) returns timestamptz language sql stable security definer set search_path to '' as $$
  select p_starts_at - make_interval(mins => least(greatest(public.shop_setting('online_join_before_minutes', 10), 0), 120)) $$;
create function public.consultation_closes_at(p_ends_at timestamptz) returns timestamptz language sql stable security definer set search_path to '' as $$
  select p_ends_at + make_interval(mins => least(greatest(public.shop_setting('online_after_minutes', 15), 0), 240)) $$;

create function public.consultation_doctor_ok(p_doctor uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                 where p.id = p_doctor and p.partner_type = 'independent_doctor' and a.status = 'approved') $$;

-- The caller's side of a consultation. A missing one and someone else's give the same answer.
create function public.consultation_party(p_id uuid, p_side text) returns public.appointments language plpgsql stable security definer set search_path to '' as $$
declare
  v_uid uuid := (select auth.uid());
  a public.appointments;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select x.* into a from public.consultations c join public.appointments x on x.id = c.appointment_id
  where c.id = p_id and case p_side
    when 'patient' then x.booked_by = v_uid and x.patient_profile_id in (select public.actable_profile_ids('read'))
    when 'doctor' then exists (select 1 from public.partners p where p.id = x.doctor_id and p.owner_user_id = v_uid and p.partner_type = 'independent_doctor')
    else false end;
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return a;
end;
$$;

-- Why this consultation cannot be joined now; null when it can.
create function public.consultation_blocked(a public.appointments, p_status text) returns text language sql stable security definer set search_path to '' as $$
  select case
    when p_status in ('ended', 'cancelled') then 'ended'
    when a.status <> 'confirmed' then 'not_confirmed'
    when not public.consultation_doctor_ok(a.doctor_id) then 'doctor_unavailable'
    when clock_timestamp() < public.consultation_opens_at(a.starts_at) then 'too_early'
    when clock_timestamp() >= public.consultation_closes_at(a.ends_at) then 'too_late' end $$;

-- The one access rule (§5.1). Returns the locked consultation.
create function public.consultation_access(p_id uuid, p_side text) returns public.consultations language plpgsql security definer set search_path to '' as $$
declare
  a public.appointments;
  c public.consultations;
  v_why text;
begin
  a := public.consultation_party(p_id, p_side);
  select * into c from public.consultations where id = p_id for update;
  v_why := public.consultation_blocked(a, c.status);
  if v_why is not null then
    raise exception '%', v_why using errcode = 'P0001';
  end if;
  return c;
end;
$$;

-- One event, unless the same side wrote the same type within p_gap seconds (the table can never be cleaned, so it must not flood).
create function public.consultation_log(p_id uuid, p_type text, p_role text, p_source text, p_gap integer, p_connection text default null,
  p_camera boolean default null, p_mic boolean default null) returns void language sql security definer set search_path to '' as $$
  insert into public.consultation_events (consultation_id, type, actor_role, source, occurred_at, connection_ref, camera_on, mic_on)
  select p_id, p_type, p_role, p_source, clock_timestamp(), p_connection, p_camera, p_mic
  where not exists (select 1 from public.consultation_events e where e.consultation_id = p_id and e.type = p_type and e.actor_role = p_role
                    and e.occurred_at > clock_timestamp() - make_interval(secs => p_gap)) $$;

create function public.consultation_state(p_id uuid, p_side text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  a public.appointments;
begin
  a := public.consultation_party(p_id, p_side);
  return (select jsonb_build_object('id', c.id, 'reference', a.reference, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
      'opens_at', public.consultation_opens_at(a.starts_at), 'closes_at', public.consultation_closes_at(a.ends_at), 'server_now', clock_timestamp(),
      'status', c.status, 'result', c.result, 'blocked', public.consultation_blocked(a, c.status),
      'patient_waiting', c.status = 'waiting' and coalesce(c.patient_seen_at > clock_timestamp() - interval '30 seconds', false),
      'admitted', c.admitted_at is not null,
      'can_end', c.status not in ('ended', 'cancelled') and (c.admitted_at is not null or clock_timestamp() >= a.starts_at
        + make_interval(mins => greatest(public.shop_setting('online_doctor_grace_minutes', 10), 0))),
      'doctor', jsonb_build_object('reference', p.reference, 'name', public.partner_listing_name(p.application_id), 'speciality', pa.type_details ->> 'speciality'),
      'patient_name', a.patient_name)
    from public.consultations c, public.partners p join public.partner_applications pa on pa.id = p.application_id
    where c.id = p_id and p.id = a.doctor_id);
end;
$$;

create function public.consultation_join(p_id uuid, p_side text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  c public.consultations;
begin
  c := public.consultation_access(p_id, p_side);
  if p_side = 'patient' and c.admitted_at is null then
    update public.consultations set patient_waiting_at = coalesce(patient_waiting_at, clock_timestamp()), patient_seen_at = clock_timestamp(),
      status = 'waiting' where id = p_id;
    perform public.consultation_log(p_id, 'waiting', 'patient', 'server', 20);
    return jsonb_build_object('state', 'waiting');
  end if;
  perform public.consultation_log(p_id, 'token_issued', p_side, 'server', 20);
  return jsonb_build_object('state', 'ready', 'room', c.room_name,
    'identity', case p_side when 'doctor' then c.doctor_identity else c.patient_identity end);
end;
$$;

create function public.consultation_admit(p_id uuid) returns void language plpgsql security definer set search_path to '' as $$
declare
  c public.consultations;
begin
  c := public.consultation_access(p_id, 'doctor');
  if c.admitted_at is not null then
    return;
  end if;
  if c.patient_seen_at is null or c.patient_seen_at < clock_timestamp() - interval '60 seconds' then
    raise exception 'patient_not_waiting' using errcode = 'P0001';
  end if;
  update public.consultations set admitted_at = clock_timestamp(), status = 'live' where id = p_id;
  perform public.consultation_log(p_id, 'admitted', 'doctor', 'server', 0);
end;
$$;

-- "Still connected", every 30 seconds. The time is ours, never the browser's. {ended: true, room} tells the server to end the room.
create function public.consultation_check_in(p_id uuid, p_side text, p_connection text, p_camera boolean, p_mic boolean) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := (select auth.uid());
  a public.appointments;
  c public.consultations;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_connection is null or p_connection !~ '^[A-Za-z0-9_-]{1,64}$' or p_camera is null or p_mic is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into c from public.consultations where id = p_id for update;
  select * into a from public.appointments where id = c.appointment_id;
  -- A booker who has just lost access to the profile must still close the room, so party and access are separate here.
  if a.id is null or not ((p_side = 'patient' and a.booked_by = v_uid)
       or (p_side = 'doctor' and exists (select 1 from public.partners p where p.id = a.doctor_id and p.owner_user_id = v_uid))) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if public.consultation_blocked(a, c.status) is not null
     or (p_side = 'patient' and a.patient_profile_id not in (select public.actable_profile_ids('read'))) then
    return jsonb_build_object('ended', true, 'room', c.room_name);
  end if;
  if p_side = 'patient' and c.admitted_at is null then
    raise exception 'not_admitted' using errcode = 'P0001';
  end if;
  perform public.consultation_log(p_id, 'check_in', p_side, 'browser', 20, p_connection, p_camera, p_mic);
  return jsonb_build_object('ended', false);
end;
$$;

create function public.consultation_end(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  a public.appointments;
  c public.consultations;
begin
  a := public.consultation_party(p_id, 'doctor');
  select * into c from public.consultations where id = p_id for update;
  if c.status not in ('ended', 'cancelled') then
    if c.admitted_at is null and clock_timestamp() < a.starts_at + make_interval(mins => greatest(public.shop_setting('online_doctor_grace_minutes', 10), 0)) then
      raise exception 'too_early' using errcode = 'P0001';
    end if;
    update public.consultations set status = 'ended', ended_at = clock_timestamp() where id = p_id;
    perform public.consultation_log(p_id, 'ended', 'doctor', 'server', 0);
  end if;
  return jsonb_build_object('room', c.room_name);
end;
$$;

create function public.consultation_list_row(c public.consultations, a public.appointments) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', c.id, 'reference', a.reference, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'opens_at', public.consultation_opens_at(a.starts_at),
    'closes_at', public.consultation_closes_at(a.ends_at), 'status', c.status, 'result', c.result, 'blocked', public.consultation_blocked(a, c.status),
    'doctor', jsonb_build_object('reference', p.reference, 'name', public.partner_listing_name(p.application_id), 'speciality', pa.type_details ->> 'speciality'),
    'patient_name', a.patient_name)
  from public.partners p join public.partner_applications pa on pa.id = p.application_id where p.id = a.doctor_id $$;

create function public.my_consultations() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, public.consultation_list_row(c, a) as j from public.appointments a join public.consultations c on c.appointment_id = a.id
    where a.booked_by = (select auth.uid()) and a.patient_profile_id in (select public.actable_profile_ids('read'))
      and a.starts_at > now() - interval '30 days' order by a.starts_at desc limit 50) z);
end;
$$;

create function public.my_workspace_consultations(p_workspace uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);  -- a clinic workspace is not_found
  return (select coalesce(jsonb_agg(z.j order by z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, public.consultation_list_row(c, a) as j from public.appointments a join public.consultations c on c.appointment_id = a.id
    where a.doctor_id = v_p.id and a.mode = 'online' and a.starts_at > now() - interval '30 days' order by a.starts_at desc limit 50) z);
end;
$$;

-- HCQ: times and status only. No names, no room, no event rows (§5.4).
create function public.admin_consultation_list(p_filter text default 'all') returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.staff_require('partner.doctor.read');
  if coalesce(p_filter, '') not in ('all', 'review', 'live') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object('id', c.id, 'reference', a.reference, 'doctor_id', p.id, 'doctor_reference', p.reference,
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', c.status, 'started_at', c.started_at, 'ended_at', c.ended_at,
      'connected_seconds', c.connected_seconds, 'video_seconds', c.video_seconds, 'audio_seconds', c.audio_seconds,
      'result', c.result, 'needs_review', c.needs_review, 'review_reasons', to_jsonb(c.review_reasons)) as j
    from public.consultations c join public.appointments a on a.id = c.appointment_id join public.partners p on p.id = a.doctor_id
    where case p_filter when 'review' then c.needs_review when 'live' then c.status in ('waiting', 'live') else true end
    order by a.starts_at desc limit 200) z);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------
-- Connected time. Set arithmetic over ranges, so the order in which events arrived never matters (§6.2).
-- ---------------------------------------------------------------------------------------------------------------------------
create function public.multirange_seconds(p tstzmultirange) returns integer language sql immutable set search_path to '' as $$
  select coalesce(floor(sum(extract(epoch from upper(r) - lower(r)))), 0)::integer from unnest(p) r $$;

-- Repeated "still here" moments of one side as ranges: each lasts to the next one if that came within 45 s, otherwise 30 s.
create function public.consultation_pings(p_id uuid, p_type text, p_role text, p_camera_only boolean) returns tstzmultirange
language sql stable security definer set search_path to '' as $$
  select coalesce(range_agg(tstzrange(x.at, case when x.next_at <= x.at + interval '45 seconds' then x.next_at else x.at + interval '30 seconds' end, '[)'))
                    filter (where x.camera_on or not p_camera_only), '{}'::tstzmultirange)
  from (select e.occurred_at as at, lead(e.occurred_at) over (order by e.occurred_at, e.id) as next_at, e.camera_on
        from public.consultation_events e where e.consultation_id = p_id and e.type = p_type and e.actor_role = p_role) x $$;

-- One side's connections as the provider reported them. A connection only a browser talks about does not count here.
create function public.consultation_provider_ranges(p_id uuid, p_role text) returns tstzmultirange
language sql stable security definer set search_path to '' as $$
  with conn as (
    select e.connection_ref as ref, min(e.occurred_at) filter (where e.type = 'joined') as joined_at,
           max(e.occurred_at) filter (where e.type in ('left', 'aborted')) as left_at,
           min(e.occurred_at) filter (where e.type = 'check_in') as first_ping, max(e.occurred_at) filter (where e.type = 'check_in') as last_ping
    from public.consultation_events e where e.consultation_id = p_id and e.actor_role = p_role and e.connection_ref is not null
    group by e.connection_ref having bool_or(e.source = 'webhook')),
  span as (
    select coalesce(joined_at, first_ping, left_at) as s,
      coalesce(left_at, least(last_ping + interval '30 seconds',
        (select min(f.occurred_at) from public.consultation_events f where f.consultation_id = p_id and f.type = 'room_finished' and f.occurred_at >= conn.joined_at)),
        joined_at) as e
    from conn)
  select coalesce(range_agg(tstzrange(s, e, '[)')) filter (where e > s), '{}'::tstzmultirange) from span $$;

create function public.consultation_tally(p_id uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  c public.consultations;
  a public.appointments;
  v_window tstzmultirange;
  v_late tstzmultirange;   -- from the appointment's start on
  dw tstzmultirange; pw tstzmultirange;  -- provider
  dc tstzmultirange; pc tstzmultirange;  -- check-ins
  d tstzmultirange; p tstzmultirange; w tstzmultirange; b tstzmultirange; v tstzmultirange;
  v_conn integer; v_video integer; v_by_pings integer; v_doctor_after integer;
  v_min integer := greatest(public.shop_setting('online_min_connected_minutes', 3), 1) * 60;
  v_grace integer := greatest(public.shop_setting('online_doctor_grace_minutes', 10), 0) * 60;
  v_waited boolean;
  v_result text;
  v_why text[] := '{}';
begin
  select * into c from public.consultations where id = p_id;
  select * into a from public.appointments where id = c.appointment_id;
  v_window := tstzmultirange(tstzrange(public.consultation_opens_at(a.starts_at), public.consultation_closes_at(a.ends_at), '[)'));
  v_late := tstzmultirange(tstzrange(a.starts_at, null, '[)'));
  dw := public.consultation_provider_ranges(p_id, 'doctor') * v_window;
  pw := public.consultation_provider_ranges(p_id, 'patient') * v_window;
  dc := public.consultation_pings(p_id, 'check_in', 'doctor', false) * v_window;
  pc := public.consultation_pings(p_id, 'check_in', 'patient', false) * v_window;
  w := public.consultation_pings(p_id, 'waiting', 'patient', false) * v_window;
  d := case when isempty(dw) then dc else dw end;
  p := case when isempty(pw) then pc else pw end;
  b := d * p;
  v := b * (public.consultation_pings(p_id, 'check_in', 'doctor', true) + public.consultation_pings(p_id, 'check_in', 'patient', true));
  v_conn := public.multirange_seconds(b);
  v_video := least(public.multirange_seconds(v), v_conn);
  v_by_pings := public.multirange_seconds(dc * pc);
  v_doctor_after := public.multirange_seconds(d * v_late);
  v_waited := not isempty(w) or not isempty(p);

  if v_conn >= v_min then v_result := 'completed';
  elsif v_conn > 0 then v_result := 'too_short'; v_why := array['too_short'];
  elsif isempty(d) and v_waited then v_result := 'doctor_absent'; v_why := array['not_admitted'];
  elsif isempty(d) then v_result := 'doctor_absent'; v_why := array['nobody_came'];
  elsif c.admitted_at is not null and isempty(p) then v_result := 'technical_failure'; v_why := array['never_connected'];
  elsif c.admitted_at is not null then v_result := 'technical_failure'; v_why := array['never_together'];
  elsif not isempty(w * d * v_late) then v_result := 'doctor_absent'; v_why := array['not_admitted'];
  elsif v_waited then
    v_result := case when v_doctor_after >= v_grace then 'patient_absent' else 'doctor_absent' end;
    v_why := array['missed_each_other'];
  else
    v_result := 'patient_absent';
    if v_doctor_after < v_grace then v_why := array['short_wait']; end if;
  end if;

  if exists (select 1 from public.consultation_events e where e.consultation_id = p_id and e.type = 'check_in' and not exists (
       select 1 from public.consultation_events h where h.consultation_id = p_id and h.source = 'webhook' and h.connection_ref = e.connection_ref)) then
    v_why := v_why || 'webhooks_missing'::text;
  elsif not isempty(dw) and not isempty(pw) and abs(v_conn - v_by_pings) > greatest(90, v_conn / 5) then
    v_why := v_why || 'evidence_differs'::text;
  end if;
  return jsonb_build_object('connected', v_conn, 'video', v_video, 'audio', v_conn - v_video, 'started_at', lower(b), 'last_seen', greatest(upper(d), upper(p)),
    'result', v_result, 'reasons', to_jsonb(v_why));
end;
$$;

-- A provider event (service role, after the signature was verified). Duplicates and strangers change nothing (§5.3).
create function public.record_consultation_event(p_provider_event_id text, p_type text, p_room text, p_identity text, p_connection text, p_occurred_at timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  c public.consultations;
  v_role text := 'system';
  v_new bigint;
  v_closed boolean;
begin
  if p_provider_event_id is null or p_occurred_at is null or coalesce(p_type, '') not in ('room_started', 'room_finished', 'joined', 'left', 'aborted') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into c from public.consultations where room_name = p_room for update;
  if c.id is null then
    return jsonb_build_object('outcome', 'unknown', 'close_room', false);
  end if;
  if p_type in ('joined', 'left', 'aborted') then
    v_role := case p_identity when c.doctor_identity then 'doctor' when c.patient_identity then 'patient' end;
  end if;
  if v_role is null or (v_role <> 'system' and p_connection is null) or p_occurred_at > clock_timestamp() + interval '5 minutes' then
    return jsonb_build_object('outcome', 'ignored', 'close_room', false);
  end if;
  insert into public.consultation_events (consultation_id, provider_event_id, type, actor_role, source, occurred_at, connection_ref)
  values (c.id, p_provider_event_id, p_type, v_role, 'webhook', p_occurred_at, case when v_role <> 'system' then p_connection end)
  on conflict (provider_event_id) do nothing returning id into v_new;
  if v_new is null then
    return jsonb_build_object('outcome', 'duplicate', 'close_room', false);
  end if;
  v_closed := c.status in ('ended', 'cancelled');
  if v_closed and p_type in ('joined', 'room_finished') then
    update public.consultations set room_closed_at = case p_type when 'room_finished' then clock_timestamp() end where id = c.id;
  end if;
  if c.result is not null and not ('late_evidence' = any (c.review_reasons))
     and (public.consultation_tally(c.id) ->> 'result') is distinct from c.result then
    update public.consultations set needs_review = true, review_reasons = review_reasons || 'late_evidence'::text where id = c.id;
  end if;
  return jsonb_build_object('outcome', 'stored', 'close_room', v_closed and p_type = 'joined');
end;
$$;

-- The clean-up route: rooms of closed calls the provider has not confirmed gone.
create function public.consultation_rooms_to_close(p_limit integer) returns setof text language sql stable security definer set search_path to '' as $$
  select c.room_name from public.consultations c
  where c.status in ('ended', 'cancelled') and c.room_closed_at is null and c.updated_at > now() - interval '7 days'
    and exists (select 1 from public.consultation_events e where e.consultation_id = c.id and e.type = 'token_issued')
  order by c.updated_at limit least(greatest(coalesce(p_limit, 50), 1), 200) $$;
create function public.mark_consultation_room_closed(p_room text) returns void language sql security definer set search_path to '' as $$
  update public.consultations set room_closed_at = clock_timestamp() where room_name = p_room and status in ('ended', 'cancelled') and room_closed_at is null $$;

do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname as name from pg_proc p where p.pronamespace = 'public'::regnamespace
           and (p.proname like 'consultation\_%' or p.proname in ('my_consultations', 'my_workspace_consultations', 'admin_consultation_list',
                'record_consultation_event', 'mark_consultation_room_closed', 'multirange_seconds')) loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f.sig);
    if f.name in ('consultation_state', 'consultation_join', 'consultation_admit', 'consultation_check_in', 'consultation_end',
                  'my_consultations', 'my_workspace_consultations', 'admin_consultation_list') then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.name in ('record_consultation_event', 'consultation_rooms_to_close', 'mark_consultation_room_closed') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;
