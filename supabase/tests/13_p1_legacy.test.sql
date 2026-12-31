-- P1 legacy behaviour (docs/specs/shop-partner-p1.md §16.2). Written and green BEFORE any P1 migration,
-- and must stay green, unchanged, after every P1 migration. It pins what an application decision writes
-- to the tables that existed before P1, for all three partner types, plus definition fingerprints of the
-- existing functions P1 must not change. Rows P1 adds (shop.* audit, shop records) are deliberately not
-- counted here; 14_partner_records covers them. Synthetic users only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(42);

-- ---------------------------------------------------------------------------------------------
-- Fixtures (as postgres): one Super Admin, one shop reviewer, five applicants.
-- ---------------------------------------------------------------------------------------------
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e1000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'legacy.s1@example.test'),
  ('RV', 'e1000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000002', 'legacy.rv@example.test'),
  ('OS', 'e1000000-0000-4000-8000-000000000011', 'e2000000-0000-4000-8000-000000000011', 'legacy.os@example.test'),
  ('OC', 'e1000000-0000-4000-8000-000000000012', 'e2000000-0000-4000-8000-000000000012', 'legacy.oc@example.test'),
  ('OD', 'e1000000-0000-4000-8000-000000000013', 'e2000000-0000-4000-8000-000000000013', 'legacy.od@example.test'),
  ('OR', 'e1000000-0000-4000-8000-000000000014', 'e2000000-0000-4000-8000-000000000014', 'legacy.or@example.test'),
  ('OX', 'e1000000-0000-4000-8000-000000000015', 'e2000000-0000-4000-8000-000000000015', 'legacy.ox@example.test'),
  ('OO', 'e1000000-0000-4000-8000-000000000016', 'e2000000-0000-4000-8000-000000000016', 'legacy.oo@example.test');
grant select on u to authenticated;

insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'Legacy ' || name, 'active' from u where name in ('S1', 'RV');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'shop_reviewer' end from u where name in ('S1', 'RV');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV');

create temporary table apps (name text primary key, id uuid, owner text) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('SHOP', 'f1000000-0000-4000-8000-000000000001', 'OS'),
  ('CLIN', 'f1000000-0000-4000-8000-000000000002', 'OC'),
  ('DOC',  'f1000000-0000-4000-8000-000000000003', 'OD'),
  ('REJ',  'f1000000-0000-4000-8000-000000000004', 'OR'),
  ('SUS',  'f1000000-0000-4000-8000-000000000005', 'OX'),
  ('OPEN', 'f1000000-0000-4000-8000-000000000006', 'OO');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round, business_name, city)
select a.id, u.id, t.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1, 'Legacy ' || a.name, 'Bhopal'
from apps a join u on u.name = a.owner
join (values ('SHOP', 'shop'), ('CLIN', 'clinic'), ('DOC', 'independent_doctor'), ('REJ', 'shop'), ('SUS', 'shop'), ('OPEN', 'shop')) t(name, ptype)
  on t.name = a.name;

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.owner(p_name text) returns uuid language sql as $$
  select u.id from apps a join u on u.name = a.owner where a.name = p_name $$;
-- Rows an application decision wrote to pre-P1 tables, as one comparable text value.
create function pg_temp.effects(p_name text) returns text language sql security definer as $$
  select concat_ws(' | ',
    'status=' || (select status::text from public.partner_applications where id = pg_temp.app(p_name)),
    'decisions=' || (select string_agg(from_status || '>' || to_status, ',' order by from_status || '>' || to_status)
                     from public.partner_decisions where application_id = pg_temp.app(p_name)),
    'audit=' || (select string_agg(action, ',' order by action) from public.audit_log
                 where (subject_id = pg_temp.app(p_name) or subject_id = pg_temp.owner(p_name))
                   and action not like 'shop%'),
    'role=' || (select count(*)::text from public.user_roles where user_id = pg_temp.owner(p_name) and role = 'partner'))
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Fingerprints of existing functions P1 must not change (§16.2). admin_audit_page is excluded because
-- D5 replaces it (M8); its behaviour is pinned below instead.
-- ---------------------------------------------------------------------------------------------
select is(md5((select prosrc from pg_proc where oid = 'public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text)'::regprocedure)),
  '8a35f1d65cc82d3d8dfd70052430b485', 'review_partner_application body unchanged');
