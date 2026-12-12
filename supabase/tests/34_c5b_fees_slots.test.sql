-- C5b (docs/specs/clinic-c5b-fees-modes-slots.md §6): fees within limits, the clinic's visit switch, free slots
-- from timings, clinic hours, special days, closures and leave. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f7a00000-0000-4000-8000-000000000001', 'f7b00000-0000-4000-8000-000000000001', 'c5b.s1@example.test'),
  ('OC', 'f7a00000-0000-4000-8000-000000000011', 'f7b00000-0000-4000-8000-000000000011', 'c5b.oc@example.test'),
  ('OD', 'f7a00000-0000-4000-8000-000000000021', 'f7b00000-0000-4000-8000-000000000021', 'c5b.od@example.test'),
  ('OE', 'f7a00000-0000-4000-8000-000000000022', 'f7b00000-0000-4000-8000-000000000022', 'c5b.oe@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'C5b S1', 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f7c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C5B-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f7c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Slots","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C5B-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('E', 'f7c00000-0000-4000-8000-000000000003', 'OE', 'independent_doctor',
   '{"full_name":"Dr Test Other","qualifications":"MBBS","speciality":"ENT","medical_registration_number":"C5B-REG-E","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C5b Test ' || a.name, '+9196940000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c5b.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c5b-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OE');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.link() returns uuid language sql security definer as $$
  select id from public.clinic_doctor_links where doctor_id = (select id from public.partners where application_id = (select id from apps where name = 'D')) $$;
create function pg_temp.every(p text) returns jsonb language sql as $$
  select jsonb_build_object('1', p::jsonb, '2', p::jsonb, '3', p::jsonb, '4', p::jsonb, '5', p::jsonb, '6', p::jsonb, '7', p::jsonb) $$;
create function pg_temp.n(p_link uuid, p_from date, p_days integer) returns bigint language sql security definer as $$
  select count(*) from public.doctor_slots((select id from public.partners where application_id = (select id from apps where name = 'D')), p_link, p_from, p_days) $$;
create function pg_temp.first(p_link uuid, p_from date) returns timestamptz language sql security definer as $$
  select min(starts_at) from public.doctor_slots((select id from public.partners where application_id = (select id from apps where name = 'D')), p_link, p_from, 1) $$;
create function pg_temp.lastend(p_from date) returns timestamptz language sql security definer as $$
  select max(ends_at) from public.doctor_slots((select id from public.partners where application_id = (select id from apps where name = 'D')), null, p_from, 1) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
insert into public.shop_hours_versions (partner_id, week) select pg_temp.pid('C'), pg_temp.every('[["09:00","18:00"]]');
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
select pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now();
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
set local role authenticated;
select pg_temp.as_user('OD');
select public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.every('[["09:00","10:00"]]'), 15);
select pg_temp.as_user('OC');
select public.propose_doctor_schedule(pg_temp.app('C'), pg_temp.link(), pg_temp.every('[["10:00","12:00"]]'), 20);
select pg_temp.as_user('OD');
select public.respond_doctor_schedule(pg_temp.app('D'), (select (x -> 'clinics' -> 0 -> 'proposed' ->> 'id')::uuid from public.my_doctor_schedules(pg_temp.app('D')) x), true);

-- Fees ------------------------------------------------------------------------------------------
select throws_ok(format('select public.set_doctor_fee(%L, null, 50050)', pg_temp.app('D')), '22023', 'invalid_field:amount', 'whole rupees only');
select throws_ok(format('select public.set_doctor_fee(%L, null, 5000)', pg_temp.app('D')), '22023', 'invalid_field:amount', 'not below the minimum');
select is(public.set_doctor_fee(pg_temp.app('D'), null, 50000) ->> 'amount_paise', '50000', 'the doctor sets the online fee');
select throws_ok(format('select public.set_doctor_fee(%L, null, 50000)', pg_temp.app('D')), 'P0001', 'no_change', 'the same fee again');
select is(public.set_doctor_fee(pg_temp.app('D'), pg_temp.link(), 70000) ->> 'amount_paise', '70000', 'and the fee at the clinic');
select pg_temp.as_user('OE');
select throws_ok(format('select public.set_doctor_fee(%L, %L, 70000)', pg_temp.app('E'), pg_temp.link()), 'P0001', 'not_found',
  'another doctor cannot set it');

-- Slots: online, buffer, notice ---------------------------------------------------------------
reset role;
select is(pg_temp.n(null, pg_temp.today() + 1, 1), 4::bigint, 'one online hour gives four 15-minute slots');
select is(pg_temp.first(null, pg_temp.today() + 1), ((pg_temp.today() + 1)::timestamp + time '09:00') at time zone 'Asia/Kolkata',
  'slots are in IST');
update public.app_settings set int_value = 5 where key = 'doctor_slot_buffer_minutes';
select is(pg_temp.n(null, pg_temp.today() + 1, 1), 3::bigint, 'a 5-minute gap leaves three');
update public.app_settings set int_value = 0 where key = 'doctor_slot_buffer_minutes';
select is(pg_temp.n(null, pg_temp.today() + 1, 3), 12::bigint, 'three days of slots');
select ok(public.doctor_slot_ok(pg_temp.pid('D'), null, pg_temp.first(null, pg_temp.today() + 1)), 'the point check agrees');
update public.app_settings set int_value = 60 * 24 * 3 where key = 'doctor_slot_min_notice_minutes';
select is(pg_temp.n(null, pg_temp.today() + 1, 2), 0::bigint, 'slots inside the minimum notice are dropped');
update public.app_settings set int_value = 60 where key = 'doctor_slot_min_notice_minutes';

