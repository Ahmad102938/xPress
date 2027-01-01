-- VID1 (docs/specs/consult-video-livekit.md): online bookings, who may join and when, the waiting room, provider events,
-- connected-time arithmetic, results and the job. Everything is synthetic and rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u select n, gen_random_uuid(), gen_random_uuid(), 'vid1.' || lower(n) || '@example.test' from unnest(array['S1','OC','OD','OE','PA','PB']) n;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'VID1 staff', 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid default gen_random_uuid(), owner text, ptype text, details jsonb) on commit drop;
insert into apps (name, owner, ptype, details) values
  ('C', 'OC', 'clinic', '{"clinic_registration_number":"VID1-C","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'OD', 'independent_doctor', '{"full_name":"Dr Video One","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"VID1-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'OE', 'independent_doctor', '{"full_name":"Dr Video Two","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"VID1-E","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round, business_name, business_mobile, business_email,
  address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1, 'VID1 ' || a.name, '+9196970000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'vid1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony', 'Bhopal', 'MP', '462001', a.details from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end, u.id::text || '/vid1.pdf',
  'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now() from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source) select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OE');
update public.partner_applications set status = 'approved', reviewed_at = now() where id in (select id from apps);
update public.partners set profile_state = 'approved' where application_id = (select id from apps where name = 'C');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal2',
    'session_id', (select sid from u where name = p_name))::text, true) $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$ select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.selfp(p_name text) returns uuid language sql security definer as $$
  select patient_profile_id from public.profile_access where account_id = (select id from u where name = p_name) and relationship = 'self' $$;
grant select on u, apps to authenticated, service_role, anon;
set local role authenticated;
select pg_temp.as_user('PA'); select public.finish_signup('Test Patient A', false, 'email');
select pg_temp.as_user('PB'); select public.finish_signup('Test Patient B', false, 'email');
reset role;

insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
select pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now();
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) select pg_temp.pid('D'), null, 40000, (select id from u where name = 'OD');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) select pg_temp.pid('D'), id, 50000, (select id from u where name = 'OD') from public.clinic_doctor_links where doctor_id = pg_temp.pid('D');

-- One online booking of patient A with doctor D, 30 minutes long; its consultation id.
create function pg_temp.online(p_start timestamptz, p_status text default 'confirmed') returns uuid language plpgsql security definer as $$
declare v uuid;
begin
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, payment_mode, starts_at, ends_at, fee_paise, fee_id, status, cancelled_side, cancel_code)
  values (public.appointment_new_reference(), pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'Test Patient A', pg_temp.pid('D'), 'online', 'prepaid',
    p_start, p_start + interval '30 minutes', 40000, (select id from public.doctor_fees where doctor_id = pg_temp.pid('D') and link_id is null), p_status,
    case when p_status = 'cancelled' then 'hcq' end, case when p_status = 'cancelled' then 'other' end) returning id into v;
  return (select id from public.consultations where appointment_id = v);
end $$;
create function pg_temp.c(p_id uuid) returns public.consultations language sql security definer as $$ select * from public.consultations where id = p_id $$;
create function pg_temp.appt(p_id uuid) returns public.appointments language sql security definer as $$
  select a.* from public.appointments a join public.consultations c on c.appointment_id = a.id where c.id = p_id $$;

-- Shape of an online booking ------------------------------------------------------------------------------------------------
create temporary table k (name text primary key, id uuid) on commit drop;
grant select, insert on k to authenticated, service_role, anon;
insert into k values ('now', pg_temp.online(date_trunc('minute', now()) + interval '5 minutes'));
create function pg_temp.k(p_name text) returns uuid language sql security definer as $$ select id from k where name = p_name $$;
select isnt(pg_temp.k('now'), null, 'an online booking gets its consultation');
select is((select count(*) from public.consultations), 1::bigint, 'exactly one');
select matches((pg_temp.c(pg_temp.k('now'))).room_name, '^r_[0-9a-f]{32}$', 'the room name is random');
select ok((pg_temp.c(pg_temp.k('now'))).room_name not like '%' || replace(pg_temp.k('now')::text, '-', '') || '%', 'and not our id');
select throws_ok($$ insert into public.consultations (appointment_id) select appointment_id from public.consultations limit 1 $$, '23505', null, 'a booking cannot have two consultations');
select throws_ok($$ update public.appointments set clinic_id = pg_temp.pid('C') where mode = 'online' $$, '22023', null, 'an online booking cannot move to a clinic');
select throws_ok($$ update public.appointments set mode = 'clinic' where mode = 'online' $$, '22023', null, 'the mode is frozen');
select throws_ok($$ insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, starts_at, ends_at, fee_paise, fee_id)
  select public.appointment_new_reference(), pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'X', pg_temp.pid('D'), 'online', now() + interval '9 days', now() + interval '9 days 30 minutes', 1, id
  from public.doctor_fees where link_id is null limit 1 $$, '23514', null, 'an online booking is prepaid');
