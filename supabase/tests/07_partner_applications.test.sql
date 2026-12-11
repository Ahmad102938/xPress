-- T3 partner application tests (docs/specs/partner-t3-applications.md §10.1).
-- Synthetic users only (example.test emails, fake numbers, made-up PANs). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(138);
-- L2 (docs/specs/listing-l2-partner-pins.md): the map pin requirement is covered by 21_partner_pins; off here.
update public.app_settings set int_value = 0 where key = 'partner_pin_required';

-- ---------------------------------------------------------------------------------------------
-- Fixtures (as postgres)
--   A partner-first applicant   B second applicant   P patient who also applies
--   R staff reviewer (ops_admin, owns an application)   M Super Admin   N confirmed, no role
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
  ('71111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'partner.a@example.test', now(), '{}', now(), now()),
  ('72222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'partner.b@example.test', now(), '{}', now(), now()),
  ('73333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'partner.p@example.test', now(), '{}', now(), now()),
  ('74444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'partner.r@example.test', now(), '{}', now(), now()),
  ('75555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'partner.m@example.test', now(), '{}', now(), now()),
  ('76666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated', 'partner.n@example.test', now(), '{}', now(), now());
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now()
from auth.users where email like 'partner.%@example.test';

-- Sessions: one recent per user, plus an old one for A (2 hours, older than recent_auth_minutes).
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('7a111111-1111-4111-8111-111111111111', '71111111-1111-4111-8111-111111111111', now(), now()),
  ('7a222222-2222-4222-8222-222222222222', '71111111-1111-4111-8111-111111111111', now() - interval '2 hours', now()),
  ('7b111111-1111-4111-8111-111111111111', '72222222-2222-4222-8222-222222222222', now(), now()),
  ('7c111111-1111-4111-8111-111111111111', '73333333-3333-4333-8333-333333333333', now(), now()),
  ('7d111111-1111-4111-8111-111111111111', '74444444-4444-4444-8444-444444444444', now(), now()),
  ('7e111111-1111-4111-8111-111111111111', '75555555-5555-4555-8555-555555555555', now(), now()),
  ('7f111111-1111-4111-8111-111111111111', '76666666-6666-4666-8666-666666666666', now(), now());

insert into public.user_roles (user_id, role) values
  ('74444444-4444-4444-8444-444444444444', 'partner_reviewer'),
  ('75555555-5555-4555-8555-555555555555', 'admin');

-- Staff access (docs/specs/admin-foundation.md §13.1 fixture recipe): R is an Admin (ops_admin,
-- decides every partner type), M a Super Admin, each with a registered staff session. The old
-- user_roles rows above stay to show they no longer grant review on their own.
insert into public.staff_members (user_id, login_email, display_name) values
  ('74444444-4444-4444-8444-444444444444', 'partner.r@example.test', 'Reviewer R'),
  ('75555555-5555-4555-8555-555555555555', 'partner.m@example.test', 'Admin M');
insert into public.staff_role_assignments (user_id, role_key) values
  ('74444444-4444-4444-8444-444444444444', 'ops_admin'),
  ('75555555-5555-4555-8555-555555555555', 'super_admin');
insert into public.staff_sessions (session_id, user_id, chain_started_at) values
  ('7d111111-1111-4111-8111-111111111111', '74444444-4444-4444-8444-444444444444', now()),
  ('7e111111-1111-4111-8111-111111111111', '75555555-5555-4555-8555-555555555555', now());

-- The seed adds the local Vault secrets; make sure they exist inside this transaction too.
select vault.create_secret('yes', 'partner_onboarding_env_enabled')
where not exists (select 1 from vault.secrets where name = 'partner_onboarding_env_enabled');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

-- Claims helpers (sub + session + aal).
create function pg_temp.as_user(p_sub text, p_session text, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated', 'aal', p_aal, 'session_id', p_session)::text, true);
$$;

-- ---------------------------------------------------------------------------------------------
-- Sign-up
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.finish_partner_signup('Asha Test', 'email') $$, 'A finishes partner sign-up');
select lives_ok($$ select public.finish_partner_signup('Asha Other', 'email') $$, 'a repeat is accepted');
select throws_ok($$ select public.finish_partner_signup('Asha Test', 'profile') $$, 'P0001', 'invalid_input', 'profile source rejected');
select throws_ok($$ select public.finish_partner_signup('Asha Test', 'partner_onboarding') $$, 'P0001', 'invalid_input', 'partner_onboarding source rejected');
select is((public.my_partner_state() ->> 'has_account_profile')::boolean, true, 'A has an account profile');
select is((public.my_partner_state() ->> 'has_partner_role')::boolean, false, 'A holds no partner role yet');
select is(json_typeof(public.my_partner_state() -> 'application'), 'null', 'A has no application yet');
reset role;
select is((select full_name from public.profiles where id = '71111111-1111-4111-8111-111111111111'), 'Asha Test', 'repeat never renames');
select is((select count(*)::int from public.user_roles where user_id = '71111111-1111-4111-8111-111111111111'), 0, 'partner sign-up grants no role');
select is((select count(*)::int from public.profile_access where account_id = '71111111-1111-4111-8111-111111111111'), 0, 'partner sign-up creates no patient profile');
select is((select count(*)::int from public.consents where user_id = '71111111-1111-4111-8111-111111111111' and consent_type = 'terms_privacy'), 1, 'Terms recorded once');

-- P: a patient first, then partner sign-up changes nothing.
set local role authenticated;
select pg_temp.as_user('73333333-3333-4333-8333-333333333333', '7c111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.finish_signup('Pat Test', false, 'email') $$, 'P is a patient');
select lives_ok($$ select public.finish_partner_signup('Different Name', 'email') $$, 'P runs partner sign-up');
reset role;
select is((select full_name from public.profiles where id = '73333333-3333-4333-8333-333333333333'), 'Pat Test', 'P name unchanged');
select is((select count(*)::int from public.consents where user_id = '73333333-3333-4333-8333-333333333333' and consent_type = 'terms_privacy'), 1, 'P gets no second Terms row');

set local role authenticated;
select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.finish_partner_signup('Bina Test', 'email') $$, 'B finishes partner sign-up');
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.finish_partner_signup('Rev Test', 'email') $$, 'R finishes partner sign-up');
select pg_temp.as_user('76666666-6666-4666-8666-666666666666', '7f111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.create_partner_application('shop') $$, 'P0001', 'signup_incomplete', 'create needs sign-up first');
reset role;

-- Kill switch: setting 0 closes everything.
update public.app_settings set int_value = 0 where key = 'partner_onboarding_enabled';
set local role authenticated;
select pg_temp.as_user('76666666-6666-4666-8666-666666666666', '7f111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.finish_partner_signup('Nina Test', 'email') $$, 'P0001', 'onboarding_closed', 'sign-up closed by the setting');
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.create_partner_application('shop') $$, 'P0001', 'onboarding_closed', 'create closed by the setting');
reset role;
update public.app_settings set int_value = 1 where key = 'partner_onboarding_enabled';
-- A Vault secret other than 'yes' closes it too.
select vault.update_secret((select id from vault.secrets where name = 'partner_onboarding_env_enabled'), 'no');
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.create_partner_application('shop') $$, 'P0001', 'onboarding_closed', 'create closed when the Vault secret is not yes');
select is((public.my_partner_state() ->> 'onboarding_open')::boolean, false, 'state shows onboarding closed');
reset role;
select vault.update_secret((select id from vault.secrets where name = 'partner_onboarding_env_enabled'), 'yes');

-- ---------------------------------------------------------------------------------------------
-- Create
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
insert into ids select 'a_app', public.create_partner_application('shop');
select ok((select id from ids where name = 'a_app') is not null, 'A creates a shop draft');
select throws_ok($$ select public.create_partner_application('clinic') $$, 'P0001', 'already_active', 'a second active application is refused');
select is(public.my_partner_state() -> 'application' ->> 'status', 'draft', 'state shows the draft');
select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
insert into ids select 'b_app', public.create_partner_application('clinic');
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111');
insert into ids select 'r_app', public.create_partner_application('independent_doctor');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Isolation and column grants
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
select is((select count(*)::int from public.partner_applications where id = (select id from ids where name = 'a_app')), 0, 'B cannot see A''s application');
select is((select count(*)::int from public.partner_decisions where application_id = (select id from ids where name = 'a_app')), 0, 'B cannot see A''s decisions');
with x as (update public.partner_applications set business_name = 'Hijack' where id = (select id from ids where name = 'a_app') returning id) select is((select count(*)::int from x), 0, 'B cannot update A''s application');
select throws_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'P0001', 'not_found', 'B submitting A''s id gets not_found');
select throws_ok(format('select public.withdraw_partner_application(%L)', (select id from ids where name = 'a_app')), 'P0001', 'not_found', 'B withdrawing A''s id gets not_found');

select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok($$ update public.partner_applications set status = 'approved' $$, '42501', null, 'A cannot write status');
select throws_ok($$ update public.partner_applications set decision_reason = 'x' $$, '42501', null, 'A cannot write decision_reason');
select throws_ok($$ update public.partner_applications set review_round = 9 $$, '42501', null, 'A cannot write review_round');
select throws_ok($$ update public.partner_applications set partner_type = 'clinic' $$, '42501', null, 'A cannot change partner_type');
select throws_ok($$ update public.partner_applications set owner_user_id = '72222222-2222-4222-8222-222222222222' $$, '42501', null, 'A cannot change owner');
select throws_ok($$ select pan from public.partner_applications $$, '42501', null, 'A cannot select pan');
select throws_ok($$ select gstin from public.partner_applications $$, '42501', null, 'A cannot select gstin');
select throws_ok($$ select * from public.partner_applications $$, '42501', null, 'select * fails (sensitive columns)');
select lives_ok($$ select id, owner_user_id, partner_type, status, review_round, business_name, description, website,
  contact_name, contact_designation, business_mobile, business_email, pan_last4, gstin_last4,
  address_line1, address_line2, landmark, city, state_code, pincode, requested_capabilities,
  type_details, submitted_at, reviewed_at, decision_reason, created_at, updated_at from public.partner_applications $$,
  'the explicit column list works');
reset role;
set local role service_role;
select throws_ok($$ select pan from public.partner_applications $$, '42501', null, 'service_role cannot select pan');
reset role;
select is(
  (select array_agg(column_name::text collate "C" order by column_name::text collate "C")
   from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'partner_applications' and grantee = 'authenticated' and privilege_type = 'SELECT'),
  array['address_line1', 'address_line2', 'business_email', 'business_mobile', 'business_name', 'city', 'contact_designation', 'contact_name', 'created_at', 'decision_reason', 'description', 'gstin_last4', 'id', 'landmark', 'location_confirmed_at', 'location_lat', 'location_lng', 'owner_user_id', 'pan_last4', 'partner_type', 'pincode', 'requested_capabilities', 'review_round', 'reviewed_at', 'state_code', 'status', 'submitted_at', 'type_details', 'updated_at', 'website']::text[],
  'PARTNER_APPLICATION_COLUMNS equals the granted select columns');

-- ---------------------------------------------------------------------------------------------
-- Trigger validation (never echoes values)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok($$ update public.partner_applications set pan = 'ABCD1234X' $$, '22023', 'invalid_field:pan', 'bad PAN rejected by field name');
select throws_ok($$ update public.partner_applications set gstin = '23ABCDE1234F1Z9' $$, '22023', 'invalid_field:gstin', 'GSTIN with a wrong check character rejected');
select throws_ok($$ update public.partner_applications set business_mobile = '+919' $$, '22023', 'invalid_field:business_mobile', 'bad mobile rejected');
select throws_ok($$ update public.partner_applications set pincode = '012345' $$, '22023', 'invalid_field:pincode', 'bad pincode rejected');
select throws_ok($$ update public.partner_applications set state_code = 'ZZ' $$, '22023', 'invalid_field:state_code', 'unknown state code rejected');
select throws_ok($$ update public.partner_applications set description = repeat('x', 501) $$, '22023', 'invalid_field:description', 'description over 500 rejected');
select throws_ok($$ update public.partner_applications set business_email = 'not an email' $$, '22023', 'invalid_field:business_email', 'bad email rejected');
select throws_ok($$ update public.partner_applications set type_details = '{"unknown":"x"}' $$, '22023', 'invalid_field:type_details', 'unknown type_details key rejected');
select throws_ok($$ update public.partner_applications set type_details = '{"clinic_registration_number":"CL-1"}' $$, '22023', 'invalid_field:type_details', 'another type''s key rejected');
select throws_ok($$ update public.partner_applications set type_details = '{"shop_kind":"warehouse"}' $$, '22023', 'invalid_field:type_details', 'bad enum value rejected');
select throws_ok($$ update public.partner_applications set type_details = '{"drug_licence_expiry":"2026-02-30"}' $$, '22023', 'invalid_field:type_details', 'impossible date rejected');
select throws_ok($$ update public.partner_applications set type_details = jsonb_build_object('owner_name', repeat('y', 5000)) $$, '22023', 'invalid_field:type_details', 'oversized type_details rejected');
select throws_ok($$ update public.partner_applications set requested_capabilities = array['admin'] $$, '22023', 'invalid_field:requested_capabilities', 'unknown capability rejected');

-- The error never contains the input value.
create function pg_temp.err_of(p_sql text) returns text language plpgsql as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return coalesce(sqlerrm, '') || '|' || coalesce(v_detail, '');
end;
$$;
select is(strpos(pg_temp.err_of($$ update public.partner_applications set pan = 'QWERT9876' $$), 'QWERT'), 0, 'PAN error message holds no part of the value');
select is(strpos(pg_temp.err_of($$ update public.partner_applications set gstin = '23QWERT9876Y1Z5' $$), 'QWERT'), 0, 'GSTIN error message holds no part of the value');

-- Valid writes, including the GSTIN vectors and the PAN match rule.
select lives_ok($$ update public.partner_applications set
    business_name = 'Test Medical Store', description = 'A neighbourhood medical store for testing only.',
    contact_name = 'Asha Test', contact_designation = 'Owner', business_mobile = '+919000000101',
    business_email = 'store.a@example.test', pan = 'ABCDE1234F', address_line1 = '1 Test Street',
    city = 'Bhopal', state_code = 'MP', pincode = '462001',
    type_details = '{"shop_kind":"both","owner_name":"Asha Test","drug_licence_number":"DL-TEST-1",
      "drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"2099-12-31",
      "pharmacist_name":"Phil Test","pharmacist_registration_number":"PH-TEST-1"}'
  $$, 'A fills the shop draft');
select throws_ok($$ update public.partner_applications set gstin = '07AAACZ9999Q1ZW' $$, '22023', 'invalid_field:gstin', 'GSTIN whose PAN part differs from pan is rejected');
select lives_ok($$ update public.partner_applications set gstin = '23ABCDE1234F1Z8' $$, 'a valid GSTIN matching the PAN is accepted');
select is((select pan_last4 || '/' || gstin_last4 from public.partner_applications), '234F/F1Z8', 'masked last 4 characters are readable');
select is((select requested_capabilities from public.partner_applications), array['pharmacy_dispensing'], 'shop_kind both requests dispensing automatically');
select lives_ok($$ update public.partner_applications set requested_capabilities = array['online_medicine_orders'] $$, 'online orders can be requested');
select is((select requested_capabilities from public.partner_applications), array['online_medicine_orders', 'pharmacy_dispensing'], 'dispensing request kept alongside');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Section audit throttle
-- ---------------------------------------------------------------------------------------------
select is((select count(*)::int from public.audit_log where action = 'partner_application.section_saved' and subject_id = (select id from ids where name = 'a_app')), 0, 'saves inside the window write no audit row yet');
select ok((select 'pan' = any (audit_pending_fields) and 'type_details' = any (audit_pending_fields) from public.partner_applications where id = (select id from ids where name = 'a_app')), 'changed field names are pending');
update public.partner_applications set audit_flushed_at = now() - interval '11 minutes' where id = (select id from ids where name = 'a_app');
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
update public.partner_applications set landmark = 'Near the test park';
reset role;
select is((select count(*)::int from public.audit_log where action = 'partner_application.section_saved' and subject_id = (select id from ids where name = 'a_app')), 1, 'after the window one merged row is written');
select ok((select metadata -> 'fields' ? 'landmark' and metadata -> 'fields' ? 'pan' from public.audit_log where action = 'partner_application.section_saved' and subject_id = (select id from ids where name = 'a_app')), 'the row merges earlier and current field names');

-- ---------------------------------------------------------------------------------------------
-- Submit
-- ---------------------------------------------------------------------------------------------
-- T4: A's required shop documents, already uploaded (inserted directly; 09 tests the upload flow).
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select (select id from ids where name = 'a_app'), '71111111-1111-4111-8111-111111111111', t,
       '71111111-1111-4111-8111-111111111111/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000, 1000, 'uploaded', now(), now()
from unnest(array['id_proof', 'logo', 'drug_licence', 'shop_registration', 'name_board_photo']) t;

set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a222222-2222-4222-8222-222222222222');
select throws_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'P0001', 'reauth_required', 'an old session must re-authenticate');
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-old', 'draft-2026-11'), 'P0001', 'consent_version_mismatch', 'a stale agreement version is refused');

select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
select is(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'b_app'), 'draft-2026-11', 'draft-2026-11')),
  'incomplete|["business", "pan", "address", "contact", "type_details", "doc:id_proof", "doc:logo", "doc:clinic_registration_certificate"]', 'an empty draft lists every incomplete section, then missing documents');
