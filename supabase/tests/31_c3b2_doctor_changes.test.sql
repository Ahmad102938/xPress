-- C3b-2 (docs/specs/doctor-c3b2-credential-changes-and-agreement.md §10): reviewed doctor changes with proof,
-- the signed agreement, Verified and bookings ended by an approved credential change. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f4a00000-0000-4000-8000-000000000001', 'f4b00000-0000-4000-8000-000000000001', 'c3b2.s1@example.test'),
  ('OD', 'f4a00000-0000-4000-8000-000000000012', 'f4b00000-0000-4000-8000-000000000012', 'c3b2.od@example.test'),
  ('OE', 'f4a00000-0000-4000-8000-000000000013', 'f4b00000-0000-4000-8000-000000000013', 'c3b2.oe@example.test'),
  ('DR', 'f4a00000-0000-4000-8000-000000000021', 'f4b00000-0000-4000-8000-000000000021', 'c3b2.dr@example.test'),
  ('CR', 'f4a00000-0000-4000-8000-000000000022', 'f4b00000-0000-4000-8000-000000000022', 'c3b2.cr@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C3b2 ' || name, 'active' from u where name in ('S1', 'DR', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'DR' then 'doctor_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'DR', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('D', 'f4c00000-0000-4000-8000-000000000001', 'OD',
   '{"full_name":"Dr Test Ctwo","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C3B2-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'f4c00000-0000-4000-8000-000000000002', 'OE',
   '{"full_name":"Dr Test Cother","qualifications":"MBBS","speciality":"Dermatologist","medical_registration_number":"C3B2-REG-E","state_medical_council":"MP","consult_mode":"online"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, 'independent_doctor', 'submitted', now() - interval '1 day', 1,
  'C3b2 Test ' || a.name, '+9196910000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c3b2.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, t.doc_type, u.id::text || '/c3b2-' || a.name || '-' || t.doc_type || '.pdf', 'application/pdf', 100, 100, 'uploaded',
  now() + interval '1 hour', now()
from apps a join u on u.name = a.owner
cross join (values ('medical_registration_certificate'), ('qualification_certificate'), ('id_proof')) t(doc_type);
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OD', 'OE');

create temporary table f (name text primary key, id uuid, path text) on commit drop;
grant select, insert on f to authenticated;
create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.fid(p_name text) returns uuid language sql as $$ select id from f where name = p_name $$;
create function pg_temp.obj(p_name text, p_mime text) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name, metadata, version)
  select 'partner-documents', path, jsonb_build_object('mimetype', p_mime, 'size', 1000), 'v1' from f where name = p_name $$;
create function pg_temp.req(p_kind text) returns uuid language sql security definer as $$
  select id from public.doctor_change_requests where partner_id = (select id from public.partners
    where application_id = (select id from apps where name = 'D')) and kind = p_kind order by requested_at desc limit 1 $$;
create function pg_temp.td() returns jsonb language sql security definer as $$
  select type_details from public.partner_applications where id = (select id from apps where name = 'D') $$;
create function pg_temp.prof() returns public.doctor_profiles language sql security definer as $$
  select * from public.doctor_profiles where partner_id = (select id from public.partners where application_id = (select id from apps where name = 'D')) $$;
create function pg_temp.state() returns text language sql security definer as $$
  select public.doctor_verification_state((select id from public.partners where application_id = (select id from apps where name = 'D'))) ->> 'state' $$;
create function pg_temp.row() returns jsonb language sql security definer as $$
  select public.directory_row((select id from apps where name = 'D'), true) $$;
create function pg_temp.audits(p_action text) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where action = p_action $$;
create function pg_temp.vfile() returns uuid language sql security definer as $$
  select agreement_file_id from public.doctor_verifications where partner_id = (select id from public.partners
    where application_id = (select id from apps where name = 'D')) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;

-- Files ---------------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok(format('select public.start_doctor_file(%L, ''agreement'', ''image/png'', 1000)', pg_temp.app('D')), 'P0001', 'invalid_file',
  'an agreement must be a PDF');
select throws_ok(format('select public.start_doctor_file(%L, ''logo'', ''image/png'', 1000)', pg_temp.app('D')), 'P0001', 'invalid_input',
  'only proof and agreement purposes');
select throws_ok(format('select public.start_doctor_file(%L, ''credential_proof'', ''application/pdf'', 6000000)', pg_temp.app('D')), 'P0001',
  'invalid_file', 'over 5 MB is refused');
insert into f select 'P1', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_doctor_file(pg_temp.app('D'), 'credential_proof', 'application/pdf', 1000) r) x;
select pg_temp.obj('P1', 'application/pdf');
select lives_ok(format('select public.finalize_doctor_file(%L, %L)', pg_temp.app('D'), pg_temp.fid('P1')), 'the doctor finalizes a proof');
select pg_temp.as_user('OE');
select throws_ok(format('select public.finalize_doctor_file(%L, %L)', pg_temp.app('D'), pg_temp.fid('P1')), 'P0001', 'not_found',
  'another doctor cannot touch the file');