select throws_ok($$ insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, starts_at, ends_at, fee_paise, fee_id)
  select public.appointment_new_reference(), pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'X', pg_temp.pid('D'), now() + interval '9 days', now() + interval '9 days 30 minutes', 1, id
  from public.doctor_fees where link_id is null limit 1 $$, '23514', null, 'a clinic booking still needs its clinic');
create function pg_temp.clinic_visit(p_start timestamptz, p_who text) returns uuid language sql security definer as $$
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id)
  select public.appointment_new_reference(), pg_temp.selfp(p_who), (select id from u where name = p_who), 'Test Patient', l.doctor_id, l.clinic_id, l.id, p_start, p_start + interval '30 minutes', 50000, f.id
  from public.clinic_doctor_links l join public.doctor_fees f on f.link_id = l.id where l.doctor_id = pg_temp.pid('D') returning id $$;
select throws_ok($$ select pg_temp.clinic_visit((pg_temp.appt(pg_temp.k('now'))).starts_at, 'PB') $$, 'P0001', 'slot_taken', 'an online booking blocks the doctor''s clinic time');
select lives_ok($$ select pg_temp.clinic_visit(now() + interval '3 hours', 'PB') $$, 'another time is free');

-- Clinic readers and writers keep to clinic rows ------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('PA');
select is(public.my_appointments('upcoming'), '[]'::jsonb, 'the clinic list does not show an online booking');
select throws_ok($$ select public.my_appointment_detail((pg_temp.appt(pg_temp.k('now'))).id) $$, 'P0001', 'not_found', 'nor the visit page');
select throws_ok($$ select public.cancel_my_appointment((pg_temp.appt(pg_temp.k('now'))).id) $$, 'P0001', 'wrong_mode', 'it cannot be cancelled as a clinic visit');
select throws_ok($$ select public.reschedule_my_appointment((pg_temp.appt(pg_temp.k('now'))).id, now() + interval '2 days', 40000) $$, 'P0001', 'wrong_mode', 'nor moved');
select pg_temp.as_user('OD');
select throws_ok($$ select public.set_doctor_appointment_status((select id from apps where name = 'D'), (pg_temp.appt(pg_temp.k('now'))).id, 'completed') $$, 'P0001', 'wrong_mode', 'the doctor cannot mark it as a clinic visit');
select is(jsonb_array_length(public.my_workspace_appointment_list((select id from apps where name = 'D'), 'upcoming', null) -> 'rows'), 1, 'the doctor''s clinic list holds the clinic visit only');
select throws_ok($$ select public.my_workspace_appointment((select id from apps where name = 'D'), (pg_temp.appt(pg_temp.k('now'))).reference) $$, 'P0001', 'not_found', 'nor the doctor''s visit page');
reset role;
insert into k values ('flag', pg_temp.online(now() + interval '20 days'));
select lives_ok($$ select public.appointment_flag(null, pg_temp.pid('D'), pg_temp.pid('D')) $$, 'flagging a doctor''s visits copes with online rows');
select is((pg_temp.appt(pg_temp.k('flag'))).attention_at, null, 'and leaves them alone');

-- Row level security -----------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('PA');
select is((select count(*) from (select id from public.consultations) x), 2::bigint, 'the patient sees their consultations');
select throws_ok('select room_name from public.consultations', '42501', null, 'but not the room');
select throws_ok('select needs_review from public.consultations', '42501', null, 'nor HCQ''s flag');
select throws_ok($$ update public.consultations set status = 'ended' $$, '42501', null, 'and cannot change them');
select throws_ok($$ insert into public.consultation_events (consultation_id, type, actor_role, source, occurred_at) values (pg_temp.k('now'), 'joined', 'patient', 'server', now()) $$, '42501', null, 'nor write events');
select pg_temp.as_user('PB');
select is((select count(*) from (select id from public.consultations) x), 0::bigint, 'another patient sees none');
select pg_temp.as_user('OD');
select is((select count(*) from (select id from public.consultations) x), 2::bigint, 'the doctor sees theirs');
select pg_temp.as_user('OE');
select is((select count(*) from (select id from public.consultations) x), 0::bigint, 'another doctor sees none');
select pg_temp.as_user('OC');
select is((select count(*) from (select id from public.consultations) x), 0::bigint, 'the linked clinic sees none');
select pg_temp.as_user('S1');
select is((select count(*) from (select id from public.consultations) x), 0::bigint, 'staff see none in the table');
select is((select count(*) from (select id from public.consultation_events) x), 0::bigint, 'nor any event');
set local role anon;
select throws_ok('select id from public.consultations', '42501', null, 'visitors have no access');
set local role service_role;
select throws_ok('select id from public.consultation_events', '42501', null, 'the server key has no table access either');

