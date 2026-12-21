-- C7a booking a visit at a clinic, pay at the clinic, behind a switch (docs/specs/clinic-c7a-at-clinic-booking.md
-- §6 is the build contract). Appointments with snapshots (name, phone) and no free text; double booking refused by
-- a trigger under the doctor lock (D7, PC hard rule); patient cancel; clinic/doctor status changes; HCQ switch.
-- Replaced: doctor_slots (C5b body, now via doctor_slots_at with an explicit notice).
-- Rollback: drop the table and the new functions; restore the C5b doctor_slots body.

insert into public.app_settings (key, int_value, is_public) values
  ('clinic_booking_open', 0, false),
  ('patient_cancel_notice_minutes', 120, false),
  ('patient_max_upcoming', 6, false),
  ('patient_bookings_per_hour', 10, false),
  ('booking_horizon_days', 14, false),
  ('appointment_phone_days', 7, false)
on conflict (key) do nothing;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^APT-[A-Z2-9]{8}$'),
  patient_profile_id uuid not null references public.patient_profiles (id) on delete restrict,
  booked_by uuid not null references auth.users (id) on delete restrict,
  patient_name text not null check (char_length(patient_name) between 1 and 80),
  patient_phone text check (patient_phone is null or patient_phone ~ '^\+[0-9]{8,15}$'),
  doctor_id uuid not null references public.partners (id) on delete restrict,
  clinic_id uuid not null references public.partners (id) on delete restrict,
  link_id uuid not null references public.clinic_doctor_links (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 60),
  fee_paise integer not null check (fee_paise > 0),
  fee_id uuid not null references public.doctor_fees (id) on delete restrict,
  payment_mode text not null default 'pay_at_clinic' check (payment_mode in ('pay_at_clinic')),
  status text not null default 'confirmed' check (status in ('confirmed', 'checked_in', 'completed', 'no_show', 'cancelled')),
  cancelled_side text check (cancelled_side in ('patient', 'clinic', 'doctor', 'hcq')),
  cancel_code text check (cancel_code in ('patient_request', 'doctor_unavailable', 'clinic_closed', 'other')),
  status_changed_by uuid references auth.users (id) on delete restrict,
  status_changed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  check (ends_at > starts_at),
  check ((status = 'cancelled') = (cancelled_side is not null) and (status = 'cancelled') = (cancel_code is not null))
);
comment on table public.appointments is 'C7a: a booked visit at a clinic (pay at the clinic). patient_name/patient_phone are personal data snapshots taken at booking (retention TODO_HCQ). No free text, no health data (D8, Q-C7.2). No API role has any privilege.';
comment on column public.appointments.patient_name is 'Personal data (snapshot at booking).';
comment on column public.appointments.patient_phone is 'Personal data (snapshot at booking): the dependent''s contact phone, else the account''s confirmed phone.';
create index appointments_doctor_active_idx on public.appointments (doctor_id, starts_at) where status in ('confirmed', 'checked_in');
create index appointments_clinic_idx on public.appointments (clinic_id, starts_at);
create index appointments_profile_idx on public.appointments (patient_profile_id, starts_at);
create index appointments_booked_by_idx on public.appointments (booked_by, created_at);
alter table public.appointments enable row level security;
revoke all on public.appointments from public, anon, authenticated, service_role;
-- Defence in depth (05 catalog rule): no role has a table privilege; reads go through definer functions. Should a
-- grant ever be added, a patient could only see appointments of profiles they may read.
create policy appointments_select_own on public.appointments for select to authenticated
  using (patient_profile_id in (select public.actable_profile_ids('read')));

