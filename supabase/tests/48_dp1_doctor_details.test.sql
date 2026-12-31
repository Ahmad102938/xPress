-- DP1 (docs/specs/doctor-dp1-profile-details.md §13): conditions, experience, reviewed education, registration year
-- and photo, what ends Verified, the purge job, and the public doctor reads. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fda00000-0000-4000-8000-000000000001', 'fdb00000-0000-4000-8000-000000000001', 'dp1.s1@example.test'),
  ('OD', 'fda00000-0000-4000-8000-000000000012', 'fdb00000-0000-4000-8000-000000000012', 'dp1.od@example.test'),
  ('OE', 'fda00000-0000-4000-8000-000000000013', 'fdb00000-0000-4000-8000-000000000013', 'dp1.oe@example.test'),
  ('OF', 'fda00000-0000-4000-8000-000000000014', 'fdb00000-0000-4000-8000-000000000014', 'dp1.of@example.test'),
  ('OG', 'fda00000-0000-4000-8000-000000000015', 'fdb00000-0000-4000-8000-000000000015', 'dp1.og@example.test'),
  ('OC', 'fda00000-0000-4000-8000-000000000016', 'fdb00000-0000-4000-8000-000000000016', 'dp1.oc@example.test'),
  ('DR', 'fda00000-0000-4000-8000-000000000021', 'fdb00000-0000-4000-8000-000000000021', 'dp1.dr@example.test'),
  ('CR', 'fda00000-0000-4000-8000-000000000022', 'fdb00000-0000-4000-8000-000000000022', 'dp1.cr@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'DP1 ' || name, 'active' from u where name in ('S1', 'DR', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'DR' then 'doctor_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'DR', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('D', 'fdc00000-0000-4000-8000-000000000001', 'OD',
   '{"full_name":"Dr Test Ctwo","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"DP1-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'fdc00000-0000-4000-8000-000000000002', 'OE',
   '{"full_name":"Dr Test Cother","qualifications":"MBBS","speciality":"Dermatologist","medical_registration_number":"DP1-REG-E","state_medical_council":"MP","consult_mode":"online"}'),
  ('F', 'fdc00000-0000-4000-8000-000000000003', 'OF',
   '{"full_name":"Dr Test Same","qualifications":"MBBS","speciality":"general physician","medical_registration_number":"DP1-REG-F","state_medical_council":"MP","consult_mode":"both"}'),
  ('G', 'fdc00000-0000-4000-8000-000000000004', 'OG',
   '{"full_name":"Dr Test Other","qualifications":"MBBS","speciality":"ENT","medical_registration_number":"DP1-REG-G","state_medical_council":"MP","consult_mode":"at_clinic"}'),
  ('C', 'fdc00000-0000-4000-8000-000000000005', 'OC',
   '{"clinic_registration_number":"DP1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, case a.name when 'C' then 'clinic' else 'independent_doctor' end::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'DP1 Test ' || a.name, '+9196990000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'dp1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, t.doc_type, u.id::text || '/dp1-' || a.name || '-' || t.doc_type || '.pdf', 'application/pdf', 100, 100, 'uploaded',
  now() + interval '1 hour', now()
from apps a join u on u.name = a.owner
cross join (values ('medical_registration_certificate'), ('qualification_certificate'), ('id_proof'), ('clinic_registration_certificate')) t(doc_type)
where (a.name = 'C') = (t.doc_type = 'clinic_registration_certificate');
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OD', 'OE', 'OF', 'OG', 'OC');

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
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.mine() returns jsonb language sql as $$ select public.my_doctor_profile(pg_temp.app('D')) $$;
create function pg_temp.up(p_name text, p_purpose text, p_mime text) returns void language plpgsql as $$
begin
  insert into f select p_name, (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_doctor_file(pg_temp.app('D'), p_purpose, p_mime, 1000) r) x;
  perform pg_temp.obj(p_name, p_mime);
  perform public.finalize_doctor_file(pg_temp.app('D'), pg_temp.fid(p_name));
end $$;
create function pg_temp.save(p jsonb) returns text language sql as $$ select format('select public.save_doctor_profile(%L, %L)', pg_temp.app('D'), p) $$;
create function pg_temp.ask(p_kind text, p jsonb, p_file text) returns text language sql as $$
  select format('select public.request_doctor_change(%L, %L, %L, %L)', pg_temp.app('D'), p_kind, p, pg_temp.fid(p_file)) $$;
create function pg_temp.decide(p_kind text, p_file text) returns void language plpgsql as $$
begin
  perform pg_temp.as_user('DR');
  perform public.admin_open_doctor_file(pg_temp.fid(p_file));
  perform public.admin_decide_doctor_change(pg_temp.req(p_kind), 'approve', null);
end $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;


-- RLS and privileges --------------------------------------------------------------------------------
reset role;
select is((select count(*) from pg_class where oid in ('public.conditions'::regclass, 'public.doctor_conditions'::regclass,
  'public.doctor_experience'::regclass, 'public.doctor_education'::regclass, 'public.doctor_photo_purges'::regclass) and relrowsecurity),
  5::bigint, 'RLS is on for every new table');
select is((select count(*) from unnest(array['conditions', 'doctor_conditions', 'doctor_experience', 'doctor_education', 'doctor_photo_purges']) t
  cross join unnest(array['anon', 'authenticated', 'service_role']) r
  cross join unnest(array['select', 'insert', 'update', 'delete']) p where has_table_privilege(r, 'public.' || t, p)), 0::bigint,
  'no API role has any table privilege');
set local role authenticated;
select pg_temp.as_user('OD');
select throws_ok('select * from public.doctor_education', '42501', null, 'a doctor cannot read the table directly');
select throws_ok('insert into public.doctor_conditions (partner_id, condition_slug, position) values (gen_random_uuid(), ''diabetes'', 1)', '42501', null,
  'nor write it');
set local role anon;
select throws_ok('select * from public.conditions', '42501', null, 'a visitor cannot read the list table');
reset role;
select is((select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('my_doctor_photo_file', 'remove_doctor_photo', 'admin_remove_doctor_photo', 'claim_doctor_photo_purge',
    'complete_doctor_photo_purge', 'doctor_photo_purgeable', 'doctor_photo_key', 'doctor_public_text', 'doctor_entries_clean', 'doctor_education_json',
    'doctor_experience_json', 'doctor_change_ends_verification') and has_function_privilege('authenticated', p.oid, 'execute')),
  array['admin_remove_doctor_photo', 'my_doctor_photo_file', 'remove_doctor_photo'], 'signed-in users get only the three guarded functions');
select is((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname in ('my_doctor_photo_file', 'remove_doctor_photo', 'admin_remove_doctor_photo', 'claim_doctor_photo_purge', 'complete_doctor_photo_purge',
    'directory_doctor_photo', 'directory_similar_doctors') and has_function_privilege('anon', p.oid, 'execute')), 0::bigint, 'visitors get none');
select ok(has_function_privilege('service_role', 'public.claim_doctor_photo_purge(integer)', 'execute')
  and has_function_privilege('service_role', 'public.complete_doctor_photo_purge(uuid)', 'execute'), 'the purge job runs as service_role');

-- Conditions and experience (saved at once) ---------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OD');
select ok(jsonb_array_length(pg_temp.mine() -> 'condition_options') > 50, 'the managed list reaches the editor');
select is(pg_temp.mine() -> 'conditions', '[]'::jsonb, 'no conditions yet');
select ok(not pg_temp.row() ?| array['conditions', 'experience', 'education', 'photo'], 'empty lists are left out of the public page');
select lives_ok(pg_temp.save('{"conditions":["migraine","diabetes"],"experience":[
  {"role":"Resident","place":"Test Hospital","start_year":2010,"end_year":2013},
  {"role":"Consultant","place":"Test  Clinic","start_year":2014,"end_year":null}]}'), 'the doctor saves both lists');
select is(pg_temp.mine() -> 'conditions', '["migraine", "diabetes"]'::jsonb, 'conditions keep the doctor''s order');
select is(pg_temp.mine() -> 'experience' -> 0, '{"role":"Consultant","place":"Test Clinic","start_year":2014,"end_year":null}'::jsonb,
  'the present job comes first, spaces tidied');
select is(pg_temp.row() -> 'conditions' -> 0, '{"slug":"migraine","en":"Migraine","hi":"माइग्रेन"}'::jsonb, 'patients see condition names');
select ok(not (pg_temp.row() -> 'experience' -> 0 ? 'end_year'), 'an absent end year means present');
select lives_ok(pg_temp.save('{"biography":"A synthetic biography.","languages":["en"],"years_experience":12}'), 'the deployed app''s three-key save works');
select is(jsonb_array_length(pg_temp.mine() -> 'conditions') + jsonb_array_length(pg_temp.mine() -> 'experience'), 4, 'and keeps both lists');
select throws_ok(pg_temp.save('{"conditions":["not-a-condition"]}'), '22023', 'invalid_field:conditions', 'only listed conditions');
select throws_ok(pg_temp.save('{"conditions":["diabetes","diabetes"]}'), '22023', 'invalid_field:conditions', 'no duplicates');
select throws_ok(pg_temp.save(jsonb_build_object('conditions', (select jsonb_agg(o -> 'slug') from (select o from jsonb_array_elements(pg_temp.mine() -> 'condition_options') o limit 13) x))),
  '22023', 'invalid_field:conditions', 'at most 12');
select throws_ok(pg_temp.save('{"conditions":"diabetes"}'), 'P0001', 'invalid_input', 'a list is needed');
select throws_ok(pg_temp.save(jsonb_build_object('experience', jsonb_build_array(jsonb_build_object('role', r, 'place', 'Test Place', 'start_year', s, 'end_year', e)))),
  '22023', 'invalid_field:experience', 'refused: ' || why)
from (values ('Consultant', 2015, 2010, 'end before start'), ('Consultant', 1900, null, 'too early'), ('Consultant', 2099, null, 'in the future'),
  ('Call 98000 00000', 2015, null, 'a phone number'), ('HCQ verified doctor', 2015, null, 'verification wording'),
  ('See www.example.test', 2015, null, 'a link'), ('A', 2015, null, 'too short')) x(r, s, e, why);
select throws_ok(pg_temp.save('{"experience":[{"role":"Consultant","place":"X Clinic","start_year":2015,"note":"x"}]}'), '22023', 'invalid_field:experience', 'unknown keys');
select throws_ok(pg_temp.save('{"experience":[{"role":"Consultant","place":"X Clinic","start_year":"2015"}]}'), '22023', 'invalid_field:experience', 'years are numbers');
select throws_ok(pg_temp.save('{"experience":[{"role":"Consultant","place":"X Clinic","end_year":2015}]}'), '22023', 'invalid_field:experience', 'a start year is needed');
select throws_ok(pg_temp.save('{"experience":[{"role":"Consultant","place":"X Clinic","start_year":2015},{"role":"consultant","place":"x clinic","start_year":2015}]}'),
  '22023', 'invalid_field:experience', 'no duplicate entries');
select lives_ok(pg_temp.save('{"experience":null}'), 'null clears the list');
select is(pg_temp.mine() -> 'experience', '[]'::jsonb, 'cleared');
reset role;
update public.conditions set active = false where slug = 'migraine';
set local role authenticated;
select pg_temp.as_user('OD');
select lives_ok(pg_temp.save('{"conditions":["migraine","diabetes"]}'), 'a retired condition already on the profile may stay');
select is(jsonb_array_length(pg_temp.row() -> 'conditions'), 1, 'but patients no longer see it');
select pg_temp.as_user('OE');
select throws_ok(format('select public.save_doctor_profile(%L, ''{"conditions":["migraine"]}'')', pg_temp.app('E')), '22023', 'invalid_field:conditions',
  'nobody else can add it');
select throws_ok(format('select public.save_doctor_profile(%L, ''{"conditions":[]}'')', pg_temp.app('D')), 'P0001', 'not_found', 'another doctor cannot save here');

-- Verify and open bookings first --------------------------------------------------------------------
select pg_temp.as_user('OD');
select pg_temp.up('A1', 'agreement', 'application/pdf');
select public.submit_doctor_agreement(pg_temp.app('D'), pg_temp.fid('A1'));
select pg_temp.as_user('DR');
select public.admin_open_doctor_file(pg_temp.fid('A1'));
select public.admin_verify_doctor(pg_temp.pid('D'), 'v1', pg_temp.today());
select public.admin_set_doctor_booking(pg_temp.pid('D'), true);
create temporary table td on commit drop as select pg_temp.td() d;

-- Education (reviewed) ------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select is(pg_temp.mine() -> 'first_fill', '{"registration_year": true, "education": true}'::jsonb, 'both first fills are open');
select pg_temp.up('E1', 'credential_proof', 'application/pdf');
select pg_temp.up('E2', 'credential_proof', 'application/pdf');
select pg_temp.up('PH1', 'doctor_photo', 'image/jpeg');
select throws_ok(format('select public.request_doctor_change(%L, ''education'', ''{"entries":[{"degree":"MBBS","institution":"Test College","end_year":2009}]}'')', pg_temp.app('D')),
  'P0001', 'file_required', 'education needs a proof');
select throws_ok(pg_temp.ask('education', '{"entries":[{"degree":"MBBS","institution":"Test College","end_year":2009}]}', 'PH1'), 'P0001', 'invalid_file', 'a photo is not a proof');
select throws_ok(pg_temp.ask('education', '{"entries":[]}', 'E1'), '22023', 'invalid_field:education', 'an empty list is refused');
select throws_ok(pg_temp.ask('education', '{"entries":[{"degree":"MBBS","institution":"Test College"}]}', 'E1'), '22023', 'invalid_field:education', 'a completion year is needed');
select throws_ok(pg_temp.ask('education', '{"degree":"MBBS"}', 'E1'), '22023', 'invalid_field:education', 'only a list of entries');
select lives_ok(pg_temp.ask('education', '{"entries":[{"degree":"MBBS","institution":"Test College","end_year":2009},
  {"degree":"MD Medicine","institution":"Test Institute","start_year":2010,"end_year":2013}]}', 'E1'), 'the doctor asks');
select is(pg_temp.mine() -> 'changes' -> 0 ->> 'ends_verification', 'false', 'a first list will not end Verified');
select ok(not pg_temp.row() ? 'education', 'not public before review');
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('education')), 'P0001', 'not_authorised', 'a clinic reviewer cannot decide');
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_decide_doctor_change(%L, ''approve'', null)', pg_temp.req('education')), 'P0001', 'proof_not_opened', 'the proof must be opened');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v2'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'change_pending', 'no verification while education waits');
select pg_temp.decide('education', 'E1');
select is(pg_temp.row() -> 'education', '[{"degree":"MD Medicine","institution":"Test Institute","start_year":2010,"end_year":2013},
  {"degree":"MBBS","institution":"Test College","end_year":2009}]'::jsonb, 'approved education is public, newest first');
