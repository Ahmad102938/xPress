-- A1 staff tests (docs/specs/admin-foundation.md §13.1).
-- Synthetic users only (example.test emails). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(180);

-- ---------------------------------------------------------------------------------------------
-- Fixtures (as postgres). Fixture recipe: auth user -> auth session -> staff member -> roles ->
-- staff session -> JWT claims with session_id.
--   S1, S2 Super Admins   OA Admin   RV Medical Shop Admin   CR Clinic Admin   DR Doctor Admin
--   MX shop+clinic   DE deactivated   PT patient, not staff   IN invitee   MM login email mismatch
--   NR staff with no active role   MG holds only the test role test_staff_manager   AP applicant
--   UC unconfirmed email with an invitation   AQ, AR more applicants (one active application each)
-- ---------------------------------------------------------------------------------------------
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', '91000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', 'staff.s1@example.test'),
  ('S2', '91000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000002', 'staff.s2@example.test'),
  ('OA', '91000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003', 'staff.oa@example.test'),
  ('RV', '91000000-0000-4000-8000-000000000004', '92000000-0000-4000-8000-000000000004', 'staff.rv@example.test'),
  ('CR', '91000000-0000-4000-8000-000000000005', '92000000-0000-4000-8000-000000000005', 'staff.cr@example.test'),
  ('DR', '91000000-0000-4000-8000-000000000006', '92000000-0000-4000-8000-000000000006', 'staff.dr@example.test'),
  ('MX', '91000000-0000-4000-8000-000000000007', '92000000-0000-4000-8000-000000000007', 'staff.mx@example.test'),
  ('DE', '91000000-0000-4000-8000-000000000008', '92000000-0000-4000-8000-000000000008', 'staff.de@example.test'),
  ('PT', '91000000-0000-4000-8000-000000000009', '92000000-0000-4000-8000-000000000009', 'staff.pt@example.test'),
  ('IN', '91000000-0000-4000-8000-00000000000a', '92000000-0000-4000-8000-00000000000a', 'staff.in@example.test'),
  ('MM', '91000000-0000-4000-8000-00000000000b', '92000000-0000-4000-8000-00000000000b', 'staff.mm@example.test'),
  ('NR', '91000000-0000-4000-8000-00000000000c', '92000000-0000-4000-8000-00000000000c', 'staff.nr@example.test'),
  ('MG', '91000000-0000-4000-8000-00000000000d', '92000000-0000-4000-8000-00000000000d', 'staff.mg@example.test'),
  ('AP', '91000000-0000-4000-8000-00000000000e', '92000000-0000-4000-8000-00000000000e', 'staff.ap@example.test'),
  ('UC', '91000000-0000-4000-8000-00000000000f', '92000000-0000-4000-8000-00000000000f', 'staff.uc@example.test'),
  ('AQ', '91000000-0000-4000-8000-000000000010', '92000000-0000-4000-8000-000000000010', 'staff.aq@example.test'),
  ('AR', '91000000-0000-4000-8000-000000000011', '92000000-0000-4000-8000-000000000011', 'staff.ar@example.test');
grant select on u to authenticated, service_role;

insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when name = 'UC' then null else now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
-- Spare sessions: X1 old (10 min) for S1, X2 a fresh unregistered one for S1, X3 OAuth for IN, X4 second IN session.
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('93000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', now() - interval '10 minutes', now()),
  ('93000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', now(), now()),
  ('93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-00000000000a', now(), now()),
  ('93000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-00000000000a', now(), now());
insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
values (gen_random_uuid(), '93000000-0000-4000-8000-000000000003', now(), now(), 'oauth');
insert into public.user_roles (user_id, role) values ('91000000-0000-4000-8000-000000000009', 'patient');

insert into public.staff_roles (key, label, description, sort_order)
values ('test_staff_manager', 'Test manager', 'Test only: staff.manage and staff.read.', 99);
insert into public.staff_role_permissions values ('test_staff_manager', 'staff.manage'), ('test_staff_manager', 'staff.read');

insert into public.staff_members (user_id, login_email, display_name, status)
select id, case when name = 'MM' then 'old.mm@example.test' else email end, 'Staff ' || name,
       case when name = 'DE' then 'deactivated'::public.staff_status else 'active' end
from u where name in ('S1', 'S2', 'OA', 'RV', 'CR', 'DR', 'MX', 'DE', 'MM', 'NR', 'MG');
insert into public.staff_role_assignments (user_id, role_key)
select u.id, r.role_key from u join (values
  ('S1', 'super_admin'), ('S2', 'super_admin'), ('OA', 'ops_admin'), ('RV', 'shop_reviewer'),
  ('CR', 'clinic_reviewer'), ('DR', 'doctor_reviewer'), ('MX', 'shop_reviewer'), ('MX', 'clinic_reviewer'),
  ('DE', 'shop_reviewer'), ('MM', 'shop_reviewer'), ('MG', 'test_staff_manager')
) r(name, role_key) on r.name = u.name;
insert into public.staff_role_assignments (user_id, role_key, revoked_at)
select id, 'shop_reviewer', now() from u where name = 'NR';
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'S2', 'OA', 'RV', 'CR', 'DR', 'MX', 'DE', 'MM', 'NR', 'MG');

-- Applications for review: AP owns shop, clinic and doctor applications; RV owns one shop application.
create temporary table apps (name text primary key, id uuid) on commit drop;
grant select on apps to authenticated;
with ins as (
  insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at)
  select o.id, t.pt::public.partner_type, 'submitted', now()
  from (values ('AP', 'shop'), ('AQ', 'clinic'), ('AR', 'independent_doctor'), ('RV', 'shop')) t(owner, pt)
  join u o on o.name = t.owner
  returning id, owner_user_id, partner_type
)
insert into apps select (select name from u where u.id = ins.owner_user_id) || '_' || ins.partner_type, ins.id from ins;

