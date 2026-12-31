-- DP3 (docs/specs/doctor-dp3-booking-on-page.md §4.3, §9.1): free times, the overlap guard and booking respect holds;
-- the public read says why a day has no times. create or replace keeps every grant.
CREATE OR REPLACE FUNCTION public.doctor_free_slots(p_doctor uuid, p_link uuid, p_from date, p_days integer)
 RETURNS TABLE(starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.starts_at, s.ends_at from public.doctor_slots(p_doctor, p_link, p_from, p_days) s
  where not exists (select 1 from public.appointments a where a.doctor_id = p_doctor and public.appointment_active(a.status)
                    and tstzrange(a.starts_at, a.ends_at + make_interval(mins => a.buffer_minutes), '[)')
                        && tstzrange(s.starts_at, s.ends_at + make_interval(mins => public.shop_setting('doctor_slot_buffer_minutes', 0)), '[)'))
    -- DP3: a time another account is holding right now (no auth.uid(): every held time).
    and not exists (select 1 from public.slot_holds h where h.doctor_id = p_doctor and h.expires_at > clock_timestamp()
                    and h.account_id is distinct from (select auth.uid())
                    and tstzrange(h.starts_at, h.ends_at + make_interval(mins => h.buffer_minutes), '[)')
                        && tstzrange(s.starts_at, s.ends_at + make_interval(mins => public.shop_setting('doctor_slot_buffer_minutes', 0)), '[)'))
  order by s.starts_at;
$function$;

CREATE OR REPLACE FUNCTION public.appointments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and (new.id, new.reference, new.patient_profile_id, new.booked_by, new.doctor_id, new.clinic_id, new.link_id,
       new.starts_at, new.ends_at, new.buffer_minutes, new.fee_paise, new.fee_id, new.payment_mode, new.created_at)
     is distinct from (old.id, old.reference, old.patient_profile_id, old.booked_by, old.doctor_id, old.clinic_id, old.link_id,
       old.starts_at, old.ends_at, old.buffer_minutes, old.fee_paise, old.fee_id, old.payment_mode, old.created_at) then
    raise exception 'invalid_field:appointment' using errcode = '22023';
  end if;
  if public.appointment_active(new.status) and (tg_op = 'INSERT' or not public.appointment_active(old.status)) then
    perform 1 from public.partners where id = new.doctor_id for no key update;  -- BP0a: same lock as partner_lock
    if exists (select 1 from public.appointments a
               where a.doctor_id = new.doctor_id and a.id <> new.id and public.appointment_active(a.status)
                 and tstzrange(a.starts_at, a.ends_at + make_interval(mins => a.buffer_minutes), '[)')
                     && tstzrange(new.starts_at, new.ends_at + make_interval(mins => new.buffer_minutes), '[)')) then
      raise exception 'slot_taken' using errcode = 'P0001';
    end if;
    -- DP3: another account is holding this time.
    if exists (select 1 from public.slot_holds h
               where h.doctor_id = new.doctor_id and h.account_id is distinct from new.booked_by and h.expires_at > clock_timestamp()
                 and tstzrange(h.starts_at, h.ends_at + make_interval(mins => h.buffer_minutes), '[)')
                     && tstzrange(new.starts_at, new.ends_at + make_interval(mins => new.buffer_minutes), '[)')) then
      raise exception 'slot_taken' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.appointments a
               where a.patient_profile_id = new.patient_profile_id and a.id <> new.id and public.appointment_active(a.status)
                 and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')) then
      raise exception 'overlaps_own' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.appointment_book_internal(p_profile uuid, p_clinic_reference text, p_doctor_reference text, p_starts_at timestamp with time zone, p_expected_fee_paise integer, p_idempotent boolean, p_action text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_fee integer;
  v_fee_id uuid;
  v_slot record;
  v_existing public.appointments%rowtype;
  v_name text;
  v_phone text;
  v_id uuid;
  v_ref text;
  v_try integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    raise exception 'booking_closed' using errcode = 'P0001';
  end if;
  if p_profile is null or not exists (select 1 from public.actable_profile_ids('book') x where x = p_profile) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  if v_link.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_starts_at is null or p_starts_at < now() or p_starts_at > now() + make_interval(days => public.shop_setting('booking_horizon_days', 14)) then
    raise exception 'invalid_field:starts_at' using errcode = '22023';
  end if;
  -- Account caps under an account lock (always before the doctor lock).
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  if (select count(*) from public.appointments a where a.booked_by = v_uid and a.created_at > now() - interval '1 hour')
     >= public.shop_setting('patient_bookings_per_hour', 10) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  -- Double click: the same profile, doctor and start already booked returns that appointment.
  select * into v_existing from public.appointments a where a.patient_profile_id = p_profile and a.doctor_id = v_link.doctor_id
    and a.starts_at = p_starts_at and public.appointment_active(a.status);
  if v_existing.id is not null and not p_idempotent then
    raise exception 'already_booked' using errcode = 'P0001';  -- C7b-1: a move onto an existing visit is refused
  end if;
  if v_existing.id is not null and p_idempotent then
    delete from public.slot_holds where account_id = v_uid and link_id = v_link.id and starts_at = p_starts_at;  -- DP3
    return jsonb_build_object('id', v_existing.id, 'reference', v_existing.reference, 'starts_at', v_existing.starts_at,
      'fee_paise', v_existing.fee_paise);
  end if;
  if (select count(*) from public.appointments a where a.booked_by = v_uid and public.appointment_active(a.status) and a.starts_at > now())
     >= public.shop_setting('patient_max_upcoming', 6) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_link.doctor_id);
  select * into v_link from public.clinic_doctor_links where id = v_link.id;
  if not public.appointment_bookable(v_link.id) then
    raise exception 'not_bookable' using errcode = 'P0001';
  end if;
  select f.id, f.amount_paise into v_fee_id, v_fee from public.doctor_fees f
  where f.doctor_id = v_link.doctor_id and f.link_id = v_link.id order by f.set_at desc, f.id desc limit 1;
  if v_fee is null or public.doctor_fee_outside(v_fee) then
    raise exception 'not_bookable' using errcode = 'P0001';
  end if;
  if p_expected_fee_paise is distinct from v_fee then
    raise exception 'fee_changed' using errcode = 'P0001';
  end if;
  select s.starts_at, s.ends_at into v_slot from public.doctor_free_slots(v_link.doctor_id, v_link.id,
    (p_starts_at at time zone 'Asia/Kolkata')::date, 1) s where s.starts_at = p_starts_at;
  if v_slot.starts_at is null then
    raise exception 'slot_taken' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.appointments a where a.patient_profile_id = p_profile and a.doctor_id = v_link.doctor_id
             and public.appointment_active(a.status)
             and (a.starts_at at time zone 'Asia/Kolkata')::date = (p_starts_at at time zone 'Asia/Kolkata')::date) then
    raise exception 'already_booked' using errcode = 'P0001';
  end if;
  select pp.full_name, coalesce(pp.contact_phone, (select pr.phone from public.profiles pr where pr.id = v_uid))
    into v_name, v_phone from public.patient_profiles pp where pp.id = p_profile;
  for v_try in 1..5 loop
    v_ref := public.appointment_new_reference();
    begin
      insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id,
        link_id, starts_at, ends_at, buffer_minutes, fee_paise, fee_id)
      values (v_ref, p_profile, v_uid, left(btrim(v_name), 80), v_phone, v_link.doctor_id, v_link.clinic_id, v_link.id,
        v_slot.starts_at, v_slot.ends_at, public.shop_setting('doctor_slot_buffer_minutes', 0), v_fee, v_fee_id)
      returning id into v_id;
      exit;
    exception when unique_violation then
      if v_try = 5 then
        raise exception 'reference_unavailable' using errcode = 'P0001';
      end if;
    end;
  end loop;
  delete from public.slot_holds where account_id = v_uid and link_id = v_link.id and starts_at = p_starts_at;  -- DP3
  -- C7b-2: one notice per event, only after a real insert (never on the double-click return path).
  perform public.appointment_notify(v_id, case when p_action = 'appointment.rescheduled' then 'moved' else 'booked' end);
  perform public.write_audit(v_uid, p_action, 'appointment', v_id,
    case when p_request is null then jsonb_build_object('side', 'patient')
         else jsonb_build_object('side', 'patient', 'request_id', p_request) end);
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'starts_at', v_slot.starts_at, 'fee_paise', v_fee);
end;
$function$;