select is(pg_temp.state(), 'verified', 'the first list keeps Verified');
select is((pg_temp.prof()).booking_enabled, true, 'and bookings');
select is(pg_temp.td(), (select d from td), 'the application details are untouched');
select is(jsonb_array_length(public.admin_doctor_get(pg_temp.pid('D')) -> 'education'), 2, 'staff see the list');
select pg_temp.as_user('OD');
select throws_ok(pg_temp.ask('education', '{"entries":[{"degree":"MD  Medicine","institution":"Test Institute","start_year":2010,"end_year":2013},
  {"degree":"MBBS","institution":"Test College","start_year":null,"end_year":2009}]}', 'E2'), 'P0001', 'no_change', 'order, spaces and null years are not a change');

-- Registration year ---------------------------------------------------------------------------------
select throws_ok(pg_temp.ask('registration', '{"registration_number":"DP1-REG-D","state_council":"MP","registration_year":"2099"}', 'E2'), '22023',
  'invalid_field:registration_year', 'not a future year');
select throws_ok(pg_temp.ask('registration', '{"registration_number":"DP1-REG-D","state_council":"MP","registration_year":2009}', 'E2'), '22023',
  'invalid_field:registration_year', 'the year is text');
select throws_ok(pg_temp.ask('registration', '{"registration_number":"DP1-REG-D","state_council":"MP"}', 'E2'), 'P0001', 'no_change', 'the old app''s form without a year still works');
select lives_ok(pg_temp.ask('registration', '{"registration_number":"DP1-REG-D","state_council":"MP","registration_year":"2009"}', 'E2'), 'the doctor adds the year');
select pg_temp.decide('registration', 'E2');
select is(pg_temp.row() -> 'registration', '{"number":"DP1-REG-D","council":"MP","year":2009}'::jsonb, 'registration is public (DP-2)');
select is(pg_temp.state(), 'verified', 'a first year keeps Verified');
select is(pg_temp.td(), (select d from td), 'the year is not in the application details');
select pg_temp.as_user('OD');
select pg_temp.up('E3', 'credential_proof', 'application/pdf');
select lives_ok(pg_temp.ask('registration', '{"registration_number":"DP1-REG-N","state_council":"MP"}', 'E3'), 'a new number without a year');
select is(pg_temp.mine() -> 'changes' -> 0 ->> 'ends_verification', 'true', 'will end Verified');
select pg_temp.decide('registration', 'E3');
select is(pg_temp.row() -> 'registration', '{"number":"DP1-REG-N","council":"MP"}'::jsonb, 'the old year does not follow a new number');
select is(pg_temp.state(), 'credentials_changed', 'Verified ended');
select is((pg_temp.prof()).booking_enabled, false, 'and bookings are off');