create temporary table invs (email text primary key, id uuid) on commit drop;
grant select on invs to authenticated;

create function pg_temp.as_user(p_name text, p_aal text default 'aal1', p_sid uuid default null) returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', p_aal,
      'session_id', coalesce(p_sid, (select sid from u where name = p_name)))::text, true);
$$;
create function pg_temp.uid(p_name text) returns uuid language sql as $$ select id from u where name = p_name $$;
create temporary table pkeys on commit drop as select key, sort_order from public.staff_permissions;
grant select on pkeys to authenticated;
create function pg_temp.perms() returns text[] language sql as $$
  select coalesce(array_agg(p.key order by p.sort_order) filter (where public.has_permission(p.key)), '{}')
  from pkeys p;
$$;
create function pg_temp.visible_rows(p_table text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from public.%I', p_table) into v;
  return v;
exception when insufficient_privilege then
  return 0;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Structure and grants
-- ---------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('staff_permissions', 'staff_roles', 'staff_role_permissions',
    'staff_invitations', 'staff_invitation_roles', 'staff_members', 'staff_role_assignments', 'staff_sessions')
  and c.relrowsecurity), 8, 'RLS is on for all 8 staff tables');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'public' and table_name like 'staff\_%' and grantee in ('anon', 'authenticated', 'service_role')),
  0, 'no API role has any privilege on the staff tables');
select is(has_table_privilege('authenticated', 'public.audit_log', 'select'), false, 'staff get no direct read on audit_log');
select is(has_table_privilege('anon', 'public.audit_log', 'select'), false, 'anon gets no read on audit_log');

create temporary table fgrants (sig text, anon_ok boolean, auth_ok boolean, svc_ok boolean) on commit drop;
insert into fgrants values
  ('public.has_permission(text)', false, true, false),
  ('public.my_staff_state()', false, true, false),
  ('public.accept_staff_invitation(text)', false, true, false),
  ('public.invite_staff(text, text[])', false, true, false),
  ('public.revoke_staff_invitation(uuid)', false, true, false),
  ('public.grant_staff_role(uuid, text)', false, true, false),
  ('public.revoke_staff_role(uuid, text, text)', false, true, false),
  ('public.deactivate_staff(uuid, text)', false, true, false),
  ('public.reactivate_staff(uuid, text)', false, true, false),
  ('public.admin_staff_list(text, public.staff_status)', false, true, false),
  ('public.admin_staff_get(uuid)', false, true, false),
  ('public.admin_staff_invitations()', false, true, false),
  ('public.admin_role_catalog()', false, true, false),
  ('public.admin_queue_counts()', false, true, false),
  ('public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz)', false, true, false),
  ('public.staff_login_allowed(text)', false, false, true),
  ('public.register_staff_session(uuid, uuid, uuid)', false, false, true),
  ('public.staff_setting(text, integer)', false, false, false),
  ('public.partner_permission_key(public.partner_type, text)', false, false, false),
  ('public.verified_email()', false, false, false),
  ('public.current_staff_session_id()', false, false, false),
  ('public.staff_record_usable(uuid)', false, false, false),
  ('public.staff_authorised()', false, false, false),
  ('public.staff_lock()', false, false, false),
  ('public.staff_actions_last_hour(uuid, text[])', false, false, false),
  ('public.staff_role_is_powerful(text)', false, false, false),
  ('public.staff_holds_powerful_role(uuid)', false, false, false),
  ('public.is_active_super_admin(uuid)', false, false, false),
  ('public.staff_would_remove_last_super_admin(uuid)', false, false, false),
  ('public.staff_reason_ok(text)', false, false, false),
  ('public.audit_metadata_visible(jsonb)', false, false, false),
  ('public.staff_change_prelude(text, integer, text[])', false, false, false),
  ('public.staff_change_actions()', false, false, false),
  ('public.staff_require(text)', false, false, false),
  ('public.staff_roles_json(uuid)', false, false, false),
  ('public.staff_role_assignments_reject_delete()', false, false, false),
  -- A2 (docs/specs/admin-a2-review-queues.md §8, §11.2)
  ('public.admin_partner_queue(public.partner_type, text, text, timestamptz, uuid, integer)', false, true, false),
  ('public.admin_partner_queue_summary(public.partner_type)', false, true, false),
  ('public.admin_partner_application(uuid)', false, true, false),
  ('public.admin_reveal_partner_tax_ids(uuid)', false, true, false),
  ('public.admin_open_partner_document(uuid)', false, true, false),
  ('public.admin_add_partner_note(uuid, text)', false, true, false),
  ('public.admin_partner_applicant(uuid)', false, true, false),
  ('public.partner_document_staff_readable(text)', false, true, false),
  ('public.partner_staff_visible(public.partner_application_status, timestamptz)', false, false, false),
  ('public.partner_allowed_transitions(public.partner_application_status)', false, false, false),
  ('public.staff_cap_lock()', false, false, false),
  ('public.staff_action_cap(text[], text, integer)', false, false, false);
select is(
  (select array_agg(sig order by sig) from fgrants
   where has_function_privilege('anon', sig, 'execute') <> anon_ok
      or has_function_privilege('authenticated', sig, 'execute') <> auth_ok
      or has_function_privilege('service_role', sig, 'execute') <> svc_ok),
  null, 'execute grants on every new function match spec §8.7');
select is(has_function_privilege('authenticated', 'public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text)', 'execute'), true, 'review keeps its grant');

