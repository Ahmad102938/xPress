-- DP3 (docs/specs/doctor-dp3-booking-on-page.md): a short hold on one visit time; free times, booking and the overlap
-- guard respect it; each day says open, full, over or closed. The doctor works the same hours at two clinics. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fca00000-0000-4000-8000-000000000001', 'fcb00000-0000-4000-8000-000000000001', 'dp3.s1@example.test'),
  ('CR', 'fca00000-0000-4000-8000-000000000002', 'fcb00000-0000-4000-8000-000000000002', 'dp3.cr@example.test'),
  ('OC', 'fca00000-0000-4000-8000-000000000011', 'fcb00000-0000-4000-8000-000000000011', 'dp3.oc@example.test'),
  ('OE', 'fca00000-0000-4000-8000-000000000012', 'fcb00000-0000-4000-8000-000000000012', 'dp3.oe@example.test'),
  ('OD', 'fca00000-0000-4000-8000-000000000021', 'fcb00000-0000-4000-8000-000000000021', 'dp3.od@example.test'),
  ('PA', 'fca00000-0000-4000-8000-000000000031', 'fcb00000-0000-4000-8000-000000000031', 'dp3.pa@example.test'),
  ('PB', 'fca00000-0000-4000-8000-000000000032', 'fcb00000-0000-4000-8000-000000000032', 'dp3.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'DP3 ' || name, 'active' from u where name in ('S1', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'fcc00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"DP3-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('E', 'fcc00000-0000-4000-8000-000000000003', 'OE', 'clinic',
   '{"clinic_registration_number":"DP3-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fcc00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"DP3-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'DP3 Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'dp3.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/dp3-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OE', 'OD');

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
update public.partners set profile_state = 'approved' where application_id in (pg_temp.app('C'), pg_temp.app('E'));
insert into public.shop_hours_versions (partner_id, week)
select c, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x)
from (select '[["00:00","24:00"]]'::jsonb x) y, unnest(array[pg_temp.pid('C'), pg_temp.pid('E')]) c;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now()),
  (pg_temp.pid('E'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OE'), (select id from u where name = 'OD'), now());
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
create function pg_temp.hold(p_clinic text, p_days integer, p_time text) returns jsonb language sql as $$
  select public.hold_clinic_slot(pg_temp.ref(p_clinic), pg_temp.ref('D'), pg_temp.at(p_days, p_time)) $$;
create function pg_temp.book(p_who text, p_clinic text, p_days integer, p_time text) returns jsonb language sql as $$
  select public.book_clinic_appointment(pg_temp.selfp(p_who), pg_temp.ref(p_clinic), pg_temp.ref('D'), pg_temp.at(p_days, p_time), 50000) $$;
create function pg_temp.is_free(p_clinic text, p_days integer, p_time text) returns boolean language sql security definer as $$
  select exists (select 1 from jsonb_array_elements(public.directory_free_slots(pg_temp.ref(p_clinic), pg_temp.ref('D'),
    public.ist_today() + p_days, 1) -> 'slots') s where (s ->> 'starts_at')::timestamptz = pg_temp.at(p_days, p_time)) $$;
create function pg_temp.state(p_days integer) returns text language sql security definer as $$
  select public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + p_days, 1) -> 'days' -> 0 ->> 'state' $$;
create function pg_temp.holds() returns bigint language sql security definer as $$ select count(*) from public.slot_holds $$;
create function pg_temp.expire() returns void language sql security definer as $$
  update public.slot_holds set expires_at = clock_timestamp() - interval '1 second' $$;
create function pg_temp.forget_limits() returns void language sql security definer as $$ delete from public.rate_limits $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Closed to every API role ----------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.slot_holds'::regclass), 'RLS is on');
select is((select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete']) p
           where has_table_privilege(r, 'public.slot_holds', p)), 0::bigint, 'no API role can touch the table');
select ok(not has_function_privilege('anon', 'public.hold_clinic_slot(text, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.my_slot_hold()', 'execute'), 'signed-out visitors cannot hold');
select ok(not has_function_privilege('authenticated', 'public.slot_holds_cleanup()', 'execute')
  and not has_function_privilege('authenticated', 'public.doctor_day_states(uuid, uuid, date, integer)', 'execute'), 'helpers stay internal');
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);
select throws_ok('select pg_temp.hold(''C'', 1, ''09:00'')', 'P0001', 'not_authenticated', 'no session, no hold');

-- Holding ---------------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
create temporary table h1 on commit drop as select pg_temp.hold('C', 1, '09:00') as j;
select ok((select (j ->> 'expires_at')::timestamptz between clock_timestamp() + interval '4 minutes' and clock_timestamp() + interval '5 minutes' from h1),
  'a hold lasts five minutes');
