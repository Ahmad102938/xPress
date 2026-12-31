-- PA1 (docs/specs/patient-appointment-detail.md §4.2): the patient-side visit detail: access (the list rule),
-- shared keys equal to my_appointments, listing-gated logo and pin, history, phase, no deletion masking, grants.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'aa100000-0000-4000-8000-000000000001', 'aa110000-0000-4000-8000-000000000001', 'pa1.s1@example.test'),
  ('OC', 'aa100000-0000-4000-8000-000000000011', 'aa110000-0000-4000-8000-000000000011', 'pa1.oc@example.test'),
  ('AC', 'aa100000-0000-4000-8000-000000000012', 'aa110000-0000-4000-8000-000000000012', 'pa1.ac@example.test'),
  ('SC', 'aa100000-0000-4000-8000-000000000013', 'aa110000-0000-4000-8000-000000000013', 'pa1.sc@example.test'),
  ('RM', 'aa100000-0000-4000-8000-000000000014', 'aa110000-0000-4000-8000-000000000014', 'pa1.rm@example.test'),
  ('OX', 'aa100000-0000-4000-8000-000000000015', 'aa110000-0000-4000-8000-000000000015', 'pa1.ox@example.test'),
  ('OD', 'aa100000-0000-4000-8000-000000000021', 'aa110000-0000-4000-8000-000000000021', 'pa1.od@example.test'),
  ('OE', 'aa100000-0000-4000-8000-000000000022', 'aa110000-0000-4000-8000-000000000022', 'pa1.oe@example.test'),
  ('PA', 'aa100000-0000-4000-8000-000000000031', 'aa110000-0000-4000-8000-000000000031', 'pa1.pa@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name = 'PA';
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'PA1 ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'aa120000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"PA1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('X', 'aa120000-0000-4000-8000-000000000002', 'OX', 'clinic',
   '{"clinic_registration_number":"PA1-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'aa120000-0000-4000-8000-000000000003', 'OD', 'independent_doctor',
   '{"full_name":"Dr Detail Page","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"PA1-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'aa120000-0000-4000-8000-000000000004', 'OE', 'independent_doctor',
   '{"full_name":"Dr Other","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"PA1-REG-E","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'PA1 Test ' || a.name, '+9196980000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'pa1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/pa1-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);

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
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
select pg_temp.as_user('PA');
select public.finish_signup('Test Patient Detail', false, 'email');
reset role;
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
select pg_temp.pid('C'), id, email, case name when 'AC' then 'clinic_admin' else 'clinic_staff' end,
  case name when 'RM' then 'removed' else 'active' end, pg_temp.uid('OC'), now(), now()
from u where name in ('AC', 'SC', 'RM');
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', pg_temp.uid('OC'), pg_temp.uid('OD'), now());
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 50000, pg_temp.uid('OD') from public.clinic_doctor_links l where l.doctor_id = pg_temp.pid('D');
create function pg_temp.visit(p_ref text, p_starts timestamptz) returns uuid language sql security definer as $$
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id, link_id,
    starts_at, ends_at, fee_paise, fee_id)
  select p_ref, pa.patient_profile_id, pa.account_id, 'Test Patient Detail', '+919811112222', pg_temp.pid('D'), pg_temp.pid('C'), l.id,
    p_starts, p_starts + interval '30 minutes', 50000, f.id
  from public.profile_access pa, public.clinic_doctor_links l, public.doctor_fees f
  where pa.account_id = pg_temp.uid('PA') and pa.relationship = 'self' and l.doctor_id = pg_temp.pid('D') and f.link_id = l.id
  returning id $$;
-- Visit start times are anchored to IST midnights so the day windows never depend on the clock.
create function pg_temp.day(p_offset integer, p_hour integer) returns timestamptz language sql as $$
  select ((public.ist_today() + p_offset)::timestamp + make_interval(hours => p_hour)) at time zone 'Asia/Kolkata' $$;
