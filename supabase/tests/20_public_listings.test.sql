-- L1 public directory (docs/specs/listing-l1-public-directory.md §9): listing rows on approval (typed
-- references, idempotent, no audit), every visibility rule, public payload privacy, PIN/district/city
-- matching, online-only doctors, open-now, cursor and input limits, details, pins (address key, stale,
-- India box, doctors, permission, own record), hide/show, staff reads, dashboard key, cap, grants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

-- Fixture (as postgres; synthetic data only). The P3 approval gate is switched off inside this test.
update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e7000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'l1.s1@example.test'),
  ('RV', 'e7000000-0000-4000-8000-000000000002', 'e8000000-0000-4000-8000-000000000002', 'l1.rv@example.test'),
  ('RC', 'e7000000-0000-4000-8000-000000000003', 'e8000000-0000-4000-8000-000000000003', 'l1.rc@example.test'),
  ('OA', 'e7000000-0000-4000-8000-000000000011', 'e8000000-0000-4000-8000-000000000011', 'l1.oa@example.test'),
  ('OB', 'e7000000-0000-4000-8000-000000000012', 'e8000000-0000-4000-8000-000000000012', 'l1.ob@example.test'),
  ('OC', 'e7000000-0000-4000-8000-000000000013', 'e8000000-0000-4000-8000-000000000013', 'l1.oc@example.test'),
  ('OD', 'e7000000-0000-4000-8000-000000000014', 'e8000000-0000-4000-8000-000000000014', 'l1.od@example.test'),
  ('OE', 'e7000000-0000-4000-8000-000000000015', 'e8000000-0000-4000-8000-000000000015', 'l1.oe@example.test'),
  ('OF', 'e7000000-0000-4000-8000-000000000016', 'e8000000-0000-4000-8000-000000000016', 'l1.of@example.test');
