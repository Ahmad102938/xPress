-- C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): HCQ proposes a clinic admin as owner; accept moves every
-- owner reference; forgery, races, expiry, decline. Rolled back.
-- database level; caps; snapshots; patient cancel; clinic and doctor transitions; who sees what. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f9a00000-0000-4000-8000-000000000001', 'f9b00000-0000-4000-8000-000000000001', 'c7a.s1@example.test'),
  ('CR', 'f9a00000-0000-4000-8000-000000000002', 'f9b00000-0000-4000-8000-000000000002', 'c7a.cr@example.test'),
  ('OC', 'f9a00000-0000-4000-8000-000000000011', 'f9b00000-0000-4000-8000-000000000011', 'c7a.oc@example.test'),
  ('OD', 'f9a00000-0000-4000-8000-000000000021', 'f9b00000-0000-4000-8000-000000000021', 'c7a.od@example.test'),
  ('PA', 'f9a00000-0000-4000-8000-000000000031', 'f9b00000-0000-4000-8000-000000000031', 'c7a.pa@example.test'),
  ('PB', 'f9a00000-0000-4000-8000-000000000032', 'f9b00000-0000-4000-8000-000000000032', 'c7a.pb@example.test'),
  ('AC', 'f9a00000-0000-4000-8000-000000000041', 'f9b00000-0000-4000-8000-000000000041', 'c10a.ac@example.test'),
  ('SC', 'f9a00000-0000-4000-8000-000000000042', 'f9b00000-0000-4000-8000-000000000042', 'c10a.sc@example.test'),
  ('AD', 'f9a00000-0000-4000-8000-000000000043', 'f9b00000-0000-4000-8000-000000000043', 'c10b.ad@example.test');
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
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
select pg_temp.pid('C'), id, email, case name when 'SC' then 'clinic_staff' else 'clinic_admin' end, 'active', (select id from u where name = 'OC'), now(), now()
from u where name in ('AC', 'SC', 'AD');
create function pg_temp.uid(p_name text) returns uuid language sql as $$ select id from u where name = p_name $$;
create function pg_temp.owner() returns uuid language sql security definer as $$ select owner_user_id from public.partners where id = pg_temp.pid('C') $$;
create function pg_temp.app_owner() returns uuid language sql security definer as $$ select owner_user_id from public.partner_applications where id = pg_temp.app('C') $$;
create function pg_temp.tr(p_status text) returns public.clinic_owner_transfers language sql security definer as $$
  select * from public.clinic_owner_transfers where partner_id = pg_temp.pid('C') and status = p_status order by proposed_at desc limit 1 $$;
create function pg_temp.member(p_name text) returns text language sql security definer as $$
  select string_agg(role || ':' || status, ',' order by created_at) from public.partner_members
  where partner_id = pg_temp.pid('C') and user_id = (select id from u where name = p_name) $$;
create function pg_temp.has_role(p_name text) returns boolean language sql security definer as $$
  select exists (select 1 from public.user_roles where user_id = (select id from u where name = p_name) and role = 'partner') $$;
create function pg_temp.v(p_type text) returns text language sql security definer as $$
  select version from public.legal_versions where consent_type = p_type::public.consent_type $$;
create function pg_temp.member_id(p_name text) returns uuid language sql security definer as $$
  select id from public.partner_members where partner_id = pg_temp.pid('C') and user_id = (select id from u where name = p_name) and status = 'active' $$;
create function pg_temp.licence_verified() returns timestamptz language sql security definer as $$
  select licence_verified_at from public.clinic_profiles where partner_id = pg_temp.pid('C') $$;
create function pg_temp.consented(p_name text) returns boolean language sql security definer as $$
  select public.has_current_consent((select id from u where name = p_name), 'partner_listing') $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Propose -------------------------------------------------------------------------------------------
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_propose_clinic_owner(%L, %L, true, null)', pg_temp.pid('C'), pg_temp.uid('AC')), 'P0001',
  'reason_required', 'HCQ gives a reason');
select throws_ok(format('select public.admin_propose_clinic_owner(%L, %L, true, ''The clinic was sold'')', pg_temp.pid('C'), pg_temp.uid('SC')),
  'P0001', 'invalid_input', 'only an active clinic admin can become owner');
select lives_ok(format('select public.admin_propose_clinic_owner(%L, %L, true, ''The clinic was sold'')', pg_temp.pid('C'), pg_temp.uid('AC')),
  'HCQ proposes a clinic admin');
select throws_ok(format('select public.admin_propose_clinic_owner(%L, %L, true, ''The clinic was sold'')', pg_temp.pid('C'), pg_temp.uid('AD')),
  'P0001', 'already_open', 'one open proposal per clinic');