-- Clinic slots: hours intersection, special days, closures, switch ----------------------------
select is(pg_temp.n(pg_temp.link(), pg_temp.today() + 1, 1), 6::bigint, 'two clinic hours give six 20-minute slots');
insert into public.shop_special_days (partner_id, on_date, label, closed, intervals)
values (pg_temp.pid('C'), pg_temp.today() + 1, 'Short day', false, '[["10:30","12:00"]]');
select is(pg_temp.n(pg_temp.link(), pg_temp.today() + 1, 1), 4::bigint, 'a short special day keeps the doctor''s slot grid');
select is(pg_temp.first(pg_temp.link(), pg_temp.today() + 1), ((pg_temp.today() + 1)::timestamp + time '10:40') at time zone 'Asia/Kolkata',
  'the first slot inside it starts at 10:40');
update public.shop_special_days set removed_at = now() where partner_id = pg_temp.pid('C');
insert into public.shop_special_days (partner_id, on_date, label, closed) values (pg_temp.pid('C'), pg_temp.today() + 1, 'Holiday', true);
select is(pg_temp.n(pg_temp.link(), pg_temp.today() + 1, 1), 0::bigint, 'a closed special day has no slots');
select is(pg_temp.n(null, pg_temp.today() + 1, 1), 4::bigint, 'online slots are not affected');
insert into public.shop_temporary_closures (partner_id, starts_on, ends_on) values (pg_temp.pid('C'), pg_temp.today() + 2, null);
select is(pg_temp.n(pg_temp.link(), pg_temp.today() + 2, 2), 0::bigint, 'an open-ended closure blocks the days');
update public.shop_temporary_closures set ended_at = now() where partner_id = pg_temp.pid('C');
select is(pg_temp.n(pg_temp.link(), pg_temp.today() + 2, 2), 12::bigint, 'a closure ended early frees them again');
set local role authenticated;
select pg_temp.as_user('OC');
select is(public.set_clinic_doctor_visits(pg_temp.app('C'), pg_temp.link(), true) ->> 'visits_off', 'true', 'the clinic switches visits off');
select is(public.my_clinic_doctor_slots(pg_temp.app('C'), pg_temp.link(), pg_temp.today() + 2, 2) ->> 'unavailable', 'visits_off', 'and the preview says why');
select is(public.my_clinic_doctor_slots(pg_temp.app('C'), pg_temp.link(), pg_temp.today() + 2, 2) ->> 'fee_paise', '70000',
  'the clinic sees the fee at its own clinic only');
select throws_ok(format('select public.set_clinic_doctor_visits(%L, %L, true)', pg_temp.app('C'), pg_temp.link()), 'P0001', 'no_change', 'already off');
select public.set_clinic_doctor_visits(pg_temp.app('C'), pg_temp.link(), false);

-- Leave, 24:00, effective dates, bounds --------------------------------------------------------
select pg_temp.as_user('OD');
select public.add_doctor_leave(pg_temp.app('D'), pg_temp.today() + 3, pg_temp.today() + 3);
select is(pg_temp.n(null, pg_temp.today() + 3, 1) + pg_temp.n(pg_temp.link(), pg_temp.today() + 3, 1), 0::bigint, 'leave blocks every place');
select public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.every('[["09:00","10:00"],["23:00","24:00"]]'), 30, pg_temp.today() + 5);
select is(pg_temp.n(null, pg_temp.today() + 4, 2), 4::bigint + 4, 'the new timings start on their date');
select is(pg_temp.lastend(pg_temp.today() + 5),
  ((pg_temp.today() + 6)::timestamp) at time zone 'Asia/Kolkata', 'a 24:00 end is midnight IST');
select throws_ok(format('select public.my_doctor_slots(%L, null, %L, 15)', pg_temp.app('D'), pg_temp.today()), '22023', 'invalid_field:days',
  'at most 14 days');
select throws_ok(format('select public.my_doctor_slots(%L, null, %L, 7)', pg_temp.app('D'), pg_temp.today() - 1), '22023', 'invalid_field:from',
  'not from the past');

-- Mode, live, limits, grants ------------------------------------------------------------------
reset role;
update public.partner_documents set verified_at = null where application_id = pg_temp.app('D');
select is(public.doctor_place_unavailable(pg_temp.pid('D'), pg_temp.link()), 'link_not_live', 'no slots while the link is not live');
update public.partner_documents set verified_at = now() where application_id = pg_temp.app('D');
update public.partner_applications set type_details = type_details || '{"consult_mode":"at_clinic"}' where id = pg_temp.app('D');
select is(public.doctor_place_unavailable(pg_temp.pid('D'), null), 'mode_not_offered', 'no online slots when online is not offered');
update public.app_settings set int_value = 40000 where key = 'doctor_fee_max_paise';
set local role authenticated;
select pg_temp.as_user('OD');
select is((public.my_doctor_slots(pg_temp.app('D'), pg_temp.link(), pg_temp.today(), 1) ->> 'fee_outside_limits')::boolean, true,
  'a fee outside newer limits is flagged');
reset role;
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and (routine_name like '%fee%' or routine_name like '%slot%' or routine_name like '%visits%')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
