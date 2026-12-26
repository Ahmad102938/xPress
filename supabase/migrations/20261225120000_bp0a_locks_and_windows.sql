-- BP0a T1 (docs/specs/booking-bp0a.md §6 B5, B6): one lock order for booking, and status windows in app_settings.
-- Replaced (same signatures, return types, search_path and grants): partner_lock (20261207120100),
-- appointments_guard (20261212150000), reschedule_my_appointment (20261212160000), appointment_flag (20261212170100),
-- appointment_transition (20261212170100), clinic_flag_future and account_deletion_flag_visits (20261212190100),
-- appointment_partner_rows (20261212150000). New internal helper: appointment_status_allowed.
-- Lock order (all booking paths): account advisory lock -> clinic row -> doctor rows (ascending id) -> appointment
-- rows -> notices and audit. partners rows are locked FOR NO KEY UPDATE, so writers still queue on them but the
-- KEY SHARE locks that foreign-key checks take on inserts (appointments, notices) no longer conflict.
-- Rollback: a new migration restoring the bodies from the files above; the three settings rows may stay.

insert into public.app_settings (key, int_value, is_public) values
  ('appointment_checkin_before_minutes', 60, false),
  ('appointment_outcome_days', 7, false),
  ('appointment_partner_cancel_before_minutes', 0, false)
on conflict (key) do nothing;

create or replace function public.partner_lock(p_partner uuid)
returns public.partners
language sql
volatile
security definer
set search_path = ''
as $$
  select * from public.partners where id = p_partner for no key update;  -- BP0a
$$;
comment on function public.partner_lock(uuid) is 'P1 §8.0, BP0a: locks one record (FOR NO KEY UPDATE: writers queue, foreign-key checks do not). Every P1 write locks the partners row before any other row, and only after its access check. Order: clinic, then doctors by id.';

