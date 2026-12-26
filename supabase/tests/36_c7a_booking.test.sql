-- C7a (docs/specs/clinic-c7a-at-clinic-booking.md §6): booking at a clinic behind the switch; no double booking at
-- database level; caps; snapshots; patient cancel; clinic and doctor transitions; who sees what. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f9a00000-0000-4000-8000-000000000001', 'f9b00000-0000-4000-8000-000000000001', 'c7a.s1@example.test'),
  ('CR', 'f9a00000-0000-4000-8000-000000000002', 'f9b00000-0000-4000-8000-000000000002', 'c7a.cr@example.test'),
  ('OC', 'f9a00000-0000-4000-8000-000000000011', 'f9b00000-0000-4000-8000-000000000011', 'c7a.oc@example.test'),
  ('OD', 'f9a00000-0000-4000-8000-000000000021', 'f9b00000-0000-4000-8000-000000000021', 'c7a.od@example.test'),
  ('PA', 'f9a00000-0000-4000-8000-000000000031', 'f9b00000-0000-4000-8000-000000000031', 'c7a.pa@example.test'),
  ('PB', 'f9a00000-0000-4000-8000-000000000032', 'f9b00000-0000-4000-8000-000000000032', 'c7a.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C7a ' || name, 'active' from u where name in ('S1', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'f9c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C7A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f9c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C7A-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C7a Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c7a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c7a-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant select, insert on u, apps, ids to authenticated;
create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.at(p_days integer, p_time text) returns timestamptz language sql security definer as $$
  select ((public.ist_today() + p_days)::timestamp + p_time::time) at time zone 'Asia/Kolkata' $$;
create function pg_temp.selfp(p_name text) returns uuid language sql security definer as $$
  select patient_profile_id from public.profile_access where account_id = (select id from u where name = p_name) and relationship = 'self' $$;
create function pg_temp.appt(p_ref text) returns public.appointments language sql security definer as $$
  select * from public.appointments where reference = p_ref $$;
create function pg_temp.bookable(p_days integer) returns text language sql security definer as $$
  select public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + p_days, 1) ->> 'bookable' $$;
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;
create function pg_temp.free(p_days integer) returns bigint language sql security definer as $$
  select jsonb_array_length(public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + p_days, 1) -> 'slots')::bigint $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
select pg_temp.as_user('PA');
select public.finish_signup('Test Patient A', false, 'email');
insert into ids select 'dep', public.create_dependent('Test Child A', (current_date - interval '6 years')::date, 'child', null, null, '+919000000077', true);
select pg_temp.as_user('PB');
select public.finish_signup('Test Patient B', false, 'email');
reset role;
update public.partners set profile_state = 'approved' where application_id = pg_temp.app('C');
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x) from (select '[["08:00","20:00"]]'::jsonb x) y;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now());
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x), 30, public.ist_today(), 'active', 'clinic',
  (select id from u where name = 'OC') from public.clinic_doctor_links l, (select '[["09:00","12:00"]]'::jsonb x) y where l.doctor_id = pg_temp.pid('D');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 50000, (select id from u where name = 'OD') from public.clinic_doctor_links l where l.doctor_id = pg_temp.pid('D');
update public.doctor_profiles set booking_enabled = true, booking_set_by = (select id from u where name = 'S1'), booking_set_at = now()
where partner_id = pg_temp.pid('D');
set local role authenticated;

-- Booking -------------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '09:00')), 'P0001', 'booking_closed', 'nothing is bookable until HCQ opens booking');
select is(pg_temp.bookable(1), 'false', 'and no free times are published');
reset role;
update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PB'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '09:00')), 'P0001', 'not_found', 'not for someone else''s profile');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 40000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '09:00')), 'P0001', 'fee_changed', 'the fee shown must still be the fee');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '09:10')), 'P0001', 'slot_taken', 'only a free slot start');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(40, '09:00')), '22023', 'invalid_field:starts_at', 'not beyond the booking horizon');
insert into ids select 'a1', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000) ->> 'id')::uuid;
select ok((select id from ids where name = 'a1') is not null, 'the patient books tomorrow 09:00');
select ok((select (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000) ->> 'id')::uuid)
          = (select id from ids where name = 'a1'), 'a double click returns the same appointment');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '10:00')), 'P0001', 'already_booked', 'one visit per profile per doctor per day');
