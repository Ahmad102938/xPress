-- C2a clinic record and team (docs/specs/clinic-c2a-record-and-team.md §6): record on approval with the
-- listing reference, owner member and profile; team invite/accept/decline/cancel/remove/leave with every
-- refusal; email match on the confirmed account email; staff never join; caps; profile save rules;
-- member-aware listing status and location reads; another clinic's ids are not found; audit without
-- emails; grants. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
update public.app_settings set int_value = 3 where key = 'clinic_team_max';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f0100000-0000-4000-8000-000000000001', 'f0200000-0000-4000-8000-000000000001', 'c2a.s1@example.test', true),
  ('OC', 'f0100000-0000-4000-8000-000000000011', 'f0200000-0000-4000-8000-000000000011', 'c2a.oc@example.test', true),
  ('AD', 'f0100000-0000-4000-8000-000000000012', 'f0200000-0000-4000-8000-000000000012', 'c2a.ad@example.test', true),
  ('AX', 'f0100000-0000-4000-8000-000000000013', 'f0200000-0000-4000-8000-000000000013', 'c2a.ax@example.test', true),
  ('OD', 'f0100000-0000-4000-8000-000000000014', 'f0200000-0000-4000-8000-000000000014', 'c2a.od@example.test', true),
  ('UN', 'f0100000-0000-4000-8000-000000000015', 'f0200000-0000-4000-8000-000000000015', 'c2a.un@example.test', false),
  ('OS', 'f0100000-0000-4000-8000-000000000016', 'f0200000-0000-4000-8000-000000000016', 'c2a.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2a ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2a ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f0300000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f0300000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2A-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f0300000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2A-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2a Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196200000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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

-- Record on approval (§6.2)
select is((select reference from public.partners where id = pg_temp.pid('C')),
  (select reference from public.partner_listings where application_id = pg_temp.app('C')), 'the clinic record adopts the listing reference');
select is((select partner_type::text || '|' || profile_state::text from public.partners where id = pg_temp.pid('C')), 'clinic|draft', 'a clinic record starts as draft');
select is((select role || '|' || status || '|' || (user_id = (select id from u where name = 'OC'))::text from public.partner_members where partner_id = pg_temp.pid('C')),
  'owner|active|true', 'the owner is the one active owner member');
select is((select description from public.clinic_profiles where partner_id = pg_temp.pid('C')),
  'A test clinic description for C that is long enough.', 'the profile starts with the application description');
select is((select count(*)::int from public.partner_listings where application_id = pg_temp.app('C') and partner_id is not null), 0,
  'the clinic listing keeps partner_id null (C2b)');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('C')), 0, 'creating the record writes no audit row');
select is(public.partner_create_clinic_record(pg_temp.app('C')), pg_temp.pid('C'), 'creation is idempotent');
select is((select count(*)::int from public.partner_members where partner_id = pg_temp.pid('S')), 0, 'a shop gets no member rows');

-- Owner reads
set local role authenticated;
select pg_temp.as_user('OC');
select is(public.my_team_state() -> 'memberships' -> 0 ->> 'role', 'owner', 'the owner sees the clinic as a membership');
select is((public.my_team_state() -> 'memberships' -> 0 ->> 'workspace_id')::uuid, pg_temp.app('C'), 'the workspace id is the application id');
select is((public.clinic_team(pg_temp.app('C')) ->> 'can_manage')::boolean, true, 'the owner can manage the team');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'name', 'C2a Test C', 'the profile read shows the application name');

-- Invitations
select throws_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'not-an-email'), 'P0001', 'invalid_input', 'a bad email is refused');
select throws_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'C2A.OC@example.test'), 'P0001', 'already_invited', 'the owner cannot invite themselves');
select lives_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), ' C2A.AD@Example.Test '), 'the owner invites an admin');
select is(pg_temp.mstatus('c2a.ad@example.test'), 'invited', 'the invitation is stored lower case and open');
select throws_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'c2a.ad@example.test'), 'P0001', 'already_invited', 'no duplicate invitation');
select lives_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'c2a.un@example.test'), 'a second invitation');
select throws_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'c2a.s1@example.test'), 'P0001', 'team_full', 'the cap counts open rows (3 here)');
reset role;
select is((select count(*)::int from public.audit_log where action = 'clinic_team.invited' and subject_id = pg_temp.pid('C')), 2, 'each invitation is audited');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('C') and metadata::text like '%@%'), 0, 'audit rows never hold an email');