reset role;

-- GSTIN becomes required for shops by setting only.
update public.app_settings set int_value = 1 where key = 'partner_gstin_required_clinic';
set local role authenticated;
select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
select ok(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'b_app'), 'draft-2026-11', 'draft-2026-11')) like '%"gstin"%', 'GSTIN required once the type''s setting is 1');
reset role;
update public.app_settings set int_value = 0 where key = 'partner_gstin_required_clinic';

-- Expired licence blocks submit.
update public.partner_applications set type_details = jsonb_set(type_details, '{drug_licence_expiry}', '"2001-01-01"') where id = (select id from ids where name = 'a_app');
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select is(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11')),
  'incomplete|["type_details"]', 'an expired licence blocks submit');
reset role;
update public.partner_applications set type_details = jsonb_set(type_details, '{drug_licence_expiry}', '"2099-12-31"') where id = (select id from ids where name = 'a_app');

set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'A submits');
select lives_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'a double submit is accepted');
select is((public.my_partner_state() ->> 'agreement_current')::boolean, true, 'agreement is current after submit');
select is((public.my_partner_state() ->> 'listing_current')::boolean, true, 'listing is current after submit');
with x as (update public.partner_applications set landmark = 'Changed' returning id) select is((select count(*)::int from x), 0, 'no edits after submit');
reset role;
select is((select count(*)::int from public.consents where user_id = '71111111-1111-4111-8111-111111111111' and consent_type in ('partner_agreement', 'partner_listing')), 2, 'two consents recorded once');
select is((select count(*)::int from public.partner_decisions where application_id = (select id from ids where name = 'a_app') and to_status = 'submitted'), 1, 'one submitted decision despite the double submit');
select is((select review_round from public.partner_applications where id = (select id from ids where name = 'a_app')), 1, 'round 1 after the first submit');

