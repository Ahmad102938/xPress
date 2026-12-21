-- C7b-1 (docs/specs/clinic-c7b1-front-desk-and-reschedule.md §6): Clinic Staff reach appointments only; owner/admin
-- helpers refuse them; patients reschedule all-or-nothing. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f9a00000-0000-4000-8000-000000000001', 'f9b00000-0000-4000-8000-000000000001', 'c7a.s1@example.test'),
  ('CR', 'f9a00000-0000-4000-8000-000000000002', 'f9b00000-0000-4000-8000-000000000002', 'c7a.cr@example.test'),
  ('OC', 'f9a00000-0000-4000-8000-000000000011', 'f9b00000-0000-4000-8000-000000000011', 'c7a.oc@example.test'),
  ('OD', 'f9a00000-0000-4000-8000-000000000021', 'f9b00000-0000-4000-8000-000000000021', 'c7a.od@example.test'),
  ('PA', 'f9a00000-0000-4000-8000-000000000031', 'f9b00000-0000-4000-8000-000000000031', 'c7a.pa@example.test'),
  ('PB', 'f9a00000-0000-4000-8000-000000000032', 'f9b00000-0000-4000-8000-000000000032', 'c7a.pb@example.test'),
  ('ST', 'f9a00000-0000-4000-8000-000000000041', 'f9b00000-0000-4000-8000-000000000041', 'c7b1.st@example.test');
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
create function pg_temp.apptid(p_id uuid) returns public.appointments language sql security definer as $$
  select * from public.appointments where id = p_id $$;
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


reset role;
update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
set local role authenticated;

-- Clinic Staff ----------------------------------------------------------------------------------
select pg_temp.as_user('OC');
select throws_ok(format('select public.clinic_invite_staff(%L, ''c7b1.st@example.test'', ''owner'')', pg_temp.app('C')), 'P0001', 'invalid_input',
  'only admin or staff roles can be invited');
select isnt(public.clinic_invite_staff(pg_temp.app('C'), 'c7b1.st@example.test', 'clinic_staff'), null, 'the owner invites front-desk staff');
select pg_temp.as_user('ST');
select lives_ok(format('select public.respond_clinic_invite((select (i ->> ''id'')::uuid from jsonb_array_elements(public.my_team_state() -> ''invitations'') i), true)'),
  'the staff member accepts');
select is(public.my_team_state() -> 'memberships' -> 0 ->> 'role', 'clinic_staff', 'and is a Clinic Staff member');
select pg_temp.as_user('PA');
insert into ids select 'v1', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000) ->> 'id')::uuid;
insert into ids select 'v2', (public.book_clinic_appointment((select id from ids where name = 'dep'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '10:00'), 50000) ->> 'id')::uuid;
select pg_temp.as_user('ST');
select is(jsonb_array_length(public.my_clinic_appointments(pg_temp.app('C'), pg_temp.today(), 7)), 2, 'staff see the appointments');
select throws_ok(format('select public.my_clinic_appointments(%L, %L, 7)', pg_temp.app('C'), pg_temp.today() + 20), 'P0001', 'invalid_field:from',
  'staff see two weeks at most');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''cancelled'', ''patient_request'')', pg_temp.app('C'), (select id from ids where name = 'v2')),
  'staff cancel a visit with a reason code');
select throws_ok(format('select public.my_clinic_profile(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'staff cannot read the clinic profile');
select throws_ok(format('select public.clinic_team(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'nor the team');
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'nor the listing status');
select throws_ok(format('select public.my_location_requests(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'nor the location requests');
select throws_ok(format('select public.request_location_change(%L, 23.2, 77.4, ''Moved'', ''x'')', pg_temp.app('C')), 'P0001', 'not_found',
  'nor ask to move the pin');
select throws_ok(format('select public.my_clinic_doctor_schedules(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'nor doctor timings');
select throws_ok(format('select public.my_clinic_doctor_links(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'nor doctor links');
select is(public.clinic_logo_readable('any/path.png'), false, 'nor clinic logo files');
select pg_temp.as_user('ST');
select lives_ok(format('select public.leave_clinic(%L)', pg_temp.app('C')), 'staff can leave the clinic');
select throws_ok(format('select public.my_clinic_appointments(%L, %L, 7)', pg_temp.app('C'), pg_temp.today()), 'P0001', 'not_found',
  'and then see nothing');

-- Reschedule --------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select is(public.my_appointments('upcoming') -> 0 ->> 'can_reschedule', 'true', 'the visit can be moved');
select throws_ok(format('select public.reschedule_my_appointment(%L, %L, 50000)', (select id from ids where name = 'v1'), pg_temp.at(1, '09:00')),
  'P0001', 'no_change', 'not to the same time');
insert into ids select 'v3', (public.reschedule_my_appointment((select id from ids where name = 'v1'), pg_temp.at(1, '11:00'), 50000) ->> 'id')::uuid;
select ok((select id from ids where name = 'v3') <> (select id from ids where name = 'v1'), 'the visit moves to a new booking');
select is((select cancel_code from pg_temp.apptid((select id from ids where name = 'v1'))),
  'rescheduled', 'the old one is cancelled as rescheduled');
select is((public.reschedule_my_appointment((select id from ids where name = 'v1'), pg_temp.at(1, '11:00'), 50000) ->> 'id')::uuid,
  (select id from ids where name = 'v3'), 'a double click returns the moved visit');
insert into ids select 'v4', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(2, '10:00'), 50000) ->> 'id')::uuid;
select throws_ok(format('select public.reschedule_my_appointment(%L, %L, 50000)', (select id from ids where name = 'v3'), pg_temp.at(2, '10:00')),
  'P0001', 'already_booked', 'a move onto another visit of the same doctor is refused');
select is((select status from pg_temp.apptid((select id from ids where name = 'v3'))),
  'confirmed', 'and the visit stays where it was');
select throws_ok(format('select public.reschedule_my_appointment(%L, %L, 40000)', (select id from ids where name = 'v3'), pg_temp.at(3, '10:00')),
  'P0001', 'fee_changed', 'the fee shown must still be the fee');
select pg_temp.as_user('PB');
select throws_ok(format('select public.reschedule_my_appointment(%L, %L, 50000)', (select id from ids where name = 'v3'), pg_temp.at(3, '10:00')),
  'P0001', 'not_found', 'not someone else''s visit');
reset role;
select is((select count(*) from public.appointments where status = 'confirmed' and patient_profile_id = pg_temp.selfp('PA')), 2::bigint,
  'the patient still has exactly two visits');
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and routine_name in ('clinic_invite_staff', 'reschedule_my_appointment', 'appointment_book_internal')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
