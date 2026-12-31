-- C7c (docs/specs/clinic-c7c-appointment-detail.md §6, §8): the partner list views, the per-visit detail, its
-- history and unread notices, role windows, masking parity with the list, and the unchanged appointment_partner_rows
-- shape. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'c7c00000-0000-4000-8000-000000000001', 'c7c10000-0000-4000-8000-000000000001', 'c7c.s1@example.test'),
  ('OC', 'c7c00000-0000-4000-8000-000000000011', 'c7c10000-0000-4000-8000-000000000011', 'c7c.oc@example.test'),
  ('AC', 'c7c00000-0000-4000-8000-000000000012', 'c7c10000-0000-4000-8000-000000000012', 'c7c.ac@example.test'),
  ('SC', 'c7c00000-0000-4000-8000-000000000013', 'c7c10000-0000-4000-8000-000000000013', 'c7c.sc@example.test'),
  ('RM', 'c7c00000-0000-4000-8000-000000000014', 'c7c10000-0000-4000-8000-000000000014', 'c7c.rm@example.test'),
  ('OX', 'c7c00000-0000-4000-8000-000000000015', 'c7c10000-0000-4000-8000-000000000015', 'c7c.ox@example.test'),
  ('OD', 'c7c00000-0000-4000-8000-000000000021', 'c7c10000-0000-4000-8000-000000000021', 'c7c.od@example.test'),
  ('OE', 'c7c00000-0000-4000-8000-000000000022', 'c7c10000-0000-4000-8000-000000000022', 'c7c.oe@example.test'),
  ('PA', 'c7c00000-0000-4000-8000-000000000031', 'c7c10000-0000-4000-8000-000000000031', 'c7c.pa@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name = 'PA';
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C7c ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'c7c20000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C7C-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('X', 'c7c20000-0000-4000-8000-000000000002', 'OX', 'clinic',
   '{"clinic_registration_number":"C7C-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'c7c20000-0000-4000-8000-000000000003', 'OD', 'independent_doctor',
   '{"full_name":"Dr Detail Page","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C7C-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'c7c20000-0000-4000-8000-000000000004', 'OE', 'independent_doctor',
   '{"full_name":"Dr Other","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C7C-REG-E","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C7c Test ' || a.name, '+9196980000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c7c.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c7c-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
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
  ('up',   pg_temp.visit('APT-C7CUPAAA', pg_temp.day(2, 10))),
  ('far',  pg_temp.visit('APT-C7CFARAA', pg_temp.day(20, 10))),
  ('past', pg_temp.visit('APT-C7CPASTA', pg_temp.day(-5, 10))),
  ('old',  pg_temp.visit('APT-C7COLDAA', pg_temp.day(-31, 10))),
  ('cxl',  pg_temp.visit('APT-C7CCXLAA', pg_temp.day(3, 10))),
  ('mov',  pg_temp.visit('APT-C7CMOVAA', pg_temp.day(4, 10))),
  ('new',  pg_temp.visit('APT-C7CNEWAA', pg_temp.day(4, 12)));
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
-- History: booked by the patient; the past visit arrived and completed at the clinic; one cancelled by the clinic;
-- one moved by the patient (old row cancelled 'rescheduled' without an audit row, the new one audited as rescheduled).
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at)
select pg_temp.uid('PA'), 'appointment.booked', 'appointment', id, '{"side":"patient","request_id":"c7c00000-0000-4000-8000-0000000000ff"}', now() - interval '10 days'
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
-- Notices: one booked notice per recipient for "up"; the doctor's copy must not leak into the clinic's list.
select public.appointment_notify(pg_temp.id('up'), 'booked');

create function pg_temp.detail(p_user text, p_ws text, p_ref text) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  return public.my_workspace_appointment(pg_temp.app(p_ws), p_ref);
end;
$$;
create function pg_temp.err(p_user text, p_ws text, p_ref text) returns text language plpgsql as $$
begin
  perform pg_temp.detail(p_user, p_ws, p_ref);
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.list(p_user text, p_ws text, p_view text, p_from date) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(p_user);
  return public.my_workspace_appointment_list(pg_temp.app(p_ws), p_view, p_from);