-- ---------------------------------------------------------------------------------------------
-- Review
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('76666666-6666-4666-8666-666666666666', '7f111111-1111-4111-8111-111111111111', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', 'ok'), 'P0001', 'not_reviewer', 'a user without the role cannot review');
-- P1: review works at aal1 while staff_mfa_required = 0; with the switch on, aal1 is refused.
reset role;
update public.app_settings set int_value = 1 where key = 'staff_mfa_required';
set local role authenticated;
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111', 'aal1');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', 'ok'), 'P0001', 'not_reviewer', 'with staff MFA required, a reviewer at aal1 cannot review');
reset role;
update public.app_settings set int_value = 0 where key = 'staff_mfa_required';
set local role authenticated;
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'r_app'), 'rejected', 'no'), 'P0001', 'own_application', 'a reviewer cannot review their own application');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'suspended', 'x'), 'P0001', 'invalid_transition', 'submitted cannot jump to suspended');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'rejected', ' '), 'P0001', 'reason_required', 'rejection needs a reason');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix it'), 'P0001', 'items_required', 'needs_changes needs items');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', 'ok', '[{"target_type":"section","target_key":"pan","partner_note":"x"}]'), 'P0001', 'items_not_allowed', 'items are not allowed with approve');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix', '[{"target_type":"section","target_key":"payout","partner_note":"x"}]'), 'P0001', 'invalid_item', 'unknown section rejected');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix', '[{"target_type":"document","target_key":"x","partner_note":"x"}]'), 'P0001', 'invalid_item', 'document targets wait for T4');
select lives_ok(format('select public.review_partner_application(%L, %L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'under_review', null, '[]', 'Picked up; checking the licence'), 'R starts the review with an internal note (A2 §8.9)');
select lives_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'PAN does not match the licence',
  '[{"target_type":"section","target_key":"pan","partner_note":"Re-enter the licence holder''s PAN"}]'), 'R asks for changes');
