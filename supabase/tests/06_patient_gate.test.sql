-- T1 patient gate tests (docs/specs/partner-t1-patient-gate.md §10.1).
-- Synthetic users only (example.test emails). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(48);

-- ---------------------------------------------------------------------------------------------
-- Fixtures (as postgres)
--   P  patient (finishes sign-up normally)
--   F  partner-first: profile + current Terms, no role, no marketing row
--   F2 partner-first, used for p_marketing = false
--   S  current Terms but no profiles row
--   K  partner-first with Terms at an old version (J6)
--   W  brand-new user (full path, J4)
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
  ('61111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'gate.p@example.test', now(), '{}', now(), now()),
  ('62222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'gate.f@example.test', now(), '{}', now(), now()),
  ('63333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'gate.f2@example.test', now(), '{}', now(), now()),
  ('64444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'gate.s@example.test', now(), '{}', now(), now()),
  ('65555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'gate.k@example.test', now(), '{}', now(), now()),
  ('66666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated', 'gate.w@example.test', now(), '{}', now(), now());

insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now()
from auth.users where email like 'gate.%@example.test';

insert into public.profiles (id, full_name, email) values
  ('62222222-2222-4222-8222-222222222222', 'Stored Partner Name', 'gate.f@example.test'),
  ('63333333-3333-4333-8333-333333333333', 'Stored Partner Two', 'gate.f2@example.test'),
  ('65555555-5555-4555-8555-555555555555', 'Stored Partner Name', 'gate.k@example.test');

insert into public.consents (user_id, consent_type, document_version, granted, source) values
  ('62222222-2222-4222-8222-222222222222', 'terms_privacy', (select version from public.legal_versions where consent_type = 'terms_privacy'), true, 'email'),
  ('63333333-3333-4333-8333-333333333333', 'terms_privacy', (select version from public.legal_versions where consent_type = 'terms_privacy'), true, 'email'),
  ('64444444-4444-4444-8444-444444444444', 'terms_privacy', (select version from public.legal_versions where consent_type = 'terms_privacy'), true, 'email'),
  ('65555555-5555-4555-8555-555555555555', 'terms_privacy', 'draft-old', true, 'email');

create temporary table counts (name text primary key, n int) on commit drop;
grant all on counts to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1. J1: a normal patient
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"61111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Gate Patient', false, 'email') $$, 'P finishes sign-up');
select is(
  (select array_agg(k order by k) from json_object_keys(public.my_auth_state()) k),
  array['full_name','has_current_terms','has_patient_role','has_profile','last_seen_at','needs_step_up'],
  'my_auth_state has exactly the documented keys'
);
select is((public.my_auth_state() ->> 'has_profile')::boolean, true, 'J1 has_profile true');
select is((public.my_auth_state() ->> 'has_patient_role')::boolean, true, 'J1 has_patient_role true');
select is((public.my_auth_state() ->> 'has_current_terms')::boolean, true, 'J1 has_current_terms true');
select is(public.my_auth_state() ->> 'full_name', 'Gate Patient', 'J1 full_name');

-- ---------------------------------------------------------------------------------------------
-- 2. J2 gate: partner-first account
-- ---------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"62222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}', true);
select is((public.my_auth_state() ->> 'has_profile')::boolean, false, 'J2 partner-first has_profile false');
select is((public.my_auth_state() ->> 'has_patient_role')::boolean, false, 'J2 has_patient_role false');
select is((public.my_auth_state() ->> 'has_current_terms')::boolean, true, 'J2 has_current_terms true');

-- 11 (T1-10): the marketing toggle is refused before finishing sign-up.
select throws_ok($$ select public.record_consent(true) $$, '42501', 'finish sign-up first', 'record_consent refused for a partner-first account');
reset role;

-- 9 (T1-2): ensure_self_profile creates nothing without the role.
select public.ensure_self_profile('62222222-2222-4222-8222-222222222222');
select is((select count(*)::int from public.profile_access where account_id = '62222222-2222-4222-8222-222222222222'), 0, 'ensure_self_profile creates nothing without the patient role');

insert into counts values
  ('terms', (select count(*) from public.consents where user_id = '62222222-2222-4222-8222-222222222222' and consent_type = 'terms_privacy'));

-- ---------------------------------------------------------------------------------------------
-- 3. J2 finish (early path)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"62222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Typed Other Name', true, 'email') $$, 'F finishes sign-up on the early path');
select is((public.my_auth_state() ->> 'has_profile')::boolean, true, 'F has_profile true afterwards');
reset role;

select is((select count(*)::int from public.user_roles where user_id = '62222222-2222-4222-8222-222222222222' and role = 'patient'), 1, 'early path grants patient once');
select is((select count(*)::int from public.profile_access where account_id = '62222222-2222-4222-8222-222222222222' and relationship = 'self'), 1, 'early path creates the self grant');
select is(
  (select pp.full_name from public.patient_profiles pp join public.profile_access pa on pa.patient_profile_id = pp.id
   where pa.account_id = '62222222-2222-4222-8222-222222222222'),
  'Stored Partner Name', 'the self profile copies the stored name');
select is((select full_name from public.profiles where id = '62222222-2222-4222-8222-222222222222'), 'Stored Partner Name', 'T1-5 stored name kept on the early path');
select is(
  (select count(*)::int from public.consents where user_id = '62222222-2222-4222-8222-222222222222' and consent_type = 'marketing'
     and granted and document_version = (select version from public.legal_versions where consent_type = 'marketing')),
  1, 'early path records marketing once at the current version');
select is(
  (select count(*)::int from public.consents where user_id = '62222222-2222-4222-8222-222222222222' and consent_type = 'terms_privacy'),
  (select n from counts where name = 'terms'), 'early path adds no Terms row');
select is(
  (select metadata from public.audit_log where actor_id = '62222222-2222-4222-8222-222222222222' and action = 'role.granted'),
  '{"role":"patient","path":"early"}'::jsonb, 'role.granted payload is exactly role + path');
select is(
  (select metadata from public.audit_log where actor_id = '62222222-2222-4222-8222-222222222222' and action = 'consent.recorded'),
  '{"type":"marketing","path":"early"}'::jsonb, 'consent.recorded payload is exactly type + path');
select is((select count(*)::int from public.audit_log where actor_id = '62222222-2222-4222-8222-222222222222' and action = 'patient_profile.created'), 1, 'patient_profile.created once');

-- ---------------------------------------------------------------------------------------------
-- 4. J3: repeat call adds nothing
-- ---------------------------------------------------------------------------------------------
insert into counts values
  ('roles', (select count(*) from public.user_roles where user_id = '62222222-2222-4222-8222-222222222222')),
  ('access', (select count(*) from public.profile_access where account_id = '62222222-2222-4222-8222-222222222222')),
  ('pprofiles', (select count(*) from public.patient_profiles where created_by = '62222222-2222-4222-8222-222222222222')),
  ('consents', (select count(*) from public.consents where user_id = '62222222-2222-4222-8222-222222222222')),
  ('audit', (select count(*) from public.audit_log where actor_id = '62222222-2222-4222-8222-222222222222'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"62222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Typed Other Name', false, 'email') $$, 'F repeats finish sign-up');
reset role;
select is((select count(*)::int from public.user_roles where user_id = '62222222-2222-4222-8222-222222222222'), (select n from counts where name = 'roles'), 'repeat adds no role');
select is((select count(*)::int from public.profile_access where account_id = '62222222-2222-4222-8222-222222222222'), (select n from counts where name = 'access'), 'repeat adds no grant');
select is((select count(*)::int from public.patient_profiles where created_by = '62222222-2222-4222-8222-222222222222'), (select n from counts where name = 'pprofiles'), 'repeat adds no patient profile');
select is((select count(*)::int from public.consents where user_id = '62222222-2222-4222-8222-222222222222'), (select n from counts where name = 'consents'), 'repeat adds no consent');
select is((select count(*)::int from public.audit_log where actor_id = '62222222-2222-4222-8222-222222222222'), (select n from counts where name = 'audit'), 'repeat adds no audit row');

-- ---------------------------------------------------------------------------------------------
-- 5. p_marketing = false on the early path
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"63333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Typed', false, 'email') $$, 'F2 finishes with marketing off');
reset role;
select is((select count(*)::int from public.consents where user_id = '63333333-3333-4333-8333-333333333333' and consent_type = 'marketing' and not granted), 1, 'marketing stored as granted = false');

-- ---------------------------------------------------------------------------------------------
-- 6. An existing marketing row is not changed by the early path
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"61111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Gate Patient', true, 'email') $$, 'P repeats with marketing on');
reset role;
select is((select count(*)::int from public.consents where user_id = '61111111-1111-4111-8111-111111111111' and consent_type = 'marketing'), 1, 'no second marketing row for P');
select is((select granted from public.consents where user_id = '61111111-1111-4111-8111-111111111111' and consent_type = 'marketing'), false, 'P marketing choice unchanged');

-- ---------------------------------------------------------------------------------------------
-- 7. T1-7: current Terms without a profiles row take the full path
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"64444444-4444-4444-8444-444444444444","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Gate Terms Only', true, 'email') $$, 'S finishes sign-up');
select is((public.my_auth_state() ->> 'has_profile')::boolean, true, 'S has_profile true afterwards');
reset role;
select is((select count(*)::int from public.profile_access where account_id = '64444444-4444-4444-8444-444444444444' and relationship = 'self'), 1, 'S gets a self profile');

-- ---------------------------------------------------------------------------------------------
-- 8. J6: partner-first account with stale Terms keeps its stored name on the full path
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"65555555-5555-4555-8555-555555555555","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Typed Other Name', true, 'email') $$, 'K finishes sign-up on the full path');
reset role;
select is((select full_name from public.profiles where id = '65555555-5555-4555-8555-555555555555'), 'Stored Partner Name', 'J6 stored name kept');
select is((select count(*)::int from public.user_roles where user_id = '65555555-5555-4555-8555-555555555555' and role = 'patient'), 1, 'K gets patient');

-- ---------------------------------------------------------------------------------------------
-- 10. J4: brand-new user on the full path
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_signup('Gate New', false, 'email') $$, 'W finishes sign-up');
reset role;
select is((select count(*)::int from public.user_roles where user_id = '66666666-6666-4666-8666-666666666666' and role = 'patient'), 1, 'W has exactly one patient role');
select is((select count(*)::int from public.profile_access where account_id = '66666666-6666-4666-8666-666666666666' and relationship = 'self'), 1, 'W has exactly one self grant');

-- ---------------------------------------------------------------------------------------------
-- 9. INV-1 over everything above
-- ---------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.profile_access pa where pa.revoked_at is null
     and not exists (select 1 from public.user_roles r where r.user_id = pa.account_id and r.role = 'patient')),
  0, 'INV-1: every active grant belongs to a patient');

-- ---------------------------------------------------------------------------------------------
-- 12. Catalog
-- ---------------------------------------------------------------------------------------------
select ok(
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""'])
   from pg_proc p where p.oid in (
     'public.my_auth_state()'::regprocedure, 'public.ensure_self_profile(uuid)'::regprocedure,
     'public.record_consent(boolean)'::regprocedure, 'public.finish_signup(text, boolean, public.consent_source)'::regprocedure)),
  'all four functions are security definer with an empty search_path');
select is((select provolatile::text from pg_proc where oid = 'public.my_auth_state()'::regprocedure), 's', 'my_auth_state stays stable');
select ok(
  has_function_privilege('authenticated', 'public.my_auth_state()', 'execute')
  and has_function_privilege('authenticated', 'public.finish_signup(text, boolean, public.consent_source)', 'execute')
  and has_function_privilege('authenticated', 'public.record_consent(boolean)', 'execute'),
  'authenticated can execute the three public functions');
select ok(
  not has_function_privilege('anon', 'public.ensure_self_profile(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.ensure_self_profile(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.ensure_self_profile(uuid)', 'execute'),
  'no API role can execute ensure_self_profile');
select ok(
  not has_function_privilege('anon', 'public.my_auth_state()', 'execute')
  and not has_function_privilege('anon', 'public.finish_signup(text, boolean, public.consent_source)', 'execute')
  and not has_function_privilege('anon', 'public.record_consent(boolean)', 'execute'),
  'anon can execute none of them');

select * from finish();
rollback;
