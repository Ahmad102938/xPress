-- C5a (docs/specs/clinic-c5a-doctor-timings.md §7): doctor timings online and per clinic link with effective dates,
-- clinic proposes / doctor accepts, clinic hours, no overlap (D7), leave. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f6a00000-0000-4000-8000-000000000001', 'f6b00000-0000-4000-8000-000000000001', 'c5a.s1@example.test'),
  ('DR', 'f6a00000-0000-4000-8000-000000000002', 'f6b00000-0000-4000-8000-000000000002', 'c5a.dr@example.test'),
  ('OC', 'f6a00000-0000-4000-8000-000000000011', 'f6b00000-0000-4000-8000-000000000011', 'c5a.oc@example.test'),
  ('OK', 'f6a00000-0000-4000-8000-000000000012', 'f6b00000-0000-4000-8000-000000000012', 'c5a.ok@example.test'),
  ('OD', 'f6a00000-0000-4000-8000-000000000021', 'f6b00000-0000-4000-8000-000000000021', 'c5a.od@example.test'),
  ('OO', 'f6a00000-0000-4000-8000-000000000022', 'f6b00000-0000-4000-8000-000000000022', 'c5a.oo@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C5a ' || name, 'active' from u where name in ('S1', 'DR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'doctor_reviewer' end from u where name in ('S1', 'DR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'DR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f6c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C5A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('K', 'f6c00000-0000-4000-8000-000000000002', 'OK', 'clinic',
   '{"clinic_registration_number":"C5A-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f6c00000-0000-4000-8000-000000000003', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Cfive","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C5A-REG-D","state_medical_council":"MP","consult_mode":"both"}'),
  ('O', 'f6c00000-0000-4000-8000-000000000004', 'OO', 'independent_doctor',
   '{"full_name":"Dr Test Online","qualifications":"MBBS","speciality":"Dermatologist","medical_registration_number":"C5A-REG-O","state_medical_council":"MP","consult_mode":"online"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C5a Test ' || a.name, '+9196930000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c5a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c5a-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OK', 'OD', 'OO');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.link(p_clinic text, p_doctor text) returns uuid language sql security definer as $$
  select id from public.clinic_doctor_links where clinic_id = (select id from public.partners where application_id = (select id from apps where name = p_clinic))
    and doctor_id = (select id from public.partners where application_id = (select id from apps where name = p_doctor))
  order by requested_at desc limit 1 $$;
create function pg_temp.proposal(p_clinic text, p_doctor text) returns uuid language sql security definer as $$
  select id from public.doctor_schedule_versions where link_id = pg_temp.link(p_clinic, p_doctor) and state = 'proposed' $$;
create function pg_temp.wk(p jsonb) returns jsonb language sql as $$
  select '{"1":[],"2":[],"3":[],"4":[],"5":[],"6":[],"7":[]}'::jsonb || p $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
-- Clinic hours: Monday to Saturday 09:00-18:00. Links C-D, K-D, C-O active.
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid(n), pg_temp.wk('{"1":[["09:00","18:00"]],"2":[["09:00","18:00"]],"3":[["09:00","18:00"]],"4":[["09:00","18:00"]],"5":[["09:00","18:00"]],"6":[["09:00","18:00"]]}')
from unnest(array['C', 'K']) n;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at, decided_by, decided_at)
select pg_temp.pid(c), pg_temp.pid(d), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now(), null, null
from (values ('C', 'D'), ('K', 'D'), ('C', 'O')) x(c, d);
update public.clinic_doctor_links set state = 'active', decided_by = (select id from u where name = 'S1'), decided_at = now()
where state = 'pending_hcq' and doctor_id in (pg_temp.pid('D'), pg_temp.pid('O'));
set local role authenticated;

-- Online timings ------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok(format('select public.save_doctor_online_schedule(%L, %L, 7)', pg_temp.app('D'), pg_temp.wk('{}')), '22023',
  'invalid_field:slot_minutes', 'slot minutes are 10-60 in steps of 5');
select throws_ok(format('select public.save_doctor_online_schedule(%L, %L, 25)', pg_temp.app('D'), pg_temp.wk('{"1":[["09:00","10:00"]]}')),
  '22023', 'invalid_field:week', 'each interval holds whole slots');
select throws_ok(format('select public.save_doctor_online_schedule(%L, %L, 15, %L)', pg_temp.app('D'), pg_temp.wk('{}'), pg_temp.today() - 1),
  '22023', 'invalid_field:effective_from', 'not from a past date');
select throws_ok(format('select public.save_doctor_online_schedule(%L, ''{"1":[]}'', 15)', pg_temp.app('D')), '22023', 'invalid_field:week',
  'all seven days are needed');
select is(public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.wk('{"1":[["09:00","12:00"]]}'), 15) ->> 'state', 'active',
  'the doctor saves online timings');