-- Who may join, and when -------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('PB');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'patient') $$, 'P0001', 'not_found', 'another patient cannot join');
select throws_ok($$ select public.consultation_state(pg_temp.k('now'), 'patient') $$, 'P0001', 'not_found', 'nor look');
select throws_ok($$ select public.consultation_check_in(pg_temp.k('now'), 'patient', 'PA_x', true, true) $$, 'P0001', 'not_found', 'nor check in');
select pg_temp.as_user('OE');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'doctor') $$, 'P0001', 'not_found', 'another doctor cannot join');
select throws_ok($$ select public.consultation_admit(pg_temp.k('now')) $$, 'P0001', 'not_found', 'nor admit');
select throws_ok($$ select public.consultation_end(pg_temp.k('now')) $$, 'P0001', 'not_found', 'nor end');
select pg_temp.as_user('PA');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'doctor') $$, 'P0001', 'not_found', 'the patient cannot act as the doctor');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'admin') $$, 'P0001', 'not_found', 'there is no third side');
select throws_ok($$ select public.consultation_join(gen_random_uuid(), 'patient') $$, 'P0001', 'not_found', 'a missing one looks the same');
set local role anon;
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'patient') $$, '42501', null, 'signed-out callers are refused');
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'patient') $$, 'P0001', 'not_authenticated', 'a session without a user too');
reset role;
insert into k values ('early', pg_temp.online(now() + interval '60 minutes')), ('late', pg_temp.online(now() - interval '5 hours')), ('gone', pg_temp.online(now() + interval '4 minutes', 'cancelled'));
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok($$ select public.consultation_join(pg_temp.k('early'), 'patient') $$, 'P0001', 'too_early', 'not before the window');
select throws_ok($$ select public.consultation_join(pg_temp.k('late'), 'patient') $$, 'P0001', 'too_late', 'not after it');
select throws_ok($$ select public.consultation_join(pg_temp.k('gone'), 'patient') $$, 'P0001', 'not_confirmed', 'not for a cancelled booking');
reset role;
-- Exact edges, with the rule's own function and a fixed clock offset.
select is(public.consultation_opens_at('2027-01-05 10:00+05:30'), '2027-01-05 09:50+05:30'::timestamptz, 'the window opens 10 minutes before');
select is(public.consultation_closes_at('2027-01-05 10:30+05:30'), '2027-01-05 10:45+05:30'::timestamptz, 'and closes 15 minutes after the end');
update public.app_settings set int_value = 30 where key = 'online_after_minutes';
select is(public.consultation_closes_at('2027-01-05 10:30+05:30'), '2027-01-05 11:00+05:30'::timestamptz, 'the grace period is a setting');
update public.app_settings set int_value = 15 where key = 'online_after_minutes';
update public.partner_applications set status = 'suspended' where id = (select id from apps where name = 'D');
set local role authenticated;
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'patient') $$, 'P0001', 'doctor_unavailable', 'the patient cannot join a suspended doctor');
select pg_temp.as_user('OD');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'doctor') $$, 'P0001', 'doctor_unavailable', 'a suspended doctor cannot join');
reset role;
update public.partner_applications set status = 'approved' where id = (select id from apps where name = 'D');