grant select on u to authenticated, service_role;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'L1 ' || name, 'active' from u where name in ('S1', 'RV', 'RC');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'RV' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'RC');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'RC');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, city text, pin text, details jsonb) on commit drop;
grant select on apps to authenticated, service_role;
insert into apps values
  ('A', 'f7000000-0000-4000-8000-000000000001', 'OA', 'shop', 'Bhopal', '462001',
   jsonb_build_object('drug_licence_number', 'L1-DL-A', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('B', 'f7000000-0000-4000-8000-000000000002', 'OB', 'shop', 'Bhopal', '462016',
   jsonb_build_object('drug_licence_number', 'L1-DL-B', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('W', 'f7000000-0000-4000-8000-000000000003', 'RV', 'shop', 'Bhopal', '462001',
   jsonb_build_object('drug_licence_number', 'L1-DL-W', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('C', 'f7000000-0000-4000-8000-000000000004', 'OC', 'clinic', 'bhopal', '462001',
   '{"clinic_registration_number":"L1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true,"specialities":["General medicine"]}'),
  ('D', 'f7000000-0000-4000-8000-000000000005', 'OD', 'independent_doctor', 'Indore', '452001',
   '{"full_name":"Dr Test Clinicside","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"L1-REG-D","state_medical_council":"MP","consult_mode":"at_clinic","years_experience":7,"languages":["Hindi","English"]}'),
  ('E', 'f7000000-0000-4000-8000-000000000006', 'OE', 'independent_doctor', 'Pune', '411001',
   '{"full_name":"Dr Test Online","qualifications":"MBBS, MD","speciality":"Dermatology","medical_registration_number":"L1-REG-E","state_medical_council":"MH","consult_mode":"online"}'),
  ('F', 'f7000000-0000-4000-8000-000000000007', 'OF', 'independent_doctor', 'Bhopal', '462001',
   '{"full_name":"Dr Test Unchecked","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"L1-REG-F","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'L1 Test ' || a.name, '+9196000000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'l1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, a.city, 'MP', a.pin, a.details
from apps a join u on u.name = a.owner;
-- Registration documents: C and D/E verified, F not.
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/l1-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner where a.ptype <> 'shop';
update public.partner_documents set verified_at = now()
where application_id in (select id from apps where name in ('C', 'D', 'E'));
-- Listing consent for everyone but B (any version counts).
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OA', 'OC', 'OD', 'OE', 'OF', 'RV');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.key(p_name text) returns text language sql security definer as $$
  select key from public.partner_listing_address((select id from apps where name = p_name)) $$;
-- The names (refs) found by a search, in order.
create function pg_temp.found(p_type text, p_pin text, p_city text default null, p_open boolean default false, p_q text default null)
returns text language sql security definer as $$
  select coalesce(string_agg(r ->> 'name', ',' order by o), '')
  from jsonb_array_elements(public.directory_search(p_type::public.partner_type, p_pin, p_city, p_q, p_open, null, 20) -> 'rows') with ordinality t(r, o) $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
update public.partners set profile_state = 'approved', state_changed_at = now() where application_id in (select id from apps where ptype in ('shop', 'clinic'));  -- C2b-3b: clinics are listed once their profile is approved

-- ---------------------------------------------------------------------------------------------
-- Rows on approval (§4.3)
-- ---------------------------------------------------------------------------------------------
select is((select count(*) from public.partner_listings where application_id in (select id from apps)), 7::bigint, 'every approved partner has a listing row');
select is(pg_temp.ref('A'), (select reference from public.partners where id = pg_temp.pid('A')), 'a shop reuses its SHP- reference');
select matches(pg_temp.ref('C'), '^CLN-[A-Z2-9]{6}$', 'a clinic gets a CLN- reference');
select matches(pg_temp.ref('D'), '^DOC-[A-Z2-9]{6}$', 'a doctor gets a DOC- reference');
select is((select count(*) from public.audit_log where action like 'listing.%' and subject_id in (select id from apps)), 0::bigint, 'creating listings writes no audit rows');
select lives_ok($$ select public.partner_listing_ensure(id) from apps $$, 'ensure is idempotent');
select is((select count(*) from public.partner_listings where application_id in (select id from apps)), 7::bigint, 'still one row each');

-- ---------------------------------------------------------------------------------------------
-- Visibility and search (§2, §4.4)
-- ---------------------------------------------------------------------------------------------
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test A,L1 Test W', 'same PIN: listed shops only (B has no consent)');
reset role;
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'v-old-0', true, 'email' from u where name = 'OB';
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test A,L1 Test W,L1 Test B', 'any consent version lists B; same postal district ranks after the exact PIN');
reset role;
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'v-old-0', false, 'email', now() + interval '1 second' from u where name = 'OB';
set local role service_role;
select is(pg_temp.found('shop', '462016'), 'L1 Test A,L1 Test W', 'a later withdrawal delists B');
reset role;
update public.partners set profile_state = 'paused', state_before_pause = 'approved' where id = pg_temp.pid('A');
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test W', 'a paused shop is not listed');
reset role;
update public.partners set profile_state = 'approved', state_before_pause = null where id = pg_temp.pid('A');
update public.shop_licences set expires_on = current_date - 1 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test W', 'an expired drug licence delists the shop (L-6)');
reset role;
update public.shop_licences set expires_on = current_date + 400 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
update public.shop_licences set rejected_at = now(), rejection_reason = 'Blurred copy' where partner_id = pg_temp.pid('A') and kind = 'shop_registration';
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test W', 'a licence HCQ rejected delists the shop');
reset role;
update public.shop_licences set rejected_at = null, rejection_reason = null where partner_id = pg_temp.pid('A');
insert into public.account_deletion_requests (account_id) select id from u where name = 'OA';
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test W', 'an owner deletion request delists');
reset role;
update public.account_deletion_requests set status = 'cancelled', cancelled_at = now() where account_id = (select id from u where name = 'OA');
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('A'), 'suspended', 'Records check in progress.');
reset role;
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test W', 'a suspended partner is not listed');
reset role;
create temporary table ref_a on commit drop as select pg_temp.ref('A') as r;
grant select on ref_a to service_role;
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('A'), 'approved', 'Records check done.');
reset role;
set local role service_role;
select is(pg_temp.found('shop', '462001'), 'L1 Test A,L1 Test W', 'restored: listed again');
select is(pg_temp.ref('A'), (select r from ref_a), 'with the same reference');

select is(pg_temp.found('clinic', null, 'BHOPAL'), 'L1 Test C', 'clinics match the city case-insensitively');
reset role;
update public.partner_documents set verified_at = null where application_id = pg_temp.app('C');
set local role service_role;
select is(pg_temp.found('clinic', null, 'Bhopal'), '', 'a clinic without a verified registration is not listed');
reset role;
update public.partner_documents set verified_at = now() where application_id = pg_temp.app('C');
set local role service_role;

select is(pg_temp.found('independent_doctor', null, 'Indore'), 'Dr Test Clinicside', 'in-person doctors by city (L1.1: online-only doctors are not matched by place)');
select is(pg_temp.found('independent_doctor', '462001'), '', 'an unverified registration hides F; D is in another city');
select is((select string_agg(r ->> 'name', ',') from jsonb_array_elements(public.directory_online_doctors(null, 20)) r
           where r ->> 'name' like 'Dr Test%'), 'Dr Test Online', 'online doctors from anywhere (F unverified, D in person only)');
select is(jsonb_array_length(public.directory_online_doctors('dr test on', 20)), 1, 'online doctors by name prefix');
select throws_ok($$ select public.directory_online_doctors('x', 20) $$, 'P0001', 'invalid_input', 'a one-letter name is refused');
select ok((select bool_and(not (r ? 'phone') and not (r ? 'address') and not (r ? 'lat') and not (r ? 'pincode') and r ->> 'badge' = 'registered')
           from jsonb_array_elements(public.directory_search('independent_doctor', null, 'Indore', null, false, null, 20) -> 'rows') r),
  'doctor rows: no phone, address, pincode or coordinates; Registered label');
select ok((select (r ->> 'online_only')::boolean and not (r ? 'city')
           from jsonb_array_elements(public.directory_online_doctors('dr test online', 20)) r),
  'an online-only doctor shows no city');
select ok((select bool_and(r::text !~* '(owner|pan|gstin|email|registration_number|state_medical_council|staff)')
           from (select jsonb_array_elements(public.directory_search(t, '462001', 'Bhopal', null, false, null, 20) -> 'rows') r
                 from unnest(array['shop', 'clinic', 'independent_doctor']::public.partner_type[]) t) x),
  'no private keys in any public row');
reset role;
select is(public.directory_city_key('Gurgaon'), public.directory_city_key(' gurugram '), 'old and new city names match');

set local role service_role;
select is(pg_temp.found('shop', '462001', null, true), '', 'open now: shops without hours are never open');
reset role;
insert into public.shop_hours_versions (partner_id, week)
values (pg_temp.pid('A'), '{"1":[["00:00","24:00"]],"2":[["00:00","24:00"]],"3":[["00:00","24:00"]],"4":[["00:00","24:00"]],"5":[["00:00","24:00"]],"6":[["00:00","24:00"]],"7":[["00:00","24:00"]]}');
set local role service_role;
select is(pg_temp.found('shop', '462001', null, true), 'L1 Test A', 'open now: a shop open around the clock');
select is(pg_temp.found('shop', '462001', null, false, 'l1 test w'), 'L1 Test W', 'name prefix search');
select ok((public.directory_search('shop', '462001', null, null, false, null, 1) -> 'next') is not null, 'one row a page gives a cursor');
select is((public.directory_search('shop', '462001', null, null, false,
             public.directory_search('shop', '462001', null, null, false, null, 1) -> 'next', 1) -> 'rows' -> 0 ->> 'name'),
  'L1 Test W', 'the cursor continues with the next row');
select throws_ok($$ select public.directory_search('shop', null, null, null, false, null, 20) $$, 'P0001', 'invalid_input', 'a place is required');
select throws_ok($$ select public.directory_search('shop', '062001', null, null, false, null, 20) $$, 'P0001', 'invalid_input', 'a bad PIN is refused');
select throws_ok($$ select public.directory_search('shop', '462001', null, null, false, '{"rank":0}', 20) $$, 'P0001', 'invalid_input', 'a bad cursor is refused');
select throws_ok($$ select public.directory_search('shop', '462001', null, null, false, null, 21) $$, 'P0001', 'invalid_input', 'at most 20 rows a page');
select ok((select e ? 'address' and e ? 'hours' and not (e ? 'lat') from (select public.directory_entry(pg_temp.ref('A')) e) x),
  'details: address and hours; no coordinates before a confirmed pin');
select is(public.directory_entry('SHP-ZZZZZZ'), null, 'unknown reference: null');
select is(public.directory_entry('nonsense'), null, 'malformed reference: null');
select is(public.directory_entry(pg_temp.ref('F')), null, 'an unlisted partner: null');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Staff: pins, hide/show (§4.5)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RV');
select is((public.admin_listing_pin_request(pg_temp.app('A')) ->> 'address_key'), pg_temp.key('A'), 'a pin request returns the address key');
select throws_ok(format('select public.admin_set_listing_pin(%L, 23.25, 77.41, ''confirmed'', ''stale'')', pg_temp.app('A')),
  'P0001', 'stale_request', 'a pin for another address is refused');
select lives_ok(format('select public.admin_set_listing_pin(%L, 23.2599, 77.4126, ''confirmed'', %L)', pg_temp.app('A'), pg_temp.key('A')),
  'confirm a pin');
select throws_ok(format('select public.admin_set_listing_pin(%L, 51.5, -0.1, ''confirmed'', %L)', pg_temp.app('A'), pg_temp.key('A')),
  'P0001', 'invalid_input', 'a pin outside India is refused');
select throws_ok(format('select public.admin_listing_pin_request(%L)', pg_temp.app('W')), 'P0001', 'own_record', 'not on your own partner');
select pg_temp.as_user('RC');
select throws_ok(format('select public.admin_listing_pin_request(%L)', pg_temp.app('A')), 'P0001', 'not_found', 'a clinic reviewer cannot pin a shop');
select throws_ok(format('select public.admin_listing_pin_request(%L)', pg_temp.app('D')), 'P0001', 'not_found', 'nor touch a doctor (no permission)');
select pg_temp.as_user('S1');
select throws_ok(format('select public.admin_listing_pin_request(%L)', pg_temp.app('D')), 'P0001', 'invalid_input', 'doctors are never pinned');
reset role;
set local role service_role;
select ok((select e ? 'lat' and e ? 'lng' from (select public.directory_entry(pg_temp.ref('A')) e) x), 'a confirmed pin is public');
reset role;
update public.shop_profiles set address_line1 = '14 Moved Street' where partner_id = pg_temp.pid('A');
set local role service_role;
select ok(not (public.directory_entry(pg_temp.ref('A')) ? 'lat'), 'after an address change the old pin is off the map');
reset role;
update public.shop_profiles set address_line1 = '12 Test Street' where partner_id = pg_temp.pid('A');
select ok((select metadata::text !~ '23\.25|77\.41' from public.audit_log where action = 'listing.pin_confirmed' limit 1), 'no coordinates in audit metadata');

set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_hide_listing(%L, ''short'')', pg_temp.app('A')), 'P0001', 'reason_required', 'hiding needs a reason');
select lives_ok(format('select public.admin_hide_listing(%L, ''Phone number is not answered.'')', pg_temp.app('A')), 'hide');
select throws_ok(format('select public.admin_hide_listing(%L, ''Phone number is not answered.'')', pg_temp.app('A')), 'P0001', 'invalid_transition', 'hiding twice is refused');
select ok((public.admin_listing_get(pg_temp.ref('A')) -> 'reasons') ? 'hidden', 'staff see why it is not listed');
select is((select count(*) from jsonb_array_elements(public.admin_listings('hidden') -> 'rows') r where r ->> 'reference' = pg_temp.ref('A')), 1::bigint, 'the Hidden view lists it');
select is((select item_count from public.admin_listing_counts() where view_name = 'hidden'), 1::bigint, 'and the count');
reset role;
set local role service_role;
select is(public.directory_entry(pg_temp.ref('A')), null, 'a hidden partner is not public');
reset role;
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_show_listing(%L)', pg_temp.app('A')), 'show again');
select pg_temp.as_user('OA');
select is(public.my_shop_dashboard(pg_temp.pid('A')) -> 'listing', '{"listed": true, "on_map": true}'::jsonb, 'the partner sees it is listed and on the map');
reset role;
update public.app_settings set int_value = 0 where key = 'staff_listing_actions_per_hour';
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_listing_pin_request(%L)', pg_temp.app('B')), 'P0001', 'rate_limited', 'listing actions are capped per hour');
reset role;

-- ---------------------------------------------------------------------------------------------
-- L1.1 §16.1 nearest and §16.3 verify after approval
-- ---------------------------------------------------------------------------------------------
set local role service_role;
select is((public.directory_nearest('shop', 23.2599, 77.4126, 10) -> 0 ->> 'name'), 'L1 Test A', 'nearest: the pinned shop');
select is((public.directory_nearest('shop', 23.2599, 77.4126, 10) -> 0 ->> 'distance_km')::numeric, 0.0, 'with its distance from the origin');
select is(jsonb_array_length(public.directory_nearest('shop', 23.2599, 77.4126, 10)), 1, 'unpinned shops are not "nearest"');
select is(jsonb_array_length(public.directory_nearest('shop', 28.6139, 77.2090, 10)), 0, 'nothing beyond 300 km');
select throws_ok($$ select public.directory_nearest('independent_doctor', 23.25, 77.41, 10) $$, 'P0001', 'invalid_input', 'doctors have no nearest by map');
select throws_ok($$ select public.directory_nearest('shop', 51.5, -0.1, 10) $$, 'P0001', 'invalid_input', 'an origin outside India is refused');
reset role;
update public.partner_documents set verified_at = null where application_id = pg_temp.app('C');
create function pg_temp.clinic_doc() returns uuid language sql security definer as $$
  select id from public.partner_documents where application_id = (select id from apps where name = 'C') $$;
grant execute on function pg_temp.clinic_doc() to authenticated;
set local role authenticated;
select pg_temp.as_user('RC');
select lives_ok(format('select public.admin_verify_partner_document(%L)',
  pg_temp.clinic_doc()), 'an approved clinic''s registration can be verified (L1.1)');
select throws_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('C'),
  jsonb_build_array(jsonb_build_object('document_id', pg_temp.clinic_doc(), 'partner_note', 'Blurred'))),
  'P0001', 'invalid_transition', 'rejecting documents of an approved partner is still refused');
reset role;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
  size_bytes, review_state, pending_expires_at, uploaded_at)
select id, owner_user_id, 'drug_licence', owner_user_id::text || '/l1-shop-dl.pdf', 'application/pdf', 100, 100, 'uploaded', now(), now()
from public.partner_applications where id = pg_temp.app('A');
create function pg_temp.shop_doc() returns uuid language sql security definer as $$
  select id from public.partner_documents where application_id = (select id from apps where name = 'A') and doc_type = 'drug_licence' $$;
grant execute on function pg_temp.shop_doc() to authenticated;
set local role authenticated;
select pg_temp.as_user('RV');
reset role;
-- L1.2: the shop's drug licence still uses this application document (no renewal file).
update public.shop_licences set source_document_id = pg_temp.shop_doc(), current_file_id = null, last_verified_at = null
where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.shop_doc()),
  'an approved shop''s licence document can be verified on the application (L1.2)');
