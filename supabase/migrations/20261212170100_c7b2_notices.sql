-- C7b-2 booking notices and flagging (docs/specs/clinic-c7b2-booking-notices.md §6 is the build contract). In-app
-- notices for clinics (all active members), doctors and patients; flagging future visits when a link ends or a
-- party is suspended. Rows hold no names, phones or text: kinds plus the visit reference only.
-- Needs 20261212170000_c7b2_enums.sql. Replaced: partner_notifications_validate (20261207120300),
-- appointment_book_internal (20261212160000), cancel_my_appointment, appointment_transition, admin_appointment_list
-- (20261212150000), end_clinic_doctor_link, admin_end_clinic_doctor_link (20261212110000).
-- Rollback: drop the table, column, trigger and new functions; restore the replaced bodies.

alter table public.appointments add column attention_at timestamptz;
comment on column public.appointments.attention_at is 'C7b-2: when the visit was first flagged (its link ended or a party was suspended). Set once.';

create table public.patient_notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users (id) on delete restrict,
  appointment_id uuid not null references public.appointments (id) on delete restrict,
  kind text not null check (kind in ('cancelled_by_clinic', 'cancelled_by_doctor', 'needs_attention')),
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
comment on table public.patient_notifications is 'C7b-2: in-app notices for the account that booked a visit. No text and no names; the app reads the visit through the account''s own access.';
create index patient_notifications_account_idx on public.patient_notifications (account_id, created_at desc);
alter table public.patient_notifications enable row level security;
revoke all on public.patient_notifications from public, anon, authenticated, service_role;
create policy patient_notifications_select_own on public.patient_notifications for select to authenticated
  using (account_id = (select auth.uid()));
create trigger patient_notifications_no_delete before delete on public.patient_notifications
  for each row execute function public.reject_mutation();

create or replace function public.partner_notifications_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- C7b-2: appointment notices carry only the visit reference; every other kind keeps {} or {change_kind}.
  if new.kind::text like 'appointment\_%' then
    if jsonb_typeof(new.params) <> 'object' or (select array_agg(k) from jsonb_object_keys(new.params) k) is distinct from array['reference']
       or coalesce(new.params ->> 'reference', '') !~ '^APT-[A-Z2-9]{8}$' then
      raise exception 'invalid_field:params' using errcode = '22023';
    end if;
  elsif jsonb_typeof(new.params) <> 'object' or octet_length(new.params::text) > 512
     or exists (select 1 from jsonb_object_keys(new.params) k where k <> 'change_kind')
     or (new.params ? 'change_kind' and (jsonb_typeof(new.params -> 'change_kind') <> 'string'
         or not (new.params ->> 'change_kind' = any (enum_range(null::public.shop_change_kind)::text[])))) then
    raise exception 'invalid_field:params' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.user_id, new.partner_id, new.kind, new.params, new.created_at)
     is distinct from (old.user_id, old.partner_id, old.kind, old.params, old.created_at) then
    raise exception 'invalid_field:read_at' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Fan-out (internal)
-- ---------------------------------------------------------------------------------------------
-- Partner notices for one visit: the clinic's active members and/or the doctor (never p_skip).
create function public.appointment_partner_notice(p_id uuid, p_kind public.partner_notification_kind, p_clinic boolean, p_doctor boolean)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.partner_notifications (user_id, partner_id, kind, params)
  select distinct m.user_id, a.clinic_id, p_kind, jsonb_build_object('reference', a.reference)
  from public.appointments a join public.partner_members m on m.partner_id = a.clinic_id and m.status = 'active'
  where a.id = p_id and p_clinic and m.user_id is not null
  union
  select p.owner_user_id, a.doctor_id, p_kind, jsonb_build_object('reference', a.reference)
  from public.appointments a join public.partners p on p.id = a.doctor_id
  where a.id = p_id and p_doctor;
$$;

