-- C3b-1 (docs/specs/doctor-c3b1-verification.md §6): Verified only with all checks and the agreement; live end
-- when a check lapses, on expiry, revocation or suspension; booking switch; roles and own record. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f3a00000-0000-4000-8000-000000000001', 'f3b00000-0000-4000-8000-000000000001', 'c3b1.s1@example.test'),
  ('OC', 'f3a00000-0000-4000-8000-000000000011', 'f3b00000-0000-4000-8000-000000000011', 'c3b1.oc@example.test'),
  ('OD', 'f3a00000-0000-4000-8000-000000000012', 'f3b00000-0000-4000-8000-000000000012', 'c3b1.od@example.test'),
  ('OS', 'f3a00000-0000-4000-8000-000000000013', 'f3b00000-0000-4000-8000-000000000013', 'c3b1.os@example.test'),
  ('OP', 'f3a00000-0000-4000-8000-000000000014', 'f3b00000-0000-4000-8000-000000000014', 'c3b1.op@example.test'),
  ('OX', 'f3a00000-0000-4000-8000-000000000015', 'f3b00000-0000-4000-8000-000000000015', 'c3b1.ox@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C3b1 ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into u values
  ('DR', 'f3a00000-0000-4000-8000-000000000021', 'f3b00000-0000-4000-8000-000000000021', 'c3b1.dr@example.test'),
  ('CR', 'f3a00000-0000-4000-8000-000000000022', 'f3b00000-0000-4000-8000-000000000022', 'c3b1.cr@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('DR', 'CR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('DR', 'CR');
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'C3b1 ' || name, 'active' from u where name in ('DR', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'DR' then 'doctor_reviewer' else 'clinic_reviewer' end from u where name in ('DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('DR', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f3c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C3B1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f3c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Cone","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C3B1-REG-D","state_medical_council":"MP","consult_mode":"online","languages":["Hindi","A language name that is forty chars long"],"years_experience":12}'),
  ('S', 'f3c00000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C3B1-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(pg_temp.today() + 400, 'YYYY-MM-DD'))),
  ('P', 'f3c00000-0000-4000-8000-000000000004', 'OP', 'clinic',
   '{"clinic_registration_number":"C3B1-CL-P","owner_admin_name":"Test Admin","applicant_is_owner":true}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C3b1 Test ' || a.name, '+9196900000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c3b1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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


create function pg_temp.doc(p_name text, p_type text, p_verified boolean) returns void language sql security definer as $$
  insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes,
    review_state, pending_expires_at, uploaded_at)
  select a.id, a.owner_user_id, p_type, a.owner_user_id::text || '/c3b1-' || p_type || '.pdf', 'application/pdf', 100, 100, 'uploaded',
    now() + interval '1 hour', now() from public.partner_applications a where a.id = (select id from apps where name = p_name);
  update public.partner_documents set verified_at = case when p_verified then now() end
  where application_id = (select id from apps where name = p_name) and doc_type = p_type $$;
create function pg_temp.row(p_name text) returns jsonb language sql security definer as $$
  select public.directory_row((select id from apps where name = p_name), true) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
-- The doctor's own reviewer account (OD becomes staff to test own_record).
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'C3b1 OD', 'active' from u where name = 'OD';
insert into public.staff_role_assignments (user_id, role_key) select id, 'doctor_reviewer' from u where name = 'OD';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'OD';

set local role authenticated;
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'checklist_incomplete',
  'verification needs every check');
reset role;
select pg_temp.doc('D', 'qualification_certificate', true);
select pg_temp.doc('D', 'id_proof', true);
-- C3b-2: verification also needs the doctor's uploaded agreement, opened by the verifier.
insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, size_bytes,
  object_version, state, pending_expires_at, uploaded_at)
select 'f3d00000-0000-4000-8000-000000000001', pg_temp.pid('D'), u.id, 'agreement',
  u.id::text || '/f3d00000-0000-4000-8000-000000000001.pdf', 'application/pdf', 100, 100, 'v1', 'uploaded', now() + interval '1 hour', now()
from u where name = 'OD';
insert into storage.objects (bucket_id, name, metadata, version)
select 'partner-documents', storage_path, jsonb_build_object('mimetype', 'application/pdf', 'size', 100), 'v1'
from public.shop_files where id = 'f3d00000-0000-4000-8000-000000000001';
update public.doctor_profiles set agreement_file_id = 'f3d00000-0000-4000-8000-000000000001', agreement_uploaded_at = now() - interval '1 minute'
where partner_id = pg_temp.pid('D');
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata)
select id, 'shop_file.opened', 'shop_file', 'f3d00000-0000-4000-8000-000000000001', '{}'::jsonb from u where name in ('DR', 'OD', 'S1');
set local role authenticated;
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'not_authorised', 'a clinic reviewer cannot verify');
select pg_temp.as_user('OD');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'own_record', 'a doctor cannot verify themselves');
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today() + 1)', pg_temp.pid('D')), '22023', 'invalid_field:signed_on', 'a future signing date is refused');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today() - 400)', pg_temp.pid('D')), '22023', 'invalid_field:signed_on', 'an agreement already past its validity is refused');
select ok(pg_temp.row('D') -> 'verification' is null, 'not verified yet: no verification in the public payload');
select lives_ok(format('select public.admin_verify_doctor(%L, ''HCQ-AGR-2026.1'', pg_temp.today() - 10)', pg_temp.pid('D')), 'the reviewer verifies');
select throws_ok(format('select public.admin_verify_doctor(%L, ''v1'', pg_temp.today())', pg_temp.pid('D')), 'P0001', 'already_verified', 'no second current verification');
reset role;
select is(pg_temp.row('D') -> 'verification' -> 'checked', '["registration_certificate", "qualification_certificate", "identity"]'::jsonb, 'the public payload says what was checked');
select is(pg_temp.row('D') ->> 'badge', 'registered', 'the old badge key is unchanged for older web builds');
select is((select valid_until from public.doctor_verifications where partner_id = pg_temp.pid('D')), (pg_temp.today() - 10 + interval '12 months')::date, 'valid for 12 months');
set local role authenticated;
select pg_temp.as_user('OD');
select is(public.my_doctor_profile(pg_temp.app('D')) -> 'verification' ->> 'state', 'verified', 'the doctor sees Verified');