insert into ids select 'a2', (public.book_clinic_appointment((select id from ids where name = 'dep'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:30'), 50000) ->> 'id')::uuid;
select ok((select id from ids where name = 'a2') is not null, 'a family member is booked separately');
select pg_temp.as_user('PB');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PB'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(1, '09:00')), 'P0001', 'slot_taken', 'a booked time is taken');
reset role;
select is(pg_temp.free(1), 4::bigint, 'free times exclude booked ones');
select throws_ok(format($q$insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
  starts_at, ends_at, fee_paise, fee_id) select 'APT-ZZZZZZZ2', %L, %L, 'X', l.doctor_id, l.clinic_id, l.id, %L, %L, 50000,
  (select id from public.doctor_fees limit 1) from public.clinic_doctor_links l where l.doctor_id = %L$q$,
  pg_temp.selfp('PB'), (select id from u where name = 'PB'), pg_temp.at(1, '09:15'), pg_temp.at(1, '09:45'), pg_temp.pid('D')),
  'P0001', 'slot_taken', 'the database refuses an overlapping appointment even when written directly');
select is((select patient_phone from pg_temp.appt((select reference from public.appointments where id = (select id from ids where name = 'a2')))),
  '+919000000077', 'the dependent''s contact phone is the snapshot');
update public.doctor_profiles set booking_enabled = false where partner_id = pg_temp.pid('D');
select is(pg_temp.bookable(2), 'false', 'bookings switched off: not bookable');
set local role authenticated;
select pg_temp.as_user('PB');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PB'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(2, '09:00')), 'P0001', 'not_bookable', 'nor can it be booked');
reset role;
update public.doctor_profiles set booking_enabled = true where partner_id = pg_temp.pid('D');
update public.app_settings set int_value = 1 where key = 'patient_max_upcoming';
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok(format('select public.book_clinic_appointment(%L, %L, %L, %L, 50000)', pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'),
  pg_temp.at(2, '09:00')), 'P0001', 'limit_reached', 'upcoming appointments per account are capped');
reset role;
update public.app_settings set int_value = 6 where key = 'patient_max_upcoming';
set local role authenticated;

-- Reads -------------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select is(jsonb_array_length(public.my_appointments('upcoming')), 2, 'the patient sees both upcoming visits');
select is(public.my_appointments('upcoming') -> 0 ->> 'can_cancel', 'true', 'and may cancel them');
select pg_temp.as_user('PB');
select is(jsonb_array_length(public.my_appointments('upcoming')), 0, 'another account sees none');
select pg_temp.as_user('OC');
select is((select count(*) from jsonb_array_elements(public.my_clinic_appointments(pg_temp.app('C'), pg_temp.today(), 7)) e
           where e ->> 'patient_name' = 'Test Patient A' and e ? 'patient_phone'), 1::bigint, 'the clinic sees name and phone');
select pg_temp.as_user('CR');
select ok(not (public.admin_appointment_list(null, null) -> 0 ?| array['patient_name', 'patient_phone']), 'HCQ staff never see patient details');
select throws_ok('select public.admin_set_clinic_booking_open(false)', 'P0001', 'not_authorised', 'a clinic reviewer cannot switch booking');

-- Transitions ---------------------------------------------------------------------------------------
select pg_temp.as_user('OC');
select throws_ok(format('select public.set_clinic_appointment_status(%L, %L, ''checked_in'')', pg_temp.app('C'), (select id from ids where name = 'a2')),
  'P0001', 'invalid_transition', 'no check-in a day early');
select throws_ok(format('select public.set_clinic_appointment_status(%L, %L, ''cancelled'', ''because'')', pg_temp.app('C'), (select id from ids where name = 'a2')),
  '22023', 'invalid_field:code', 'cancel needs a known reason code');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''cancelled'', ''clinic_closed'')', pg_temp.app('C'), (select id from ids where name = 'a2')),
  'the clinic cancels with a reason code');
select pg_temp.as_user('PA');
select throws_ok(format('select public.cancel_my_appointment(%L)', (select id from ids where name = 'a2')), 'P0001', 'already_decided',
  'already cancelled');
select lives_ok(format('select public.cancel_my_appointment(%L)', (select id from ids where name = 'a1')), 'the patient cancels in time');
reset role;
-- A visit an hour ago and one in 30 minutes (written directly).
insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id)
select r, pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'Test Patient A', l.doctor_id, l.clinic_id, l.id, s, s + interval '30 minutes', 50000,
  (select id from public.doctor_fees limit 1)
from public.clinic_doctor_links l, (values ('APT-PASTPAST', now() - interval '61 minutes'), ('APT-SOONSOON', now() + interval '30 minutes')) x(r, s)
where l.doctor_id = pg_temp.pid('D');
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok(format('select public.cancel_my_appointment(%L)', (pg_temp.appt('APT-SOONSOON')).id), 'P0001', 'too_late',
  'not within two hours of the visit');
select pg_temp.as_user('OD');
select throws_ok(format('select public.set_doctor_appointment_status(%L, %L, ''cancelled'', ''clinic_closed'')', pg_temp.app('D'),
  (pg_temp.appt('APT-SOONSOON')).id), '22023', 'invalid_field:code', 'a doctor cancels only as unavailable or other');
select lives_ok(format('select public.set_doctor_appointment_status(%L, %L, ''no_show'')', pg_temp.app('D'), (pg_temp.appt('APT-PASTPAST')).id),
  'the doctor marks a past visit as no-show');
select throws_ok(format('select public.set_doctor_appointment_status(%L, %L, ''completed'')', pg_temp.app('D'), (pg_temp.appt('APT-PASTPAST')).id),
  'P0001', 'invalid_transition', 'a no-show stays a no-show');
select pg_temp.as_user('OC');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''checked_in'')', pg_temp.app('C'), (pg_temp.appt('APT-SOONSOON')).id),
  'the clinic marks a patient arrived');
reset role;
select is((select count(*) from public.audit_log where action like 'appointment.%' and (metadata::text like '%Test Patient%' or metadata::text like '%+91%')),
  0::bigint, 'audit rows carry no personal data');
-- BP0a (OD-12): booking events reach the staff viewer, but never with the patient as the actor.
set local role authenticated;
select pg_temp.as_user('S1');
select ok(exists (select 1 from public.admin_audit_page(p_action => 'appointment.booked'))
  and not exists (select 1 from public.admin_audit_page(p_limit => 100) where action like 'appointment.%'
                  and actor_id in (select id from u where name in ('PA', 'PB'))),
  'appointment events reach the staff viewer without the patient');
reset role;
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and (routine_name like '%appointment%' or routine_name like '%booking%' or routine_name like '%free_slots%')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