select is(md5((select prosrc from pg_proc where oid = 'public.admin_queue_counts()'::regprocedure)),
  '8be1eeab52b90bd218b3ae6ffa36b1d2', 'admin_queue_counts body unchanged');
select is(md5((select prosrc from pg_proc where oid = 'public.my_partner_state()'::regprocedure)),
  '9b634f7540314f823390e4f14d311727', 'my_partner_state body unchanged');
-- C4 adds 'side' and C8a adds 'week_start', 'fee_bps' to the allow-list on purpose.
select is(md5((select prosrc from pg_proc where oid = 'public.audit_metadata_visible(jsonb)'::regprocedure)),
  '85a0e6dfda4dbdc89cacaec0483dca32', 'audit_metadata_visible body unchanged');
select is(md5((select prosrc from pg_proc where oid = 'public.partner_allowed_transitions(public.partner_application_status)'::regprocedure)),
  'dfdc3866c634873f5fa100b5a24845b5', 'partner_allowed_transitions body unchanged');
select is(md5((select prosrc from pg_proc where oid = 'public.write_audit(uuid, text, text, uuid, jsonb)'::regprocedure)),
  '73dc8120592e26549a4e809bb9c26e1d', 'write_audit body unchanged');
select is(pg_get_function_result('public.admin_queue_counts()'::regprocedure),
  'TABLE(partner_type partner_type, status partner_application_status, count bigint, oldest_submitted_at timestamp with time zone)',
  'admin_queue_counts output columns unchanged');
select is(pg_get_function_result('public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz)'::regprocedure),
  'TABLE(id uuid, created_at timestamp with time zone, actor_id uuid, action text, subject_type text, subject_id uuid, metadata jsonb)',
  'admin_audit_page output columns unchanged');
select is((select string_agg(distinct trigger_name, ',' order by trigger_name) from information_schema.triggers
  where event_object_schema = 'public' and event_object_table = 'partner_applications'
    and trigger_name not in ('partner_applications_create_shop', 'partner_applications_flag_suspended', 'clinic_offers_owner_reset')),  -- C7b-2 adds the suspension flag, OF1 the offer reset
  'partner_applications_section_audit,partner_applications_set_updated_at,partner_applications_validate',
  'the pre-P1 triggers on partner_applications are unchanged');
select ok(not exists (
  select 1 from information_schema.triggers
  where event_object_schema = 'public' and event_object_table = 'partner_applications'
    and trigger_name like '%create_shop%' and trigger_name <> 'partner_applications_create_shop'),
  'no other create-shop trigger exists on partner_applications');

-- ---------------------------------------------------------------------------------------------
-- Decisions for all three types (as the Super Admin)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('S1');

select lives_ok(format($$ select public.review_partner_application(%L, 'approved', null) $$, pg_temp.app('SHOP')), 'shop approval succeeds');
select is(pg_temp.effects('SHOP'), 'status=approved | decisions=submitted>approved | audit=partner_application.status_changed,role.granted | role=1',
  'shop approval writes exactly the pre-P1 rows');
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', null) $$, pg_temp.app('CLIN')), 'clinic approval succeeds');
select is(pg_temp.effects('CLIN'), 'status=approved | decisions=submitted>approved | audit=partner_application.status_changed,role.granted | role=1',
  'clinic approval writes exactly the pre-P1 rows');
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', null) $$, pg_temp.app('DOC')), 'doctor approval succeeds');
select is(pg_temp.effects('DOC'), 'status=approved | decisions=submitted>approved | audit=partner_application.status_changed,role.granted | role=1',
  'doctor approval writes exactly the pre-P1 rows');
select lives_ok(format($$ select public.review_partner_application(%L, 'rejected', 'Licence unreadable') $$, pg_temp.app('REJ')), 'rejection succeeds');
select is(pg_temp.effects('REJ'), 'status=rejected | decisions=submitted>rejected | audit=partner_application.status_changed | role=0',
  'rejection writes exactly the pre-P1 rows and grants no role');

-- Suspend and restore a shop.
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', null) $$, pg_temp.app('SUS')), 'second shop approved');
select lives_ok(format($$ select public.review_partner_application(%L, 'suspended', 'Complaint under review') $$, pg_temp.app('SUS')), 'suspension succeeds');
select is(pg_temp.effects('SUS'),
  'status=suspended | decisions=approved>suspended,submitted>approved | audit=partner_application.status_changed,partner_application.status_changed,role.granted,role.revoked | role=0',
  'suspension revokes the partner role');
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', 'Complaint closed') $$, pg_temp.app('SUS')), 'restore succeeds');
select is(pg_temp.effects('SUS'),
  'status=approved | decisions=approved>suspended,submitted>approved,suspended>approved | audit=partner_application.status_changed,partner_application.status_changed,partner_application.status_changed,role.granted,role.granted,role.revoked | role=1',
  'restore grants the role again');
