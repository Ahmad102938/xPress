-- C7b-1 front desk (Clinic Staff) and rescheduling (docs/specs/clinic-c7b1-front-desk-and-reschedule.md §6 is the
-- build contract). A clinic_staff role that reaches appointments only; owner/admin-only narrowing of four helpers
-- that admitted any member; book_clinic_appointment body moved into appointment_book_internal; patient reschedule.
-- Replaced (latest bodies): partner_members_validate, clinic_cancel_invite, leave_clinic, clinic_member_role
-- (20261211130000), partner_location_owner (20261211130000), clinic_logo_readable (20261211180000),
-- set_clinic_appointment_status, my_clinic_appointments, my_appointments, book_clinic_appointment (20261212150000).
-- Rollback: restore those bodies; drop the new functions; staff rows end as 'removed'.

alter table public.appointments drop constraint appointments_cancel_code_check;
alter table public.appointments add constraint appointments_cancel_code_check
  check (cancel_code in ('patient_request', 'doctor_unavailable', 'clinic_closed', 'other', 'rescheduled'));

create or replace function public.partner_members_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role not in ('owner', 'clinic_admin', 'clinic_staff') then raise exception 'invalid_field:role' using errcode = '22023'; end if;
  if new.status not in ('invited', 'active', 'declined', 'cancelled', 'removed', 'left') then
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  if new.invited_email is not null and (new.invited_email <> lower(new.invited_email)
     or new.invited_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(new.invited_email) > 254) then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if new.role = 'owner' and (new.status <> 'active' or new.user_id is null) then
    raise exception 'invalid_field:status' using errcode = '22023';  -- the owner row is always active
  end if;
  if new.role in ('clinic_admin', 'clinic_staff') and new.invited_email is null then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if (new.status = 'invited' and new.user_id is not null) or (new.status = 'active' and new.user_id is null) then
    raise exception 'invalid_field:user_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.role <> old.role
     or new.invited_email is distinct from old.invited_email
     or (old.user_id is not null and new.user_id is distinct from old.user_id)
     or old.status in ('declined', 'cancelled', 'removed', 'left')) then
    raise exception 'invalid_field:partner_id' using errcode = '22023';  -- identity fixed; ended rows are final
  end if;
  return new;
end;
$$;

create or replace function public.clinic_member_role(p_workspace uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.partners p
  join public.partner_applications a on a.id = p.application_id
  join public.partner_members m on m.partner_id = p.id
  where p.application_id = p_workspace and p.partner_type = 'clinic' and a.status = 'approved'
    and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'clinic_admin');  -- C7b-1: never clinic_staff
$$;

create or replace function public.partner_location_owner(p_application uuid)
returns public.partner_listings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- L2: the caller's workspace id is the application id (clinics) or the shop record id (shops).
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where (l.application_id = p_application or l.partner_id = p_application) and a.owner_user_id = v_uid;
  -- C2a: an active clinic owner or admin, by the clinic's application id only.
  if v_l.application_id is null and exists (
       select 1 from public.partners p join public.partner_members m on m.partner_id = p.id
       where p.application_id = p_application and p.partner_type = 'clinic' and m.user_id = v_uid and m.status = 'active' and m.role in ('owner', 'clinic_admin')) then  -- C7b-1
    select l.* into v_l from public.partner_listings l where l.application_id = p_application;
  end if;
  if v_l.application_id is null or v_l.partner_type not in ('shop', 'clinic') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select a.status from public.partner_applications a where a.id = v_l.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  return v_l;
end;
$$;

create or replace function public.clinic_logo_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_files f
    join public.partners p on p.id = f.partner_id and p.partner_type = 'clinic'
    join public.partner_members m on m.partner_id = p.id
    where f.storage_path = p_name and f.purpose = 'logo' and f.deleted_at is null and f.state = 'uploaded'
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'clinic_admin')  -- C7b-1
  );
$$;