select throws_ok($$ delete from public.staff_role_assignments where user_id = '91000000-0000-4000-8000-000000000004' $$,
  'P0001', 'not_allowed', 'role assignments can never be deleted');

set local role authenticated;
select pg_temp.as_user('S1');
select throws_ok($$ select public.staff_login_allowed('staff.s1@example.test') $$, '42501', null, 'authenticated cannot call staff_login_allowed');
select throws_ok($$ select public.register_staff_session(pg_temp.uid('S1'), '92000000-0000-4000-8000-000000000001') $$, '42501', null, 'authenticated cannot call register_staff_session');
set local role anon;
select throws_ok($$ select public.staff_login_allowed('staff.s1@example.test') $$, '42501', null, 'anon cannot call staff_login_allowed');
select throws_ok($$ select public.has_permission('dashboard.view') $$, '42501', null, 'anon cannot even call has_permission');
reset role;

-- ---------------------------------------------------------------------------------------------
-- has_permission: the seed matrix, union, and every reason for false
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('S1');
select is(pg_temp.perms(), array['dashboard.view','partner.shop.read','partner.shop.decide','partner.clinic.read','partner.clinic.decide','partner.doctor.read','partner.doctor.decide','staff.read','staff.manage','audit.read','settings.manage','partner.escalations.decide','review.moderate','offers.manage'], 'super_admin holds all 14 permissions (P2 adds partner.escalations.decide, DP4 review.moderate, OF1 offers.manage)');
select pg_temp.as_user('OA');
select is(pg_temp.perms(), array['dashboard.view','partner.shop.read','partner.shop.decide','partner.clinic.read','partner.clinic.decide','partner.doctor.read','partner.doctor.decide','partner.escalations.decide'], 'ops_admin: dashboard, all partner types and escalations (P2), no staff/audit/settings');
select pg_temp.as_user('RV');
select is(pg_temp.perms(), array['dashboard.view','partner.shop.read','partner.shop.decide'], 'shop_reviewer: shop only');
select pg_temp.as_user('CR');
select is(pg_temp.perms(), array['dashboard.view','partner.clinic.read','partner.clinic.decide'], 'clinic_reviewer: clinic only');
select pg_temp.as_user('DR');
select is(pg_temp.perms(), array['dashboard.view','partner.doctor.read','partner.doctor.decide'], 'doctor_reviewer: doctor only');
select pg_temp.as_user('MX');
select is(pg_temp.perms(), array['dashboard.view','partner.shop.read','partner.shop.decide','partner.clinic.read','partner.clinic.decide'], 'two roles give the union');
select is(public.has_permission('no.such_key'), false, 'unknown key is false');
select pg_temp.as_user('PT');
select is(public.has_permission('dashboard.view'), false, 'a patient who is not staff has no permission');
select pg_temp.as_user('DE');
select is(public.has_permission('dashboard.view'), false, 'a deactivated member has no permission');
select pg_temp.as_user('MM');
select is(public.has_permission('dashboard.view'), false, 'login email mismatch has no permission (P5)');
select pg_temp.as_user('NR');
select is(public.has_permission('dashboard.view'), false, 'staff with no active role has no permission (S3)');
select pg_temp.as_user('S1', 'aal1', '93000000-0000-4000-8000-000000000002');
select is(public.has_permission('dashboard.view'), false, 'an unregistered session carries no staff rights (P3)');
select pg_temp.as_user('S1');
select is(public.has_permission('dashboard.view'), true, 'a valid staff session passes (current_staff_session_id is a scalar)');

reset role;
update public.staff_role_assignments set revoked_at = now() where user_id = pg_temp.uid('MX') and role_key = 'clinic_reviewer';
set local role authenticated;
select pg_temp.as_user('MX');
select is(public.has_permission('partner.clinic.read'), false, 'a revoked role is gone at once');
select is(public.has_permission('partner.shop.read'), true, 'the other role still applies');

reset role;
update public.staff_sessions set revoked_at = now() where user_id = pg_temp.uid('CR');
set local role authenticated;
select pg_temp.as_user('CR');
select is(public.has_permission('dashboard.view'), false, 'a revoked staff session has no rights');

reset role;
update public.staff_sessions set chain_started_at = now() - interval '9 hours' where user_id = pg_temp.uid('DR');
set local role authenticated;
select pg_temp.as_user('DR');
select is(public.has_permission('dashboard.view'), false, 'a session chain older than staff_session_max_hours has no rights');
reset role;
update public.staff_sessions set chain_started_at = now() where user_id = pg_temp.uid('DR');

delete from auth.sessions where id = (select sid from u where name = 'OA');
set local role authenticated;
select pg_temp.as_user('OA');
select is(public.has_permission('dashboard.view'), false, 'a deleted auth session ends the staff session');

reset role;
update public.app_settings set int_value = 1 where key = 'staff_mfa_required';
set local role authenticated;
select pg_temp.as_user('RV', 'aal1');
select is(public.has_permission('dashboard.view'), false, 'staff_mfa_required = 1 blocks an aal1 session');
select is(public.my_staff_state() ->> 'state', 'mfa_required', 'my_staff_state reports mfa_required');
select pg_temp.as_user('RV', 'aal2');
select is(public.has_permission('dashboard.view'), true, 'staff_mfa_required = 1 allows an aal2 session');
reset role;
update public.app_settings set int_value = 0 where key = 'staff_mfa_required';
set local role authenticated;
select pg_temp.as_user('RV', 'aal1');
select is(public.has_permission('dashboard.view'), true, 'staff_mfa_required = 0 allows aal1');