-- A lapsed check ends verification at once.
reset role;
update public.partner_documents set verified_at = null where application_id = pg_temp.app('D') and doc_type = 'id_proof';
select ok(pg_temp.row('D') -> 'verification' is null, 'a lapsed check removes the badge');
set local role authenticated;
select pg_temp.as_user('OD');
select is(public.my_doctor_profile(pg_temp.app('D')) -> 'verification' ->> 'state', 'checks_lapsed', 'and the doctor sees why');
reset role;
update public.partner_documents set verified_at = now() where application_id = pg_temp.app('D') and doc_type = 'id_proof';
select ok(pg_temp.row('D') -> 'verification' is not null, 'restoring the check restores the badge');

-- Suspension hides it; restore brings it back.
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('D'), 'suspended', 'C3b1 suspension test');
reset role;
select ok((public.doctor_verification_current(pg_temp.pid('D'))).id is null, 'a suspended doctor is not verified');
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('D'), 'approved', 'C3b1 restore test');
reset role;
select ok((public.doctor_verification_current(pg_temp.pid('D'))).id is not null, 'after a restore within validity it counts again');

-- Revoke
set local role authenticated;
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_revoke_doctor_verification(%L, ''short'')', pg_temp.pid('D')), 'P0001', 'reason_required', 'a revoke needs a reason');
select lives_ok(format('select public.admin_revoke_doctor_verification(%L, ''Agreement withdrawn by the doctor'')', pg_temp.pid('D')), 'the reviewer revokes');
select throws_ok(format('select public.admin_revoke_doctor_verification(%L, ''Agreement withdrawn again'')', pg_temp.pid('D')), 'P0001', 'not_found', 'nothing left to revoke');
reset role;
select ok(pg_temp.row('D') -> 'verification' is null, 'a revoked doctor shows no badge');

-- Booking switch
set local role authenticated;
select pg_temp.as_user('DR');
select lives_ok(format('select public.admin_set_doctor_booking(%L, true)', pg_temp.pid('D')), 'bookings switched on');
select pg_temp.as_user('OD');
select is((public.my_doctor_profile(pg_temp.app('D')) ->> 'booking_enabled')::boolean, true, 'the doctor sees bookings on');
reset role;
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('D') and action in
  ('doctor_profile.verified', 'doctor_profile.verification_revoked', 'doctor_profile.booking_set')), 3, 'each staff action is audited');

select * from finish();
rollback;