-- Changing an approved list ends Verified -----------------------------------------------------------
select public.admin_verify_doctor(pg_temp.pid('D'), 'v1', pg_temp.today());
select public.admin_set_doctor_booking(pg_temp.pid('D'), true);
select pg_temp.as_user('OD');
select pg_temp.up('E4', 'credential_proof', 'application/pdf');
select public.request_doctor_change(pg_temp.app('D'), 'education', '{"entries":[{"degree":"MBBS","institution":"Other College","end_year":2009}]}', pg_temp.fid('E4'));
select pg_temp.decide('education', 'E4');
select is(jsonb_array_length(pg_temp.row() -> 'education'), 1, 'the list is replaced');
select is(pg_temp.state(), 'credentials_changed', 'changing approved education ends Verified');
select is((pg_temp.prof()).booking_enabled, false, 'and bookings');
select public.admin_verify_doctor(pg_temp.pid('D'), 'v1', pg_temp.today());
select public.admin_set_doctor_booking(pg_temp.pid('D'), true);

-- Photo ---------------------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok(format('select public.start_doctor_file(%L, ''doctor_photo'', ''image/png'', 1000)', pg_temp.app('D')), 'P0001', 'invalid_file', 'JPEG only');
select throws_ok(format('select public.start_doctor_file(%L, ''doctor_photo'', ''image/jpeg'', 2097153)', pg_temp.app('D')), 'P0001', 'invalid_file', 'at most 2 MB');
select throws_ok(pg_temp.ask('photo', '{}', 'E4'), 'P0001', 'invalid_file', 'a proof is not a photo');
select throws_ok(pg_temp.ask('photo', '{"photo_file_id":"x"}', 'PH1'), 'P0001', 'invalid_input', 'a photo request carries no values');
select lives_ok(pg_temp.ask('photo', '{}', 'PH1'), 'the doctor sends a photo');
select is((select c -> 'proposed' from jsonb_array_elements(pg_temp.mine() -> 'changes') c where c ->> 'kind' = 'photo'), '{}'::jsonb, 'no raw file id in the doctor''s view');
select is(public.my_doctor_photo_file(pg_temp.app('D'), true), (select path from f where name = 'PH1'), 'the doctor can preview the pending photo');
select throws_ok(format('select public.my_doctor_photo_file(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'there is no approved photo yet');
select pg_temp.as_user('OE');
select throws_ok(format('select public.my_doctor_photo_file(%L, true)', pg_temp.app('D')), 'P0001', 'not_found', 'another doctor cannot');
select throws_ok(format('select public.remove_doctor_photo(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'nor remove it');
reset role;
select is(public.directory_doctor_photo(pg_temp.ref('D')), null, 'a pending photo is not public');
set local role authenticated;
select pg_temp.decide('photo', 'PH1');
select is(pg_temp.state(), 'verified', 'a photo never affects the badge');
select is((pg_temp.prof()).booking_enabled, true, 'nor bookings');
select is(pg_temp.row() ->> 'photo', left(pg_temp.fid('PH1')::text, 8), 'the page gets an 8-character key');
reset role;
select is(public.directory_doctor_photo(pg_temp.ref('D')) ->> 'path', (select path from f where name = 'PH1'), 'the web server finds the file');
update public.partner_listings set hidden_at = now(), hidden_by = (select id from u where name = 'S1'), hidden_reason = 'Hidden for a test.' where application_id = pg_temp.app('D');
select is(public.directory_doctor_photo(pg_temp.ref('D')), null, 'not for a hidden doctor');
update public.partner_listings set hidden_at = null, hidden_by = null, hidden_reason = null where application_id = pg_temp.app('D');
set local role authenticated;
-- HCQ removes it while a replacement waits; the replacement can still be approved.
select pg_temp.as_user('OD');
select pg_temp.up('PH2', 'doctor_photo', 'image/jpeg');
select public.request_doctor_change(pg_temp.app('D'), 'photo', '{}', pg_temp.fid('PH2'));
select throws_ok(format('select public.admin_remove_doctor_photo(%L, ''Shows another person.'')', pg_temp.pid('D')), 'P0001', null, 'a doctor cannot use the staff tool');
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_remove_doctor_photo(%L, ''Shows another person.'')', pg_temp.pid('D')), 'P0001', 'not_authorised', 'nor a clinic reviewer');
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_remove_doctor_photo(%L, null)', pg_temp.pid('D')), 'P0001', 'reason_required', 'a reason is needed');
select lives_ok(format('select public.admin_remove_doctor_photo(%L, ''Shows another person.'')', pg_temp.pid('D')), 'HCQ removes the photo');
select ok(not pg_temp.row() ? 'photo', 'gone from the page at once');
reset role;
select is((select metadata::text from public.audit_log where action = 'doctor_profile.photo_removed_by_staff'), '{}', 'the reason is not audited');
set local role authenticated;
select pg_temp.as_user('OD');
select is(pg_temp.mine() ->> 'photo_removed_reason', 'Shows another person.', 'the doctor sees why');
select pg_temp.decide('photo', 'PH2');
select is(pg_temp.row() ->> 'photo', left(pg_temp.fid('PH2')::text, 8), 'the waiting replacement is approved');
-- The doctor removes it, with another pending.
select pg_temp.as_user('OD');
select is(pg_temp.mine() -> 'photo_removed_reason', 'null'::jsonb, 'the old reason is cleared');
select pg_temp.up('PH3', 'doctor_photo', 'image/jpeg');
select public.request_doctor_change(pg_temp.app('D'), 'photo', '{}', pg_temp.fid('PH3'));
select lives_ok(format('select public.remove_doctor_photo(%L)', pg_temp.app('D')), 'the doctor takes the photo down');
select is((select c ->> 'status' from jsonb_array_elements(pg_temp.mine() -> 'changes') c where c ->> 'kind' = 'photo' limit 1) = 'pending', false, 'the pending one is withdrawn');
select throws_ok(format('select public.remove_doctor_photo(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'nothing left to remove');

-- Purge ---------------------------------------------------------------------------------------------
reset role;
select is((select count(*) from public.claim_doctor_photo_purge(10)), 0::bigint, 'nothing goes inside the upload window');
update public.shop_files set pending_expires_at = now() - interval '1 minute' where id in (pg_temp.fid('PH1'), pg_temp.fid('PH2'), pg_temp.fid('PH3'), pg_temp.fid('E4'));
update public.doctor_profiles set photo_file_id = pg_temp.fid('PH2') where partner_id = pg_temp.pid('D');
select is((select array_agg(file_id order by file_id) from public.claim_doctor_photo_purge(10)),
  (select array_agg(id order by id) from f where name in ('PH1', 'PH3')), 'old photos are claimed; the current photo and proofs are not');
select is((select count(*) from public.claim_doctor_photo_purge(10)), 0::bigint, 'claimed files are leased');
select public.complete_doctor_photo_purge(pg_temp.fid('PH1'));
select public.complete_doctor_photo_purge(pg_temp.fid('PH1'));
select is(pg_temp.audits('shop_file.purged'), 1::bigint, 'one deletion, recorded once');
update public.doctor_photo_purges set claimed_until = now() - interval '1 minute' where bytes_deleted_at is null;
select is((select array_agg(file_id) from public.claim_doctor_photo_purge(10)), array[pg_temp.fid('PH3')], 'an expired lease is retried');

-- Public reads --------------------------------------------------------------------------------------
select ok(public.directory_row(pg_temp.app('D'), false)::text !~ '"(registration|council|conditions|education|experience)"', 'list rows carry no details');
select ok(pg_temp.row()::text !~ '(example\.test|\+91|Test Street|Test Colony|storage_path|file_id|DP1 Test)', 'no email, phone, address, business name or file path');
update public.partners set profile_state = 'approved' where application_id = pg_temp.app('C');
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x) from (select '[["08:00","20:00"]]'::jsonb x) y;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
select pg_temp.pid('C'), pg_temp.pid(d), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now() from unnest(array['D', 'F']) d;
update public.clinic_doctor_links set state = 'active', decided_at = now() where clinic_id = pg_temp.pid('C');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x), 30, public.ist_today(), 'active', 'clinic',
  (select id from u where name = 'OC') from public.clinic_doctor_links l, (select '[["09:00","12:00"]]'::jsonb x) y where l.clinic_id = pg_temp.pid('C');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 50000, (select id from u where name = 'OD') from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
update public.doctor_profiles set booking_enabled = true, booking_set_by = (select id from u where name = 'S1'), booking_set_at = now() where partner_id = pg_temp.pid('F');
select is(public.directory_places(pg_temp.ref('D')) -> 'clinics' -> 0 -> 'address' ->> 'line1', '12 Test Street', 'the clinic''s own address reaches the doctor page');
select ok(public.directory_places(pg_temp.ref('D')) -> 'clinics' -> 0 ?& array['hours', 'open_now', 'special_days', 'week'], 'with its hours, special days and the doctor''s timings');
select ok(not public.directory_places(pg_temp.ref('D')) -> 'clinics' -> 0 ? 'lat', 'an unconfirmed pin stays private');
select ok((public.directory_places(pg_temp.ref('D')) -> 'clinics')::text !~ '(\+91|example\.test)', 'no clinic phone or email is added');
select is(public.directory_places(pg_temp.ref('E')) -> 'clinics', '[]'::jsonb, 'an online-only doctor has no places');

update public.app_settings set int_value = 0 where key = 'clinic_booking_open';
create function pg_temp.sim(p_name text) returns jsonb language sql as $$ select coalesce(jsonb_agg(d order by n), '[]') from jsonb_array_elements(public.directory_similar_doctors(pg_temp.ref(p_name)) -> 'doctors') with ordinality e(d, n)
  where d ->> 'reference' in (select pg_temp.ref(name) from apps) $$;
select is(pg_temp.sim('D') -> 0 ->> 'name', 'Dr Test Same', 'the same speciality comes first (any letter case)');
select ok(pg_temp.sim('D')::text !~ 'Cother|Ctwo', 'never an online-only doctor or the doctor themself');
select is(pg_temp.sim('D') -> 0 ->> 'fee_paise', '50000', 'with the lowest clinic fee');
select ok(not pg_temp.sim('D') -> 0 ? 'next_slot', 'no time while booking is closed');
update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
select ok((pg_temp.sim('D') -> 0 ->> 'next_slot')::timestamptz > now(), 'the next free time once booking is open');
select ok(jsonb_array_length(public.directory_similar_doctors(pg_temp.ref('D')) -> 'doctors') <= 3, 'at most 3');
select is(public.directory_similar_doctors(pg_temp.ref('E')) -> 'doctors', '[]'::jsonb, 'an online-only doctor has no city to compare');
update public.partner_applications set status = 'suspended' where id = pg_temp.app('F');
select ok(pg_temp.sim('D')::text !~ 'Dr Test Same', 'a suspended doctor is never suggested');
select is(public.directory_similar_doctors(pg_temp.ref('F')), null, 'an unlisted doctor has no page');
select is(public.directory_similar_doctors('CLN-ABCDEF'), null, 'only doctor references');

select * from finish();
rollback;