create function public.appointment_notify(p_id uuid, p_event text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.appointments%rowtype;
begin
  select * into v from public.appointments where id = p_id;
  if v.id is null then
    return;
  end if;
  if p_event = 'booked' then
    perform public.appointment_partner_notice(p_id, 'appointment_booked', true, true);
  elsif p_event = 'moved' then
    perform public.appointment_partner_notice(p_id, 'appointment_moved', true, true);
  elsif p_event = 'cancelled' and v.cancel_code is distinct from 'rescheduled' then
    if v.cancelled_side = 'patient' then
      perform public.appointment_partner_notice(p_id, 'appointment_cancelled', true, true);
    elsif v.cancelled_side = 'clinic' then
      perform public.appointment_partner_notice(p_id, 'appointment_cancelled', false, true);
      insert into public.patient_notifications (account_id, appointment_id, kind) values (v.booked_by, p_id, 'cancelled_by_clinic');
    elsif v.cancelled_side = 'doctor' then
      perform public.appointment_partner_notice(p_id, 'appointment_cancelled', true, false);
      insert into public.patient_notifications (account_id, appointment_id, kind) values (v.booked_by, p_id, 'cancelled_by_doctor');
    end if;
  end if;
end;
$$;
comment on function public.appointment_notify(uuid, text) is 'C7b-2: internal. One notice per event: booked/moved to the clinic members and the doctor; a cancellation to the other parties by side (rescheduled and hcq cancellations notify nobody).';

-- Flags future confirmed visits once and tells the patient and the parties (never p_skip, a suspended party).
create function public.appointment_flag(p_where_link uuid, p_where_partner uuid, p_skip uuid)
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

create function public.appointment_flag_for_link(p_link uuid)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$ select public.appointment_flag(p_link, null, null); $$;

create function public.partner_applications_flag_suspended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
begin
  select id into v_partner from public.partners where application_id = new.id and partner_type in ('clinic', 'independent_doctor');
  if v_partner is not null then
    perform public.appointment_flag(null, v_partner, v_partner);
  end if;
  return null;
end;
$$;
create trigger partner_applications_flag_suspended after update of status on public.partner_applications
  for each row when (old.status is distinct from new.status and new.status = 'suspended')
  execute function public.partner_applications_flag_suspended();

revoke execute on function public.appointment_partner_notice(uuid, public.partner_notification_kind, boolean, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_notify(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_flag(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.appointment_flag_for_link(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.partner_applications_flag_suspended() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Replaced write paths
-- ---------------------------------------------------------------------------------------------
create or replace function public.appointment_book_internal(p_profile uuid, p_clinic_reference text, p_doctor_reference text,
  p_starts_at timestamptz, p_expected_fee_paise integer, p_idempotent boolean, p_action text, p_request uuid)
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
  if v_existing.id is not null and not p_idempotent then
    raise exception 'already_booked' using errcode = 'P0001';  -- C7b-1: a move onto an existing visit is refused
  end if;
  if v_existing.id is not null and p_idempotent then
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
  -- C7b-2: one notice per event, only after a real insert (never on the double-click return path).
  perform public.appointment_notify(v_id, case when p_action = 'appointment.rescheduled' then 'moved' else 'booked' end);
  perform public.write_audit(v_uid, p_action, 'appointment', v_id,
    case when p_request is null then jsonb_build_object('side', 'patient')
         else jsonb_build_object('side', 'patient', 'request_id', p_request) end);
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'starts_at', v_slot.starts_at, 'fee_paise', v_fee);
end;
$$;

create or replace function public.cancel_my_appointment(p_id uuid)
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
  perform public.appointment_notify(p_id, 'cancelled');  -- C7b-2
  perform public.write_audit(v_uid, 'appointment.cancelled', 'appointment', p_id, jsonb_build_object('side', 'patient'));
end;
$$;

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
  if p_status = 'cancelled' then
    perform public.appointment_notify(p_id, 'cancelled');  -- C7b-2
  end if;
  perform public.write_audit((select auth.uid()), 'appointment.' || p_status, 'appointment', p_id, jsonb_build_object('side', p_side));
end;
$$;

create or replace function public.end_clinic_doctor_link(p_workspace uuid, p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_side text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_l := public.link_for_party(p_workspace, p_id);
  select side into v_side from public.link_party(p_workspace);
  if v_l.state <> 'active' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.link_write_cap();
  update public.clinic_doctor_links set state = 'ended', ended_by = v_uid, ended_at = clock_timestamp(),
    ended_side = v_side, end_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.ended', 'clinic_doctor_link', p_id, jsonb_build_object('side', v_side));
  perform public.appointment_flag_for_link(p_id);  -- C7b-2
end;
$$;

create or replace function public.admin_end_clinic_doctor_link(p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_l := public.link_staff_lock(p_id);
  if v_l.state <> 'active' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.clinic_doctor_links set state = 'ended', ended_by = v_uid, ended_at = clock_timestamp(),
    ended_side = 'hcq', end_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.ended', 'clinic_doctor_link', p_id, jsonb_build_object('side', 'hcq'));
  perform public.appointment_flag_for_link(p_id);  -- C7b-2
end;
$$;

create or replace function public.admin_appointment_list(p_status text default null, p_partner uuid default null)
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
  if p_status is not null and p_status not in ('confirmed', 'checked_in', 'completed', 'no_show', 'cancelled', 'attention') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.flag desc, z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, x.flag, jsonb_build_object('id', a.id, 'reference', a.reference,
      'clinic', jsonb_build_object('id', cp.id, 'reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
      'doctor', jsonb_build_object('id', dp.id, 'reference', dp.reference, 'name', public.partner_listing_name(dp.application_id)),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status, 'cancelled_side', a.cancelled_side,
      'needs_attention', x.flag) as j
    from public.appointments a
    join public.partners dp on dp.id = a.doctor_id join public.partners cp on cp.id = a.clinic_id
    cross join lateral (select public.appointment_active(a.status) and a.starts_at > now()
                          and (a.attention_at is not null or not public.appointment_slot_valid(a.id)) as flag) x
    where (p_status is null or (p_status = 'attention' and x.flag) or a.status = p_status)
      and (p_partner is null or a.clinic_id = p_partner or a.doctor_id = p_partner)
    order by x.flag desc, a.starts_at desc limit 200) z);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Readers
-- ---------------------------------------------------------------------------------------------
create function public.my_workspace_notifications(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_party record;
  v_since timestamptz := '-infinity';
begin
  if (select partner_type from public.partners where application_id = p_workspace) = 'clinic' then
    v_party := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
    select coalesce(m.responded_at, m.created_at) into v_since from public.partner_members m
    where m.partner_id = v_party.id and m.user_id = v_uid and m.status = 'active' and m.role <> 'owner';
    v_since := coalesce(v_since, '-infinity');
  else
    v_party := public.doctor_owner_record(p_workspace);
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.created_at desc, z.id desc), '[]'::jsonb) from (
    select n.id, n.created_at, jsonb_build_object('id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'read_at', n.read_at,
      'reference', n.params ->> 'reference', 'starts_at', a.starts_at, 'status', a.status) as j
    from public.partner_notifications n
    left join public.appointments a on a.reference = n.params ->> 'reference'
    where n.partner_id = v_party.id and n.user_id = v_uid and n.created_at >= v_since
    order by n.created_at desc, n.id desc limit 50) z);
end;
$$;

create function public.mark_workspace_notifications_read(p_workspace uuid, p_ids uuid[] default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_party record;
begin
  if (select partner_type from public.partners where application_id = p_workspace) = 'clinic' then
    v_party := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
  else
    v_party := public.doctor_owner_record(p_workspace);
  end if;
  if p_ids is not null and cardinality(p_ids) > 100 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.partner_notifications n set read_at = now()
  where n.partner_id = v_party.id and n.user_id = (select auth.uid()) and n.read_at is null and (p_ids is null or n.id = any (p_ids));
end;
$$;

create function public.my_patient_notifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.created_at desc, z.id desc), '[]'::jsonb) from (
    select n.id, n.created_at, jsonb_build_object('id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'read_at', n.read_at,
      'reference', a.reference, 'starts_at', a.starts_at,
      'doctor_name', public.partner_listing_name(dp.application_id), 'clinic_name', public.partner_listing_name(cp.application_id)) as j
    from public.patient_notifications n
    join public.appointments a on a.id = n.appointment_id
    join public.partners dp on dp.id = a.doctor_id join public.partners cp on cp.id = a.clinic_id
    where n.account_id = (select auth.uid()) and a.patient_profile_id in (select public.actable_profile_ids('read'))
    order by n.created_at desc, n.id desc limit 50) z);
end;
$$;

create function public.my_patient_unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.patient_notifications n join public.appointments a on a.id = n.appointment_id
  where n.account_id = (select auth.uid()) and n.read_at is null and a.patient_profile_id in (select public.actable_profile_ids('read'));
$$;

create function public.mark_patient_notifications_read(p_ids uuid[] default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_ids is not null and cardinality(p_ids) > 100 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.patient_notifications n set read_at = now()
  where n.account_id = (select auth.uid()) and n.read_at is null and (p_ids is null or n.id = any (p_ids));
end;
$$;

revoke execute on function public.my_workspace_notifications(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.mark_workspace_notifications_read(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.my_patient_notifications() from public, anon, authenticated, service_role;
revoke execute on function public.my_patient_unread_count() from public, anon, authenticated, service_role;
revoke execute on function public.mark_patient_notifications_read(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.my_workspace_notifications(uuid) to authenticated;
grant execute on function public.mark_workspace_notifications_read(uuid, uuid[]) to authenticated;
grant execute on function public.my_patient_notifications() to authenticated;
grant execute on function public.my_patient_unread_count() to authenticated;
grant execute on function public.mark_patient_notifications_read(uuid[]) to authenticated;