select is(public.my_doctor_schedules(pg_temp.app('D')) -> 'online' -> 'current' -> 'week' -> '1' -> 0 ->> 1, '12:00', 'and sees them');

-- Clinic proposals ----------------------------------------------------------------------------
select pg_temp.as_user('OC');
select throws_ok(format('select public.propose_doctor_schedule(%L, %L, %L, 15)', pg_temp.app('C'), pg_temp.link('C', 'O'),
  pg_temp.wk('{"1":[["09:00","10:00"]]}')), 'P0001', 'mode_not_offered', 'an online-only doctor has no clinic timings');
select throws_ok(format('select public.propose_doctor_schedule(%L, %L, %L, 15)', pg_temp.app('C'), pg_temp.link('C', 'D'),
  pg_temp.wk('{"7":[["10:00","11:00"]]}')), 'P0001', 'outside_clinic_hours', 'not when the clinic is closed');
select throws_ok(format('select public.propose_doctor_schedule(%L, %L, %L, 15)', pg_temp.app('C'), pg_temp.link('C', 'D'),
  pg_temp.wk('{"1":[["11:00","13:00"]]}')), 'P0001', 'schedule_overlap', 'not over the doctor''s online timings');
select throws_ok(format('select public.propose_doctor_schedule(%L, %L, %L, 15)', pg_temp.app('K'), pg_temp.link('C', 'D'),
  pg_temp.wk('{"1":[["13:00","15:00"]]}')), 'P0001', 'not_found', 'another clinic cannot propose for this link');
select is(public.propose_doctor_schedule(pg_temp.app('C'), pg_temp.link('C', 'D'), pg_temp.wk('{"1":[["13:00","15:00"]]}'), 15) ->> 'state',
  'proposed', 'the clinic proposes Monday afternoon');
select is(public.propose_doctor_schedule(pg_temp.app('C'), pg_temp.link('C', 'D'), pg_temp.wk('{"1":[["14:00","16:00"]]}'), 15) ->> 'state',
  'proposed', 'a new proposal replaces the pending one');
select is((select count(*) from public.my_clinic_doctor_schedules(pg_temp.app('C')) x, jsonb_array_elements(x -> 'doctors') d
           where d -> 'proposed' ->> 'week' like '%14:00%'), 1::bigint, 'the clinic sees its pending proposal');
select pg_temp.as_user('OK');
select throws_ok(format('select public.withdraw_doctor_schedule(%L, %L)', pg_temp.app('K'), pg_temp.proposal('C', 'D')), 'P0001',
  'not_found', 'another clinic cannot withdraw it');
select pg_temp.as_user('OC');
select throws_ok(format('select public.respond_doctor_schedule(%L, %L, true)', pg_temp.app('C'), pg_temp.proposal('C', 'D')), 'P0001',
  'not_found', 'a clinic cannot accept for the doctor');

-- Accept, overlap between clinics, touching ------------------------------------------------------
select pg_temp.as_user('OD');
select is(public.respond_doctor_schedule(pg_temp.app('D'), pg_temp.proposal('C', 'D'), true) ->> 'state', 'active', 'the doctor accepts');
select pg_temp.as_user('OK');
select throws_ok(format('select public.propose_doctor_schedule(%L, %L, %L, 15)', pg_temp.app('K'), pg_temp.link('K', 'D'),
  pg_temp.wk('{"1":[["15:00","17:00"]]}')), 'P0001', 'schedule_overlap', 'clinic K cannot overlap clinic C');
select is(public.propose_doctor_schedule(pg_temp.app('K'), pg_temp.link('K', 'D'), pg_temp.wk('{"1":[["12:00","14:00"],["16:00","18:00"]]}'), 30) ->> 'state',
  'proposed', 'touching timings are fine');
select pg_temp.as_user('OD');
select is(public.respond_doctor_schedule(pg_temp.app('D'), pg_temp.proposal('K', 'D'), true) ->> 'state', 'active', 'and can be accepted');
select throws_ok(format('select public.save_doctor_online_schedule(%L, %L, 15)', pg_temp.app('D'), pg_temp.wk('{"1":[["09:00","13:00"]]}')),
  'P0001', 'schedule_overlap', 'online timings cannot overlap a clinic');
-- Overlap is decided at activation: a proposal made before the doctor changed their online week.
select pg_temp.as_user('OK');
select public.propose_doctor_schedule(pg_temp.app('K'), pg_temp.link('K', 'D'), pg_temp.wk('{"2":[["09:00","10:00"]]}'), 15);
select pg_temp.as_user('OD');
select public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.wk('{"1":[["09:00","12:00"]],"2":[["09:00","11:00"]]}'), 15);
select throws_ok(format('select public.respond_doctor_schedule(%L, %L, true)', pg_temp.app('D'), pg_temp.proposal('K', 'D')), 'P0001',
  'schedule_overlap', 'accepting re-checks against the latest timings');