-- ---------------------------------------------------------------------------------------------
-- my_staff_state
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select is(public.my_staff_state() ->> 'state', 'signed_out', 'no user: signed_out');
select pg_temp.as_user('PT');
select is(public.my_staff_state(), '{"state":"no_access"}'::jsonb, 'not staff, no invitation: no_access with no other keys');
select pg_temp.as_user('DE');
select is(public.my_staff_state() ->> 'state', 'no_access', 'deactivated: no_access');
select pg_temp.as_user('DE', 'aal1', '93000000-0000-4000-8000-000000000002');
select is(public.my_staff_state() ->> 'state', 'no_access', 'deactivated and unregistered: no_access wins');
select pg_temp.as_user('MM');
select is(public.my_staff_state() ->> 'state', 'no_access', 'email mismatch: no_access');
select pg_temp.as_user('NR');
select is(public.my_staff_state() ->> 'state', 'no_access', 'no active role: no_access');
select pg_temp.as_user('S1', 'aal1', '93000000-0000-4000-8000-000000000002');
select is(public.my_staff_state(), '{"state":"session_invalid"}'::jsonb, 'staff on an unregistered session: session_invalid');
select pg_temp.as_user('RV');
select is(public.my_staff_state() ->> 'state', 'active', 'reviewer: active');
select is(public.my_staff_state() -> 'roles', '[{"key":"shop_reviewer","label":"Medical Shop Admin"}]'::jsonb, 'roles carry labels');
select is((public.my_staff_state() ->> 'reason_min_chars')::int, 10, 'reason_min_chars comes from settings');
select is((public.my_staff_state() ->> 'idle_timeout_minutes')::int, 20, 'idle timeout comes from settings');

-- ---------------------------------------------------------------------------------------------
-- Invitations, the send gate and session registration
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select lives_ok($$ select public.invite_staff('  Staff.IN@Example.test ', array['shop_reviewer', 'clinic_reviewer']) $$, 'a Super Admin invites (email normalised)');
select is((select email from public.admin_staff_invitations() limit 1), 'staff.in@example.test', 'invitation email is normalised');
select throws_ok($$ select public.invite_staff('staff.in@example.test', array['shop_reviewer']) $$, 'P0001', 'invitation_open', 'a second open invitation is refused');
select throws_ok($$ select public.invite_staff('staff.de@example.test', array['shop_reviewer']) $$, 'P0001', 'already_staff', 'a deactivated member cannot be re-invited (reactivate instead)');
select throws_ok($$ select public.invite_staff('staff.rv@example.test', array['shop_reviewer']) $$, 'P0001', 'already_staff', 'an active member cannot be invited');
select throws_ok($$ select public.invite_staff('not-an-email', array['shop_reviewer']) $$, 'P0001', 'invalid_input', 'a bad email is refused');
select throws_ok($$ select public.invite_staff('new1@example.test', array['nope']) $$, 'P0001', 'invalid_role', 'an unknown role is refused');
select throws_ok($$ select public.invite_staff('new1@example.test', array['shop_reviewer', 'shop_reviewer']) $$, 'P0001', 'invalid_role', 'a duplicate role in the list is refused');
select throws_ok($$ select public.invite_staff('new1@example.test', '{}') $$, 'P0001', 'invalid_role', 'an empty role list is refused');
select lives_ok($$ select public.invite_staff('staff.uc@example.test', array['shop_reviewer']) $$, 'UC (unconfirmed) is invited');
reset role;
insert into invs select email, id from public.staff_invitations where email = 'staff.uc@example.test';
select ok((select expires_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' + interval '1 minute'
  from public.staff_invitations where email = 'staff.in@example.test'), 'expiry follows staff_invitation_ttl_days');

set local role service_role;
select is(public.staff_login_allowed('STAFF.IN@example.test '), true, 'send gate: open invitation');
select is(public.staff_login_allowed('staff.rv@example.test'), true, 'send gate: usable staff record');
select is(public.staff_login_allowed('staff.de@example.test'), false, 'send gate: deactivated member');
select is(public.staff_login_allowed('staff.pt@example.test'), false, 'send gate: not staff');
select is(public.staff_login_allowed('staff.mm@example.test'), false, 'send gate: mismatched current email');

select is(public.register_staff_session(null, null), 'stale', 'register: null arguments are stale');
select is(public.register_staff_session(pg_temp.uid('S2'), '92000000-0000-4000-8000-000000000001'), 'stale', 'register: another user''s session is stale');
select is(public.register_staff_session(pg_temp.uid('S1'), '93000000-0000-4000-8000-000000000001'), 'stale', 'register: a session older than 300 s is stale');
select is(public.register_staff_session(pg_temp.uid('IN'), '93000000-0000-4000-8000-000000000003'), 'stale', 'register: an OAuth session is stale');
select is(public.register_staff_session(pg_temp.uid('PT'), (select sid from u where name = 'PT')), 'not_staff', 'register: not staff, not invited');
select is(public.register_staff_session(pg_temp.uid('DE'), '92000000-0000-4000-8000-000000000008'), 'not_staff', 'register: a deactivated member');
select is(public.register_staff_session(pg_temp.uid('UC'), (select sid from u where name = 'UC')), 'not_staff', 'register: an unconfirmed email');
reset role;
select is((select count(*)::int from public.staff_sessions where user_id in (pg_temp.uid('PT'), pg_temp.uid('UC'))), 0, 'refused registrations write nothing');

