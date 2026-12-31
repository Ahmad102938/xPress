-- DP4a (docs/specs/doctor-dp4-saved-and-reviews.md): saved doctors are private to one account. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fda00000-0000-4000-8000-000000000001', 'fdb00000-0000-4000-8000-000000000001', 'dp4.s1@example.test'),
  ('CR', 'fda00000-0000-4000-8000-000000000002', 'fdb00000-0000-4000-8000-000000000002', 'dp4.cr@example.test'),
  ('OC', 'fda00000-0000-4000-8000-000000000011', 'fdb00000-0000-4000-8000-000000000011', 'dp4.oc@example.test'),
  ('OE', 'fda00000-0000-4000-8000-000000000012', 'fdb00000-0000-4000-8000-000000000012', 'dp4.oe@example.test'),
  ('MD', 'fda00000-0000-4000-8000-000000000003', 'fdb00000-0000-4000-8000-000000000003', 'dp4.md@example.test'),
  ('OD', 'fda00000-0000-4000-8000-000000000021', 'fdb00000-0000-4000-8000-000000000021', 'dp4.od@example.test'),
  ('PA', 'fda00000-0000-4000-8000-000000000031', 'fdb00000-0000-4000-8000-000000000031', 'dp4.pa@example.test'),
  ('PB', 'fda00000-0000-4000-8000-000000000032', 'fdb00000-0000-4000-8000-000000000032', 'dp4.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB', 'OC');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'DP4 ' || name, 'active' from u where name in ('S1', 'CR', 'MD');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'CR' then 'clinic_reviewer' else 'super_admin' end from u where name in ('S1', 'CR', 'MD');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR', 'MD');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'fdc00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"DP4-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('E', 'fdc00000-0000-4000-8000-000000000003', 'OE', 'clinic',
   '{"clinic_registration_number":"DP4-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fdc00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Review Eight","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"DP4-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'DP4 Test ' || a.name, '+9196970000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'dp4.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/dp4-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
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

select is_empty($$ select r, p from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
  where has_table_privilege(r, 'public.saved_doctors', p) $$, 'no API role has any privilege on saved_doctors');
select is((select relrowsecurity from pg_class where oid = 'public.saved_doctors'::regclass), true, 'RLS is on');
select is((select count(*) from unnest(array['save_doctor(text)', 'unsave_doctor(text)', 'doctor_saved(text)', 'my_saved_doctors()']) f
  where has_function_privilege('authenticated', 'public.' || f, 'execute') and not has_function_privilege('anon', 'public.' || f, 'execute')
    and not has_function_privilege('service_role', 'public.' || f, 'execute')), 4::bigint, 'the four functions are for signed-in accounts only');

set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok('select * from public.saved_doctors', '42501', null, 'a patient cannot read the table');
select throws_ok($$ insert into public.saved_doctors select id, id from u limit 1 $$, '42501', null, 'nor write to it');
select throws_ok($$ select public.save_doctor('DOC-ZZZZZZ') $$, 'P0001', 'not_found', 'an unknown doctor');
select throws_ok($$ select public.save_doctor(pg_temp.ref('C')) $$, 'P0001', 'not_found', 'a clinic is not a doctor');
select is(public.doctor_saved(pg_temp.ref('D')), false, 'not saved yet');
select lives_ok($$ select public.save_doctor(pg_temp.ref('D')) $$, 'a patient saves a listed doctor');
select lives_ok($$ select public.save_doctor(pg_temp.ref('D')) $$, 'saving again is not an error');
select is(jsonb_array_length(public.my_saved_doctors()), 1, 'and saves it once');
select is(public.my_saved_doctors() -> 0 ->> 'name', 'Dr Review Eight', 'the list has the public details');
select pg_temp.as_user('PB');
select is(public.doctor_saved(pg_temp.ref('D')), false, 'another patient sees nothing of it');
select is(public.my_saved_doctors(), '[]'::jsonb, 'their list is their own');
select lives_ok($$ select public.unsave_doctor(pg_temp.ref('D')) $$, 'removing what is not saved is not an error');
select pg_temp.as_user('PA');
select is(public.doctor_saved(pg_temp.ref('D')), true, 'and removes nobody else''s row');
select pg_temp.as_user('OC');
select throws_ok($$ select public.save_doctor(pg_temp.ref('D')) $$, 'P0001', 'not_found', 'an account without a patient profile cannot save');

reset role;
update public.app_settings set int_value = 1 where key = 'saved_doctors_max';
insert into public.saved_doctors (account_id, doctor_id) select id, pg_temp.pid('C') from u where name = 'PB';
set local role authenticated;
select pg_temp.as_user('PB');
select throws_ok($$ select public.save_doctor(pg_temp.ref('D')) $$, 'P0001', 'limit_reached', 'the list has a limit');

reset role;
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 second' from u where name = 'OD';
set local role authenticated;
select pg_temp.as_user('PA');
select is((select array_agg(k order by k) from jsonb_object_keys(public.my_saved_doctors() -> 0) k), array['listed', 'reference', 'saved_at'],
  'a doctor no longer listed keeps no details');
select is(public.my_saved_doctors() -> 0 ->> 'listed', 'false', 'and says so');
select throws_ok($$ select public.save_doctor(pg_temp.ref('D')) $$, 'P0001', 'not_found', 'and cannot be saved');
select lives_ok($$ select public.unsave_doctor(lower(pg_temp.ref('D'))) $$, 'but can be removed');
select is(public.my_saved_doctors(), '[]'::jsonb, 'and is gone');
select set_config('request.jwt.claims', '{}', true);
select throws_ok('select public.my_saved_doctors()', 'P0001', 'not_authenticated', 'nobody signed in: no list');
reset role;
select is((select count(*) from public.audit_log where subject_type = 'saved_doctor' or metadata::text ilike '%saved%'), 0::bigint, 'a private list is not audited');
select * from finish();
rollback;