create function public.clinic_invite_staff(p_workspace uuid, p_email text, p_role text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if coalesce(p_role, '') not in ('clinic_admin', 'clinic_staff') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if public.clinic_member_role(p_workspace) <> 'owner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_email = public.my_confirmed_email()
     or exists (select 1 from public.partner_members m where m.partner_id = v_p.id and m.status in ('invited', 'active')
                and (m.invited_email = v_email
                     or m.user_id in (select u.id from auth.users u where lower(u.email) = v_email))) then
    raise exception 'already_invited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.partner_members m where m.partner_id = v_p.id and m.status in ('invited', 'active'))
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_team_max'), 10) then
    raise exception 'team_full' using errcode = 'P0001';
  end if;
  perform public.clinic_team_rate(v_p.id);
  insert into public.partner_members (partner_id, invited_email, role, status, invited_by, invited_at)
  values (v_p.id, v_email, p_role, 'invited', v_uid, now())
  returning id into v_id;
  perform public.write_audit(v_uid, 'clinic_team.invited', 'partner', v_p.id, jsonb_build_object('role', p_role));
  return v_id;
end;
$$;
comment on function public.clinic_invite_staff(uuid, text, text) is 'C7b-1: the clinic owner invites a clinic admin or a Clinic Staff (front desk) member by email; same checks as clinic_invite_member.';
revoke execute on function public.clinic_invite_staff(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.clinic_invite_staff(uuid, text, text) to authenticated;

create or replace function public.clinic_cancel_invite(p_workspace uuid, p_member uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_role text;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if public.clinic_member_role(p_workspace) <> 'owner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  update public.partner_members set status = 'cancelled', ended_by = v_uid, ended_at = now()
  where id = p_member and partner_id = v_p.id and status = 'invited'
  returning role into v_role;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.write_audit(v_uid, 'clinic_team.cancelled', 'partner', v_p.id, jsonb_build_object('role', v_role));  -- C7b-1: the row's role
end;
$$;

create or replace function public.leave_clinic(p_workspace uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_m public.partner_members%rowtype;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
  perform public.partner_lock(v_p.id);
  select * into v_m from public.partner_members where partner_id = v_p.id and user_id = v_uid and status = 'active' for update;
  if v_m.role = 'owner' then
    raise exception 'cannot_remove_owner' using errcode = 'P0001';
  end if;
  update public.partner_members set status = 'left', ended_by = v_uid, ended_at = now() where id = v_m.id;
  perform public.write_audit(v_uid, 'clinic_team.left', 'partner', v_p.id, jsonb_build_object('role', v_m.role));
end;
$$;

create or replace function public.set_clinic_appointment_status(p_workspace uuid, p_id uuid, p_status text, p_code text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
  if coalesce(p_status, '') not in ('checked_in', 'completed', 'no_show', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.appointments where id = p_id and clinic_id = v_clinic.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.appointment_transition(p_id, p_status, p_code, 'clinic');
end;
$$;

create or replace function public.my_clinic_appointments(p_workspace uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
  -- C7b-1: front-desk staff see yesterday to two weeks ahead only.
  if not exists (select 1 from public.partner_members m where m.partner_id = v_clinic.id and m.user_id = (select auth.uid())
                 and m.status = 'active' and m.role in ('owner', 'clinic_admin'))
     and (p_from is null or p_from < public.ist_today() - 1 or p_from > public.ist_today() + 13) then
    raise exception 'invalid_field:from' using errcode = 'P0001';
  end if;
  return public.appointment_partner_rows(v_clinic.id, null, p_from, p_days);
end;
$$;

create or replace function public.my_appointments(p_tab text)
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
      'can_cancel', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice),
      -- C7b-1
      'can_reschedule', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice)
        and public.shop_setting('clinic_booking_open', 0) = 1 and public.appointment_bookable(a.link_id)
        and a.patient_profile_id in (select public.actable_profile_ids('book'))) as j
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

create function public.appointment_book_internal(p_profile uuid, p_clinic_reference text, p_doctor_reference text,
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
  perform public.write_audit(v_uid, p_action, 'appointment', v_id,
    case when p_request is null then jsonb_build_object('side', 'patient')
         else jsonb_build_object('side', 'patient', 'request_id', p_request) end);
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'starts_at', v_slot.starts_at, 'fee_paise', v_fee);
end;
$$;
revoke execute on function public.appointment_book_internal(uuid, text, text, timestamptz, integer, boolean, text, uuid) from public, anon, authenticated, service_role;

create or replace function public.book_clinic_appointment(p_profile uuid, p_clinic_reference text, p_doctor_reference text,
  p_starts_at timestamptz, p_expected_fee_paise integer)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.appointment_book_internal(p_profile, p_clinic_reference, p_doctor_reference, p_starts_at, p_expected_fee_paise,
    true, 'appointment.booked', null);
$$;

create function public.reschedule_my_appointment(p_id uuid, p_new_starts_at timestamptz, p_expected_fee_paise integer)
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
comment on function public.reschedule_my_appointment(uuid, timestamptz, integer) is 'C7b-1: the patient moves a booked visit to another free time with the same doctor at the same clinic (same notice as cancel); all or nothing.';
revoke execute on function public.reschedule_my_appointment(uuid, timestamptz, integer) from public, anon, authenticated, service_role;
grant execute on function public.reschedule_my_appointment(uuid, timestamptz, integer) to authenticated;