-- Waiting room and admission ----------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OD');
select throws_ok($$ select public.consultation_admit(pg_temp.k('now')) $$, 'P0001', 'patient_not_waiting', 'nobody to admit yet');
select throws_ok($$ select public.consultation_end(pg_temp.k('now')) $$, 'P0001', 'too_early', 'the doctor cannot end it before the patient had a chance');
select is(public.consultation_join(pg_temp.k('now'), 'doctor') ->> 'state', 'ready', 'the doctor may open the room');
select pg_temp.as_user('PA');
select is(public.consultation_join(pg_temp.k('now'), 'patient'), '{"state":"waiting"}'::jsonb, 'an unadmitted patient waits and learns no room');
select is(public.consultation_join(pg_temp.k('now'), 'patient'), '{"state":"waiting"}'::jsonb, 'asking again still waits');
select throws_ok($$ select public.consultation_check_in(pg_temp.k('now'), 'patient', 'PA_1', true, true) $$, 'P0001', 'not_admitted', 'an unadmitted patient cannot check in');
select throws_ok($$ select public.consultation_admit(pg_temp.k('now')) $$, 'P0001', 'not_found', 'a patient cannot admit themselves');
select is((public.consultation_state(pg_temp.k('now'), 'patient') ->> 'patient_waiting')::boolean, true, 'the state says someone is waiting');
select ok(not (public.consultation_state(pg_temp.k('now'), 'patient') ?| array['room', 'room_name', 'identity']), 'the state never holds the room');
reset role;
select is((select count(*) from public.consultation_events where consultation_id = pg_temp.k('now') and type = 'waiting'), 1::bigint, 'polling writes one waiting row, not one per call');
set local role authenticated;
select pg_temp.as_user('OD');
select lives_ok($$ select public.consultation_admit(pg_temp.k('now')) $$, 'the doctor admits');
select lives_ok($$ select public.consultation_admit(pg_temp.k('now')) $$, 'twice is harmless');
select pg_temp.as_user('PA');
select is(public.consultation_join(pg_temp.k('now'), 'patient') ->> 'state', 'ready', 'now the patient may enter');
select isnt(public.consultation_join(pg_temp.k('now'), 'patient') ->> 'identity', (pg_temp.c(pg_temp.k('now'))).doctor_identity, 'under their own identity');
select is(public.consultation_check_in(pg_temp.k('now'), 'patient', 'PA_1', true, true), '{"ended":false}'::jsonb, 'and check in');
select is(public.consultation_check_in(pg_temp.k('now'), 'patient', 'PA_2', true, true), '{"ended":false}'::jsonb, 'a second one at once is accepted');
select throws_ok($$ select public.consultation_check_in(pg_temp.k('now'), 'patient', repeat('x', 65), true, true) $$, 'P0001', 'invalid_input', 'an oversized connection id is refused');
reset role;
select is((select count(*) from public.consultation_events where consultation_id = pg_temp.k('now') and type = 'check_in'), 1::bigint, 'but not stored');
select is((select count(*) from public.consultation_events where consultation_id = pg_temp.k('now') and type = 'admitted'), 1::bigint, 'one admission');

-- Suspension and the end of a live call --------------------------------------------------------------------------------------------
savepoint live;
update public.partner_applications set status = 'suspended' where id = (select id from apps where name = 'D');
set local role authenticated;
select pg_temp.as_user('OD');
select is((public.consultation_check_in(pg_temp.k('now'), 'doctor', 'PA_9', true, true) ->> 'ended')::boolean, true, 'suspension stops a live call at the next check-in');
reset role;
select is((public.consultations_tick() ->> 'closed')::int >= 1, true, 'and the job closes it');
select ok('doctor_unavailable' = any ((pg_temp.c(pg_temp.k('now'))).review_reasons), 'with a reason');
rollback to live;
set local role authenticated;
select pg_temp.as_user('OD');
select is(public.consultation_end(pg_temp.k('now')) ->> 'room', (pg_temp.c(pg_temp.k('now'))).room_name, 'the doctor ends the call');
select lives_ok($$ select public.consultation_end(pg_temp.k('now')) $$, 'twice is harmless');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'doctor') $$, 'P0001', 'ended', 'nobody joins an ended call');
select pg_temp.as_user('PA');
select throws_ok($$ select public.consultation_join(pg_temp.k('now'), 'patient') $$, 'P0001', 'ended', 'the patient neither');
select is((public.consultation_check_in(pg_temp.k('now'), 'patient', 'PA_1', true, true) ->> 'ended')::boolean, true, 'a check-in learns the call is over');
reset role;

-- Provider events ---------------------------------------------------------------------------------------------------------------
create function pg_temp.hook(p_ev text, p_type text, p_cons uuid, p_who text, p_conn text, p_at timestamptz) returns jsonb language sql security definer as $$
  select public.record_consultation_event(p_ev, p_type, c.room_name, case p_who when 'doctor' then c.doctor_identity when 'patient' then c.patient_identity else p_who end, p_conn, p_at)
  from public.consultations c where c.id = p_cons $$;