reset role;
-- The notes table has no grants (A2 §7.1), so this check runs as the table owner.
select is((select count(*)::int from public.partner_review_notes where application_id = (select id from ids where name = 'a_app') and decision_id is not null), 1, 'the internal note is stored with its decision');

set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select is((select count(*)::int from public.partner_review_items where review_round = 1), 1, 'A sees the round-1 item');
select is(public.my_partner_state() -> 'application' ->> 'decision_reason', 'PAN does not match the licence', 'A sees the reason');
with x as (update public.partner_applications set pan = 'ABCDE1234F', gstin = null returning id) select is((select count(*)::int from x), 1, 'A can edit while needs_changes');
select lives_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'A resubmits');
select is((select review_round from public.partner_applications), 2, 'resubmit starts round 2');
reset role;
-- P3 (docs/specs/partner-p3-document-verification.md §9): staff verify the documents before approving, as
-- the approval gate requires once it is switched on (19_document_verification tests the verify function).
update public.partner_documents set verified_at = now()
where application_id = (select id from ids where name = 'a_app') and deleted_at is null and review_state = 'uploaded';

set local role authenticated;
select pg_temp.as_user('75555555-5555-4555-8555-555555555555', '7e111111-1111-4111-8111-111111111111', 'aal2');
select lives_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', null), 'M (admin) approves');
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111', 'aal1');
select is(public.has_role('partner'), true, 'partner role works without MFA');
select is(public.my_partner_state() -> 'application' ->> 'status', 'approved', 'state shows approved');
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'suspended', null), 'P0001', 'reason_required', 'suspension needs a reason');
select lives_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'suspended', 'Licence under check'), 'R suspends');
reset role;
select is((select count(*)::int from public.user_roles where user_id = '71111111-1111-4111-8111-111111111111' and role = 'partner'), 0, 'suspension revokes the role');
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.create_partner_application('clinic') $$, 'P0001', 'already_active', 'a suspended applicant cannot start again');
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', null), 'P0001', 'reason_required', 'restore needs a reason');
select lives_ok(format('select public.review_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'approved', 'Licence confirmed'), 'R restores');
reset role;
select is((select count(*)::int from public.user_roles where user_id = '71111111-1111-4111-8111-111111111111' and role = 'partner'), 1, 'restore grants the role again');
select is((select count(*)::int from public.partner_decisions where application_id = (select id from ids where name = 'a_app')), 8, 'every change has a decision row (create, submit, review, changes, resubmit, approve, suspend, restore)');
select is((select reason from public.partner_decisions where application_id = (select id from ids where name = 'a_app') and to_status = 'needs_changes'), 'PAN does not match the licence', 'earlier reasons are kept');

-- MFA rule for other roles is unchanged.
insert into public.user_roles (user_id, role) values ('76666666-6666-4666-8666-666666666666', 'doctor');
set local role authenticated;
select pg_temp.as_user('76666666-6666-4666-8666-666666666666', '7f111111-1111-4111-8111-111111111111', 'aal1');
select is(public.has_role('doctor'), false, 'doctor still needs aal2');
select pg_temp.as_user('74444444-4444-4444-8444-444444444444', '7d111111-1111-4111-8111-111111111111', 'aal1');
select is(public.has_role('partner_reviewer'), false, 'partner_reviewer needs aal2');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Withdraw and the daily cap
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('72222222-2222-4222-8222-222222222222', '7b111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.withdraw_partner_application(%L)', (select id from ids where name = 'b_app')), 'B withdraws the clinic draft');
select is(public.my_partner_state() -> 'application' ->> 'withdrawn', 'true', 'state shows the withdrawal');
insert into ids select 'b_app2', public.create_partner_application('shop');
select lives_ok(format('select public.withdraw_partner_application(%L)', (select id from ids where name = 'b_app2')), 'B withdraws again');
insert into ids select 'b_app3', public.create_partner_application('shop');
select lives_ok(format('select public.withdraw_partner_application(%L)', (select id from ids where name = 'b_app3')), 'B withdraws a third time');
select throws_ok($$ select public.create_partner_application('shop') $$, 'P0001', 'rate_limited', 'the 4th create in 24 h is refused');
reset role;
select is((select decision_reason from public.partner_applications where id = (select id from ids where name = 'b_app')), null, 'withdrawal stores no reason text');

-- ---------------------------------------------------------------------------------------------
-- Append-only tables
-- ---------------------------------------------------------------------------------------------
select throws_ok($$ update public.partner_decisions set reason = 'x' $$, '42501', null, 'decisions cannot be updated');
select throws_ok($$ delete from public.partner_review_items $$, '42501', null, 'review items cannot be deleted');
set local role service_role;
select throws_ok($$ delete from public.partner_decisions $$, '42501', null, 'service_role cannot delete decisions');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Audit payloads hold no values
-- ---------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.audit_log
   where (action like 'partner_application.%' or (action = 'role.granted' and metadata ->> 'role' = 'partner'))
     and exists (select 1 from jsonb_object_keys(metadata) k
                 where k not in ('type', 'round', 'from', 'to', 'items', 'withdrawn', 'fields', 'role', 'request_id'))),
  0, 'partner audit payload keys come from the allowed list');
