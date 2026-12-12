-- C2b-2 (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md): clinic change requests (name, phone,
-- licence), HCQ decisions, licence verification and status, the admin clinic list and detail, effective
-- name in the directory. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f0700000-0000-4000-8000-000000000001', 'f0800000-0000-4000-8000-000000000001', 'c2b2.s1@example.test', true),
  ('OC', 'f0700000-0000-4000-8000-000000000011', 'f0800000-0000-4000-8000-000000000011', 'c2b2.oc@example.test', true),
  ('AD', 'f0700000-0000-4000-8000-000000000012', 'f0800000-0000-4000-8000-000000000012', 'c2b2.ad@example.test', true),
  ('AX', 'f0700000-0000-4000-8000-000000000013', 'f0800000-0000-4000-8000-000000000013', 'c2b2.ax@example.test', true),
  ('OD', 'f0700000-0000-4000-8000-000000000014', 'f0800000-0000-4000-8000-000000000014', 'c2b2.od@example.test', true),
  ('UN', 'f0700000-0000-4000-8000-000000000015', 'f0800000-0000-4000-8000-000000000015', 'c2b2.un@example.test', false),
  ('OS', 'f0700000-0000-4000-8000-000000000016', 'f0800000-0000-4000-8000-000000000016', 'c2b2.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2b2 ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b2 ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';
insert into u values
  ('RV', 'f0700000-0000-4000-8000-000000000021', 'f0800000-0000-4000-8000-000000000021', 'c2b2.rv@example.test', true),
  ('SR', 'f0700000-0000-4000-8000-000000000022', 'f0800000-0000-4000-8000-000000000022', 'c2b2.sr@example.test', true);
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('RV', 'SR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('RV', 'SR');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b2 ' || name, 'active' from u where name in ('RV', 'SR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'RV' then 'clinic_reviewer' else 'shop_reviewer' end from u where name in ('RV', 'SR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('RV', 'SR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f0900000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2B2-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f0900000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2B2-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f0900000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2B2-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2b2 Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196400000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2b2.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OS');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.member(p_email text) returns uuid language sql security definer as $$
  select id from public.partner_members where invited_email = p_email order by created_at desc limit 1 $$;
create function pg_temp.mstatus(p_email text) returns text language sql security definer as $$
  select status from public.partner_members where invited_email = p_email order by created_at desc limit 1 $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.owner_row(p_name text) returns uuid language sql security definer as $$
  select m.id from public.partner_members m join public.partners p on p.id = m.partner_id
  where p.application_id = (select id from apps where name = p_name) and m.role = 'owner' $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;


create function pg_temp.req(p_kind text) returns uuid language sql security definer as $$
  select id from public.clinic_change_requests where partner_id = (select p.id from public.partners p where p.application_id = (select id from apps where name = 'C'))
    and kind = p_kind order by requested_at desc limit 1 $$;
create function pg_temp.row(p_name text) returns jsonb language sql security definer as $$
  select public.directory_row((select id from apps where name = p_name), true) $$;
grant execute on all functions in schema pg_temp to authenticated;

select is((select licence_number from public.clinic_profiles where partner_id = pg_temp.pid('C')), 'C2B2-CL-1', 'the licence number starts from the registration number');

set local role authenticated;
select pg_temp.as_user('OC');
select public.clinic_invite_member(pg_temp.app('C'), 'c2b2.ad@example.test');
select pg_temp.as_user('AD');
select public.respond_clinic_invite(pg_temp.member('c2b2.ad@example.test'), true);

-- Requests
select throws_ok(format($$ select public.request_clinic_change(%L, 'name', '{"name":"C2b2 Test C"}') $$, pg_temp.app('C')), 'P0001', 'no_change', 'the same name is no change');
select throws_ok(format($$ select public.request_clinic_change(%L, 'name', '{"name":"X"}') $$, pg_temp.app('C')), '22023', 'invalid_field:name', 'a one-letter name is refused');
select lives_ok(format($$ select public.request_clinic_change(%L, 'name', '{"name":"  Sunrise   Family Clinic "}') $$, pg_temp.app('C')), 'an admin asks for a new name');
select throws_ok(format($$ select public.request_clinic_change(%L, 'name', '{"name":"Another Name"}') $$, pg_temp.app('C')), 'P0001', 'already_pending', 'one pending name change');
select throws_ok(format($$ select public.request_clinic_change(%L, 'phone', '{"phone":"12345"}') $$, pg_temp.app('C')), '22023', 'invalid_field:phone', 'a bad phone is refused');
select lives_ok(format($$ select public.request_clinic_change(%L, 'phone', '{"phone":"98765 43210"}') $$, pg_temp.app('C')), 'a phone change (normalised)');
select throws_ok(format($$ select public.request_clinic_change(%L, 'licence', '{"number":"REG-9","authority":"MP Health","expires_on":"2000-01-01"}') $$, pg_temp.app('C')),
  '22023', 'invalid_field:expires_on', 'an expiry in the past is refused');
select lives_ok(format($$ select public.request_clinic_change(%L, 'licence', jsonb_build_object('number','REG-9','authority','MP Health','expires_on', to_char(current_date + 30, 'YYYY-MM-DD'))) $$, pg_temp.app('C')),
  'a licence update');
select is(jsonb_array_length(public.my_clinic_profile(pg_temp.app('C')) -> 'changes'), 3, 'three pending requests are listed');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'licence' ->> 'status', 'no_expiry', 'the current licence has no expiry yet');
reset role;
select is((select proposed ->> 'name' from public.clinic_change_requests where id = pg_temp.req('name')), 'Sunrise Family Clinic', 'the name is trimmed and spaces collapsed');
select is((select proposed ->> 'phone' from public.clinic_change_requests where id = pg_temp.req('phone')), '+919876543210', 'the phone gets +91');

-- Staff
set local role authenticated;
select pg_temp.as_user('SR');
select throws_ok('select public.admin_clinic_list()', 'P0001', 'not_authorised', 'a shop reviewer cannot list clinics');
select throws_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req('name')), 'P0001', 'not_authorised', 'nor decide');
select pg_temp.as_user('RV');
select ok(jsonb_array_length(public.admin_clinic_list()) >= 2, 'a clinic reviewer lists clinics');
select is((public.admin_clinic_list('sunrise')), '[]'::jsonb, 'search finds nothing before the name is approved');
select is(jsonb_array_length(public.admin_clinic_get(pg_temp.pid('C')) -> 'team'), 2, 'the team shows owner and admin');
select ok(not (public.admin_clinic_get(pg_temp.pid('C'))::text like '%@%'), 'no email in the staff detail');
select throws_ok(format('select public.admin_decide_clinic_change(%L, ''reject'', ''no'')', pg_temp.req('phone')), 'P0001', 'reason_required', 'a reject needs a reason');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req('name')), 'the reviewer approves the name');
select throws_ok(format('select public.admin_decide_clinic_change(%L, ''reject'', ''Changed my mind here'')', pg_temp.req('name')), 'P0001', 'already_decided', 'a decision is final');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''reject'', ''Please send the phone bill as proof'')', pg_temp.req('phone')), 'the reviewer rejects the phone');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req('licence')), 'and approves the licence');
select lives_ok(format('select public.admin_verify_clinic_licence(%L)', pg_temp.pid('C')), 'and verifies the licence');
select is(jsonb_array_length(public.admin_clinic_list('sunrise')), 1, 'search finds the approved name');
reset role;
select is(pg_temp.row('C') ->> 'name', 'Sunrise Family Clinic', 'the directory shows the approved name');
select is(pg_temp.row('C') ->> 'phone', '+9196400000' || '01', 'the rejected phone is not applied');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('C') and action in
  ('clinic_profile.change_requested', 'clinic_profile.change_approved', 'clinic_profile.change_rejected', 'clinic_profile.licence_verified')), 7,
  'requests, decisions and the verification are audited');