reset role;
select ok((select last_verified_at is not null from public.shop_licences where partner_id = pg_temp.pid('A') and kind = 'drug_licence'),
  'and the shop licence is verified with it');
select ok(exists (select 1 from public.partner_notifications where partner_id = pg_temp.pid('A') and kind = 'licence_verified'),
  'the partner is told, as on the shop page');
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
  size_bytes, review_state, pending_expires_at, uploaded_at)
select id, owner_user_id, 'shop_registration', owner_user_id::text || '/l1-shop-reg.pdf', 'application/pdf', 100, 100, 'uploaded', now(), now()
from public.partner_applications where id = pg_temp.app('A');
update public.shop_licences set source_document_id =
  (select id from public.partner_documents where application_id = pg_temp.app('A') and doc_type = 'shop_registration'),
  current_file_id = null
where partner_id = pg_temp.pid('A') and kind = 'shop_registration';
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_verify_shop_licence(%L, ''shop_registration'')', pg_temp.pid('A')), 'verify a licence on the shop record');
reset role;
select ok((select verified_at is not null from public.partner_documents where application_id = pg_temp.app('A') and doc_type = 'shop_registration'),
  'its application document shows verified too (one state on both pages)');
set local role authenticated;
reset role;
select ok((select metadata ->> 'after_approval' = 'true' from public.audit_log where action = 'partner_document.verified'
           and subject_id = pg_temp.clinic_doc() order by created_at desc limit 1),
  'the audit row marks a verification after approval');