select is(has_function_privilege('authenticated', 'public.record_consultation_event(text,text,text,text,text,timestamptz)', 'execute'), false, 'users cannot send provider events');
select is(pg_temp.hook('ev-1', 'joined', pg_temp.k('early'), 'doctor', 'PA_d1', now()) ->> 'outcome', 'stored', 'an event is stored');
select is(pg_temp.hook('ev-1', 'joined', pg_temp.k('early'), 'doctor', 'PA_d1', now()) ->> 'outcome', 'duplicate', 'the same id again changes nothing');
select is((select count(*) from public.consultation_events where provider_event_id = 'ev-1'), 1::bigint, 'one row');
select is(public.record_consultation_event('ev-2', 'joined', 'r_unknown', 'x', 'PA_1', now()) ->> 'outcome', 'unknown', 'an unknown room is ignored');
select is(pg_temp.hook('ev-3', 'joined', pg_temp.k('early'), 'stranger', 'PA_s', now()) ->> 'outcome', 'ignored', 'a stranger''s identity is ignored');
select is(pg_temp.hook('ev-4', 'joined', pg_temp.k('early'), 'doctor', 'PA_f', now() + interval '1 hour') ->> 'outcome', 'ignored', 'a time in the future is ignored');
select is((pg_temp.hook('ev-5', 'joined', pg_temp.k('now'), 'doctor', 'PA_z', clock_timestamp()) ->> 'close_room')::boolean, true, 'joining a closed call asks the server to end the room');
select ok(exists (select 1 from public.consultation_rooms_to_close(50) r where r = (pg_temp.c(pg_temp.k('now'))).room_name), 'the clean-up finds it');
select is((pg_temp.hook('ev-6', 'room_finished', pg_temp.k('now'), null, null, clock_timestamp()) ->> 'outcome'), 'stored', 'the provider confirms the room is gone');
select ok(not exists (select 1 from public.consultation_rooms_to_close(50) r where r = (pg_temp.c(pg_temp.k('now'))).room_name), 'nothing left to clean up');

-- Append-only ---------------------------------------------------------------------------------------------------------------------
select throws_ok($$ update public.consultation_events set type = 'left' where provider_event_id = 'ev-1' $$, '42501', null, 'events cannot be changed, even by the owner role');
select throws_ok($$ delete from public.consultation_events $$, '42501', null, 'or deleted');
select throws_ok($$ truncate public.consultation_events $$, '42501', null, 'or emptied');
select throws_ok($$ delete from public.consultations $$, '42501', null, 'consultations cannot be deleted');
select throws_ok($$ update public.consultations set room_name = 'x' where id = pg_temp.k('now') $$, '22023', null, 'the room never changes');

-- Connected time and results --------------------------------------------------------------------------------------------------------
-- Each case is its own past booking; minute 0 is its start. Strings: "d+0" doctor joined, "d-12" left, "D"/"P" check-ins every 30 s.
create sequence pg_temp.n;
create function pg_temp.base(p_id uuid) returns timestamptz language sql security definer as $$ select (pg_temp.appt(p_id)).starts_at $$;
create function pg_temp.past(p_name text) returns void language sql as $$
  insert into k values (p_name, pg_temp.online(date_trunc('minute', now()) - interval '1 day' - make_interval(hours => nextval('n')::integer))) $$;
create function pg_temp.j(p_name text, p_who text, p_conn text, p_from numeric, p_to numeric) returns void language plpgsql as $$
begin
  if p_from is not null then perform pg_temp.hook(gen_random_uuid()::text, 'joined', pg_temp.k(p_name), p_who, p_conn, pg_temp.base(pg_temp.k(p_name)) + make_interval(secs => (p_from * 60)::float)); end if;
  if p_to is not null then perform pg_temp.hook(gen_random_uuid()::text, 'left', pg_temp.k(p_name), p_who, p_conn, pg_temp.base(pg_temp.k(p_name)) + make_interval(secs => (p_to * 60)::float)); end if;
end $$;
create function pg_temp.pings(p_name text, p_type text, p_who text, p_conn text, p_from numeric, p_to numeric, p_camera boolean default true) returns void language sql security definer as $$
  insert into public.consultation_events (consultation_id, type, actor_role, source, occurred_at, connection_ref, camera_on, mic_on)
  select pg_temp.k(p_name), p_type, p_who, case p_type when 'check_in' then 'browser' else 'server' end, pg_temp.base(pg_temp.k(p_name)) + make_interval(secs => s::float),
    p_conn, case p_type when 'check_in' then p_camera end, case p_type when 'check_in' then true end
  from generate_series(p_from * 60, p_to * 60 - 1, 30) s $$;
create function pg_temp.admit(p_name text) returns void language sql security definer as $$ update public.consultations set admitted_at = pg_temp.base(id), status = 'live' where id = pg_temp.k(p_name) $$;
create function pg_temp.t(p_name text) returns jsonb language sql security definer as $$ select public.consultation_tally(pg_temp.k(p_name)) $$;