select lives_ok(format('select public.respond_doctor_schedule(%L, %L, false, ''Tuesdays are online for me.'')', pg_temp.app('D'),
  pg_temp.proposal('K', 'D')), 'the doctor declines with a reason');
select pg_temp.as_user('OK');
select is((select d -> 'last_declined' ->> 'decline_reason' from public.my_clinic_doctor_schedules(pg_temp.app('K')) x,
           jsonb_array_elements(x -> 'doctors') d), 'Tuesdays are online for me.', 'the clinic sees why');

-- Effective dates -----------------------------------------------------------------------------
select pg_temp.as_user('OD');
select is(public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.wk('{"3":[["09:00","10:00"]]}'), 15, pg_temp.today() + 7) ->> 'effective_from',
  (pg_temp.today() + 7)::text, 'timings can start on a later date');
select is(public.my_doctor_schedules(pg_temp.app('D')) -> 'online' -> 'current' -> 'week' -> '2' -> 0 ->> 1, '11:00', 'today''s timings stay');
select is(jsonb_array_length(public.my_doctor_schedules(pg_temp.app('D')) -> 'online' -> 'upcoming'), 1, 'the later ones are upcoming');
select is(public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.wk('{"4":[["09:00","10:00"]]}'), 15, pg_temp.today() + 3) ->> 'state',
  'active', 'an earlier start replaces the later one');
select is(jsonb_array_length(public.my_doctor_schedules(pg_temp.app('D')) -> 'online' -> 'upcoming'), 1, 'only one upcoming version left');

-- Ended link, stale proposal, clinic hours later --------------------------------------------------
select pg_temp.as_user('OK');
select public.propose_doctor_schedule(pg_temp.app('K'), pg_temp.link('K', 'D'), pg_temp.wk('{"5":[["09:00","10:00"]]}'), 15);
select public.end_clinic_doctor_link(pg_temp.app('K'), pg_temp.link('K', 'D'), 'Closing the branch.');
select pg_temp.as_user('OD');
select throws_ok(format('select public.respond_doctor_schedule(%L, %L, true)', pg_temp.app('D'), pg_temp.proposal('K', 'D')), 'P0001',
  'not_editable', 'a proposal for an ended link cannot be accepted');
select is(public.save_doctor_online_schedule(pg_temp.app('D'), pg_temp.wk('{"1":[["09:00","12:00"],["16:00","18:00"]]}'), 15) ->> 'state',
  'active', 'an ended link''s timings no longer count');
reset role;
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), pg_temp.wk('{"1":[["09:00","14:30"]],"2":[["09:00","18:00"]]}');
set local role authenticated;
select pg_temp.as_user('OC');
select is((select (d ->> 'outside_clinic_hours')::boolean from public.my_clinic_doctor_schedules(pg_temp.app('C')) x,
           jsonb_array_elements(x -> 'doctors') d where d -> 'doctor' ->> 'name' = 'Dr Test Cfive'), true,
  'a doctor outside the clinic''s new hours is flagged');

-- Leave -----------------------------------------------------------------------------------------
select pg_temp.as_user('OD');
select throws_ok(format('select public.add_doctor_leave(%L, %L, %L)', pg_temp.app('D'), pg_temp.today() - 1, pg_temp.today()), '22023',
  'invalid_field:starts_on', 'leave cannot start in the past');
select isnt(public.add_doctor_leave(pg_temp.app('D'), pg_temp.today() + 10, pg_temp.today() + 12), null, 'the doctor adds leave');
select throws_ok(format('select public.add_doctor_leave(%L, %L, %L)', pg_temp.app('D'), pg_temp.today() + 12, pg_temp.today() + 14), 'P0001',
  'leave_overlap', 'no overlapping leave');
select pg_temp.as_user('OC');
select is((select jsonb_array_length(d -> 'leave') from public.my_clinic_doctor_schedules(pg_temp.app('C')) x,
           jsonb_array_elements(x -> 'doctors') d where d -> 'doctor' ->> 'name' = 'Dr Test Cfive'), 1, 'the clinic sees the leave dates');
select pg_temp.as_user('OD');
select lives_ok(format('select public.remove_doctor_leave(%L, (select (e ->> ''id'')::uuid from jsonb_array_elements(public.my_doctor_schedules(%L) -> ''leave'') e))',
  pg_temp.app('D'), pg_temp.app('D')), 'and removes it');

-- Staff, audit, grants --------------------------------------------------------------------------
select pg_temp.as_user('DR');
select is(jsonb_array_length(public.admin_doctor_schedules(pg_temp.pid('D')) -> 'clinics'), 1, 'staff see the doctor''s clinic timings');
select pg_temp.as_user('S1');
select ok(exists (select 1 from public.admin_audit_page(null, null, 100, 'doctor_schedule.accepted', null, null, null) a
                  where a.metadata ->> 'side' = 'doctor'), 'decisions are audited with the side');
reset role;
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and (routine_name like '%schedule%' or routine_name like '%leave%' or routine_name like 'dsched%')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
