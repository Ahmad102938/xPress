-- C3a (docs/specs/doctor-c3a-record-and-profile.md §5): doctor record on approval (listing reference), profile
-- copied safely, owner edits (rules, Addendum B wording), staff reads by role, directory row, no Verified look,
-- doctor records never reach shop/clinic helpers. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f2a00000-0000-4000-8000-000000000001', 'f2b00000-0000-4000-8000-000000000001', 'c3a.s1@example.test'),
  ('OC', 'f2a00000-0000-4000-8000-000000000011', 'f2b00000-0000-4000-8000-000000000011', 'c3a.oc@example.test'),
  ('OD', 'f2a00000-0000-4000-8000-000000000012', 'f2b00000-0000-4000-8000-000000000012', 'c3a.od@example.test'),
  ('OS', 'f2a00000-0000-4000-8000-000000000013', 'f2b00000-0000-4000-8000-000000000013', 'c3a.os@example.test'),
  ('OP', 'f2a00000-0000-4000-8000-000000000014', 'f2b00000-0000-4000-8000-000000000014', 'c3a.op@example.test'),
  ('OX', 'f2a00000-0000-4000-8000-000000000015', 'f2b00000-0000-4000-8000-000000000015', 'c3a.ox@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C3a ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into u values
  ('DR', 'f2a00000-0000-4000-8000-000000000021', 'f2b00000-0000-4000-8000-000000000021', 'c3a.dr@example.test'),
  ('CR', 'f2a00000-0000-4000-8000-000000000022', 'f2b00000-0000-4000-8000-000000000022', 'c3a.cr@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('DR', 'CR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('DR', 'CR');
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'C3a ' || name, 'active' from u where name in ('DR', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'DR' then 'doctor_reviewer' else 'clinic_reviewer' end from u where name in ('DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f2c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C3A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f2c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Cone","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C3A-REG-D","state_medical_council":"MP","consult_mode":"online","languages":["Hindi","A language name that is forty chars long"],"years_experience":12}'),
  ('S', 'f2c00000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C3A-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('P', 'f2c00000-0000-4000-8000-000000000004', 'OP', 'clinic',
   '{"clinic_registration_number":"C3A-CL-P","owner_admin_name":"Test Admin","applicant_is_owner":true}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C3a Test ' || a.name, '+9196800000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c3a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c1-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner where a.ptype <> 'shop';
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OS', 'OP');


create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.prof(p_name text) returns public.doctor_profiles language sql security definer as $$
  select d.* from public.doctor_profiles d join public.partners p on p.id = d.partner_id where p.application_id = (select id from apps where name = p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;

select is((select reference from public.partners where id = pg_temp.pid('D')), pg_temp.ref('D'), 'the doctor record adopts the listing reference');
select is((select partner_type::text || '|' || profile_state::text from public.partners where id = pg_temp.pid('D')), 'independent_doctor|approved',
  'a doctor record is approved (Registered Doctor)');
select is((pg_temp.prof('D')).languages, array['A language name that is forty chars long', 'Hindi'], 'a 40-character language is copied without failing the approval');
select is((pg_temp.prof('D')).years_experience, 12, 'experience is copied');
select is(public.partner_verified_on(pg_temp.pid('D')), null, 'a doctor never reads as "Verified on"');
select is(public.partner_create_doctor_record(pg_temp.app('D')), pg_temp.pid('D'), 'creation is idempotent');
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('D'), 'suspended', 'C3a test suspension');
select public.review_partner_application(pg_temp.app('D'), 'approved', 'C3a test restore');
reset role;
select is((select count(*)::int from public.partners where application_id = pg_temp.app('D')), 1, 'suspend and restore keep one record');

set local role authenticated;
select pg_temp.as_user('OD');
select is(public.my_doctor_profile(pg_temp.app('D')) ->> 'registration_number', 'C3A-REG-D', 'the doctor reads their credentials');
select throws_ok(format($$ select public.save_doctor_profile(%L, '{"biography":"A-CureXpress Verified specialist"}') $$, pg_temp.app('D')),
  '22023', 'invalid_field:biography', 'a biography that claims verification is refused');
select throws_ok(format($$ select public.save_doctor_profile(%L, '{"full_name":"Dr New"}') $$, pg_temp.app('D')), 'P0001', 'invalid_input', 'credentials are not editable here');
select throws_ok(format($$ select public.save_doctor_profile(%L, '{"years_experience":71}') $$, pg_temp.app('D')), '22023', 'invalid_field:years_experience', 'experience over 70 is refused');
select lives_ok(format($$ select public.save_doctor_profile(%L, '{"biography":"  General physician with a focus on diabetes care.  ","languages":["English"," English ","Marathi",""]}') $$, pg_temp.app('D')),
  'the doctor saves biography and languages');
select is(public.my_doctor_profile(pg_temp.app('D')) -> 'languages', '["English", "Marathi"]'::jsonb, 'languages trimmed and de-duplicated');
select is(public.my_doctor_profile(pg_temp.app('D')) ->> 'years_experience', '12', 'absent keys are kept');
select pg_temp.as_user('OC');
select throws_ok(format('select public.my_doctor_profile(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'a clinic owner cannot read a doctor profile');
select throws_ok(format('select public.my_doctor_profile(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'a clinic id is not a doctor');
select pg_temp.as_user('OD');
select throws_ok(format('select public.clinic_member_access(%L, array[''owner''])', pg_temp.app('D')), '42501', null, 'clinic helpers are internal');
select is(jsonb_array_length(public.my_team_state() -> 'memberships'), 0, 'a doctor has no clinic membership');

-- Staff
select pg_temp.as_user('CR');
select throws_ok('select public.admin_doctor_list()', 'P0001', 'not_authorised', 'a clinic reviewer cannot list doctors');
select pg_temp.as_user('DR');
select is(public.admin_doctor_list('test cone') -> 0 ->> 'reference', pg_temp.ref('D'), 'a doctor reviewer finds the doctor');
select is(public.admin_doctor_get(pg_temp.pid('D')) ->> 'biography', 'General physician with a focus on diabetes care.', 'and sees the profile');
reset role;

-- Public
select is(public.directory_row(pg_temp.app('D'), true) ->> 'biography', 'General physician with a focus on diabetes care.', 'the public page shows the biography');
select is(public.directory_row(pg_temp.app('D'), true) ->> 'badge', 'registered', 'the public label stays Registered Doctor');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('D') and action = 'doctor_profile.saved'), 1, 'the save is audited');

select * from finish();
rollback;
