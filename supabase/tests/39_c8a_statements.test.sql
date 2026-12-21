-- C8a (docs/specs/clinic-c8a-weekly-statements.md §6): weekly statements for visits paid at the clinic: what counts,
-- rounding, once per clinic and week, frozen after issue, settle once, who may see what. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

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
create function pg_temp.wk() returns date language sql security definer as $$
  select (date_trunc('week', public.ist_today()::timestamp) - interval '21 days')::date $$;
create function pg_temp.lastwk() returns date language sql security definer as $$
  select (date_trunc('week', public.ist_today()::timestamp) - interval '7 days')::date $$;
create function pg_temp.stmt() returns public.settlement_statements language sql security definer as $$
  select * from public.settlement_statements limit 1 $$;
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


-- Visits in a finished week (written directly): three completed (one on Sunday 23:30 IST), one no-show, one unmarked,
-- one cancelled, and one at the next Monday 00:00 IST (outside the week).
reset role;
insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at,
  fee_paise, fee_id, status, cancelled_side, cancel_code)
select r, pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'Test Patient A', l.doctor_id, l.clinic_id, l.id,
  ((pg_temp.wk() + d)::timestamp + t::time) at time zone 'Asia/Kolkata', ((pg_temp.wk() + d)::timestamp + t::time + interval '30 minutes') at time zone 'Asia/Kolkata',
  fee, (select id from public.doctor_fees limit 1), st, cs, cc
from public.clinic_doctor_links l,
  (values ('APT-STMTAAAB', 0, '09:00', 50000, 'completed', null, null), ('APT-STMTAAAC', 1, '09:00', 30000, 'completed', null, null),
          ('APT-STMTAAAD', 6, '23:00', 20000, 'completed', null, null), ('APT-STMTAAAE', 2, '09:00', 50000, 'no_show', null, null),
          ('APT-STMTAAAF', 3, '09:00', 50000, 'confirmed', null, null), ('APT-STMTAAAG', 4, '09:00', 50000, 'cancelled', 'patient', 'patient_request'),
          ('APT-STMTAAAH', 7, '00:00', 50000, 'completed', null, null)) x(r, d, t, fee, st, cs, cc)
where l.doctor_id = pg_temp.pid('D');
set local role authenticated;

-- Staff ------------------------------------------------------------------------------------------
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_settlement_week(%L)', pg_temp.wk()), 'P0001', 'not_authorised', 'a clinic reviewer cannot see settlements');
select pg_temp.as_user('S1');
select throws_ok(format('select public.admin_settlement_week(%L)', pg_temp.wk() + 1), '22023', 'invalid_field:week_start', 'weeks start on Monday');
select throws_ok(format('select public.admin_settlement_week(%L)', pg_temp.wk() + 28), '22023', 'invalid_field:week_start', 'not a week still running');
select throws_ok(format('select public.admin_issue_settlements(%L, 1000)', pg_temp.lastwk()), 'P0001', 'too_soon',
  'not before the completion window closed');
select is((public.admin_settlement_week(pg_temp.wk()) -> 'rows' -> 0 ->> 'visits')::int, 3, 'three completed visits count (Sunday night included)');
select is((public.admin_settlement_week(pg_temp.wk()) -> 'rows' -> 0 ->> 'fees_paise')::bigint, 100000::bigint, 'their fees');
select is((public.admin_settlement_week(pg_temp.wk()) -> 'rows' -> 0 ->> 'unmarked')::int, 1, 'an unmarked visit is shown');
select is((public.admin_settlement_week(pg_temp.wk()) -> 'rows' -> 0 ->> 'no_shows')::int, 1, 'and a no-show');
select is((public.admin_settlement_week(pg_temp.wk()) -> 'rows' -> 0 ->> 'platform_fee_paise')::bigint, 10000::bigint, '10 % platform fee');
select throws_ok(format('select public.admin_issue_settlements(%L, 500)', pg_temp.wk()), 'P0001', 'fee_changed', 'the rate shown must be the rate');
select is((public.admin_issue_settlements(pg_temp.wk(), 1000) ->> 'issued')::int, 1, 'one statement is issued');
select is((public.admin_issue_settlements(pg_temp.wk(), 1000) ->> 'issued')::int, 0, 'issuing again changes nothing');
reset role;
select is(public.settlement_fee(12345, 1000), 1235::bigint, 'half a paisa rounds up');
select is((select count(*) from public.settlement_items), 3::bigint, 'the three visits are its items');
select throws_ok($q$update public.appointments set status = 'no_show' where reference = 'APT-STMTAAAB'$q$, 'P0001', 'invalid_transition',
  'a counted visit cannot change');
set local role authenticated;
select pg_temp.as_user('S1');
select throws_ok(format('select public.admin_settle_statement(%L, %L, ''<bad>'')', (pg_temp.stmt()).id, pg_temp.today()), '22023',
  'invalid_field:reference', 'a plain bank reference only');
select throws_ok(format('select public.admin_settle_statement(%L, %L, ''UTR 12345'')', (pg_temp.stmt()).id, pg_temp.today() + 1), '22023',
  'invalid_field:settled_on', 'not a future date');
select lives_ok(format('select public.admin_settle_statement(%L, %L, ''UTR 12345'')', (pg_temp.stmt()).id, pg_temp.today()),
  'finance marks it settled');
select throws_ok(format('select public.admin_settle_statement(%L, %L, ''UTR 99999'')', (pg_temp.stmt()).id, pg_temp.today()), 'P0001',
  'already_decided', 'once');

-- Partner -----------------------------------------------------------------------------------------
select pg_temp.as_user('OC');
select is(public.my_clinic_statements(pg_temp.app('C')) -> 0 ->> 'status', 'settled', 'the clinic sees the settled statement');
select ok(not exists (select 1 from jsonb_array_elements(public.my_clinic_statement(pg_temp.app('C'), (pg_temp.stmt()).id) -> 'items') i
                      where i ? 'patient_name' or i ? 'patient_phone'), 'statement items carry no patient details');
select pg_temp.as_user('OD');
select is((select sum((e ->> 'visits')::int) from jsonb_array_elements(public.my_doctor_earnings(pg_temp.app('D'))) e)::int, 4,
  'the doctor sees their completed visits (information only)');
reset role;
select ok(not has_table_privilege('authenticated', 'public.settlement_statements', 'select')
          and not has_table_privilege('anon', 'public.settlement_items', 'select'), 'no direct table access');
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and (routine_name like '%settle%' or routine_name like '%statement%' or routine_name like '%earnings%')), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