insert into ids values
  ('up',   pg_temp.visit('APT-PAQUPAAA', pg_temp.day(2, 10))),
  ('far',  pg_temp.visit('APT-PAQFARAA', pg_temp.day(20, 10))),
  ('past', pg_temp.visit('APT-PAQPASTA', pg_temp.day(-5, 10))),
  ('old',  pg_temp.visit('APT-PAQOLDAA', pg_temp.day(-31, 10))),
  ('cxl',  pg_temp.visit('APT-PAQCXLAA', pg_temp.day(3, 10))),
  ('mov',  pg_temp.visit('APT-PAQMOVAA', pg_temp.day(4, 10))),
  ('new',  pg_temp.visit('APT-PAQNEWAA', pg_temp.day(4, 12))),
  ('yest', pg_temp.visit('APT-PAQYESTA', pg_temp.day(-1, 10)));
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
-- History: booked by the patient; the past visit arrived and completed at the clinic; one cancelled by the clinic;
-- one moved by the patient (old row cancelled 'rescheduled' without an audit row, the new one audited as rescheduled).
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at)
select pg_temp.uid('PA'), 'appointment.booked', 'appointment', id, '{"side":"patient","request_id":"aa100000-0000-4000-8000-0000000000ff"}', now() - interval '10 days'
from ids where name in ('up', 'far', 'past', 'old', 'cxl', 'mov');
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at) values
  (pg_temp.uid('OC'), 'appointment.checked_in', 'appointment', pg_temp.id('past'), '{"side":"clinic"}', now() - interval '5 days'),
  (pg_temp.uid('OC'), 'appointment.completed', 'appointment', pg_temp.id('past'), '{"side":"clinic"}', now() - interval '5 days' + interval '1 minute'),
  (pg_temp.uid('OC'), 'appointment.cancelled', 'appointment', pg_temp.id('cxl'), '{"side":"clinic"}', now() - interval '1 day'),
  (pg_temp.uid('OC'), 'clinic.something_else', 'appointment', pg_temp.id('past'), '{"side":"clinic"}', now()),
  (pg_temp.uid('PA'), 'appointment.rescheduled', 'appointment', pg_temp.id('new'), '{"side":"patient"}', now() - interval '2 days');
update public.appointments set status = 'completed', status_changed_by = pg_temp.uid('OC'), status_changed_at = now() - interval '5 days'
where id = pg_temp.id('past');
update public.appointments set status = 'cancelled', cancelled_side = 'clinic', cancel_code = 'doctor_unavailable',
  status_changed_at = now() - interval '1 day' where id = pg_temp.id('cxl');
update public.appointments set status = 'cancelled', cancelled_side = 'patient', cancel_code = 'rescheduled',
  status_changed_at = now() - interval '2 days' where id = pg_temp.id('mov');

create function pg_temp.detail(p_user text, p_id uuid) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  return public.my_appointment_detail(p_id);
end;
$$;
create function pg_temp.err(p_user text, p_id uuid) returns text language plpgsql as $$
begin
  perform pg_temp.detail(p_user, p_id);
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.events(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'event' order by o), '{}') from jsonb_array_elements(p -> 'history') with ordinality x(e, o) $$;
create function pg_temp.listed(p_name text) returns boolean language sql security definer as $$
  select cardinality(public.partner_listing_reasons(pg_temp.app(p_name))) = 0 $$;
-- The list element for the same visit, as the patient reads it.
create function pg_temp.list_elem(p_tab text, p_id uuid) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user('PA');
  return (select e from jsonb_array_elements(public.my_appointments(p_tab)) e where e ->> 'id' = p_id::text);
end;
$$;
create function pg_temp.shared(p jsonb) returns jsonb language sql as $$
  select (p - 'created_at' - 'directions' - 'phase' - 'history')
         || jsonb_build_object('clinic', (p -> 'clinic') - 'listed' - 'logo') $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