-- L1.3 §16.7: directory status for staff
set local role authenticated;
select pg_temp.as_user('RV');
select is(public.admin_listing_status(pg_temp.app('B')) -> 'reasons', '["no_consent"]'::jsonb, 'staff see why a shop is not listed');
select is(public.admin_listing_status(pg_temp.app('B')) ->> 'shop_state', 'approved', 'with the shop profile state');
select throws_ok(format('select public.admin_listing_status(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'only for types the caller may read');
select pg_temp.as_user('S1');
select is((public.admin_listing_status(pg_temp.app('A')) ->> 'listed')::boolean, true, 'a listed partner says so');
reset role;

-- Grants (§4.4, §4.5)
select ok(has_function_privilege('service_role', 'public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer)', 'execute')
      and not has_function_privilege('anon', 'public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.directory_entry(text)', 'execute'),
  'the directory is for the web server only (L-8)');
select ok(has_function_privilege('authenticated', 'public.admin_listings(text, text, jsonb, integer)', 'execute')
      and not has_function_privilege('anon', 'public.admin_set_listing_pin(uuid, double precision, double precision, text, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.partner_listing_reasons(uuid)', 'execute'),
  'staff functions for signed-in staff only; helpers internal');
select ok(not has_table_privilege('anon', 'public.partner_listings', 'select')
      and not has_table_privilege('authenticated', 'public.partner_listings', 'select'),
  'no direct table access');

select * from finish();
rollback;