-- Invitee views and responses
set local role authenticated;
select pg_temp.as_user('AD');
select is(jsonb_array_length(public.my_team_state() -> 'invitations'), 1, 'the invitee sees the invitation');
select is((public.my_team_state() ->> 'has_team')::boolean, true, 'an invitation counts as team');
select throws_ok(format('select public.clinic_team(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'an invitee cannot read the team yet');
select pg_temp.as_user('AX');
select throws_ok(format('select public.respond_clinic_invite(%L, true)', pg_temp.member('c2a.ad@example.test')), 'P0001', 'not_found', 'another account cannot accept');
select is(jsonb_array_length(public.my_team_state() -> 'invitations'), 0, 'another account sees no invitation');
select pg_temp.as_user('UN');
select is(jsonb_array_length(public.my_team_state() -> 'invitations'), 0, 'an unconfirmed email sees no invitation');
select throws_ok(format('select public.respond_clinic_invite(%L, true)', pg_temp.member('c2a.un@example.test')), 'P0001', 'not_found', 'an unconfirmed email cannot accept');
select pg_temp.as_user('AD');
select is(public.respond_clinic_invite(pg_temp.member('c2a.ad@example.test'), true), pg_temp.app('C')::text, 'the invitee accepts and gets the workspace id');
select is(public.my_team_state() -> 'memberships' -> 0 ->> 'role', 'clinic_admin', 'the admin is now a member');
select throws_ok(format('select public.respond_clinic_invite(%L, false)', pg_temp.member('c2a.ad@example.test')), 'P0001', 'not_found', 'an answered invitation cannot be answered again');

-- Admin rights
select is((public.clinic_team(pg_temp.app('C')) ->> 'can_manage')::boolean, false, 'an admin cannot manage the team');
select throws_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('C'), 'c2a.ax@example.test'), 'P0001', 'not_allowed', 'an admin cannot invite');
select throws_ok(format('select public.clinic_remove_member(%L, %L)', pg_temp.app('C'),
  pg_temp.owner_row('C')), 'P0001', 'not_allowed', 'an admin cannot remove');
select lives_ok(format($$ select public.save_clinic_profile(%L, '{"facilities":["parking","ecg","parking"],"email":" Desk@Clinic.Example "}') $$, pg_temp.app('C')),
  'an admin saves profile fields');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'email', 'desk@clinic.example', 'email stored lower case and trimmed');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'facilities', '["ecg", "parking"]'::jsonb, 'facilities de-duplicated');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'description', 'A test clinic description for C that is long enough.', 'absent keys are kept');
select throws_ok(format($$ select public.save_clinic_profile(%L, '{"facilities":["spa"]}') $$, pg_temp.app('C')), 'P0001', 'invalid_input', 'an unknown facility is refused');
select throws_ok(format($$ select public.save_clinic_profile(%L, '{"name":"New"}') $$, pg_temp.app('C')), 'P0001', 'invalid_input', 'reviewed fields cannot be saved here');
select throws_ok(format($$ select public.save_clinic_profile(%L, '{"email":"nope"}') $$, pg_temp.app('C')), 'P0001', 'invalid_input', 'a bad email is refused');
select is(public.my_listing_status(pg_temp.app('C')) ->> 'reference', pg_temp.ref('C'), 'an admin reads the listing status');
select is(public.my_location_requests(pg_temp.app('C')) ->> 'application_id', pg_temp.app('C')::text, 'an admin reads the location card');
select throws_ok(format('select public.my_clinic_profile(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'another clinic is not found');
select throws_ok(format('select public.my_location_requests(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'another clinic''s location is not found');
reset role;
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 second' from u where name = 'OC';
set local role authenticated;
select pg_temp.as_user('AD');
select ok(public.my_listing_status(pg_temp.app('C')) -> 'reasons' ? 'owner_action', 'an admin sees owner_action, not the owner''s consent choice');
select pg_temp.as_user('OC');
select ok(public.my_listing_status(pg_temp.app('C')) -> 'reasons' ? 'no_consent', 'the owner sees no_consent');

-- Cancel, remove, leave
select lives_ok(format('select public.clinic_cancel_invite(%L, %L)', pg_temp.app('C'), pg_temp.member('c2a.un@example.test')), 'the owner cancels an invitation');
select throws_ok(format('select public.clinic_cancel_invite(%L, %L)', pg_temp.app('D'), pg_temp.member('c2a.un@example.test')), 'P0001', 'not_found', 'another clinic''s id is not found');
select throws_ok(format('select public.leave_clinic(%L)', pg_temp.app('C')), 'P0001', 'cannot_remove_owner', 'the owner cannot leave');
select lives_ok(format('select public.clinic_remove_member(%L, %L)', pg_temp.app('C'), pg_temp.member('c2a.ad@example.test')), 'the owner removes the admin');
select pg_temp.as_user('AD');
select throws_ok(format('select public.my_clinic_profile(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'a removed admin loses access at once');
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'a removed admin loses the listing status');
select is(jsonb_array_length(public.my_team_state() -> 'memberships'), 0, 'a removed admin has no membership');

-- Staff never join; suspended clinic hidden
select pg_temp.as_user('OD');
select lives_ok(format('select public.clinic_invite_member(%L, %L)', pg_temp.app('D'), 'c2a.s1@example.test'), 'a staff email can be invited');
select pg_temp.as_user('S1');
select is(jsonb_array_length(public.my_team_state() -> 'invitations'), 0, 'a staff account sees no invitation');
select throws_ok(format('select public.respond_clinic_invite(%L, true)', pg_temp.member('c2a.s1@example.test')), 'P0001', 'not_allowed', 'a staff account cannot accept');
select public.review_partner_application(pg_temp.app('C'), 'suspended', 'C2a test suspension');
select pg_temp.as_user('OC');
select is(jsonb_array_length(public.my_team_state() -> 'memberships'), 0, 'a suspended clinic is not listed');
reset role;

select * from finish();
rollback;
