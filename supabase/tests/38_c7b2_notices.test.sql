-- C7b-2 (docs/specs/clinic-c7b2-booking-notices.md §6): one notice per event to the right people, flagging on link
-- end and suspension (once), readers, no personal data in rows. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f9a00000-0000-4000-8000-000000000001', 'f9b00000-0000-4000-8000-000000000001', 'c7a.s1@example.test'),
  ('CR', 'f9a00000-0000-4000-8000-000000000002', 'f9b00000-0000-4000-8000-000000000002', 'c7a.cr@example.test'),
  ('OC', 'f9a00000-0000-4000-8000-000000000011', 'f9b00000-0000-4000-8000-000000000011', 'c7a.oc@example.test'),
  ('OD', 'f9a00000-0000-4000-8000-000000000021', 'f9b00000-0000-4000-8000-000000000021', 'c7a.od@example.test'),
  ('PA', 'f9a00000-0000-4000-8000-000000000031', 'f9b00000-0000-4000-8000-000000000031', 'c7a.pa@example.test'),
  ('PB', 'f9a00000-0000-4000-8000-000000000032', 'f9b00000-0000-4000-8000-000000000032', 'c7a.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C7a ' || name, 'active' from u where name in ('S1', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'f9c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C7A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f9c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C7A-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C7a Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c7a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c7a-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD');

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
create function pg_temp.linkid() returns uuid language sql security definer as $$
  select id from public.clinic_doctor_links where doctor_id = (select id from public.partners where application_id = (select id from apps where name = 'D')) $$;
create function pg_temp.pn(p_kind text) returns bigint language sql security definer as $$
  select count(*) from public.partner_notifications where kind::text = p_kind $$;
create function pg_temp.patn(p_kind text) returns bigint language sql security definer as $$
  select count(*) from public.patient_notifications where kind = p_kind $$;
create function pg_temp.apptid(p_id uuid) returns public.appointments language sql security definer as $$
  select * from public.appointments where id = p_id $$;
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
update public.partners set profile_state = 'approved' where application_id = pg_temp.app('C');
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x) from (select '[["08:00","20:00"]]'::jsonb x) y;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now());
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
set local role authenticated;

-- Booked, double click, moved, patient cancel ------------------------------------------------------
select pg_temp.as_user('PA');
insert into ids select 'v1', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000) ->> 'id')::uuid;
select is(pg_temp.pn('appointment_booked'), 2::bigint, 'a booking tells the clinic owner and the doctor');
select public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000);
select is(pg_temp.pn('appointment_booked'), 2::bigint, 'a double click sends nothing more');
insert into ids select 'v2', (public.reschedule_my_appointment((select id from ids where name = 'v1'), pg_temp.at(1, '10:00'), 50000) ->> 'id')::uuid;
select is(pg_temp.pn('appointment_moved'), 2::bigint, 'a move sends one notice each');
select is(pg_temp.pn('appointment_cancelled') + pg_temp.pn('appointment_booked'), 2::bigint, 'and no extra cancelled or booked notices');
select public.cancel_my_appointment((select id from ids where name = 'v2'));
select is(pg_temp.pn('appointment_cancelled'), 2::bigint, 'a patient cancellation tells the clinic and the doctor');
select is(pg_temp.patn('cancelled_by_clinic') + pg_temp.patn('cancelled_by_doctor'), 0::bigint, 'and not the patient');

-- Clinic cancels ---------------------------------------------------------------------------------
insert into ids select 'v3', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(2, '09:00'), 50000) ->> 'id')::uuid;
select pg_temp.as_user('OC');
select public.set_clinic_appointment_status(pg_temp.app('C'), (select id from ids where name = 'v3'), 'cancelled', 'clinic_closed');
select is(pg_temp.patn('cancelled_by_clinic'), 1::bigint, 'a clinic cancellation tells the patient');
select is(pg_temp.pn('appointment_cancelled'), 3::bigint, 'and the doctor only');
select is((select count(*) from public.my_workspace_notifications(pg_temp.app('C')) x, jsonb_array_elements(x) e
           where e ->> 'kind' = 'appointment_cancelled'), 1::bigint, 'the clinic sees the patient''s cancellation, not its own');
select ok(not exists (select 1 from jsonb_array_elements(public.my_workspace_notifications(pg_temp.app('C'))) e
                      where e ? 'patient_name' or e ? 'patient_phone'), 'clinic notices carry no patient details');

-- Readers -----------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select is(public.my_patient_unread_count(), 1, 'the patient has one unread notice');
select is(public.my_patient_notifications() -> 0 ->> 'clinic_name', 'C7a Test C', 'with the clinic''s name');
select public.mark_patient_notifications_read(null);
select is(public.my_patient_unread_count(), 0, 'marked as read');
select pg_temp.as_user('PB');
select is(jsonb_array_length(public.my_patient_notifications()), 0, 'another account sees none');

-- Flagging: link end, once; suspension skips the suspended party --------------------------------------
select pg_temp.as_user('PA');
insert into ids select 'v4', (public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(3, '09:00'), 50000) ->> 'id')::uuid;
select pg_temp.as_user('OC');
select public.end_clinic_doctor_link(pg_temp.app('C'), pg_temp.linkid(), 'Closing for renovation.');
select ok((pg_temp.apptid((select id from ids where name = 'v4'))).attention_at is not null, 'the visit is flagged');
select is(pg_temp.patn('needs_attention'), 1::bigint, 'the patient is told');
select is(pg_temp.pn('appointment_attention'), 2::bigint, 'and the clinic and the doctor');
reset role;
select is(public.appointment_flag((select id from public.clinic_doctor_links where doctor_id = pg_temp.pid('D')), null, null), 0,
  'flagging again changes nothing');
insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id)
select 'APT-SUSPEND2', pg_temp.selfp('PB'), (select id from u where name = 'PB'), 'Test Patient B', l.doctor_id, l.clinic_id, l.id,
  pg_temp.at(4, '09:00'), pg_temp.at(4, '09:30'), 50000, (select id from public.doctor_fees limit 1)
from public.clinic_doctor_links l where l.doctor_id = pg_temp.pid('D');
update public.partner_applications set status = 'suspended' where id = pg_temp.app('D');
select is(pg_temp.patn('needs_attention'), 2::bigint, 'a doctor''s suspension tells the patient');
select is(pg_temp.pn('appointment_attention'), 3::bigint, 'and the clinic, but not the suspended doctor');
select ok(not exists (select 1 from public.partner_notifications where kind::text like 'appointment%'
                      and (params ?| array['patient_name', 'patient_phone', 'name'] or params::text like '%Test Patient%')),
  'no personal data in partner notices');
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and (routine_name like '%notification%' or routine_name like 'appointment_%')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