create or replace function public.appointments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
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
    if exists (select 1 from public.appointments a
               where a.patient_profile_id = new.patient_profile_id and a.id <> new.id and public.appointment_active(a.status)
                 and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')) then
      raise exception 'overlaps_own' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create or replace function public.reschedule_my_appointment(p_id uuid, p_new_starts_at timestamptz, p_expected_fee_paise integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v public.appointments%rowtype;
  v_new public.appointments%rowtype;
  v_clinic text;
  v_doctor text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_new_starts_at is null then
    raise exception 'invalid_field:starts_at' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  -- BP0a: the doctor row before the appointment row (the order every flagging path uses). doctor_id never changes
  -- (appointments_guard), and the locked read below re-checks everything.
  perform public.partner_lock(a.doctor_id) from public.appointments a
  where a.id = p_id and a.patient_profile_id in (select public.actable_profile_ids('book'));
  select * into v from public.appointments where id = p_id
    and patient_profile_id in (select public.actable_profile_ids('book'))
  for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status = 'cancelled' and v.cancel_code = 'rescheduled' then
    select * into v_new from public.appointments a where a.patient_profile_id = v.patient_profile_id and a.doctor_id = v.doctor_id
      and a.starts_at = p_new_starts_at and public.appointment_active(a.status);
    if v_new.id is not null then  -- a double click: the move already happened
      return jsonb_build_object('id', v_new.id, 'reference', v_new.reference, 'starts_at', v_new.starts_at, 'fee_paise', v_new.fee_paise);
    end if;
  end if;
  if v.status <> 'confirmed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v.starts_at < now() + make_interval(mins => public.shop_setting('patient_cancel_notice_minutes', 120)) then
    raise exception 'too_late' using errcode = 'P0001';
  end if;
  if v.starts_at = p_new_starts_at then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  update public.appointments set status = 'cancelled', cancelled_side = 'patient', cancel_code = 'rescheduled',
    status_changed_by = v_uid, status_changed_at = clock_timestamp() where id = p_id;
  select reference into v_clinic from public.partners where id = v.clinic_id;
  select reference into v_doctor from public.partners where id = v.doctor_id;
  -- Every refusal raises and rolls back the whole change, so the old visit stays.
  return public.appointment_book_internal(v.patient_profile_id, v_clinic, v_doctor, p_new_starts_at, p_expected_fee_paise,
    false, 'appointment.rescheduled', p_id);
end;
$$;
create or replace function public.appointment_flag(p_where_link uuid, p_where_partner uuid, p_skip uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_doctor uuid;
  v_id uuid;
  v_n integer := 0;
begin
  if p_where_partner is not null then
    perform public.partner_lock(p_where_partner);  -- BP0a: first, so a first booking cannot slip past unflagged
  end if;
  for v_doctor in
    select distinct a.doctor_id from public.appointments a
    where a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null
      and (a.link_id = p_where_link or a.clinic_id = p_where_partner or a.doctor_id = p_where_partner)
    order by a.doctor_id
  loop
    perform public.partner_lock(v_doctor);  -- same lock as booking: nothing slips past
  end loop;
  for v_id in
    update public.appointments a set attention_at = now()
    where a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null
      and (a.link_id = p_where_link or a.clinic_id = p_where_partner or a.doctor_id = p_where_partner)
    returning a.id
  loop
    insert into public.patient_notifications (account_id, appointment_id, kind)
    select booked_by, id, 'needs_attention' from public.appointments where id = v_id;
    perform public.appointment_partner_notice(v_id, 'appointment_attention',
      (select clinic_id from public.appointments where id = v_id) is distinct from p_skip,
      (select doctor_id from public.appointments where id = v_id) is distinct from p_skip);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
create or replace function public.clinic_flag_future(p_clinic uuid, p_skip uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_doctor uuid;
begin
  -- BP0a: the clinic, then ONE ascending set of doctors (open links and future visits), so the locks taken inside
  -- appointment_flag are all re-entrant and two runs cannot cross.
  perform public.partner_lock(p_clinic);
  for v_doctor in select d from (
                    select l.doctor_id as d from public.clinic_doctor_links l
                    where l.clinic_id = p_clinic and l.state in ('pending_party', 'pending_hcq', 'active')
                    union
                    select a.doctor_id from public.appointments a
                    where a.clinic_id = p_clinic and a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null) z
                  order by d loop
    perform public.partner_lock(v_doctor);
  end loop;
  return public.appointment_flag(null, p_clinic, p_skip);
end;
$$;

create or replace function public.account_deletion_flag_visits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_id uuid;
begin
  -- BP0a: lock every clinic the user owns (by id), then every doctor involved (theirs, their clinics' linked
  -- doctors and doctors with future visits there) in one ascending pass; the flag calls below only re-enter.
  for v_id in select p.id from public.partners p
              where p.owner_user_id = new.account_id and p.partner_type = 'clinic' order by p.id loop
    perform public.partner_lock(v_id);
  end loop;
  for v_id in select d from (
                select p.id as d from public.partners p
                where p.owner_user_id = new.account_id and p.partner_type = 'independent_doctor'
                union
                select l.doctor_id from public.clinic_doctor_links l join public.partners c on c.id = l.clinic_id
                where c.owner_user_id = new.account_id and c.partner_type = 'clinic'
                  and l.state in ('pending_party', 'pending_hcq', 'active')
                union
                select a.doctor_id from public.appointments a join public.partners c on c.id = a.clinic_id
                where c.owner_user_id = new.account_id and c.partner_type = 'clinic'
                  and a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null) z
              order by d loop
    perform public.partner_lock(v_id);
  end loop;
  for v in select p.id, p.partner_type from public.partners p
           where p.owner_user_id = new.account_id and p.partner_type in ('clinic', 'independent_doctor') order by p.id loop
    if v.partner_type = 'clinic' then
      perform public.clinic_flag_future(v.id, v.id);
    else
      perform public.appointment_flag(null, v.id, v.id);
    end if;
  end loop;
  return null;
end;
$$;

-- BP0a B6: the one place the clinic and doctor status windows are decided (appointment_transition and the
-- partner list's can_* keys both call it). Settings are clamped: check-in 0..1440 minutes before; outcomes 1 day up to
-- one day before statements can close (greatest(settlement_close_days, 8) - 1); partner cancel >= 0 minutes before.
create function public.appointment_status_allowed(p_status text, p_target text, p_starts_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_target
    when 'checked_in' then p_status = 'confirmed'
      and now() >= p_starts_at - make_interval(mins => least(greatest(public.shop_setting('appointment_checkin_before_minutes', 60), 0), 1440))
      and now() < (((p_starts_at at time zone 'Asia/Kolkata')::date + 1)::timestamp) at time zone 'Asia/Kolkata'
    when 'completed' then p_status in ('confirmed', 'checked_in') and now() >= p_starts_at
      and now() < p_starts_at + make_interval(days => least(greatest(public.shop_setting('appointment_outcome_days', 7), 1),
                                                            greatest(public.shop_setting('settlement_close_days', 8), 8) - 1))
    when 'no_show' then p_status = 'confirmed' and now() >= p_starts_at
      and now() < p_starts_at + make_interval(days => least(greatest(public.shop_setting('appointment_outcome_days', 7), 1),
                                                            greatest(public.shop_setting('settlement_close_days', 8), 8) - 1))
    when 'cancelled' then p_status = 'confirmed'
      and now() < p_starts_at - make_interval(mins => greatest(public.shop_setting('appointment_partner_cancel_before_minutes', 0), 0))
    else false end;
$$;
comment on function public.appointment_status_allowed(text, text, timestamptz) is 'BP0a B6: whether a clinic or doctor may move a visit from p_status to p_target now (windows from app_settings, clamped). Internal.';
revoke execute on function public.appointment_status_allowed(text, text, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.appointment_transition(p_id uuid, p_status text, p_code text, p_side text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.appointments%rowtype;
  v_day_end timestamptz;
begin
  select * into v from public.appointments where id = p_id for update;
  v_day_end := (((v.starts_at at time zone 'Asia/Kolkata')::date + 1)::timestamp) at time zone 'Asia/Kolkata';
  -- BP0a B6: the windows come from app_settings through one helper (defaults = the old fixed values).
  if not (public.appointment_status_allowed(v.status, p_status, v.starts_at)) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and (p_code is null
       or (p_side = 'clinic' and p_code not in ('doctor_unavailable', 'clinic_closed', 'patient_request', 'other'))
       or (p_side = 'doctor' and p_code not in ('doctor_unavailable', 'other'))) then
    raise exception 'invalid_field:code' using errcode = '22023';
  end if;
  update public.appointments set status = p_status,
    cancelled_side = case when p_status = 'cancelled' then p_side end,
    cancel_code = case when p_status = 'cancelled' then p_code end,
    status_changed_by = (select auth.uid()), status_changed_at = clock_timestamp()
  where id = p_id;
  if p_status = 'cancelled' then
    perform public.appointment_notify(p_id, 'cancelled');  -- C7b-2
  end if;
  perform public.write_audit((select auth.uid()), 'appointment.' || p_status, 'appointment', p_id, jsonb_build_object('side', p_side));
end;
$$;
create or replace function public.appointment_partner_rows(p_clinic uuid, p_doctor uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_from < public.ist_today() - 30 or p_from > public.ist_today() + 60 then
    raise exception 'invalid_field:from' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > 14 then
    raise exception 'invalid_field:days' using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.starts_at), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object(
      'id', a.id, 'reference', a.reference,
      'patient_name', case when d.id is null then a.patient_name else 'Patient' end,
      'patient_phone', case when d.id is null and a.starts_at > now() - make_interval(days => public.shop_setting('appointment_phone_days', 7))
                            then a.patient_phone end,
      'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id)),
      'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise, 'status', a.status,
      'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
      'needs_attention', public.appointment_active(a.status) and a.starts_at > now() and not public.appointment_slot_valid(a.id),
      -- BP0a B6: which status buttons the partner list shows (same rule as appointment_transition).
      'can_check_in', public.appointment_status_allowed(a.status, 'checked_in', a.starts_at),
      'can_complete', public.appointment_status_allowed(a.status, 'completed', a.starts_at),
      'can_no_show', public.appointment_status_allowed(a.status, 'no_show', a.starts_at),
      'can_cancel', public.appointment_status_allowed(a.status, 'cancelled', a.starts_at)) as j
    from public.appointments a
    join public.partners dp on dp.id = a.doctor_id
    join public.partners cp on cp.id = a.clinic_id
    left join lateral (select r.id from public.account_deletion_requests r where r.account_id = a.booked_by
                       and r.status = 'requested' and r.cancelled_at is null limit 1) d on true
    where (p_clinic is null or a.clinic_id = p_clinic) and (p_doctor is null or a.doctor_id = p_doctor)
      and a.starts_at >= (p_from::timestamp) at time zone 'Asia/Kolkata'
      and a.starts_at < ((p_from + p_days)::timestamp) at time zone 'Asia/Kolkata'
    limit 500) z);
end;
$$;