select pg_temp.past('full'); select pg_temp.admit('full');
select pg_temp.j('full', 'doctor', 'D1', -5, 20); select pg_temp.j('full', 'patient', 'P1', 2, 18);
select pg_temp.pings('full', 'check_in', 'doctor', 'D1', -5, 20, false); select pg_temp.pings('full', 'check_in', 'patient', 'P1', 2, 10, true); select pg_temp.pings('full', 'check_in', 'patient', 'P1', 10, 18, false);
select is((pg_temp.t('full') ->> 'connected')::int, 960, 'connected time is the overlap only (2 to 18 minutes)');
select is((pg_temp.t('full') ->> 'video')::int, 480, 'video time needs a camera on');
select is((pg_temp.t('full') ->> 'audio')::int, 480, 'the rest is audio');
select is(pg_temp.t('full') ->> 'result', 'completed', 'completed');
select is(pg_temp.t('full') -> 'reasons', '[]'::jsonb, 'nothing to review');

select pg_temp.past('rejoin'); select pg_temp.admit('rejoin');
select pg_temp.j('rejoin', 'doctor', 'D1', 0, 10); select pg_temp.j('rejoin', 'patient', 'P1', 0, 4); select pg_temp.j('rejoin', 'patient', 'P2', 6, 9);
select is((pg_temp.t('rejoin') ->> 'connected')::int, 420, 'a gap while reconnecting is not counted');

select pg_temp.past('order'); select pg_temp.admit('order');
select pg_temp.j('order', 'patient', 'P2', null, 9); select pg_temp.j('order', 'patient', 'P1', null, 4); select pg_temp.j('order', 'patient', 'P2', 6, null);
select pg_temp.j('order', 'doctor', 'D1', null, 10); select pg_temp.j('order', 'patient', 'P1', 0, null); select pg_temp.j('order', 'doctor', 'D1', 0, null);
select is(pg_temp.t('order') - 'started_at' - 'last_seen', pg_temp.t('rejoin') - 'started_at' - 'last_seen', 'the same events in any order give the same answer');

select pg_temp.past('overlap'); select pg_temp.admit('overlap');
select pg_temp.j('overlap', 'doctor', 'D1', 0, 10); select pg_temp.j('overlap', 'patient', 'P1', 0, 6); select pg_temp.j('overlap', 'patient', 'P2', 5, 8);
select is((pg_temp.t('overlap') ->> 'connected')::int, 480, 'two overlapping connections of one person count once');

select pg_temp.past('noleft'); select pg_temp.admit('noleft');
select pg_temp.j('noleft', 'doctor', 'D1', 0, 10); select pg_temp.j('noleft', 'patient', 'P1', 0, null); select pg_temp.pings('noleft', 'check_in', 'patient', 'P1', 0, 5);
select pg_temp.pings('noleft', 'check_in', 'doctor', 'D1', 0, 10);
select is((pg_temp.t('noleft') ->> 'connected')::int, 300, 'a missing "left" ends with the last check-in');

select pg_temp.past('nojoin'); select pg_temp.admit('nojoin');
select pg_temp.j('nojoin', 'doctor', 'D1', 0, 10); select pg_temp.j('nojoin', 'patient', 'P1', null, 9); select pg_temp.pings('nojoin', 'check_in', 'patient', 'P1', 1, 9); select pg_temp.pings('nojoin', 'check_in', 'doctor', 'D1', 0, 10);
select is((pg_temp.t('nojoin') ->> 'connected')::int, 480, 'a missing "joined" starts with the first check-in');

select pg_temp.past('pingonly'); select pg_temp.admit('pingonly');
select pg_temp.pings('pingonly', 'check_in', 'doctor', 'D1', 0, 5); select pg_temp.pings('pingonly', 'check_in', 'patient', 'P1', 1, 5);
select is((pg_temp.t('pingonly') ->> 'connected')::int, 240, 'without webhooks the check-ins are used');
select is(pg_temp.t('pingonly') -> 'reasons', '["webhooks_missing"]'::jsonb, 'and a person looks at it');

select pg_temp.past('forged'); select pg_temp.admit('forged');
select pg_temp.j('forged', 'patient', 'P1', 0, 10); select pg_temp.pings('forged', 'check_in', 'patient', 'P1', 0, 10); select pg_temp.pings('forged', 'check_in', 'doctor', 'FAKE', 0, 10);
select ok(pg_temp.t('forged') -> 'reasons' ? 'webhooks_missing', 'a doctor who only pretends to be connected is flagged');

select pg_temp.past('differs'); select pg_temp.admit('differs');
select pg_temp.j('differs', 'doctor', 'D1', 0, 20); select pg_temp.j('differs', 'patient', 'P1', 0, 20); select pg_temp.pings('differs', 'check_in', 'doctor', 'D1', 0, 20); select pg_temp.pings('differs', 'check_in', 'patient', 'P1', 0, 5);
select ok(pg_temp.t('differs') -> 'reasons' ? 'evidence_differs', 'events and check-ins that disagree are flagged');