end;
$$;
create function pg_temp.lerr(p_user text, p_ws text, p_view text, p_from date) returns text language plpgsql as $$
begin
  perform pg_temp.list(p_user, p_ws, p_view, p_from);
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.refs(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(r ->> 'reference' order by o), '{}') from jsonb_array_elements(p -> 'rows') with ordinality x(r, o) $$;
create function pg_temp.events(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(e ->> 'event' order by o), '{}') from jsonb_array_elements(p -> 'history') with ordinality x(e, o) $$;
create function pg_temp.old_keys() returns text[] language sql security definer as $$
  select array_agg(k order by k) from jsonb_object_keys(
    (public.appointment_partner_rows(pg_temp.pid('C'), null, public.ist_today() - 5, 14)) -> 0) k $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 1. appointment_partner_rows keeps its keys (the deployed app reads them) -------------------------------------
select is(pg_temp.old_keys(), array['can_cancel','can_check_in','can_complete','can_correct','can_no_show','cancel_code','cancelled_side',
  'clinic','discount_paise','doctor','ends_at','fee_paise','id','needs_attention','patient_name','patient_phone','reference','starts_at','status','to_pay_paise'],
  'the list rows keep the BP0a keys, plus the OF1 price and correction keys');
select throws_ok($$ select public.appointment_partner_rows(null, null, public.ist_today(), 15) $$, '22023', 'invalid_field:days',
  'the 14-day cap is unchanged');