select throws_ok(format($$ select public.review_partner_application(%L, 'approved', 'again') $$, pg_temp.app('SUS')),
  'P0001', 'invalid_transition', 'approving an approved application is refused');
select throws_ok(format($$ select public.review_partner_application(%L, 'suspended', null) $$, pg_temp.app('SHOP')),
  'P0001', 'reason_required', 'suspension needs a reason');

-- A shop reviewer cannot decide clinic or doctor applications, and cannot probe them.
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.review_partner_application(%L, 'suspended', 'x') $$, pg_temp.app('CLIN')),
  'P0001', 'not_reviewer', 'a shop reviewer cannot decide a clinic');
select throws_ok($$ select public.review_partner_application('f1000000-0000-4000-8000-0000000000ff', 'approved', null) $$,
  'P0001', 'not_reviewer', 'a missing id looks the same');

-- The applicant's view of an approved application is unchanged.
select pg_temp.as_user('OS');
select is((public.my_partner_state() -> 'application' ->> 'status'), 'approved', 'my_partner_state shows the approved application');
select is((public.my_partner_state() -> 'application' ->> 'id')::uuid, pg_temp.app('SHOP'), 'my_partner_state keeps the application id');
select ok(public.has_role('partner'), 'the approved shop applicant holds the partner role');
select pg_temp.as_user('OX');
select is((public.my_partner_state() -> 'application' ->> 'status'), 'approved', 'a restored applicant sees approved again');

-- ---------------------------------------------------------------------------------------------
-- Queue counts and the audit viewer (as the Super Admin)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select is((select count from public.admin_queue_counts() where partner_type = 'shop' and status = 'submitted'),
  1::bigint, 'admin_queue_counts counts submitted shops (the one open fixture; the seed has no applications)');
select ok(not exists (select 1 from public.admin_queue_counts() where status not in ('submitted', 'under_review', 'needs_changes')),
  'admin_queue_counts counts open statuses only');
select pg_temp.as_user('RV');
select ok(not exists (select 1 from public.admin_queue_counts() where partner_type <> 'shop'),
  'admin_queue_counts shows a shop reviewer shop rows only');

reset role;
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata) values
  (null, 'staff.legacy_probe', 'user', 'e1000000-0000-4000-8000-000000000001', '{"role":"x","secret":"y"}'),
  (null, 'partner_document.legacy_probe', 'partner_document', 'e1000000-0000-4000-8000-000000000001', '{}'),
  (null, 'patient.legacy_probe', 'user', 'e1000000-0000-4000-8000-000000000001', '{}');
set local role authenticated;
select pg_temp.as_user('S1');
select ok(exists (select 1 from public.admin_audit_page(null, null, 100) where action = 'staff.legacy_probe'), 'audit viewer shows staff.* rows');
select ok(exists (select 1 from public.admin_audit_page(null, null, 100) where action = 'partner_document.legacy_probe'), 'audit viewer shows partner_document.* rows');
select ok(exists (select 1 from public.admin_audit_page(null, null, 100) where action = 'partner_application.status_changed'), 'audit viewer shows partner_application.* rows');
select ok(not exists (select 1 from public.admin_audit_page(null, null, 100) where action = 'patient.legacy_probe'), 'audit viewer never shows patient rows');
select is((select metadata from public.admin_audit_page(null, null, 100, 'staff.legacy_probe')), '{"role": "x", "secret": null}'::jsonb,
  'audit viewer blanks metadata values outside the allow-list');
select throws_ok($$ select * from public.admin_audit_page(null, null, 10, 'patient.legacy_probe') $$, 'P0001', 'invalid_input',
  'filtering on a patient action is refused');
select is((select count(*)::int from public.admin_audit_page(null, null, 2)), 2, 'the page limit applies');
select pg_temp.as_user('RV');
select throws_ok($$ select * from public.admin_audit_page() $$, 'P0001', 'not_authorised', 'a shop reviewer cannot read the audit log');

select * from finish();
rollback;