select pg_temp.past('short'); select pg_temp.admit('short');
select pg_temp.j('short', 'doctor', 'D1', 0, 10); select pg_temp.j('short', 'patient', 'P1', 0, 2.98);
select pg_temp.pings('short', 'check_in', 'doctor', 'D1', 0, 10); select pg_temp.pings('short', 'check_in', 'patient', 'P1', 0, 3);
select is(pg_temp.t('short') ->> 'result', 'too_short', 'under 3 minutes is too short');
select is(pg_temp.t('short') -> 'reasons', '["too_short"]'::jsonb, 'and flagged');
select pg_temp.past('just'); select pg_temp.admit('just');
select pg_temp.j('just', 'doctor', 'D1', 0, 10); select pg_temp.j('just', 'patient', 'P1', 0, 3);
select is(pg_temp.t('just') ->> 'result', 'completed', 'exactly 3 minutes is completed');

select pg_temp.past('nobody');
select is(pg_temp.t('nobody') ->> 'result', 'doctor_absent', 'nobody came: not the patient''s fault');
select is(pg_temp.t('nobody') -> 'reasons', '["nobody_came"]'::jsonb, 'flagged');
select pg_temp.past('waited'); select pg_temp.pings('waited', 'waiting', 'patient', null, -5, 20);
select is(pg_temp.t('waited') ->> 'result', 'doctor_absent', 'the patient waited and the doctor never came');
select pg_temp.past('ignored'); select pg_temp.pings('ignored', 'waiting', 'patient', null, -5, 20); select pg_temp.j('ignored', 'doctor', 'D1', 0, 20);
select is(pg_temp.t('ignored') -> 'reasons', '["not_admitted"]'::jsonb, 'the doctor was there but never let the patient in');
select pg_temp.past('noshow'); select pg_temp.j('noshow', 'doctor', 'D1', -5, 15);
select is(pg_temp.t('noshow') ->> 'result', 'patient_absent', 'the doctor waited and the patient never came');
select is(pg_temp.t('noshow') -> 'reasons', '[]'::jsonb, 'clear after a full wait');
select pg_temp.past('hasty'); select pg_temp.j('hasty', 'doctor', 'D1', -5, 2);
select is(pg_temp.t('hasty') -> 'reasons', '["short_wait"]'::jsonb, 'a doctor who left early is flagged');
select pg_temp.past('missed'); select pg_temp.pings('missed', 'waiting', 'patient', null, -10, -9); select pg_temp.j('missed', 'doctor', 'D1', 0, 20);
select is(pg_temp.t('missed') ->> 'result', 'patient_absent', 'a patient who looked in early and left did not come');
select is(pg_temp.t('missed') -> 'reasons', '["missed_each_other"]'::jsonb, 'but a person checks it');
select pg_temp.past('tech'); select pg_temp.admit('tech'); select pg_temp.j('tech', 'doctor', 'D1', 0, 20);
select is(pg_temp.t('tech') ->> 'result', 'technical_failure', 'admitted but never connected is a technical failure');
select pg_temp.past('apart'); select pg_temp.admit('apart'); select pg_temp.j('apart', 'doctor', 'D1', 0, 3); select pg_temp.j('apart', 'patient', 'P1', 5, 9);
select is(pg_temp.t('apart') -> 'reasons', '["never_together"]'::jsonb, 'both connected, never together');
select pg_temp.past('outside'); select pg_temp.admit('outside'); select pg_temp.j('outside', 'doctor', 'D1', -30, 200); select pg_temp.j('outside', 'patient', 'P1', -30, 200);
select is((pg_temp.t('outside') ->> 'connected')::int, 55 * 60, 'time outside the window is never counted');