-- Requests ------------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok(format('select public.request_doctor_change(%L, ''name'', ''{"full_name":"Dr New Name"}'')', pg_temp.app('D')), 'P0001',
  'file_required', 'a name change needs proof');
select throws_ok(format('select public.request_doctor_change(%L, ''name'', %L, %L)', pg_temp.app('D'),
  jsonb_build_object('full_name', repeat('a', 81)), pg_temp.fid('P1')), '22023', 'invalid_field:full_name', 'names follow the application limit (80)');
select throws_ok(format('select public.request_doctor_change(%L, ''registration'', ''{"registration_number":"AB","state_council":"MP"}'', %L)',
  pg_temp.app('D'), pg_temp.fid('P1')), '22023', 'invalid_field:registration_number', 'registration numbers need 3 characters');
select throws_ok(format('select public.request_doctor_change(%L, ''consult_mode'', ''{"consult_mode":"online"}'', %L)', pg_temp.app('D'),
  pg_temp.fid('P1')), 'P0001', 'invalid_file', 'consultation mode takes no file');
select throws_ok(format('select public.request_doctor_change(%L, ''name'', ''{"full_name":"Dr Test Ctwo"}'', %L)', pg_temp.app('D'),
  pg_temp.fid('P1')), 'P0001', 'no_change', 'the same value is refused');
select throws_ok(format('select public.request_doctor_change(%L, ''speciality'', ''{}'')', pg_temp.app('D')), 'P0001', 'invalid_input',
  'unknown kinds are refused');
select isnt(public.request_doctor_change(pg_temp.app('D'), 'qualifications', '{"qualifications":"MBBS, MD","speciality":"Cardiologist"}', pg_temp.fid('P1')),
  null, 'the doctor asks for a qualifications change');
select throws_ok(format('select public.request_doctor_change(%L, ''qualifications'', ''{"qualifications":"MBBS, MS","speciality":"Surgeon"}'', %L)',
  pg_temp.app('D'), pg_temp.fid('P1')), 'P0001', 'already_pending', 'one pending request per kind');
select throws_ok(format('select public.request_doctor_change(%L, ''registration'', ''{"registration_number":"NEW-REG","state_council":"MP"}'', %L)',
  pg_temp.app('D'), pg_temp.fid('P1')), 'P0001', 'invalid_file', 'a proof serves one request');
select throws_ok(format('select public.discard_doctor_file(%L, %L)', pg_temp.app('D'), pg_temp.fid('P1')), 'P0001', 'not_editable',
  'a proof on a pending request cannot be discarded');
select is((public.my_doctor_profile(pg_temp.app('D')) -> 'changes' -> 0) ?| array['decided_by', 'requested_by'], false,
  'the doctor never sees staff names');
select pg_temp.as_user('OE');
select throws_ok(format('select public.withdraw_doctor_change(%L, %L)', pg_temp.app('E'), pg_temp.req('qualifications')), 'P0001', 'not_found',
  'another doctor cannot withdraw it');

-- Agreement -----------------------------------------------------------------------------------
select pg_temp.as_user('OD');
insert into f select 'A1', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_doctor_file(pg_temp.app('D'), 'agreement', 'application/pdf', 1000) r) x;
select pg_temp.obj('A1', 'application/pdf');
select public.finalize_doctor_file(pg_temp.app('D'), pg_temp.fid('A1'));
select lives_ok(format('select public.submit_doctor_agreement(%L, %L)', pg_temp.app('D'), pg_temp.fid('A1')), 'the doctor uploads the agreement');
select throws_ok(format('select public.submit_doctor_agreement(%L, %L)', pg_temp.app('D'), pg_temp.fid('A1')), 'P0001', 'no_change',
  'the same agreement again is refused');
select throws_ok(format('select public.submit_doctor_agreement(%L, %L)', pg_temp.app('D'), pg_temp.fid('P1')), 'P0001', 'invalid_file',
  'a proof is not an agreement');
select ok(public.my_doctor_profile(pg_temp.app('D')) -> 'agreement' ? 'uploaded_on', 'the doctor sees the agreement on file');

-- Staff decisions and verification ------------------------------------------------------------
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('qualifications')), 'P0001', 'not_authorised',
  'a clinic reviewer cannot decide');
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v2'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'agreement_not_opened',
  'the verifier must open the agreement');
select is(public.admin_open_doctor_file(pg_temp.fid('A1')), (select path from f where name = 'A1'), 'staff open the agreement (audited)');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v2'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'change_pending',
  'no verification while a credential change waits');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('qualifications')), 'P0001', 'proof_not_opened',
  'the reviewer must open the proof first');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''reject'', null)', pg_temp.req('qualifications')), 'P0001', 'reason_required',
  'a rejection needs a reason');