set local role authenticated;
select pg_temp.as_user('IN');
select is(public.my_staff_state(), '{"state":"session_invalid"}'::jsonb, 'invited but unregistered: session_invalid');
select throws_ok($$ select public.accept_staff_invitation('Staff IN') $$, 'P0001', 'not_authorised', 'accept needs a registered staff session');
set local role service_role;
select is(public.register_staff_session(pg_temp.uid('IN'), (select sid from u where name = 'IN')), 'registered', 'register: an invitee');
select is(public.register_staff_session(pg_temp.uid('IN'), (select sid from u where name = 'IN')), 'registered', 'register: a repeat is idempotent');
set local role authenticated;
select pg_temp.as_user('IN');
select is(public.my_staff_state() ->> 'state', 'invited', 'registered invitee: invited');
select throws_ok($$ select public.accept_staff_invitation('X') $$, 'P0001', 'invalid_input', 'a one-letter display name is refused');
select is(public.accept_staff_invitation('Staff IN'), 'accepted', 'the invitee accepts');
select is(public.accept_staff_invitation('Staff IN'), 'already_staff', 'a second accept is idempotent');
select is(public.my_staff_state() ->> 'state', 'active', 'after acceptance: active');
select is(pg_temp.perms(), array['dashboard.view','partner.shop.read','partner.shop.decide','partner.clinic.read','partner.clinic.decide'], 'invitation roles were copied');
reset role;
select is((select count(*)::int from public.audit_log where action = 'staff.invitation_accepted' and actor_id = pg_temp.uid('IN')), 1, 'acceptance is audited once');
select is((select login_email from public.staff_members where user_id = pg_temp.uid('IN')), 'staff.in@example.test', 'login email is fixed at acceptance');

set local role service_role;
select is(public.register_staff_session(pg_temp.uid('IN'), '93000000-0000-4000-8000-000000000004', '92000000-0000-4000-8000-000000000002'), 'stale', 'reauth: a previous session of another user is stale');
select is(public.register_staff_session(pg_temp.uid('IN'), '93000000-0000-4000-8000-000000000004', (select sid from u where name = 'IN')), 'registered', 'reauth: registers the new session');
reset role;
select is((select revoked_at is not null from public.staff_sessions where session_id = (select sid from u where name = 'IN')), true, 'reauth revokes the previous staff session');
select is((select n.chain_started_at = o.chain_started_at from public.staff_sessions n, public.staff_sessions o
  where n.session_id = '93000000-0000-4000-8000-000000000004' and o.session_id = (select sid from u where name = 'IN')), true, 'reauth carries the chain start over');
select is((select count(*)::int from public.audit_log where action = 'staff.reauth' and actor_id = pg_temp.uid('IN')), 1, 'reauth is audited');
select is((select last_sign_in_at is not null from public.staff_members where user_id = pg_temp.uid('IN')), true, 'last_sign_in_at is set');

-- Expired and revoked invitations; an unconfirmed email cannot accept.
insert into public.staff_invitations (email, expires_at) values ('staff.pt@example.test', now() - interval '1 minute');
set local role service_role;
select is(public.staff_login_allowed('staff.pt@example.test'), false, 'send gate: an expired invitation');
reset role;
insert into public.staff_sessions (session_id, user_id, chain_started_at) values ((select sid from u where name = 'PT'), pg_temp.uid('PT'), now());
set local role authenticated;
select pg_temp.as_user('PT');
select is(public.accept_staff_invitation('Patient T'), 'no_invitation', 'an expired invitation cannot be accepted');
reset role;
insert into public.staff_sessions (session_id, user_id, chain_started_at) values ((select sid from u where name = 'UC'), pg_temp.uid('UC'), now());
set local role authenticated;
select pg_temp.as_user('UC');
select is(public.accept_staff_invitation('Unconfirmed'), 'no_invitation', 'an unconfirmed email cannot accept');
select pg_temp.as_user('S1');
select lives_ok(format('select public.revoke_staff_invitation(%L)', (select id from invs where email = 'staff.uc@example.test')), 'a Super Admin revokes an invitation');
select throws_ok(format('select public.revoke_staff_invitation(%L)', (select id from invs where email = 'staff.uc@example.test')), 'P0001', 'not_found', 'a revoked invitation cannot be revoked again');

-- ---------------------------------------------------------------------------------------------
-- Guard rails, P8 and permissions
-- ---------------------------------------------------------------------------------------------
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('S1'), 'ops_admin'), 'P0001', 'self_change_forbidden', 'no self grant');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('S1'), 'super_admin', 'a long enough reason'), 'P0001', 'self_change_forbidden', 'no self revoke');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('S1'), 'a long enough reason'), 'P0001', 'self_change_forbidden', 'no self deactivation');
select throws_ok(format('select public.reactivate_staff(%L, %L)', pg_temp.uid('S1'), 'a long enough reason'), 'P0001', 'self_change_forbidden', 'no self reactivation');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('RV'), 'shop_reviewer', 'too short'), 'P0001', 'reason_required', 'a 9-character reason is refused');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('RV'), repeat('x', 501)), 'P0001', 'reason_required', 'a reason over 500 characters is refused');
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('RV'), 'nope'), 'P0001', 'invalid_role', 'grant of an unknown role');
select throws_ok(format('select public.grant_staff_role(%L, %L)', gen_random_uuid(), 'ops_admin'), 'P0001', 'not_found', 'grant to a non-member');
select lives_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('RV'), 'doctor_reviewer'), 'a Super Admin grants a role');
select lives_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('RV'), 'doctor_reviewer'), 'granting an active role again is a no-op');
reset role;
select is((select count(*)::int from public.audit_log where action = 'staff.role_granted' and subject_id = pg_temp.uid('RV')), 1, 'the no-op grant writes no audit');
set local role authenticated;
select pg_temp.as_user('S1');
select lives_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('RV'), 'doctor_reviewer', 'Moved to the shop team only'), 'a Super Admin revokes a role with a reason');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('RV'), 'doctor_reviewer', 'Moved to the shop team only'), 'P0001', 'not_found', 'revoking an inactive role');
select lives_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('S2'), 'super_admin', 'Second admin no longer needed'), 'one of two Super Admins can be revoked');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('S2'), 'super_admin', 'Second admin no longer needed'), 'P0001', 'not_found', 'S2 no longer holds super_admin');
reset role;
insert into public.staff_role_assignments (user_id, role_key) values (pg_temp.uid('S2'), 'super_admin');