-- 1. Access ------------------------------------------------------------------------------------------------------
select is(pg_temp.detail('PA', pg_temp.id('up')) ->> 'reference', 'APT-PAQUPAAA', 'the booking account opens its visit');
select is(pg_temp.err('OC', pg_temp.id('up')), 'not_found', 'the clinic owner (another account) gets not_found');
select is(pg_temp.err('OX', pg_temp.id('up')), 'not_found', 'an outsider gets not_found');
select is(pg_temp.err('PA', 'aa1a0000-0000-4000-8000-000000000000'), 'not_found', 'an unknown id is not_found, like a foreign one');
select is(pg_temp.err('PA', null), 'invalid_input', 'a null id is invalid input');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.my_appointment_detail('aa1a0000-0000-4000-8000-000000000000') $$, 'P0001', 'not_authenticated',
  'no uid claim is not_authenticated');
reset role;
set local role anon;
select throws_ok($$ select public.my_appointment_detail('aa1a0000-0000-4000-8000-000000000000') $$, '42501', null,
  'anon cannot call it');
reset role;
select ok(not has_function_privilege('service_role', 'public.my_appointment_detail(uuid)', 'execute'), 'service_role has no execute');
select ok(has_function_privilege('authenticated', 'public.my_appointment_detail(uuid)', 'execute'), 'authenticated has execute');

set local role authenticated;
-- 2. The shared keys equal the list element -----------------------------------------------------------------------
select is(pg_temp.shared(pg_temp.detail('PA', pg_temp.id('up'))), pg_temp.list_elem('upcoming', pg_temp.id('up')),
  'upcoming: the shared keys equal my_appointments');
select is(pg_temp.shared(pg_temp.detail('PA', pg_temp.id('past'))), pg_temp.list_elem('past', pg_temp.id('past')),
  'past: the shared keys equal my_appointments');
select is(pg_temp.shared(pg_temp.detail('PA', pg_temp.id('cxl'))), pg_temp.list_elem('cancelled', pg_temp.id('cxl')),
  'cancelled: the shared keys equal my_appointments');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.detail('PA', pg_temp.id('up'))) k),
  array['can_cancel','can_reschedule','cancel_code','cancelled_side','clinic','created_at','directions','discount_paise','doctor','ends_at',
        'fee_paise','history','id','offer','patient_name','payment_mode','phase','reference','starts_at','status','to_pay_paise'],
  'exactly the documented keys');

-- 3. Listing, logo and pin ----------------------------------------------------------------------------------------
select is((pg_temp.detail('PA', pg_temp.id('up')) -> 'clinic' ->> 'listed')::boolean, pg_temp.listed('C'),
  'clinic.listed follows partner_listing_reasons');
reset role;
-- Make the clinic listed: listing consent for its owner, a confirmed pin for its current address.
insert into public.consents (user_id, consent_type, document_version, granted, source)
select pg_temp.uid('OC'), 'partner_listing', 'pa1-test', true, 'email';
update public.partners set profile_state = 'approved' where id = pg_temp.pid('C');
update public.partner_listings set lat = 23.25991, lng = 77.41262, pin_state = 'confirmed',
  pin_address_key = (select x.key from public.partner_listing_address(pg_temp.app('C')) x), pin_set_at = now()
where application_id = pg_temp.app('C');
set local role authenticated;
select ok(pg_temp.listed('C'), 'setup: the clinic is listed now');
select is(pg_temp.detail('PA', pg_temp.id('up')) -> 'directions', '{"lat": 23.25991, "lng": 77.41262}'::jsonb,
  'a listed clinic with a confirmed, current pin gives directions');