select lives_ok(format('select public.admin_decide_doctor_change(%L, ''reject'', ''The certificate does not show the MD degree.'')',
  pg_temp.req('qualifications')), 'the reviewer rejects with a reason');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('qualifications')), 'P0001', 'already_decided',
  'a decided request stays decided');
select isnt(public.admin_verify_doctor(pg_temp.pid('D'), 'v2', pg_temp.today()), null, 'the reviewer verifies with the agreement');
select is(pg_temp.vfile(), pg_temp.fid('A1'),
  'the verification records the agreement file');
select public.admin_set_doctor_booking(pg_temp.pid('D'), true);

-- An approved credential change ends Verified and bookings.
select pg_temp.as_user('OD');
select is(public.my_doctor_profile(pg_temp.app('D')) -> 'changes' -> 0 ->> 'decision_reason', 'The certificate does not show the MD degree.',
  'the doctor sees why it was rejected');
insert into f select 'P2', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_doctor_file(pg_temp.app('D'), 'credential_proof', 'image/png', 1000) r) x;
select pg_temp.obj('P2', 'image/png');
select public.finalize_doctor_file(pg_temp.app('D'), pg_temp.fid('P2'));
select public.request_doctor_change(pg_temp.app('D'), 'name', '{"full_name":" Dr Renamed Ctwo "}', pg_temp.fid('P2'));
select pg_temp.as_user('DR');
select public.admin_open_doctor_file(pg_temp.fid('P2'));
reset role;
create temporary table before_audit on commit drop as select count(*) n from public.audit_log where action = 'partner_application.section_saved';
grant select on before_audit to authenticated;
set local role authenticated;
select pg_temp.as_user('DR');
select lives_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('name')), 'the reviewer approves the name');
select is(pg_temp.td() ->> 'full_name', 'Dr Renamed Ctwo', 'the approved name is the doctor''s name');
select is(pg_temp.row() ->> 'name', 'Dr Renamed Ctwo', 'patients see the new name');
select is(pg_temp.audits('partner_application.section_saved'), (select n from before_audit), 'no applicant edit is logged for the staff write');
select is(pg_temp.state(), 'credentials_changed', 'Verified ends after a credential change');
select ok(not (pg_temp.row() ? 'verification'), 'the public badge is gone');
select is((pg_temp.prof()).booking_enabled, false, 'bookings are switched off');
select is(pg_temp.audits('doctor_profile.booking_set'), 2::bigint, 'switching bookings off is audited');

-- Re-verify with the same agreement; a consultation-mode change does not end it.
select isnt(public.admin_verify_doctor(pg_temp.pid('D'), 'v2', pg_temp.today()), null, 're-verification reuses the agreement');
select pg_temp.as_user('OD');
select public.request_doctor_change(pg_temp.app('D'), 'consult_mode', '{"consult_mode":"online"}');
select pg_temp.as_user('DR');
select public.admin_decide_doctor_change(pg_temp.req('consult_mode'), 'approve', null);
select is(pg_temp.state(), 'verified', 'a consultation-mode change keeps Verified');
select is((pg_temp.row() ->> 'online_only')::boolean, true, 'the directory follows the new mode');

-- Stale values, discard, suspension.
select pg_temp.as_user('OD');
insert into f select 'P3', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_doctor_file(pg_temp.app('D'), 'credential_proof', 'application/pdf', 1000) r) x;
select pg_temp.obj('P3', 'application/pdf');
select public.finalize_doctor_file(pg_temp.app('D'), pg_temp.fid('P3'));
select public.request_doctor_change(pg_temp.app('D'), 'registration', '{"registration_number":"C3B2-NEW","state_council":"MP"}', pg_temp.fid('P3'));
select throws_ok(format('select public.discard_doctor_file(%L, %L)', pg_temp.app('D'), pg_temp.fid('P2')), 'P0001', 'not_editable',
  'an approved proof is kept');
reset role;
update public.partner_applications set type_details = type_details || '{"state_medical_council":"Delhi"}' where id = pg_temp.app('D');
set local role authenticated;
select pg_temp.as_user('DR');
select public.admin_open_doctor_file(pg_temp.fid('P3'));
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('registration')), 'P0001', 'stale_request',
  'values changed since the request');
reset role;
update public.partner_applications set status = 'suspended' where id = pg_temp.app('D');
set local role authenticated;
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''reject'', ''Please send a clearer certificate.'')', pg_temp.req('registration')),
  'P0001', 'not_editable', 'no decisions while suspended');
select pg_temp.as_user('OD');
select throws_ok(format('select public.request_doctor_change(%L, ''consult_mode'', ''{"consult_mode":"both"}'')', pg_temp.app('D')), 'P0001',
  'not_found', 'a suspended doctor cannot ask');
reset role;
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and routine_name in ('start_doctor_file', 'finalize_doctor_file', 'discard_doctor_file', 'submit_doctor_agreement', 'request_doctor_change',
                       'withdraw_doctor_change', 'admin_decide_doctor_change', 'admin_open_doctor_file')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