create function public.doctor_day_states(p_doctor uuid, p_link uuid, p_from date, p_days integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with lim as (
    select now() + make_interval(mins => public.shop_setting('doctor_slot_min_notice_minutes', 60)) as notice,
           now() + make_interval(days => public.shop_setting('booking_horizon_days', 14)) as horizon
  ),
  days as (select (p_from + g)::date as d from generate_series(0, p_days - 1) g),
  every as (
    select (s.starts_at at time zone 'Asia/Kolkata')::date as d,
           bool_or(s.starts_at >= lim.notice and s.starts_at <= lim.horizon) as bookable,
           bool_or(s.starts_at < lim.notice) as passed
    from public.doctor_slots_at(p_doctor, p_link, p_from, p_days, '-infinity') s, lim group by 1
  ),
  free as (
    select distinct (f.starts_at at time zone 'Asia/Kolkata')::date as d
    from public.doctor_free_slots(p_doctor, p_link, p_from, p_days) f, lim where f.starts_at <= lim.horizon
  )
  select coalesce(jsonb_agg(jsonb_build_object('date', days.d, 'state', case
      when free.d is not null then 'open'
      when every.bookable then 'full'
      when every.passed then 'over'
      else 'closed' end) order by days.d), '[]'::jsonb)
  from days left join every on every.d = days.d left join free on free.d = days.d;
$$;
comment on function public.doctor_day_states(uuid, uuid, date, integer) is
  'DP3: open, full, over or closed for each day. Closed never says why (day off, leave and closure read alike).';
revoke all on function public.doctor_day_states(uuid, uuid, date, integer) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.directory_free_slots(p_clinic_reference text, p_doctor_reference text, p_from date, p_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_link public.clinic_doctor_links;
  v_fee integer;
begin
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'closed');  -- BP0a B10.3: reasons
  end if;
  v_link := public.appointment_link(p_clinic_reference, p_doctor_reference);
  if v_link.id is null or not public.appointment_bookable(v_link.id) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'not_bookable');
  end if;
  v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
  if v_fee is null then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'no_fee');
  end if;
  if p_from is null or p_from < public.ist_today()
     or p_days is null or p_days < 1 or p_days > least(14, public.shop_setting('booking_horizon_days', 14)) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'bad_range');
  end if;
  return jsonb_build_object('bookable', true, 'fee_paise', v_fee,
    'cancel_notice_minutes', public.shop_setting('patient_cancel_notice_minutes', 120),
    'days', public.doctor_day_states(v_link.doctor_id, v_link.id, p_from, p_days),  -- DP3
    'slots', coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                       from public.doctor_free_slots(v_link.doctor_id, v_link.id, p_from, p_days) s
                       where s.starts_at <= now() + make_interval(days => public.shop_setting('booking_horizon_days', 14))), '[]'::jsonb));
end;
$function$;