create function public.appointment_active(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_status in ('confirmed', 'checked_in') $$;
comment on function public.appointment_active(text) is 'C7a: statuses that hold a doctor''s time (C8 adds held/pending payment).';

-- D7 at database level: under the doctor lock, an active appointment never overlaps another of the same doctor
-- (buffers on both sides), and a profile never holds two overlapping active appointments.
create function public.appointments_guard()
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
    perform 1 from public.partners where id = new.doctor_id for update;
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
revoke execute on function public.appointments_guard() from public, anon, authenticated, service_role;
create trigger appointments_guard before insert or update on public.appointments
  for each row execute function public.appointments_guard();
create trigger appointments_no_delete before delete on public.appointments
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Slots with an explicit notice (C5b body), bookability, validity
-- ---------------------------------------------------------------------------------------------
create function public.doctor_slots_at(p_doctor uuid, p_link uuid, p_from date, p_days integer, p_notice timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, slot tstzrange)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select public.shop_setting('doctor_slot_buffer_minutes', 0) as buf,
           p_notice as notice,
           (select l.clinic_id from public.clinic_doctor_links l where l.id = p_link and l.doctor_id = p_doctor) as clinic,
           public.doctor_place_unavailable(p_doctor, p_link) is null as ok
  ),
  days as (
    select (p_from + g)::date as d
    from params, generate_series(0, least(greatest(coalesce(p_days, 0), 0), public.shop_setting('doctor_slot_max_days', 14)) - 1) g
    where params.ok
  ),
  ver as (
    select days.d, v.week, v.slot_minutes
    from days
    cross join lateral (select x.week, x.slot_minutes from public.doctor_schedule_versions x
                        where x.doctor_id = p_doctor and x.link_id is not distinct from p_link and x.state = 'active'
                          and x.effective_from <= days.d
                        order by x.effective_from desc limit 1) v
    where not exists (select 1 from public.doctor_leave lv where lv.doctor_id = p_doctor and lv.removed_at is null
                      and lv.starts_on <= days.d and days.d <= lv.ends_on)
  ),
  doc as (
    select ver.d, ver.slot_minutes, public.dsched_min(i ->> 0) as a, public.dsched_min(i ->> 1) as b
    from ver, jsonb_array_elements(coalesce(ver.week -> extract(isodow from ver.d)::int::text, '[]'::jsonb)) i
  ),
  cut as (
    select doc.d, m as s, m + doc.slot_minutes as e
    from doc, params, generate_series(doc.a, doc.b - doc.slot_minutes, doc.slot_minutes + params.buf) m
  ),
  clinic_day as (
    select days.d, coalesce(
             (select case when sd.closed then '[]'::jsonb else sd.intervals end from public.shop_special_days sd
              where sd.partner_id = params.clinic and sd.on_date = days.d and sd.removed_at is null),
             public.shop_current_week(params.clinic) -> extract(isodow from days.d)::int::text,
             '[]'::jsonb) as intervals
    from days, params where params.clinic is not null
  ),
  timed as (
    select cut.d, cut.s, cut.e,
           (cut.d::timestamp + make_interval(mins => cut.s)) at time zone 'Asia/Kolkata' as st,
           (cut.d::timestamp + make_interval(mins => cut.e)) at time zone 'Asia/Kolkata' as en
    from cut
  )
  select t.st, t.en, tstzrange(t.st, t.en, '[)')
  from timed t, params
  where t.st >= params.notice
    and (p_link is null or (
      exists (select 1 from clinic_day c, jsonb_array_elements(c.intervals) ci
              where c.d = t.d and public.dsched_min(ci ->> 0) <= t.s and t.e <= public.dsched_min(ci ->> 1))
      and not exists (select 1 from public.shop_temporary_closures tc
                      where tc.partner_id = params.clinic and tc.starts_on <= t.d and (tc.ends_on is null or tc.ends_on >= t.d)
                        and (tc.ended_at is null or tc.ended_at > t.st))))
  order by t.st;
$$;
comment on function public.doctor_slots_at(uuid, uuid, date, integer, timestamptz) is 'C7a: the C5b slot computation with an explicit earliest start (doctor_slots passes now + notice; validity checks pass -infinity).';

create or replace function public.doctor_slots(p_doctor uuid, p_link uuid, p_from date, p_days integer)
returns table (starts_at timestamptz, ends_at timestamptz, slot tstzrange)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.doctor_slots_at(p_doctor, p_link, p_from, p_days,
    now() + make_interval(mins => public.shop_setting('doctor_slot_min_notice_minutes', 60)));
$$;