-- P8 with the test-only role that holds staff.manage but is not a Super Admin.
set local role authenticated;
select pg_temp.as_user('MG');
select throws_ok($$ select public.invite_staff('new2@example.test', array['super_admin']) $$, 'P0001', 'not_authorised', 'P8: only a Super Admin can invite a Super Admin');
select throws_ok($$ select public.invite_staff('new2@example.test', array['test_staff_manager']) $$, 'P0001', 'not_authorised', 'P8: a role with staff.manage is powerful too');
select lives_ok($$ select public.invite_staff('new2@example.test', array['shop_reviewer']) $$, 'a staff manager can invite a reviewer');
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('RV'), 'super_admin'), 'P0001', 'not_authorised', 'P8: only a Super Admin grants super_admin');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('S2'), 'a long enough reason'), 'P0001', 'not_authorised', 'P8: only a Super Admin deactivates a Super Admin');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('S2'), 'super_admin', 'a long enough reason'), 'P0001', 'not_authorised', 'P8: only a Super Admin revokes super_admin');
reset role;
insert into public.staff_invitations (email, expires_at) values ('new3@example.test', now() + interval '1 day');
insert into public.staff_invitation_roles select id, 'super_admin' from public.staff_invitations where email = 'new3@example.test';
insert into invs select email, id from public.staff_invitations where email = 'new3@example.test';
set local role authenticated;
select pg_temp.as_user('MG');
select throws_ok(format('select public.revoke_staff_invitation(%L)', (select id from invs where email = 'new3@example.test')), 'P0001', 'not_authorised', 'P8: only a Super Admin revokes a Super Admin invitation');
select pg_temp.as_user('RV');
select throws_ok($$ select public.invite_staff('new4@example.test', array['shop_reviewer']) $$, 'P0001', 'not_authorised', 'a reviewer cannot invite');
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('CR'), 'shop_reviewer'), 'P0001', 'not_authorised', 'a reviewer cannot grant');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('CR'), 'clinic_reviewer', 'a long enough reason'), 'P0001', 'not_authorised', 'a reviewer cannot revoke');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('CR'), 'a long enough reason'), 'P0001', 'not_authorised', 'a reviewer cannot deactivate');
select throws_ok(format('select public.reactivate_staff(%L, %L)', pg_temp.uid('DE'), 'a long enough reason'), 'P0001', 'not_authorised', 'a reviewer cannot reactivate');
select throws_ok(format('select public.revoke_staff_invitation(%L)', (select id from invs where email = 'new3@example.test')), 'P0001', 'not_authorised', 'a reviewer cannot revoke invitations');

-- Last Super Admin (defence in depth; not reachable through the seeded roles, spec §8.3).
reset role;
select is(public.staff_would_remove_last_super_admin(pg_temp.uid('S1')), false, 'with two Super Admins neither is the last');
update public.staff_members set status = 'deactivated' where user_id = pg_temp.uid('S2');
select is(public.staff_would_remove_last_super_admin(pg_temp.uid('S1')), true, 'the only active Super Admin is the last');
select is(public.staff_would_remove_last_super_admin(pg_temp.uid('RV')), false, 'a non-Super Admin is never the last');
update public.staff_members set status = 'active' where user_id = pg_temp.uid('S2');

-- Deactivate and reactivate.
set local role authenticated;
select pg_temp.as_user('S1');
select lives_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('CR'), 'Left the clinic review team'), 'a Super Admin deactivates a member');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('CR'), 'Left the clinic review team'), 'P0001', 'not_found', 'deactivating twice');
reset role;
select is((select count(*)::int from public.staff_sessions where user_id = pg_temp.uid('CR') and revoked_at is null), 0, 'deactivation revokes every staff session record');
select is((select count(*)::int from public.staff_role_assignments where user_id = pg_temp.uid('CR') and revoked_at is null), 1, 'deactivation keeps the role assignments (P4)');
set local role authenticated;
select pg_temp.as_user('S1');
select lives_ok(format('select public.reactivate_staff(%L, %L)', pg_temp.uid('CR'), 'Back on the clinic review team'), 'a Super Admin reactivates a member');
select throws_ok(format('select public.reactivate_staff(%L, %L)', pg_temp.uid('CR'), 'Back on the clinic review team'), 'P0001', 'not_found', 'reactivating an active member');
reset role;
select is(public.staff_record_usable(pg_temp.uid('CR')), true, 'reactivation restores the kept roles');

-- ---------------------------------------------------------------------------------------------
-- Recent sign-in (L3) and hourly caps (L2)
-- ---------------------------------------------------------------------------------------------
update public.staff_sessions set created_at = now() - interval '11 minutes' where session_id = (select sid from u where name = 'S1');
set local role authenticated;
select pg_temp.as_user('S1');
select throws_ok($$ select public.invite_staff('new5@example.test', array['shop_reviewer']) $$, 'P0001', 'reauth_required', 'an old staff session must re-verify to invite');
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('RV'), 'ops_admin'), 'P0001', 'reauth_required', 'an old staff session must re-verify to grant');
select throws_ok(format('select public.revoke_staff_role(%L, %L, %L)', pg_temp.uid('RV'), 'shop_reviewer', 'a long enough reason'), 'P0001', 'reauth_required', 'an old staff session must re-verify to revoke');
select throws_ok(format('select public.deactivate_staff(%L, %L)', pg_temp.uid('RV'), 'a long enough reason'), 'P0001', 'reauth_required', 'an old staff session must re-verify to deactivate');
select throws_ok(format('select public.reactivate_staff(%L, %L)', pg_temp.uid('DE'), 'a long enough reason'), 'P0001', 'reauth_required', 'an old staff session must re-verify to reactivate');
select throws_ok(format('select public.revoke_staff_invitation(%L)', (select id from invs where email = 'new3@example.test')), 'P0001', 'reauth_required', 'an old staff session must re-verify to revoke an invitation');
reset role;
select is((select created_at > now() - interval '1 minute' from auth.sessions where id = (select sid from u where name = 'S1')), true, 'the auth session itself is fresh: staff recency is separate');
update public.staff_sessions set created_at = now() where session_id = (select sid from u where name = 'S1');

