-- C6 (docs/specs/clinic-c6-public-roster.md §5): the public places of a clinic and of a doctor. Only live, listed,
-- visits-on links; in-limit fees; timings clipped to clinic hours; a current closure; service_role only. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f8a00000-0000-4000-8000-000000000001', 'f8b00000-0000-4000-8000-000000000001', 'c6.s1@example.test'),
  ('OC', 'f8a00000-0000-4000-8000-000000000011', 'f8b00000-0000-4000-8000-000000000011', 'c6.oc@example.test'),
  ('OK', 'f8a00000-0000-4000-8000-000000000012', 'f8b00000-0000-4000-8000-000000000012', 'c6.ok@example.test'),
  ('OD', 'f8a00000-0000-4000-8000-000000000021', 'f8b00000-0000-4000-8000-000000000021', 'c6.od@example.test'),
  ('OE', 'f8a00000-0000-4000-8000-000000000022', 'f8b00000-0000-4000-8000-000000000022', 'c6.oe@example.test'),
  ('OH', 'f8a00000-0000-4000-8000-000000000023', 'f8b00000-0000-4000-8000-000000000023', 'c6.oh@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'C6 S1', 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'f8c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C6-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('K', 'f8c00000-0000-4000-8000-000000000002', 'OK', 'clinic',
   '{"clinic_registration_number":"C6-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f8c00000-0000-4000-8000-000000000003', 'OD', 'independent_doctor',
   '{"full_name":"Dr Alpha Six","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C6-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'f8c00000-0000-4000-8000-000000000004', 'OE', 'independent_doctor',
   '{"full_name":"Dr Beta Six","qualifications":"MBBS","speciality":"ENT","medical_registration_number":"C6-REG-E","state_medical_council":"MP","consult_mode":"at_clinic"}'),
  ('H', 'f8c00000-0000-4000-8000-000000000005', 'OH', 'independent_doctor',
   '{"full_name":"Dr Gamma Hidden","qualifications":"MBBS","speciality":"Skin","medical_registration_number":"C6-REG-H","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C6 Test ' || a.name, '+9196950000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c6.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c6-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OK', 'OD', 'OE', 'OH');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.pid(p_name text) returns uuid language sql as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.every(p text) returns jsonb language sql as $$
  select jsonb_build_object('1', p::jsonb, '2', p::jsonb, '3', p::jsonb, '4', p::jsonb, '5', p::jsonb, '6', p::jsonb, '7', p::jsonb) $$;
create function pg_temp.names(p_ref text) returns text language sql as $$
  select string_agg(d ->> 'name', ',' order by d ->> 'name') from jsonb_array_elements(public.directory_places(p_ref) -> 'doctors') d $$;
create function pg_temp.doc(p_clinic text, p_doctor text) returns jsonb language sql as $$
  select d from jsonb_array_elements(public.directory_places(pg_temp.ref(p_clinic)) -> 'doctors') d
  where d ->> 'reference' = pg_temp.ref(p_doctor) $$;

grant select on u, apps to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
update public.partners set profile_state = 'approved' where partner_type = 'clinic' and application_id in (select id from apps);
insert into public.shop_hours_versions (partner_id, week) select pg_temp.pid(n), pg_temp.every('[["09:00","14:00"]]') from unnest(array['C', 'K']) n;
-- Links: C-D, C-E, C-H, K-D active; doctor timings and fees.
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
select pg_temp.pid(c), pg_temp.pid(d), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now()
from (values ('C', 'D'), ('C', 'E'), ('C', 'H'), ('K', 'D')) x(c, d);
update public.clinic_doctor_links set state = 'active', decided_at = now() where state = 'pending_hcq';
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, pg_temp.every('[["12:00","16:00"]]'), 30, public.ist_today(), 'active', 'clinic', (select id from u where name = 'OC')
from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
values (pg_temp.pid('D'), null, pg_temp.every('[["18:00","20:00"]]'), 15, public.ist_today(), 'active', 'doctor', (select id from u where name = 'OD'));
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 60000, (select id from u where name = 'OD') from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) values (pg_temp.pid('D'), null, 40000, (select id from u where name = 'OD'));
update public.partner_listings set hidden_at = now(), hidden_by = (select id from u where name = 'S1'), hidden_reason = 'Hidden for a test.'
where application_id = (select id from apps where name = 'H');