set local role authenticated;
select pg_temp.as_user('AD');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'name', 'Sunrise Family Clinic', 'the team sees the new name');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'licence' ->> 'status', 'due_soon', 'a licence expiring in 30 days is due soon');
select ok(public.my_clinic_profile(pg_temp.app('C')) -> 'licence' ->> 'verified_on' is not null, 'and shows when HCQ verified it');
select is((select r ->> 'decision_reason' from jsonb_array_elements(public.my_clinic_profile(pg_temp.app('C')) -> 'changes') r where r ->> 'kind' = 'phone'),
  'Please send the phone bill as proof', 'the team sees the rejection reason');
select is(public.my_team_state() -> 'memberships' -> 0 ->> 'name', 'Sunrise Family Clinic', 'the workspace shows the new name');
reset role;

-- A reviewer who is on the clinic team (e.g. became staff later) may not decide for it.
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_at, responded_at)
select pg_temp.pid('C'), id, email, 'clinic_admin', 'active', now(), now() from u where name = 'RV';
set local role authenticated;
select pg_temp.as_user('AD');
select lives_ok(format($$ select public.request_clinic_change(%L, 'name', '{"name":"Sunset Clinic"}') $$, pg_temp.app('C')), 'a new name request');
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req('name')), 'P0001', 'own_record', 'a team member cannot decide');
reset role;
select is((select public.audit_metadata_visible(metadata) -> 'fields' from public.audit_log
           where subject_id = pg_temp.pid('C') and action = 'clinic_profile.change_requested' order by created_at desc limit 1),
  '["name"]'::jsonb, 'the audit viewer shows which field was requested');

select * from finish();
rollback;