-- A clinic link can take bookings: active and live, both parties listed, visits on, mode offered, booking switch on.
create function public.appointment_bookable(p_link uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.clinic_doctor_links l
    join public.partners cp on cp.id = l.clinic_id
    join public.partners dp on dp.id = l.doctor_id
    where l.id = p_link and l.state = 'active'
      and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)
      and cardinality(public.partner_listing_reasons(cp.application_id)) = 0
      and cardinality(public.partner_listing_reasons(dp.application_id)) = 0
      and not public.clinic_visits_off(l.id)
      and public.dsched_mode_ok(l.doctor_id, false)
      and coalesce((select d.booking_enabled from public.doctor_profiles d where d.partner_id = l.doctor_id), false));
$$;

-- The start is still offered by the doctor's timings and the clinic (ignoring notice and other bookings).
create function public.appointment_slot_valid(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.appointment_bookable(a.link_id)
     and exists (select 1 from public.doctor_slots_at(a.doctor_id, a.link_id, (a.starts_at at time zone 'Asia/Kolkata')::date, 1,
                                                      '-infinity'::timestamptz) s where s.starts_at = a.starts_at)
  from public.appointments a where a.id = p_id;
$$;

-- Free times of a place: slots minus active appointments of the doctor (buffers on both sides).
create function public.doctor_free_slots(p_doctor uuid, p_link uuid, p_from date, p_days integer)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.starts_at, s.ends_at from public.doctor_slots(p_doctor, p_link, p_from, p_days) s
  where not exists (select 1 from public.appointments a where a.doctor_id = p_doctor and public.appointment_active(a.status)
                    and tstzrange(a.starts_at, a.ends_at + make_interval(mins => a.buffer_minutes), '[)')
                        && tstzrange(s.starts_at, s.ends_at + make_interval(mins => public.shop_setting('doctor_slot_buffer_minutes', 0)), '[)'))
  order by s.starts_at;
$$;

create function public.appointment_new_reference()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 characters: no bias
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_out text := 'APT-';
  v_i integer;
begin
  for v_i in 0..7 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, v_i) % 32) + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- The link of a clinic and a doctor, by public references.
create function public.appointment_link(p_clinic_reference text, p_doctor_reference text)
returns public.clinic_doctor_links
language sql
stable
security definer
set search_path = ''
as $$
  select l.* from public.clinic_doctor_links l
  join public.partners cp on cp.id = l.clinic_id
  join public.partners dp on dp.id = l.doctor_id
  where cp.reference = p_clinic_reference and dp.reference = p_doctor_reference and l.state = 'active'
    and p_clinic_reference ~ '^CLN-[A-Z2-9]{6}$' and p_doctor_reference ~ '^DOC-[A-Z2-9]{6}$'
  limit 1;
$$;