select is(
  (select count(*)::int from public.audit_log
   where metadata::text ~ '(ABCDE1234F|23ABCDE1234F1Z8|Asha|store\.a@|9000000101|PAN does not match)'),
  0, 'no PAN, GSTIN, name, email, mobile or reason text in any audit row');

-- ---------------------------------------------------------------------------------------------
-- write_audit and request ids
-- ---------------------------------------------------------------------------------------------
select set_config('request.headers', '{"x-request-id":"0b9f6c2e-4d3a-4f6b-9c1d-2e3f4a5b6c7d"}', true);
select public.write_audit(null, 'test.probe', null, null, '{}');
select is((select metadata ->> 'request_id' from public.audit_log where action = 'test.probe'), '0b9f6c2e-4d3a-4f6b-9c1d-2e3f4a5b6c7d', 'a UUID request id is stored');
select set_config('request.headers', '{bad', true);
select lives_ok($$ select public.write_audit(null, 'test.bad', null, null, '{}') $$, 'a malformed header never fails the write');
select is((select metadata ? 'request_id' from public.audit_log where action = 'test.bad'), false, 'no request id from a malformed header');
select set_config('request.headers', '{"x-request-id":"not-a-uuid"}', true);
select public.write_audit(null, 'test.nonuuid', null, null, '{}');
select is((select metadata ? 'request_id' from public.audit_log where action = 'test.nonuuid'), false, 'a non-UUID id is dropped');
select set_config('request.headers', '', true);

