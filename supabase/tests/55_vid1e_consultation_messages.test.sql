-- VID2 (docs/specs/consult-chat-waiting-room.md): chat messages: who writes and reads, when, cleaning, limits, sending twice,
-- and the append-only rule. Everything is synthetic and rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u select n, gen_random_uuid(), gen_random_uuid(), 'vid1e.' || lower(n) || '@example.test' from unnest(array['S1','OC','OD','OE','PA','PB','PC']) n;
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
  ('C', 'OC', 'clinic', '{"clinic_registration_number":"VID1E-C","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'OD', 'independent_doctor', '{"full_name":"Dr Video One","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"VID1E-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'OE', 'independent_doctor', '{"full_name":"Dr Video Two","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"VID1E-E","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round, business_name, business_mobile, business_email,
  address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1, 'VID1 ' || a.name, '+9196971000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'vid1e.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony', 'Bhopal', 'MP', '462001', a.details from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end, u.id::text || '/vid1e.pdf',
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


create function pg_temp.appt_profile() returns uuid language sql security definer as $$
  select patient_profile_id from public.profile_access where account_id = (select id from u where name = 'PA') $$;
create temporary table k (name text primary key, id uuid) on commit drop;
grant select on k to authenticated, anon;
insert into k values ('live', pg_temp.online(now() - interval '25 minutes')), ('wait', pg_temp.online(now() + interval '6 minutes'));
update public.consultations set status = 'live', patient_waiting_at = now(), patient_seen_at = now(), admitted_at = now() where id = (select id from k where name = 'live');
create function pg_temp.k(p text) returns uuid language sql security definer as $$ select id from k where name = p $$;
create function pg_temp.say(p_side text, p_body text, p_k text default 'live', p_id uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.consultation_message_send(pg_temp.k(p_k), p_side, p_id, p_body) $$;
create function pg_temp.list(p_side text, p_after integer default 0, p_k text default 'live') returns jsonb language sql as $$
  select public.consultation_messages_list(pg_temp.k(p_k), p_side, p_after) $$;

-- Table: no way in but the functions ------------------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.consultation_messages'::regclass), 'RLS is on');
select is((select count(*)::int from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete','truncate']) p
  where has_table_privilege(r, 'public.consultation_messages', p)), 0, 'no API role has any right on the table');
select is((select count(*)::int from unnest(array['anon','service_role']) r, unnest(array['public.consultation_message_send(uuid,text,uuid,text)',
  'public.consultation_messages_list(uuid,text,integer)']) f where has_function_privilege(r, f, 'execute')), 0, 'only signed-in people may call the functions');
select is((select count(*)::int from unnest(array['public.consultation_chat_allowed(public.appointments)','public.consultation_message_json(public.consultation_messages)']) f
  where has_function_privilege('authenticated', f, 'execute')), 0, 'the helpers are internal');

set local role authenticated;
-- Both sides write and read ---------------------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select is(pg_temp.say('patient', '  Hello doctor  ') - 'sent_at', '{"seq":1,"from":"patient","body":"Hello doctor"}'::jsonb, 'the patient writes; the ends are trimmed');
select pg_temp.as_user('OD');
select is((pg_temp.say('doctor', E'Line 1\nLine 2') ->> 'seq')::int, 2, 'the doctor answers, in order');
select is(jsonb_array_length(pg_temp.list('doctor')), 2, 'the doctor reads both');
select pg_temp.as_user('PA');
select is(pg_temp.list('patient', 1) -> 0 ->> 'body', E'Line 1\nLine 2', 'the patient reads what is new, with its line break');
select is(pg_temp.list('patient', 2), '[]'::jsonb, 'nothing new is an empty list');

-- Cleaning and limits ---------------------------------------------------------------------------------------------------------
select is(pg_temp.say('patient', E'a\u0007b\u202Ec\td') ->> 'body', 'abcd', 'control and text-direction characters are removed');
select is(pg_temp.say('patient', E'\u0915\u094D\u200D\u0937') ->> 'body', E'\u0915\u094D\u200D\u0937', 'joiners stay: Hindi needs them');
select is(pg_temp.say('patient', '<b>x</b>') ->> 'body', '<b>x</b>', 'text is kept as text');
select throws_ok($$ select pg_temp.say('patient', E' \n ') $$, 'P0001', 'invalid_input', 'an empty message is refused');
select throws_ok($$ select pg_temp.say('patient', null) $$, 'P0001', 'invalid_input', 'a missing one too');
select throws_ok($$ select pg_temp.say('patient', repeat('x', 1001)) $$, 'P0001', 'invalid_input', '1,001 characters are refused');
select lives_ok($$ select pg_temp.say('patient', repeat('x', 1000)) $$, '1,000 are fine');
select throws_ok($$ select pg_temp.say('patient', 'x', 'live', null) $$, 'P0001', 'invalid_input', 'a message needs its id');

-- Sent twice ------------------------------------------------------------------------------------------------------------------
select is(pg_temp.say('patient', 'once', 'live', '00000000-0000-4000-8000-000000000001') ->> 'seq',
  pg_temp.say('patient', 'once', 'live', '00000000-0000-4000-8000-000000000001') ->> 'seq', 'the same message again is the stored one');
select is((select count(*)::int from jsonb_array_elements(pg_temp.list('patient')) m where m ->> 'body' = 'once'), 1, 'and is stored once');
select throws_ok($$ select pg_temp.say('patient', 'other words', 'live', '00000000-0000-4000-8000-000000000001') $$, 'P0001', 'invalid_input', 'other words under a used id are refused, never dropped silently');

-- Who may not -----------------------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.say('doctor', 'x') $$, 'P0001', 'not_found', 'the patient cannot write as the doctor');
select pg_temp.as_user('PB');
select throws_ok($$ select pg_temp.say('patient', 'x') $$, 'P0001', 'not_found', 'another patient cannot write');
select throws_ok($$ select pg_temp.list('patient') $$, 'P0001', 'not_found', 'or read');
select pg_temp.as_user('OE');
select throws_ok($$ select pg_temp.say('doctor', 'x') $$, 'P0001', 'not_found', 'another doctor cannot write');
select throws_ok($$ select pg_temp.list('doctor') $$, 'P0001', 'not_found', 'or read');
select pg_temp.as_user('S1');
select throws_ok($$ select pg_temp.list('doctor') $$, 'P0001', 'not_found', 'a super admin cannot read as the doctor');
select throws_ok($$ select pg_temp.list('patient') $$, 'P0001', 'not_found', 'or as the patient');
select throws_ok($$ select pg_temp.list('admin') $$, 'P0001', 'not_found', 'there is no staff side');
select throws_ok('select * from public.consultation_messages', '42501', null, 'and the table itself is closed');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select pg_temp.list('patient') $$, 'P0001', 'not_authenticated', 'signed out: refused');

-- When ------------------------------------------------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok($$ select pg_temp.say('doctor', 'x', 'wait') $$, 'P0001', 'not_admitted', 'no chat before the patient is admitted');
select is(pg_temp.list('doctor', 0, 'wait'), '[]'::jsonb, 'nothing to read either');
reset role;
update public.partner_applications set status = 'suspended' where id = (select id from apps where name = 'D');
set local role authenticated;
select pg_temp.as_user('OD');
select throws_ok($$ select pg_temp.say('doctor', 'x') $$, 'P0001', 'doctor_unavailable', 'a suspended doctor cannot write');
reset role;
update public.partner_applications set status = 'approved' where id = (select id from apps where name = 'D');

-- Too fast: this side only ----------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('PA');
select lives_ok($$ select pg_temp.say('patient', 'fast ' || n) from generate_series(jsonb_array_length(pg_temp.list('patient')), 20) n $$, 'up to 20 a minute');
select throws_ok($$ select pg_temp.say('patient', 'one more') $$, 'P0001', 'rate_limited', 'the 21st in a minute is refused');
select pg_temp.as_user('OD');
select lives_ok($$ select pg_temp.say('doctor', 'still here') $$, 'the other side is not held back');
select is((select array_agg((m ->> 'seq')::int) from jsonb_array_elements(pg_temp.list('doctor')) m),
  (select array_agg(n) from generate_series(1, jsonb_array_length(pg_temp.list('doctor'))) n), 'numbers have no gaps');

-- After the call --------------------------------------------------------------------------------------------------------------
reset role;
update public.consultations set status = 'ended', ended_at = now() where id = pg_temp.k('live');
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok($$ select pg_temp.say('patient', 'late') $$, 'P0001', 'ended', 'nobody writes after the end');
select is(pg_temp.say('patient', 'once', 'live', '00000000-0000-4000-8000-000000000001') ->> 'body', 'once', 'but a message stored before it is confirmed');
select cmp_ok(jsonb_array_length(pg_temp.list('patient')), '>', 5, 'the patient still reads the chat');
select pg_temp.as_user('OD');
select cmp_ok(jsonb_array_length(pg_temp.list('doctor')), '>', 5, 'so does the doctor');

-- Booked for a relative: the health-record rule ---------------------------------------------------------------------------------
reset role;
update public.profile_access set relationship = 'child' where account_id = (select id from u where name = 'PA');
update public.patient_profiles set date_of_birth = (current_date - interval '10 years')::date where id = pg_temp.appt_profile();
set local role authenticated;
select pg_temp.as_user('PA');
select lives_ok($$ select pg_temp.list('patient') $$, 'a child: the booker reads');
reset role;
update public.patient_profiles set date_of_birth = (current_date - interval '30 years')::date where id = pg_temp.appt_profile();
update public.consultations set status = 'live', patient_waiting_at = now(), patient_seen_at = now(), admitted_at = now() where id = pg_temp.k('wait');
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok($$ select pg_temp.list('patient') $$, 'P0001', 'not_found', 'an adult relative: the booker does not read');
select throws_ok($$ select pg_temp.say('patient', 'x', 'wait') $$, 'P0001', 'not_found', 'or write');
select pg_temp.as_user('OD');
select throws_ok($$ select pg_temp.say('doctor', 'x', 'wait') $$, 'P0001', 'not_found', 'and the doctor cannot write where nobody could read it');
select throws_ok($$ select pg_temp.list('doctor', 0, 'wait') $$, 'P0001', 'not_found', 'so the doctor sees no chat in that call');
select lives_ok($$ select pg_temp.list('doctor') $$, 'the doctor keeps their own past record');

-- Append-only, even for the owner of the database -------------------------------------------------------------------------------
reset role;
select throws_ok($$ update public.consultation_messages set body = 'x' $$, null, null, 'no edits');
select throws_ok($$ delete from public.consultation_messages $$, null, null, 'no deletes');
select throws_ok($$ truncate public.consultation_messages $$, null, null, 'no truncate');
select * from finish();
rollback;
