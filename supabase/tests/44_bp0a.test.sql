-- BP0a (docs/specs/booking-bp0a.md §6, §8.1): lock modes, status windows from settings, the booking-open check,
-- per-place bookability, doctor location, patient reasons, the masked audit viewer and the doctor booking state.
-- Two-connection concurrency is covered by apps/web/e2e-auth/booking-concurrency.spec.ts. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
update public.app_settings set int_value = 0 where key = 'clinic_booking_open';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'b0a00000-0000-4000-8000-000000000001', 'b0a10000-0000-4000-8000-000000000001', 'bp0a.s1@example.test'),
  ('OC', 'b0a00000-0000-4000-8000-000000000011', 'b0a10000-0000-4000-8000-000000000011', 'bp0a.oc@example.test'),
  ('OD', 'b0a00000-0000-4000-8000-000000000021', 'b0a10000-0000-4000-8000-000000000021', 'bp0a.od@example.test'),
  ('OE', 'b0a00000-0000-4000-8000-000000000022', 'b0a10000-0000-4000-8000-000000000022', 'bp0a.oe@example.test'),
  ('OG', 'b0a00000-0000-4000-8000-000000000023', 'b0a10000-0000-4000-8000-000000000023', 'bp0a.og@example.test'),
  ('PA', 'b0a00000-0000-4000-8000-000000000031', 'b0a10000-0000-4000-8000-000000000031', 'bp0a.pa@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name = 'PA';
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'BP0a ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'b0a20000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"BP0A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'b0a20000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Lock Order","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"BP0A-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'b0a20000-0000-4000-8000-000000000003', 'OE', 'independent_doctor',
   '{"full_name":"Dr No Clinic","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"BP0A-REG-E","state_medical_council":"MP","consult_mode":"at_clinic"}'),
  ('G', 'b0a20000-0000-4000-8000-000000000004', 'OG', 'independent_doctor',
   '{"full_name":"Dr Online Only","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"BP0A-REG-G","state_medical_council":"MP","consult_mode":"online"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'BP0a Test ' || a.name, '+9196970000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'bp0a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name,
  case a.name when 'C' then 'Bhopal' else 'Indore' end, 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/bp0a-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OE', 'OG');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant select, insert on u, apps, ids to authenticated;
create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated',
      'aal', case when p_name = 'S1' then 'aal2' else 'aal1' end,
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.uid(p_name text) returns uuid language sql as $$ select id from u where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.lref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
select pg_temp.as_user('PA');
select public.finish_signup('Test Patient Lock', false, 'email');
reset role;
update public.partners set profile_state = 'approved' where application_id = pg_temp.app('C');
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x) from (select '[["00:00","24:00"]]'::jsonb x) y;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', pg_temp.uid('OC'), pg_temp.uid('OD'), now());
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x), 30, public.ist_today(), 'active', 'clinic',
  pg_temp.uid('OC') from public.clinic_doctor_links l, (select '[["00:00","23:30"]]'::jsonb x) y where l.doctor_id = pg_temp.pid('D');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 50000, pg_temp.uid('OD') from public.clinic_doctor_links l where l.doctor_id = pg_temp.pid('D');
update public.doctor_profiles set booking_enabled = true, booking_set_by = pg_temp.uid('S1'), booking_set_at = now()
where partner_id = pg_temp.pid('D');
-- Visits placed directly (booking refuses past times): soon (+30 min), past (-5 days), old (-10 days).
insert into ids select 'link', id from public.clinic_doctor_links where doctor_id = pg_temp.pid('D');
create function pg_temp.visit(p_ref text, p_starts timestamptz) returns uuid language sql security definer as $$
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
    starts_at, ends_at, fee_paise, fee_id)
  select p_ref, pa.patient_profile_id, pa.account_id, 'Test Patient Lock', pg_temp.pid('D'), pg_temp.pid('C'), l.id,
    p_starts, p_starts + interval '30 minutes', 50000, f.id
  from public.profile_access pa, public.clinic_doctor_links l, public.doctor_fees f
  where pa.account_id = pg_temp.uid('PA') and pa.relationship = 'self' and l.doctor_id = pg_temp.pid('D') and f.link_id = l.id
  returning id $$;