-- ---------------------------------------------------------------------------------------------
-- Patient isolation (J9)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('71111111-1111-4111-8111-111111111111', '7a111111-1111-4111-8111-111111111111');
select is((select count(*)::int from public.patient_profiles), 0, 'partner-only user sees no patient profiles');
select is((select count(*)::int from public.profile_access), 0, 'partner-only user sees no profile access');
select is((select count(*)::int from public.patient_addresses), 0, 'partner-only user sees no addresses');
select is((select count(*)::int from public.account_deletion_requests), 0, 'partner-only user sees no deletion requests');
select throws_ok($$ select public.create_dependent('Test Child', date '2018-01-01', 'child') $$, 'P0001', 'not_found', 'partner-only user cannot add a dependent');
select throws_ok($$ select public.record_consent(true) $$, '42501', 'finish sign-up first', 'partner-only user cannot use the marketing toggle');
select is(public.has_role('patient'), false, 'partner-only user is not a patient');
select pg_temp.as_user('73333333-3333-4333-8333-333333333333', '7c111111-1111-4111-8111-111111111111');
select is((select count(*)::int from public.patient_profiles), 1, 'a user with both sides sees only their own patient profile');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Legal and catalog
-- ---------------------------------------------------------------------------------------------
select is((select count(*)::int from public.legal_versions), 4, 'four legal documents');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname like 'partner\_%' and c.relkind = 'r'),
  'every partner table has RLS on');
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and table_name like 'partner\_%' and grantee = 'anon'),
  0, 'anon has no grant on any partner table');
select is(
  (select count(*)::int from information_schema.column_privileges
   where table_schema = 'public' and table_name like 'partner\_%' and grantee = 'anon'),
  0, 'anon has no column grant on any partner table');

select * from finish();
rollback;