-- Clinic roster ---------------------------------------------------------------------------------
select is(pg_temp.names(pg_temp.ref('C')), 'Dr Alpha Six,Dr Beta Six', 'the roster shows live, listed doctors only (a hidden doctor is left out)');
select is((public.directory_places(pg_temp.ref('C')) ->> 'total')::int, 2, 'with the total');
select is(pg_temp.doc('C', 'D') ->> 'fee_paise', '60000', 'the fee at this clinic');
select is(pg_temp.doc('C', 'D') -> 'week' -> '1', '[["12:00", "14:00"]]'::jsonb, 'timings are clipped to the clinic''s hours');
select is((pg_temp.doc('C', 'D') ->> 'verified')::boolean, false, 'not verified: shown as registered');
select ok(not (pg_temp.doc('C', 'D') ?| array['link_id', 'visits_off', 'state', 'slot_minutes']), 'no internal fields');
update public.app_settings set int_value = 50000 where key = 'doctor_fee_max_paise';
select ok(not (pg_temp.doc('C', 'D') ? 'fee_paise'), 'a fee outside the limits is not shown');
update public.app_settings set int_value = 500000 where key = 'doctor_fee_max_paise';
insert into public.clinic_link_switches (link_id, visits_off, changed_by)
select l.id, true, (select id from u where name = 'OC') from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C') and l.doctor_id = pg_temp.pid('E');
select is(pg_temp.names(pg_temp.ref('C')), 'Dr Alpha Six', 'visits switched off: left out');
update public.partner_listings set hidden_at = null, hidden_by = null, hidden_reason = null where application_id = (select id from apps where name = 'H');
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 minute' from u where name = 'OH';
select is(pg_temp.names(pg_temp.ref('C')), 'Dr Alpha Six', 'a doctor without listing consent is left out');

-- Doctor places ---------------------------------------------------------------------------------
select is(jsonb_array_length(public.directory_places(pg_temp.ref('D')) -> 'clinics'), 2, 'the doctor page lists both clinics');
select is(public.directory_places(pg_temp.ref('D')) -> 'online', '{"fee_paise": 40000, "week": {"1": [["18:00", "20:00"]], "2": [["18:00", "20:00"]], "3": [["18:00", "20:00"]], "4": [["18:00", "20:00"]], "5": [["18:00", "20:00"]], "6": [["18:00", "20:00"]], "7": [["18:00", "20:00"]]}}'::jsonb,
  'and online with fee and timings');
select ok(not (public.directory_places(pg_temp.ref('D')) -> 'clinics' -> 0 ? 'week')
          or (public.directory_places(pg_temp.ref('D')) -> 'clinics' -> 0 ->> 'reference') = pg_temp.ref('C'),
  'a clinic without the doctor''s timings shows none');
select ok(not (public.directory_places(pg_temp.ref('E')) ? 'online') or public.directory_places(pg_temp.ref('E')) -> 'online' = 'null'::jsonb,
  'an at-clinic-only doctor has no online block');
insert into public.shop_temporary_closures (partner_id, starts_on, ends_on) values (pg_temp.pid('K'), public.ist_today(), public.ist_today() + 5);
select is((select c -> 'closure' ->> 'ends_on' from jsonb_array_elements(public.directory_places(pg_temp.ref('D')) -> 'clinics') c
           where c ->> 'reference' = pg_temp.ref('K')), (public.ist_today() + 5)::text, 'a current clinic closure is shown');
update public.partner_applications set status = 'suspended' where id = (select id from apps where name = 'K');
select is(jsonb_array_length(public.directory_places(pg_temp.ref('D')) -> 'clinics'), 1, 'a suspended clinic is left out');
update public.partner_applications set status = 'approved' where id = (select id from apps where name = 'K');
update public.clinic_doctor_links set state = 'ended', ended_at = now(), ended_side = 'clinic', ended_by = (select id from u where name = 'OK')
where clinic_id = pg_temp.pid('K');
select is(jsonb_array_length(public.directory_places(pg_temp.ref('D')) -> 'clinics'), 1, 'an ended link is left out');

-- Verified badge, not listed, wrong references, grants -----------------------------------------
insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by)
values (pg_temp.pid('D'), 'v1', public.ist_today(), public.ist_today() + 300,
  '["registration_certificate", "qualification_certificate", "identity"]'::jsonb, (select id from u where name = 'S1'));
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes,
  review_state, pending_expires_at, uploaded_at)
select (select id from apps where name = 'D'), (select id from u where name = 'OD'), t, (select id from u where name = 'OD')::text || '/c6-' || t || '.pdf',
  'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now() from unnest(array['qualification_certificate', 'id_proof']) t;
update public.partner_documents set verified_at = now() where application_id = (select id from apps where name = 'D') and verified_at is null;
select is((pg_temp.doc('C', 'D') ->> 'verified')::boolean, true, 'a verified doctor shows as verified, the same rule as their own page');
update public.doctor_verifications set revoked_at = now(), revoked_by = (select id from u where name = 'S1'), revoke_reason = 'Revoked for a test case.'
where partner_id = pg_temp.pid('D');
select is((pg_temp.doc('C', 'D') ->> 'verified')::boolean, false, 'revoked: registered again');
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 minute' from u where name = 'OC';
select is(public.directory_places(pg_temp.ref('C')), null, 'an unlisted clinic has no public places');
select is(public.directory_places('SHP-ABCDEF'), null, 'a shop reference is not a place');
select ok(not has_function_privilege('anon', 'public.directory_places(text)', 'execute')
          and not has_function_privilege('authenticated', 'public.directory_places(text)', 'execute'), 'not for anon or signed-in users');
select ok(has_function_privilege('service_role', 'public.directory_places(text)', 'execute'), 'only the web server reads it');

select * from finish();
rollback;