insert into ids values ('soon', pg_temp.visit('APT-BPZASOON', now() + interval '30 minutes')),
  ('past', pg_temp.visit('APT-BPZAPAST', now() - interval '5 days')),
  ('old', pg_temp.visit('APT-BPZAOLDV', now() - interval '10 days'));
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
create function pg_temp.allowed(p_target text, p_visit text) returns boolean language sql security definer as $$
  select public.appointment_status_allowed(a.status, p_target, a.starts_at) from public.appointments a where a.id = pg_temp.id(p_visit) $$;
create function pg_temp.set(p_key text, p_value integer) returns void language sql security definer as $$
  update public.app_settings set int_value = p_value where key = p_key $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Settings and locks (B5, B6) -------------------------------------------------------------------------
select is((select count(*)::int from public.app_settings where (key, int_value) in
  (('appointment_checkin_before_minutes', 60), ('appointment_outcome_days', 7), ('appointment_partner_cancel_before_minutes', 0))),
  3, 'the three window settings are seeded with the old fixed values');
select ok(pg_get_functiondef('public.partner_lock(uuid)'::regprocedure) like '%for no key update%',
  'partner_lock takes FOR NO KEY UPDATE (foreign-key checks no longer wait on it)');
select ok(pg_get_functiondef('public.appointments_guard()'::regprocedure) like '%for no key update%'
  and pg_get_functiondef('public.appointments_guard()'::regprocedure) not like '% for update;%',
  'the booking guard takes the same lock as partner_lock');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('partner_lock', 'appointments_guard', 'reschedule_my_appointment', 'appointment_flag',
    'clinic_flag_future', 'account_deletion_flag_visits', 'appointment_transition', 'appointment_partner_rows', 'admin_audit_page',
    'directory_free_slots', 'directory_places', 'directory_row', 'my_clinic_doctor_links', 'booking_open',
    'admin_doctor_booking_state', 'appointment_status_allowed')
    and not (coalesce(p.proconfig, '{}') @> array['search_path=""'])), null,
  'every replaced or new function keeps search_path = ''''');
select ok(position('partner_lock(a.doctor_id)' in pg_get_functiondef('public.visit_move_internal(uuid, timestamptz, integer, integer)'::regprocedure))
  < position('for update' in pg_get_functiondef('public.visit_move_internal(uuid, timestamptz, integer, integer)'::regprocedure)),
  'reschedule locks the doctor before the appointment row');
select ok(position('partner_lock(p_where_partner)' in pg_get_functiondef('public.appointment_flag(uuid, uuid, uuid)'::regprocedure)) > 0,
  'flagging by partner locks that partner first');

-- Status windows (B6) -----------------------------------------------------------------------------------
select ok(pg_temp.allowed('checked_in', 'soon'), 'check-in opens 60 minutes before by default');
select ok(not pg_temp.allowed('completed', 'soon'), 'a visit cannot be completed before it starts');
select ok(pg_temp.allowed('cancelled', 'soon'), 'a partner may cancel before the start by default');
select ok(pg_temp.allowed('completed', 'past') and pg_temp.allowed('no_show', 'past'), 'outcomes are open 5 days after the start');
select ok(not pg_temp.allowed('completed', 'old') and not pg_temp.allowed('no_show', 'old'), 'outcomes close after 7 days');
select pg_temp.set('appointment_checkin_before_minutes', 15);
select ok(not pg_temp.allowed('checked_in', 'soon'), 'check-in follows the setting (15 minutes)');
select pg_temp.set('appointment_checkin_before_minutes', -5);
select ok(not pg_temp.allowed('checked_in', 'soon'), 'a negative check-in setting is clamped to 0');
select pg_temp.set('appointment_checkin_before_minutes', 60);
select pg_temp.set('appointment_outcome_days', 30);
select ok(not pg_temp.allowed('completed', 'old'), 'outcome days are clamped below the statement close (8 days)');
select pg_temp.set('appointment_outcome_days', 3);
select ok(not pg_temp.allowed('completed', 'past'), 'outcome days follow the setting (3 days)');
select pg_temp.set('appointment_outcome_days', 7);
select pg_temp.set('appointment_partner_cancel_before_minutes', 60);
select ok(not pg_temp.allowed('cancelled', 'soon'), 'the partner cancel notice follows the setting');
select pg_temp.set('appointment_partner_cancel_before_minutes', 0);
select ok(not pg_temp.allowed('teleported', 'soon'), 'an unknown target is never allowed');

set local role authenticated;
select pg_temp.as_user('OC');
reset role;
select pg_temp.set('appointment_checkin_before_minutes', 15);
set local role authenticated;
select throws_ok(format('select public.set_clinic_appointment_status(%L, %L, ''checked_in'')', pg_temp.app('C'), pg_temp.id('soon')),
  'P0001', 'invalid_transition', 'the clinic status change uses the setting');
reset role;
select pg_temp.set('appointment_checkin_before_minutes', 60);
set local role authenticated;
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''checked_in'')', pg_temp.app('C'), pg_temp.id('soon')),
  'with the default the clinic marks the patient arrived');
reset role;

-- 8 days, not 7: a visit 30 minutes from now is tomorrow's when this runs just before midnight.
create temporary table rows_ on commit drop as
select r from jsonb_array_elements(public.appointment_partner_rows(pg_temp.pid('C'), null, public.ist_today() - 6, 8)) r;
select is((select r ->> 'can_complete' from rows_ where r ->> 'reference' = 'APT-BPZASOON'), 'false',
  'partner rows say when a status button is allowed (not before the start)');
select is((select r ->> 'can_no_show' from rows_ where r ->> 'reference' = 'APT-BPZAPAST'), 'true',
  'partner rows: no-show allowed 5 days after');
select is((select count(*)::int from rows_ where r ? 'can_check_in' and r ? 'can_complete' and r ? 'can_no_show' and r ? 'can_cancel'),
  (select count(*)::int from rows_), 'every partner row carries the four can_* keys');

-- The booking-open check (B1) ---------------------------------------------------------------------------
select is(public.booking_open(), false, 'booking_open() is false while the switch is closed');
select is((public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today(), 1)) ->> 'reason', 'closed',
  'closed switch: the slots read says closed');
select pg_temp.set('clinic_booking_open', 1);
select is(public.booking_open(), true, 'booking_open() follows the switch');
select ok(not has_function_privilege('anon', 'public.booking_open()', 'execute')
  and has_function_privilege('authenticated', 'public.booking_open()', 'execute')
  and has_function_privilege('service_role', 'public.booking_open()', 'execute'),
  'booking_open() is for signed-in users and the web server, never anon');
select is((public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + 1, 1)) ->> 'bookable', 'true',
  'an open, bookable link offers slots');
select ok(not ((public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + 1, 1)) ? 'reason'),
  'a bookable answer carries no reason');
select is((public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today(), 99)) ->> 'reason', 'bad_range',
  'too many days: bad_range');
select is((public.directory_places(pg_temp.lref('D')) -> 'clinics' -> 0 ->> 'bookable'), 'true',
  'the doctor page marks the clinic bookable');
select is((public.directory_places(pg_temp.lref('C')) -> 'doctors' -> 0 ->> 'bookable'), 'true',
  'the clinic page marks the doctor bookable');
update public.doctor_profiles set booking_enabled = false where partner_id = pg_temp.pid('D');
select is((public.directory_places(pg_temp.lref('D')) -> 'clinics' -> 0 ->> 'bookable'), 'false',
  'HCQ''s doctor switch off: the place shows but is not bookable (no Book button)');
select is((public.directory_places(pg_temp.lref('D')) -> 'clinics' -> 0 ->> 'fee_paise'), '50000', 'the fee still shows');
select is((public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + 1, 1)) ->> 'reason', 'not_bookable',
  'doctor switch off: the slots read says not_bookable');
set local role authenticated;
select pg_temp.as_user('OC');
select is((public.my_clinic_doctor_links(pg_temp.app('C')) -> 'links' -> 0 ->> 'can_take_bookings'), 'false',
  'the clinic sees the link cannot take bookings while the doctor switch is off');
reset role;
update public.doctor_profiles set booking_enabled = true where partner_id = pg_temp.pid('D');
set local role authenticated;
select is((public.my_clinic_doctor_links(pg_temp.app('C')) -> 'links' -> 0 ->> 'can_take_bookings'), 'true',
  'the clinic sees the link can take bookings');
reset role;

-- Doctor location (B2) ----------------------------------------------------------------------------------
select is(public.directory_row(pg_temp.app('D'), false) ->> 'location', 'clinics', 'a linked doctor is shown at their clinics');
select is(public.directory_row(pg_temp.app('D'), false) -> 'clinic_cities', '["Bhopal"]'::jsonb,
  'clinic cities, not the registration city (Indore)');
select is(public.directory_row(pg_temp.app('D'), false) ->> 'city', 'Indore', 'city stays as before for older web builds');
select is(public.directory_row(pg_temp.app('E'), false) ->> 'location', 'registered', 'no live clinic: the registered address');
select ok(not (public.directory_row(pg_temp.app('E'), false) ? 'clinic_cities'), 'no clinic cities key without clinics');
select is(public.directory_row(pg_temp.app('G'), false) ->> 'location', 'online', 'an online-only doctor shows no place');

-- Audit viewer (B4, OD-12) --------------------------------------------------------------------------------
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata) values
  (pg_temp.uid('PA'), 'appointment.booked', 'appointment', pg_temp.id('past'), '{"side":"patient"}'),
  (pg_temp.uid('PA'), 'appointment.cancelled', 'appointment', pg_temp.id('old'), '{"side":"patient"}'),
  (pg_temp.uid('OC'), 'appointment.completed', 'appointment', pg_temp.id('past'), '{"side":"clinic"}'),
  (pg_temp.uid('S1'), 'clinic_lifecycle.closed', 'partner', pg_temp.pid('C'), '{"side":"hcq"}');
set local role authenticated;
select pg_temp.as_user('S1');
select is((select count(*)::int from public.admin_audit_page(p_action => 'appointment.booked') where subject_id = pg_temp.id('past')), 1,
  'booking events reach the staff viewer');
select is((select count(*)::int from public.admin_audit_page(p_limit => 100) where action like 'appointment.%' and actor_id = pg_temp.uid('PA')), 0,
  'the patient is never shown as the actor');
select is((select count(*)::int from public.admin_audit_page(p_actor => pg_temp.uid('PA'))), 0,
  'filtering by a patient finds nothing');
select is((select actor_id from public.admin_audit_page(p_action => 'appointment.completed') where subject_id = pg_temp.id('past')),
  pg_temp.uid('OC'), 'a clinic''s own status change keeps its actor');
select is((select actor_id from public.admin_audit_page(p_action => 'clinic_lifecycle.closed') where subject_id = pg_temp.pid('C')),
  pg_temp.uid('S1'), 'clinic lifecycle events are visible with their actor');
select throws_ok($$ select * from public.admin_audit_page(p_action => 'consent.recorded') $$, 'P0001', 'invalid_input',
  'patient sign-up consents stay out of the viewer');

-- Doctor booking state (B10.2) ----------------------------------------------------------------------------
select is((public.admin_doctor_booking_state(pg_temp.pid('D')) -> 'places' -> 0 ->> 'bookable'), 'true',
  'staff see that patients can book the doctor at the clinic');
select ok((public.admin_doctor_booking_state(pg_temp.pid('D')) -> 'places' -> 0 ->> 'first_block') is null, 'nothing blocks it');
reset role;
update public.doctor_profiles set booking_enabled = false where partner_id = pg_temp.pid('D');
set local role authenticated;
select is((public.admin_doctor_booking_state(pg_temp.pid('D')) -> 'places' -> 0 ->> 'first_block'), 'doctor_switch_off',
  'the first block names the doctor switch');
select pg_temp.as_user('PA');
select throws_ok(format('select public.admin_doctor_booking_state(%L)', pg_temp.pid('D')), 'P0001', 'not_authorised',
  'non-staff cannot read the doctor booking state');
reset role;
select ok(not has_function_privilege('anon', 'public.admin_doctor_booking_state(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.admin_doctor_booking_state(uuid)', 'execute'),
  'the doctor booking state is staff-only (authenticated + permission)');

select * from finish();
rollback;