select is(pg_temp.hold('C', 1, '09:00') ->> 'expires_at', (select j ->> 'expires_at' from h1), 'the same time again is not extended');
select is(public.my_slot_hold() ->> 'clinic_reference', pg_temp.ref('C'), 'the patient sees their own hold');
select is(jsonb_array_length(public.my_appointments('upcoming')), 0, 'a hold is not a visit');
select pg_temp.as_user('PB');
select ok(not pg_temp.is_free('C', 1, '09:00'), 'a held time is not free for another account');
select ok(not pg_temp.is_free('E', 1, '09:00'), 'nor at the doctor''s other clinic');
select ok(pg_temp.is_free('C', 1, '09:30'), 'the next time still is');
select is(public.my_slot_hold(), null, 'another account''s hold is never shown');
select is(pg_temp.hold('C', 1, '09:00'), '{"refused": "slot_taken"}'::jsonb, 'another account cannot hold it');
select throws_ok('select pg_temp.book(''PB'', ''C'', 1, ''09:00'')', 'P0001', 'slot_taken', 'nor book it');
select throws_ok('select pg_temp.book(''PB'', ''E'', 1, ''09:00'')', 'P0001', 'slot_taken', 'nor at the other clinic');
reset role;
select throws_ok(format($q$insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
  starts_at, ends_at, fee_paise, fee_id) select 'APT-ZZZZZZZ3', %L, %L, 'X', l.doctor_id, l.clinic_id, l.id, %L, %L, 50000,
  (select id from public.doctor_fees limit 1) from public.clinic_doctor_links l where l.clinic_id = %L$q$,
  pg_temp.selfp('PB'), (select id from u where name = 'PB'), pg_temp.at(1, '09:15'), pg_temp.at(1, '09:45'), pg_temp.pid('E')),
  'P0001', 'slot_taken', 'the table itself refuses a visit over someone''s hold');
set local role authenticated;

-- One per account, consumed by its own booking only -----------------------------------------------------
select pg_temp.as_user('PA');
select ok(pg_temp.hold('C', 1, '10:00') ? 'expires_at', 'choosing another time holds that one');
select is(pg_temp.holds(), 1::bigint, 'and frees the first');
select ok(pg_temp.book('PA', 'C', 2, '09:00') ? 'id', 'booking a different time');
select is(pg_temp.holds(), 1::bigint, 'leaves the hold alone');
select ok(pg_temp.book('PA', 'C', 1, '10:00') ? 'id', 'the held time is booked by its holder');
select is(pg_temp.holds(), 0::bigint, 'which ends the hold');

-- Expiry ----------------------------------------------------------------------------------------------
select ok(pg_temp.hold('C', 3, '09:00') ? 'expires_at', 'a hold on day three');
select pg_temp.expire();
select is(public.my_slot_hold(), null, 'an expired hold is gone for its owner');
select ok(pg_temp.book('PA', 'C', 3, '09:00') ? 'id', 'who can still book while the time is free');
select ok(pg_temp.hold('C', 4, '09:00') ? 'expires_at', 'another hold');
select pg_temp.expire();
select pg_temp.as_user('PB');
select ok(pg_temp.book('PB', 'E', 4, '09:00') ? 'id', 'an expired hold blocks nobody');
select pg_temp.as_user('PA');
select throws_ok('select pg_temp.book(''PA'', ''C'', 4, ''09:00'')', 'P0001', 'slot_taken', 'and its owner is told the time is taken');

-- Refusals count --------------------------------------------------------------------------------------
select pg_temp.forget_limits();
select is((select count(*) from generate_series(1, 6) g where pg_temp.hold('C', 4, '09:00') = '{"refused": "slot_taken"}'), 6::bigint,
  'six refused attempts for one doctor');
select is(pg_temp.hold('C', 5, '09:00'), '{"refused": "rate_limited"}'::jsonb, 'use up the hour''s holds for that doctor');
select pg_temp.forget_limits();
reset role;
update public.doctor_profiles set booking_enabled = false where partner_id = pg_temp.pid('D');
set local role authenticated;
select is(pg_temp.hold('C', 5, '09:00'), '{"refused": "not_bookable"}'::jsonb, 'a doctor who is not bookable cannot be held');
reset role;
update public.doctor_profiles set booking_enabled = true where partner_id = pg_temp.pid('D');

-- What a day says -------------------------------------------------------------------------------------
select is(pg_temp.state(5), 'open', 'a day with a free time is open');
insert into public.doctor_leave (doctor_id, starts_on, ends_on, created_by)
values (pg_temp.pid('D'), pg_temp.today() + 6, pg_temp.today() + 6, (select id from u where name = 'OD'));
select is(pg_temp.state(6), 'closed', 'leave reads as closed, never as leave');
insert into public.slot_holds (account_id, doctor_id, link_id, starts_at, ends_at, expires_at)
select (select id from u where name = 'OE'), l.doctor_id, l.id, pg_temp.at(5, '09:00'), pg_temp.at(5, '12:00'), now() + interval '5 minutes'
from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
select is(pg_temp.state(5), 'full', 'every time taken or held: full');
update public.app_settings set int_value = 10080 where key = 'doctor_slot_min_notice_minutes';
select is(pg_temp.state(3), 'over', 'times that are too soon to book: over');
update public.app_settings set int_value = 60 where key = 'doctor_slot_min_notice_minutes';
update public.slot_holds set expires_at = now() - interval '2 hours';
select is(public.slot_holds_cleanup(), 2, 'the daily job deletes old rows (both expired holds)');
update public.app_settings set int_value = 0 where key = 'clinic_booking_open';
set local role authenticated;
select throws_ok('select pg_temp.hold(''C'', 5, ''10:00'')', 'P0001', 'booking_closed', 'nothing can be held while booking is closed');
select * from finish();
rollback;