select is(pg_temp.detail('PA', pg_temp.id('up')) -> 'clinic' -> 'logo', 'null'::jsonb, 'no approved logo: logo is null');
reset role;
update public.partner_listings set pin_address_key = 'stale' where application_id = pg_temp.app('C');
set local role authenticated;
select is(pg_temp.detail('PA', pg_temp.id('up')) -> 'directions', 'null'::jsonb, 'a pin for an old address gives no directions');
reset role;
update public.partner_listings set pin_address_key = (select x.key from public.partner_listing_address(pg_temp.app('C')) x),
  hidden_at = now(), hidden_reason = 'PA1 test', hidden_by = pg_temp.uid('S1') where application_id = pg_temp.app('C');
set local role authenticated;
select is(pg_temp.detail('PA', pg_temp.id('up')) -> 'clinic' ->> 'listed', 'false', 'a hidden clinic is not listed');
select is(pg_temp.detail('PA', pg_temp.id('up')) -> 'directions', 'null'::jsonb, '...and its pin is not sent');

-- 4. History -------------------------------------------------------------------------------------------------------
select is(pg_temp.events(pg_temp.detail('PA', pg_temp.id('past'))), array['booked', 'checked_in', 'completed'],
  'history oldest first, non-allow-listed actions dropped');
select isnt((pg_temp.detail('PA', pg_temp.id('past')) -> 'history' -> 0) ->> 'at', null, 'the patient''s own event keeps its time');
select is((pg_temp.detail('PA', pg_temp.id('past')) -> 'history' -> 1) ->> 'side', 'clinic', 'the side comes from the metadata');
select is((select count(*) from jsonb_array_elements(pg_temp.detail('PA', pg_temp.id('past')) -> 'history') e
           where e ? 'actor_id' or e ? 'request_id' or e ? 'code' or e::text like '%aa100000-%'), 0::bigint,
  'no actor ids, request ids or codes in the history');
select is(pg_temp.events(pg_temp.detail('PA', pg_temp.id('mov'))), array['booked', 'moved_away'], 'a moved-away visit ends with moved_away');
select is(pg_temp.events(pg_temp.detail('PA', pg_temp.id('new'))), array['rescheduled'], 'the new visit starts with rescheduled');
reset role;
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at) values
  (pg_temp.uid('S1'), 'appointment.cancelled', 'appointment', pg_temp.id('far'), '{"side":"hcq"}', now()),
  (pg_temp.uid('S1'), 'appointment.no_show', 'appointment', pg_temp.id('far'), '{"side":"martian"}', now() + interval '1 second');
set local role authenticated;
select is((pg_temp.detail('PA', pg_temp.id('far')) -> 'history' -> 1) ->> 'side', 'hcq', 'an hcq side passes through');
select is((pg_temp.detail('PA', pg_temp.id('far')) -> 'history' -> 2) -> 'side', 'null'::jsonb, 'an unknown side becomes null');

-- 5. Phase ---------------------------------------------------------------------------------------------------------
select is(pg_temp.detail('PA', pg_temp.id('up')) ->> 'phase', 'ahead', 'a booked visit still to come is ahead');
select is(pg_temp.detail('PA', pg_temp.id('past')) ->> 'phase', 'closed', 'a completed visit is closed');
select is(pg_temp.detail('PA', pg_temp.id('cxl')) ->> 'phase', 'closed', 'a cancelled visit is closed');
select is(pg_temp.detail('PA', pg_temp.id('yest')) ->> 'phase', 'awaiting', 'yesterday''s visit with no outcome is awaiting');
select is(pg_temp.detail('PA', pg_temp.id('old')) ->> 'phase', 'unrecorded', 'past the outcome window it is unrecorded');

-- 6. No masking for the patient's own view ------------------------------------------------------------------------
reset role;
insert into public.account_deletion_requests (account_id) values (pg_temp.uid('PA'));
set local role authenticated;
select is(pg_temp.detail('PA', pg_temp.id('new')) ->> 'patient_name', 'Test Patient Detail',
  'the patient still sees the name while the account is being deleted');

select * from finish();
rollback;