select pg_temp.as_user('OC');
select is(public.my_clinic_owner_transfer(pg_temp.app('C')) ->> 'mine', 'false', 'the owner sees the proposal');
select pg_temp.as_user('AD');
select is(public.my_clinic_owner_transfer(pg_temp.app('C')), null, 'another clinic admin does not');
select pg_temp.as_user('AC');
select is(public.my_clinic_owner_transfer(pg_temp.app('C')) ->> 'mine', 'true', 'the proposed person sees it as theirs');

-- Forgery: setting the switch by hand does not move ownership ----------------------------------------
reset role;
select set_config('app.owner_transfer', (pg_temp.tr('open')).id::text, true);
select throws_ok(format('update public.partners set owner_user_id = %L where id = %L', pg_temp.uid('AC'), pg_temp.pid('C')), '22023',
  'invalid_field:owner_user_id', 'the switch alone does not allow an owner change');
select set_config('app.owner_transfer', '', true);
set local role authenticated;

-- Accept ----------------------------------------------------------------------------------------------
select pg_temp.as_user('AC');
select throws_ok(format('select public.respond_clinic_owner_transfer(%L, %L, true, ''old'', ''old'')', pg_temp.app('C'), (pg_temp.tr('open')).id),
  'P0001', 'consent_version_mismatch', 'the current consent texts only');
select is(public.respond_clinic_owner_transfer(pg_temp.app('C'), (pg_temp.tr('open')).id, true, pg_temp.v('partner_agreement'),
  pg_temp.v('partner_listing')) ->> 'status', 'accepted', 'the clinic admin accepts');
select is(pg_temp.owner(), pg_temp.uid('AC'), 'the clinic record has the new owner');
select is(pg_temp.app_owner(), pg_temp.uid('AC'), 'and so does the application');
select is(pg_temp.member('AC'), 'clinic_admin:left,owner:active', 'the new owner''s member rows');
select is(pg_temp.member('OC'), 'owner:transferred,clinic_admin:active', 'the old owner is on record and stays as clinic admin');
select ok(pg_temp.has_role('AC') and not pg_temp.has_role('OC'), 'the partner role moves');
select is(pg_temp.licence_verified(), null, 'HCQ re-checks the licence');
select ok(pg_temp.consented('AC'), 'the new owner gave their own listing consent');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'role', 'owner', 'the new owner reaches the workspace as owner');
select pg_temp.as_user('OC');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'role', 'clinic_admin', 'the old owner as clinic admin');
reset role;
select throws_ok(format('update public.partners set owner_user_id = %L where id = %L', pg_temp.uid('OC'), pg_temp.pid('C')), '22023',
  'invalid_field:owner_user_id', 'outside a transfer the owner never changes');
select ok(exists (select 1 from public.audit_log where action = 'clinic_team.owner_transferred' and subject_id = pg_temp.pid('C')),
  'the transfer is audited');
set local role authenticated;

-- Races, expiry, decline ------------------------------------------------------------------------------
select pg_temp.as_user('CR');
select lives_ok(format('select public.admin_propose_clinic_owner(%L, %L, false, ''Second sale of the clinic'')', pg_temp.pid('C'), pg_temp.uid('OC')),
  'a new proposal for the old owner');
select pg_temp.as_user('AC');
select lives_ok(format('select public.clinic_remove_member(%L, %L)', pg_temp.app('C'),
  pg_temp.member_id('OC')),
  'the owner removes the proposed person');
select is((pg_temp.tr('withdrawn')).to_user_id, pg_temp.uid('OC'), 'which withdraws the proposal');
select pg_temp.as_user('CR');
select lives_ok(format('select public.admin_propose_clinic_owner(%L, %L, false, ''Third attempt at a sale'')', pg_temp.pid('C'), pg_temp.uid('AD')),
  'HCQ proposes another clinic admin');
reset role;
update public.clinic_owner_transfers set expires_at = now() - interval '1 minute' where status = 'open';
set local role authenticated;
select pg_temp.as_user('AD');
select is(public.my_clinic_owner_transfer(pg_temp.app('C')), null, 'an expired proposal is not shown');
select pg_temp.as_user('CR');
select lives_ok(format('select public.admin_propose_clinic_owner(%L, %L, false, ''Fourth attempt at a sale'')', pg_temp.pid('C'), pg_temp.uid('AD')),
  'an expired proposal does not block a new one');
select is((pg_temp.tr('expired')).to_user_id, pg_temp.uid('AD'), 'it is marked expired');
select pg_temp.as_user('AD');
select is(public.respond_clinic_owner_transfer(pg_temp.app('C'), (pg_temp.tr('open')).id, false, null, null) ->> 'status', 'declined',
  'the proposed person declines');
select is(pg_temp.owner(), pg_temp.uid('AC'), 'ownership is unchanged');
reset role;
select ok(not has_table_privilege('authenticated', 'public.clinic_owner_transfers', 'select'), 'no direct table access');

select * from finish();
rollback;