-- The job ------------------------------------------------------------------------------------------------------------------------
select pg_temp.past('broken');
alter table public.consultations disable trigger consultations_guard;
alter table public.consultations add constraint vid1_test_break check (id <> '00000000-0000-4000-8000-000000000000');
create function pg_temp.break_one() returns trigger language plpgsql as $$ begin if new.id = (select id from k where name = 'broken') and new.status = 'ended' then raise exception 'boom'; end if; return new; end $$;
create trigger vid1_break before update on public.consultations for each row execute function pg_temp.break_one();
alter table public.consultations enable trigger consultations_guard;
create temporary table run on commit drop as select public.consultations_tick() as r;
select is((select (r ->> 'failed')::int from run), 1, 'one bad row is skipped');
select is((pg_temp.c(pg_temp.k('full'))).status, 'ended', 'the others are closed');
select is((pg_temp.c(pg_temp.k('full'))).ended_at, pg_temp.base(pg_temp.k('full')) + interval '20 minutes', 'at the last moment anyone was connected');
select is((pg_temp.c(pg_temp.k('full'))).result, null, 'the result waits for late events');
select is((pg_temp.c(pg_temp.k('gone'))).status, 'cancelled', 'a cancelled booking cancels its consultation');
select is((pg_temp.c(pg_temp.k('early'))).status, 'scheduled', 'a future one is left alone');
drop trigger vid1_break on public.consultations;
-- Two minutes pass: the "ended" rows are re-dated by inserting the same rows earlier is impossible (append-only), so the guard is paused here.
alter table public.consultation_events disable trigger user;
update public.consultation_events set occurred_at = occurred_at - interval '3 minutes' where type = 'ended';
alter table public.consultation_events enable trigger user;
select ok((public.consultations_tick() ->> 'resolved')::int > 10, 'then the results are stored');
select is((pg_temp.c(pg_temp.k('full'))).result, 'completed', 'completed');
select is((pg_temp.c(pg_temp.k('full'))).connected_seconds, 960, 'with its seconds');
select is((pg_temp.c(pg_temp.k('full'))).started_at, pg_temp.base(pg_temp.k('full')) + interval '2 minutes', 'started when both were there');
select is((pg_temp.c(pg_temp.k('short'))).needs_review, true, 'a short call is flagged for HCQ');
select is((select (public.consultations_tick() ->> 'resolved')::int), 0, 'running again changes nothing');
select is((pg_temp.appt(pg_temp.k('full'))).status, 'confirmed', 'the booking itself, and so any money, is untouched');
select throws_ok($$ update public.consultations set result = 'patient_absent' where id = pg_temp.k('full') $$, 'P0001', 'result_final', 'a result is final');
-- Late events
select pg_temp.j('full', 'patient', 'P7', 1.5, 1.9);
select is((pg_temp.c(pg_temp.k('full'))).needs_review, false, 'a late event that changes nothing is only recorded');
select pg_temp.j('noshow', 'patient', 'P1', 0, 10);
select is((pg_temp.c(pg_temp.k('noshow'))).result, 'patient_absent', 'a late event never rewrites a result');
select ok('late_evidence' = any ((pg_temp.c(pg_temp.k('noshow'))).review_reasons), 'but HCQ is told');

-- HCQ ---------------------------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('S1');
select ok(jsonb_array_length(public.admin_consultation_list('all')) > 10, 'staff get the list');
select is((select array_agg(x order by x) from jsonb_object_keys(public.admin_consultation_list('all') -> 0) x),
  array['audio_seconds', 'connected_seconds', 'doctor_id', 'doctor_reference', 'ended_at', 'ends_at', 'id', 'needs_review', 'reference', 'result', 'review_reasons', 'started_at', 'starts_at', 'status', 'video_seconds'],
  'times and status only: no name, no room');
select ok((select bool_and((x ->> 'needs_review')::boolean) from jsonb_array_elements(public.admin_consultation_list('review')) x), 'the review filter');
select pg_temp.as_user('PA');
select throws_ok($$ select public.admin_consultation_list('all') $$, 'P0001', 'not_authorised', 'a patient cannot use the staff list');
select ok(jsonb_array_length(public.my_consultations()) > 10, 'the patient''s own list');
select pg_temp.as_user('PB');
select is(public.my_consultations(), '[]'::jsonb, 'another patient''s list is empty');
select pg_temp.as_user('OD');
select ok(jsonb_array_length(public.my_workspace_consultations((select id from apps where name = 'D'))) > 10, 'the doctor''s own list');
select pg_temp.as_user('OC');
select throws_ok($$ select public.my_workspace_consultations((select id from apps where name = 'C')) $$, 'P0001', 'not_found', 'a clinic workspace has none');
reset role;
select is((select array_agg(p.proname::text order by p.proname::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%consultation%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['admin_consultation_list', 'consultation_admit', 'consultation_check_in', 'consultation_end', 'consultation_join', 'consultation_message_send', 'consultation_messages_list', 'consultation_state', 'my_consultation_ids', 'my_consultations', 'my_workspace_consultations'],
  'exactly these functions are open to signed-in users');
select is((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%consultation%' and has_function_privilege('anon', p.oid, 'execute')), 0::bigint, 'none to visitors');
select is((select schedule from cron.job where jobname = 'consultations-tick'), '* * * * *', 'the job runs every minute');
select * from finish();
rollback;