revoke execute on function public.appointment_active(text) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_slots_at(uuid, uuid, date, integer, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_bookable(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_slot_valid(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_free_slots(uuid, uuid, date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_new_reference() from public, anon, authenticated, service_role;
revoke execute on function public.appointment_link(text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Patient
-- ---------------------------------------------------------------------------------------------
create function public.book_clinic_appointment(p_profile uuid, p_clinic_reference text, p_doctor_reference text,
  p_starts_at timestamptz, p_expected_fee_paise integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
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
  if v_existing.id is not null then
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
  perform public.write_audit(v_uid, 'appointment.booked', 'appointment', v_id, jsonb_build_object('side', 'patient'));
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'starts_at', v_slot.starts_at, 'fee_paise', v_fee);
end;
$$;
comment on function public.book_clinic_appointment(uuid, text, text, timestamptz, integer) is 'C7a: a signed-in patient books a free time at a clinic for a profile they may book for (pay at the clinic). Gated by clinic_booking_open; caps per account; the guard trigger refuses double booking.';

create function public.cancel_my_appointment(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v public.appointments%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v from public.appointments where id = p_id
    and patient_profile_id in (select public.actable_profile_ids('read'))
  for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status <> 'confirmed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v.starts_at < now() + make_interval(mins => public.shop_setting('patient_cancel_notice_minutes', 120)) then
    raise exception 'too_late' using errcode = 'P0001';
  end if;
  update public.appointments set status = 'cancelled', cancelled_side = 'patient', cancel_code = 'patient_request',
    status_changed_by = v_uid, status_changed_at = clock_timestamp() where id = p_id;
  perform public.write_audit(v_uid, 'appointment.cancelled', 'appointment', p_id, jsonb_build_object('side', 'patient'));
end;
$$;

create function public.my_appointments(p_tab text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_notice integer := public.shop_setting('patient_cancel_notice_minutes', 120);
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if coalesce(p_tab, '') not in ('upcoming', 'past', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by case when p_tab = 'upcoming' then extract(epoch from z.starts_at)
                                                       else -extract(epoch from z.starts_at) end), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object(
      'id', a.id, 'reference', a.reference, 'patient_name', a.patient_name,
      'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                   'speciality', da.type_details ->> 'speciality'),
      'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id),
                                   'address', concat_ws(', ', ca.address_line1, ca.address_line2, ca.city, ca.pincode)),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise, 'payment_mode', a.payment_mode,
      'status', a.status, 'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
      'can_cancel', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice)) as j
    from public.appointments a
    join public.partners dp on dp.id = a.doctor_id join public.partner_applications da on da.id = dp.application_id
    join public.partners cp on cp.id = a.clinic_id join public.partner_applications ca on ca.id = cp.application_id
    where a.patient_profile_id in (select public.actable_profile_ids('read'))
      and case p_tab
            when 'cancelled' then a.status = 'cancelled'
            when 'upcoming' then public.appointment_active(a.status) and a.ends_at > now()
            else a.status <> 'cancelled' and not (public.appointment_active(a.status) and a.ends_at > now()) end
    limit 100) z);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Clinic and doctor
-- ---------------------------------------------------------------------------------------------
-- The status change rules shared by the clinic and the doctor (row already locked by the caller).
create function public.appointment_transition(p_id uuid, p_status text, p_code text, p_side text)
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
  if not ((p_status = 'checked_in' and v.status = 'confirmed' and now() >= v.starts_at - interval '60 minutes' and now() < v_day_end)
       or (p_status = 'completed' and v.status in ('confirmed', 'checked_in') and now() >= v.starts_at and now() < v.starts_at + interval '7 days')
       or (p_status = 'no_show' and v.status = 'confirmed' and now() >= v.starts_at and now() < v.starts_at + interval '7 days')
       or (p_status = 'cancelled' and v.status = 'confirmed' and now() < v.starts_at)) then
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
  perform public.write_audit((select auth.uid()), 'appointment.' || p_status, 'appointment', p_id, jsonb_build_object('side', p_side));
end;
$$;
revoke execute on function public.appointment_transition(uuid, text, text, text) from public, anon, authenticated, service_role;

create function public.set_clinic_appointment_status(p_workspace uuid, p_id uuid, p_status text, p_code text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if coalesce(p_status, '') not in ('checked_in', 'completed', 'no_show', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.appointments where id = p_id and clinic_id = v_clinic.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.appointment_transition(p_id, p_status, p_code, 'clinic');
end;
$$;

create function public.set_doctor_appointment_status(p_workspace uuid, p_id uuid, p_status text, p_code text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if coalesce(p_status, '') not in ('checked_in', 'completed', 'no_show', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.appointments where id = p_id and doctor_id = v_p.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.appointment_transition(p_id, p_status, p_code, 'doctor');
end;
$$;

-- Partner list rows (clinic or doctor view). The phone is hidden appointment_phone_days after the visit, and the
-- name/phone when the booking account asked for deletion.
create function public.appointment_partner_rows(p_clinic uuid, p_doctor uuid, p_from date, p_days integer)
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
      'needs_attention', public.appointment_active(a.status) and a.starts_at > now() and not public.appointment_slot_valid(a.id)) as j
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
revoke execute on function public.appointment_partner_rows(uuid, uuid, date, integer) from public, anon, authenticated, service_role;

create function public.my_clinic_appointments(p_workspace uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return public.appointment_partner_rows(v_clinic.id, null, p_from, p_days);
end;
$$;

create function public.my_doctor_appointments(p_workspace uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  return public.appointment_partner_rows(null, v_p.id, p_from, p_days);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Staff and public
-- ---------------------------------------------------------------------------------------------
create function public.admin_appointment_list(p_status text default null, p_partner uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('partner.clinic.read') or public.has_permission('partner.doctor.read')) then
    perform public.staff_require('partner.clinic.read');
  end if;
  if p_status is not null and p_status not in ('confirmed', 'checked_in', 'completed', 'no_show', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object('id', a.id, 'reference', a.reference,
      'clinic', jsonb_build_object('id', cp.id, 'reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
      'doctor', jsonb_build_object('id', dp.id, 'reference', dp.reference, 'name', public.partner_listing_name(dp.application_id)),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status, 'cancelled_side', a.cancelled_side,
      'needs_attention', public.appointment_active(a.status) and a.starts_at > now() and not public.appointment_slot_valid(a.id)) as j
    from public.appointments a
    join public.partners dp on dp.id = a.doctor_id join public.partners cp on cp.id = a.clinic_id
    where (p_status is null or a.status = p_status) and (p_partner is null or a.clinic_id = p_partner or a.doctor_id = p_partner)
    order by a.starts_at desc limit 200) z);
end;
$$;
comment on function public.admin_appointment_list(text, uuid) is 'C7a: HCQ read-only appointment list (reference, clinic, doctor, times, status, needs_attention); never patient name or phone.';

create function public.admin_set_clinic_booking_open(p_open boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('settings.manage');
  if p_open is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.app_settings set int_value = case when p_open then 1 else 0 end where key = 'clinic_booking_open';
  perform public.write_audit((select auth.uid()), 'staff.setting_changed', 'staff_member', (select auth.uid()),
    jsonb_build_object('fields', jsonb_build_array('clinic_booking_open'), 'to', case when p_open then 'on' else 'off' end));
end;
$$;

create function public.admin_clinic_booking_open()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('settings.manage');
  return public.shop_setting('clinic_booking_open', 0) = 1;
end;
$$;

create function public.directory_free_slots(p_clinic_reference text, p_doctor_reference text, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.clinic_doctor_links;
  v_fee integer;
begin
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb);
  end if;
  v_link := public.appointment_link(p_clinic_reference, p_doctor_reference);
  if v_link.id is null or not public.appointment_bookable(v_link.id) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb);
  end if;
  v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
  if v_fee is null or p_from is null or p_from < public.ist_today()
     or p_days is null or p_days < 1 or p_days > least(14, public.shop_setting('booking_horizon_days', 14)) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb);
  end if;
  return jsonb_build_object('bookable', true, 'fee_paise', v_fee,
    'cancel_notice_minutes', public.shop_setting('patient_cancel_notice_minutes', 120),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                       from public.doctor_free_slots(v_link.doctor_id, v_link.id, p_from, p_days) s
                       where s.starts_at <= now() + make_interval(days => public.shop_setting('booking_horizon_days', 14))), '[]'::jsonb));
end;
$$;
comment on function public.directory_free_slots(text, text, date, integer) is 'C7a: free times of a doctor at a clinic for the booking page (service_role only); bookable false unless booking is open and the link can take bookings.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.book_clinic_appointment(uuid, text, text, timestamptz, integer) from public, anon, authenticated, service_role;
revoke execute on function public.cancel_my_appointment(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_appointments(text) from public, anon, authenticated, service_role;
revoke execute on function public.set_clinic_appointment_status(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.set_doctor_appointment_status(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_appointments(uuid, date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.my_doctor_appointments(uuid, date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.admin_appointment_list(text, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_set_clinic_booking_open(boolean) from public, anon, authenticated, service_role;
revoke execute on function public.admin_clinic_booking_open() from public, anon, authenticated, service_role;
revoke execute on function public.directory_free_slots(text, text, date, integer) from public, anon, authenticated, service_role;
grant execute on function public.book_clinic_appointment(uuid, text, text, timestamptz, integer) to authenticated;
grant execute on function public.cancel_my_appointment(uuid) to authenticated;
grant execute on function public.my_appointments(text) to authenticated;
grant execute on function public.set_clinic_appointment_status(uuid, uuid, text, text) to authenticated;
grant execute on function public.set_doctor_appointment_status(uuid, uuid, text, text) to authenticated;
grant execute on function public.my_clinic_appointments(uuid, date, integer) to authenticated;
grant execute on function public.my_doctor_appointments(uuid, date, integer) to authenticated;
grant execute on function public.admin_appointment_list(text, uuid) to authenticated;
grant execute on function public.admin_set_clinic_booking_open(boolean) to authenticated;
grant execute on function public.admin_clinic_booking_open() to authenticated;
grant execute on function public.directory_free_slots(text, text, date, integer) to service_role;