set local role authenticated;
-- 2. Access ------------------------------------------------------------------------------------------------------
select is(pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') ->> 'reference', 'APT-C7CUPAAA', 'the owner opens a visit');
select is(pg_temp.detail('AC', 'C', 'APT-C7CUPAAA') ->> 'role', 'clinic_admin', 'a clinic admin opens it and the role is returned');
select is(pg_temp.detail('SC', 'C', 'APT-C7CUPAAA') ->> 'role', 'clinic_staff', 'front-desk staff open a visit inside their window');
select is(pg_temp.detail('OD', 'D', 'APT-C7CUPAAA') ->> 'role', 'doctor', 'the doctor opens the same visit from the doctor workspace');
select is(pg_temp.err('RM', 'C', 'APT-C7CUPAAA'), 'not_found', 'a removed member is refused');
select is(pg_temp.err('OX', 'X', 'APT-C7CUPAAA'), 'not_found', 'another clinic cannot open the visit by reference');
select is(pg_temp.err('OE', 'E', 'APT-C7CUPAAA'), 'not_found', 'another doctor cannot open it');
select is(pg_temp.err('OX', 'C', 'APT-C7CUPAAA'), 'not_found', 'an outsider on this clinic workspace is refused');
select is(pg_temp.err('OC', 'C', 'APT-C7CZZZZZ'), 'not_found', 'an unknown reference is not_found');
select is(pg_temp.err('OC', 'C', 'apt-c7cupaaa'), 'invalid_field:reference', 'a malformed reference after access is invalid input');
select is(pg_temp.err('OX', 'C', 'bogus'), 'not_found', 'access is checked before the format');
select is(pg_temp.err('SC', 'C', 'APT-C7CFARAA'), 'not_found', 'staff cannot open a visit beyond today+13');
select is(pg_temp.err('SC', 'C', 'APT-C7CPASTA'), 'not_found', 'staff cannot open a visit older than yesterday');
select is(pg_temp.err('OC', 'C', 'APT-C7COLDAA'), 'not_found', 'nobody opens a visit older than 30 days');
select is(pg_temp.detail('OC', 'C', 'APT-C7CFARAA') ->> 'reference', 'APT-C7CFARAA', 'the owner opens a visit 20 days ahead');

-- 3. Detail content ----------------------------------------------------------------------------------------------
select is(pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') -> 'doctor' ->> 'speciality', 'Paediatrics', 'the doctor''s speciality');
select is(pg_temp.detail('OD', 'D', 'APT-C7CUPAAA') -> 'clinic' ->> 'address', '12 Test Street, Test Colony C, Bhopal, 462001',
  'the clinic''s address for the doctor');
select is(pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') ->> 'payment_mode', 'pay_at_clinic', 'the payment mode');
select is(pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') ->> 'patient_phone', '+919811112222', 'the phone of an upcoming visit');
select is(pg_temp.events(pg_temp.detail('OC', 'C', 'APT-C7CPASTA')), array['booked', 'checked_in', 'completed'],
  'history in time order, unknown actions dropped');
select is((pg_temp.detail('OC', 'C', 'APT-C7CPASTA') -> 'history' -> 0) ->> 'at', null, 'a patient-side event has no time');
select isnt((pg_temp.detail('OC', 'C', 'APT-C7CPASTA') -> 'history' -> 0) ->> 'on', null, '...but keeps its date');
select isnt((pg_temp.detail('OC', 'C', 'APT-C7CPASTA') -> 'history' -> 1) ->> 'at', null, 'a clinic-side event keeps its time');
select is((select count(*) from jsonb_array_elements(pg_temp.detail('OC', 'C', 'APT-C7CPASTA') -> 'history') e
           where e ? 'actor_id' or e ? 'request_id' or e::text like '%c7c00000-%'), 0::bigint,
  'no actor ids or request ids in the history');
select is((pg_temp.detail('OC', 'C', 'APT-C7CCXLAA') -> 'history' -> 1) ->> 'code', 'doctor_unavailable',
  'a cancellation carries its reason code from the visit');
select is(pg_temp.events(pg_temp.detail('OC', 'C', 'APT-C7CMOVAA')), array['booked', 'moved_away'],
  'a visit replaced by a move ends with moved_away');
select is(pg_temp.events(pg_temp.detail('OC', 'C', 'APT-C7CNEWAA')), array['rescheduled'], 'the new visit starts with rescheduled');

-- 4. Unread notices ----------------------------------------------------------------------------------------------
select is(jsonb_array_length(pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') -> 'unread_notice_ids'), 1, 'the owner''s one unread notice');
select is(jsonb_array_length(pg_temp.detail('OD', 'D', 'APT-C7CUPAAA') -> 'unread_notice_ids'), 1, 'the doctor''s own notice, separately');
select is((pg_temp.detail('OC', 'C', 'APT-C7CUPAAA') ->> 'unread_notice_ids') = (pg_temp.detail('OD', 'D', 'APT-C7CUPAAA') ->> 'unread_notice_ids'),
  false, 'the clinic and the doctor never see each other''s notice ids');
select is(jsonb_array_length(pg_temp.detail('OC', 'C', 'APT-C7CPASTA') -> 'unread_notice_ids'), 0, 'no notices for another visit');

-- 5. List views --------------------------------------------------------------------------------------------------
select is(pg_temp.refs(pg_temp.list('OC', 'C', 'upcoming', null)), array['APT-C7CUPAAA', 'APT-C7CNEWAA'],
  'upcoming: the next 7 days, earliest first, no cancelled visits');
select is(pg_temp.refs(pg_temp.list('OC', 'C', 'past', null)), array['APT-C7CPASTA'], 'past: the last 30 days, without older visits');
select is(pg_temp.refs(pg_temp.list('OC', 'C', 'cancelled', null)), array['APT-C7CCXLAA'], 'cancelled: moves are not listed');
select is(pg_temp.refs(pg_temp.list('OC', 'C', 'upcoming', pg_temp.today() + 14)), array['APT-C7CFARAA'], 'upcoming from a later week');
select is(pg_temp.list('OC', 'C', 'upcoming', null) ->> 'truncated', 'false', 'not truncated');
select is(pg_temp.refs(pg_temp.list('OD', 'D', 'upcoming', null)), array['APT-C7CUPAAA', 'APT-C7CNEWAA'], 'the doctor sees the same visits');
select is(pg_temp.list('SC', 'C', 'upcoming', null) ->> 'role', 'clinic_staff', 'staff read upcoming, with their role');
select is(pg_temp.lerr('SC', 'C', 'past', null), 'invalid_field:view', 'staff cannot read past visits');
select is(pg_temp.lerr('SC', 'C', 'upcoming', pg_temp.today() + 14), 'invalid_field:from', 'staff cannot page beyond their window');
select is(pg_temp.lerr('OC', 'C', 'everything', null), 'invalid_field:view', 'an unknown view is invalid input');
select is(pg_temp.lerr('OX', 'C', 'upcoming', null), 'not_found', 'an outsider is refused before the view is checked');
select is(pg_temp.lerr('RM', 'C', 'upcoming', null), 'not_found', 'a removed member reads no list');

-- 6. Masking parity: a pending deletion hides the name and the patient's own history -----------------------------
reset role;
insert into public.account_deletion_requests (account_id) values (pg_temp.uid('PA'));
set local role authenticated;
select is(pg_temp.detail('OC', 'C', 'APT-C7CNEWAA') ->> 'patient_name', 'Patient', 'the name is masked while the account is being deleted');
select is(pg_temp.events(pg_temp.detail('OC', 'C', 'APT-C7CNEWAA')), '{}'::text[], 'patient-side moves are hidden then');

select * from finish();
rollback;