insert into public.audit_log (actor_id, action, subject_type, subject_id)
select pg_temp.uid('S2'), 'staff.invited', 'staff_invitation', gen_random_uuid() from generate_series(1, 20);
insert into public.audit_log (actor_id, action, subject_type, subject_id)
select pg_temp.uid('S1'), 'staff.role_granted', 'staff_member', gen_random_uuid() from generate_series(1, 30);
set local role authenticated;
select pg_temp.as_user('S2');
select throws_ok($$ select public.invite_staff('new6@example.test', array['shop_reviewer']) $$, 'P0001', 'rate_limited', 'the invitation cap is enforced in the database');
select lives_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('MX'), 'doctor_reviewer'), 'another actor''s rows do not count');
select pg_temp.as_user('S1');
select throws_ok(format('select public.grant_staff_role(%L, %L)', pg_temp.uid('DR'), 'shop_reviewer'), 'P0001', 'rate_limited', 'the change cap is enforced in the database');
reset role;
-- (audit_log is append-only; the cap rows stay. No later step calls a capped function as S1 or S2.)

-- ---------------------------------------------------------------------------------------------
-- Catalog checks (concurrency is covered by design and review, spec §13.1)
-- ---------------------------------------------------------------------------------------------
select ok(pg_get_functiondef('public.staff_change_prelude(text, integer, text[])'::regprocedure)
  ~ 'has_permission\(''staff\.manage''\).*perform public\.staff_lock\(\);.*has_permission\(''staff\.manage''\)',
  'the prelude: permission pre-check, then the staff lock, then the binding permission check');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('invite_staff', 'revoke_staff_invitation', 'grant_staff_role', 'revoke_staff_role', 'deactivate_staff', 'reactivate_staff')
    and pg_get_functiondef(p.oid) not like '%public.staff_change_prelude(%'), null, 'every management function runs the prelude');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('accept_staff_invitation', 'register_staff_session')
    and pg_get_functiondef(p.oid) not like '%perform public.staff_lock();%'), null, 'accept and register take the staff lock');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('revoke_staff_role', 'deactivate_staff')
    and pg_get_functiondef(p.oid) not like '%public.staff_would_remove_last_super_admin(%'), null, 'revoke and deactivate check the last Super Admin');
select is((select array_agg(p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and pg_get_functiondef(p.oid) ~ 'has_role\(\s*''(admin|partner_reviewer)''(::public\.app_role)?\s*\)'), null,
  'no function references has_role(''admin'') or has_role(''partner_reviewer'') (TD7)');
select is((select array_agg(t::text) from unnest(enum_range(null::public.partner_type)) t
  where public.partner_permission_key(t, 'read') not in (select key from public.staff_permissions)
     or public.partner_permission_key(t, 'decide') not in (select key from public.staff_permissions)), null,
  'every partner_type maps to a seeded read and decide permission');
select is(public.partner_permission_key('independent_doctor', 'decide'), 'partner.doctor.decide', 'independent_doctor maps to partner.doctor.*');
select is(public.partner_permission_key('shop', 'delete'), null, 'an unknown action maps to null (deny)');

-- ---------------------------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok($$ select * from public.admin_staff_list() $$, 'P0001', 'not_authorised', 'staff list needs staff.read');
select throws_ok(format('select * from public.admin_staff_get(%L)', pg_temp.uid('S1')), 'P0001', 'not_authorised', 'staff detail needs staff.read');
select throws_ok($$ select * from public.admin_staff_invitations() $$, 'P0001', 'not_authorised', 'invitations need staff.read');
select throws_ok($$ select public.admin_role_catalog() $$, 'P0001', 'not_authorised', 'role catalog needs staff.read');
select throws_ok($$ select * from public.admin_audit_page() $$, 'P0001', 'not_authorised', 'audit page needs audit.read');
select pg_temp.as_user('PT');
select throws_ok($$ select * from public.admin_queue_counts() $$, 'P0001', 'not_authorised', 'queue counts need dashboard.view');
select pg_temp.as_user('DR');
select is((select array_agg(distinct partner_type::text) from public.admin_queue_counts()), array['independent_doctor'], 'a Doctor Admin sees doctor counts only');
select pg_temp.as_user('S1');
select is((select sum(count)::int from public.admin_queue_counts() where status = 'submitted'), 4, 'a Super Admin sees every type');
select is((select count(*)::int from public.admin_staff_list('STAFF.R')), 1, 'staff search is case-insensitive');
select is((select count(*)::int from public.admin_staff_list(null, 'deactivated')), 1, 'staff status filter');
select is((select is_self from public.admin_staff_get(pg_temp.uid('S1'))), true, 'staff detail flags yourself');
select is((select holds_powerful_role from public.admin_staff_get(pg_temp.uid('S2'))), true, 'staff detail flags a powerful role');
select throws_ok(format('select * from public.admin_staff_get(%L)', gen_random_uuid()), 'P0001', 'not_found', 'unknown staff id');
select is(jsonb_array_length(public.admin_role_catalog() -> 'permissions'), 14, 'catalog lists 14 permissions (P2, DP4, OF1)');
select is((public.admin_role_catalog() -> 'roles' -> 0 ->> 'key'), 'super_admin', 'catalog roles are in sort order');

reset role;
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata) values
  (pg_temp.uid('PT'), 'role.granted', 'user', pg_temp.uid('PT'), '{"role":"patient"}'),
  (pg_temp.uid('PT'), 'consent.recorded', 'consent', gen_random_uuid(), '{"type":"terms_privacy"}'),
  (pg_temp.uid('AP'), 'partner_document.deleted', 'partner_document', gen_random_uuid(), '{"doc_type":"id_proof","reason":"free text here"}');
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata)
select pg_temp.uid('S1'), 'staff.login', 'staff_member', pg_temp.uid('S1'), '{"via":"email"}' from generate_series(1, 60);
set local role authenticated;
select pg_temp.as_user('S1');
select is((select count(*)::int from public.admin_audit_page(p_limit => 100)
  where action not like 'staff.%' and action not like 'partner\_application.%' and action not like 'partner\_document.%'), 0,
  'the audit page never returns patient actions (role.granted patient, consent)');
select is((select metadata from public.admin_audit_page(p_action => 'partner_document.deleted') limit 1),
  '{"doc_type":"id_proof","reason":null}'::jsonb, 'non-allow-listed metadata values are masked');
select is((select count(*)::int from public.admin_audit_page(p_limit => 1000)), 100, 'the limit is clamped at 100');
select throws_ok($$ select * from public.admin_audit_page(p_before_at => now()) $$, 'P0001', 'invalid_input', 'one cursor argument alone is refused');
select throws_ok($$ select * from public.admin_audit_page(p_action => 'consent.recorded') $$, 'P0001', 'invalid_input', 'a patient action filter is refused');
create temporary table page1 on commit drop as select * from public.admin_audit_page(p_limit => 3);
select is((select count(*)::int from public.admin_audit_page(
  p_before_at => (select created_at from page1 order by created_at, id limit 1),
  p_before_id => (select id from page1 order by created_at, id limit 1), p_limit => 100) p2 where p2.id in (select id from page1)), 0,
  'keyset pages share no rows');

-- ---------------------------------------------------------------------------------------------
-- S6: a staff-only Super Admin reads zero rows from patient and partner tables
-- ---------------------------------------------------------------------------------------------
select is((select array_agg(t order by t) from unnest(array['profiles', 'consents', 'patient_profiles', 'profile_access',
  'patient_addresses', 'account_deletion_requests', 'rate_limits', 'partner_applications', 'partner_documents',
  'partner_decisions', 'partner_review_items', 'user_roles', 'audit_log']) t where pg_temp.visible_rows(t) > 0), null,
  'a staff Super Admin reads zero rows from patient and partner tables (S6)');

-- ---------------------------------------------------------------------------------------------
-- Per-type review (M5)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('DR');
select throws_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'AP_shop'), 'under_review'), 'P0001', 'not_reviewer', 'a Doctor Admin cannot decide a shop application');
select lives_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'AR_independent_doctor'), 'under_review'), 'a Doctor Admin decides a doctor application');
select pg_temp.as_user('RV');
select lives_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'AP_shop'), 'under_review'), 'a Medical Shop Admin decides a shop application');
select throws_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'RV_shop'), 'under_review'), 'P0001', 'own_application', 'nobody reviews their own application');
select throws_ok(format('select public.review_partner_application(%L, %L, null)', gen_random_uuid(), 'under_review'), 'P0001', 'not_reviewer', 'a missing id gives not_reviewer (no probing)');
select pg_temp.as_user('OA', 'aal1', '92000000-0000-4000-8000-000000000002');
select throws_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'AQ_clinic'), 'under_review'), 'P0001', 'not_reviewer', 'a reviewer on an unregistered session cannot review');
reset role;
insert into auth.sessions (id, user_id, created_at, updated_at) values ((select sid from u where name = 'OA'), pg_temp.uid('OA'), now(), now());
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format('select public.review_partner_application(%L, %L, null)', (select id from apps where name = 'AQ_clinic'), 'under_review'), 'an Admin (ops_admin) decides a clinic application at aal1 (P1)');
reset role;
insert into public.user_roles (user_id, role) values (pg_temp.uid('PT'), 'partner_reviewer'), (pg_temp.uid('PT'), 'admin');
set local role authenticated;
select pg_temp.as_user('PT', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from apps where name = 'RV_shop'), 'rejected', 'old role test'), 'P0001', 'not_reviewer', 'old user_roles partner_reviewer/admin rows no longer grant review');
select pg_temp.as_user('S1');
select lives_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from apps where name = 'RV_shop'), 'rejected', 'Licence scan unreadable'), 'a Super Admin decides any type');

-- ---------------------------------------------------------------------------------------------
-- Audit content: A1 rows carry only the §8.4 keys (never emails, names or reasons)
-- ---------------------------------------------------------------------------------------------
reset role;
select is((select count(*)::int from public.audit_log l, jsonb_object_keys(l.metadata) k
  where l.action like 'staff.%' and k not in ('roles', 'role', 'via', 'request_id')), 0, 'staff audit metadata uses only roles, role, via, request_id');
select is((select count(*)::int from public.audit_log l
  where l.action like 'staff.%' and (l.metadata::text ~* '@|reason|team|admin no longer|Staff ')), 0, 'staff audit metadata holds no email, name or reason');

select * from finish();
rollback;
