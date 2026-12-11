-- L2 partner map pins (docs/specs/listing-l2-partner-pins.md §6): pin rules, required to submit (setting),
-- staff confirm during review (cleared on move or address change), approval gate, legacy without a pin,
-- listing starts confirmed, location change requests (stale, one pending, reject/approve/withdraw, rate
-- limit, notices for shops), staff permission and own record, staff reads, grants. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e9000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'l2.s1@example.test'),
  ('RV', 'e9000000-0000-4000-8000-000000000002', 'ea000000-0000-4000-8000-000000000002', 'l2.rv@example.test'),
  ('OA', 'e9000000-0000-4000-8000-000000000011', 'ea000000-0000-4000-8000-000000000011', 'l2.oa@example.test'),
  ('OB', 'e9000000-0000-4000-8000-000000000012', 'ea000000-0000-4000-8000-000000000012', 'l2.ob@example.test'),
  ('OC', 'e9000000-0000-4000-8000-000000000013', 'ea000000-0000-4000-8000-000000000013', 'l2.oc@example.test'),
  ('OD', 'e9000000-0000-4000-8000-000000000014', 'ea000000-0000-4000-8000-000000000014', 'l2.od@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'L2 ' || name, 'active' from u where name in ('S1', 'RV');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'shop_reviewer' end from u where name in ('S1', 'RV');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'RV');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A', 'fa000000-0000-4000-8000-000000000001', 'OA', 'shop', jsonb_build_object('drug_licence_number', 'L2-DL-A',
     'drug_licence_issuing_authority', 'Test Authority', 'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('B', 'fa000000-0000-4000-8000-000000000002', 'OB', 'shop', jsonb_build_object('drug_licence_number', 'L2-DL-B',
     'drug_licence_issuing_authority', 'Test Authority', 'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('C', 'fa000000-0000-4000-8000-000000000003', 'OC', 'clinic',
   '{"clinic_registration_number":"L2-CL","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fa000000-0000-4000-8000-000000000004', 'OD', 'independent_doctor',
   '{"full_name":"Dr L2 Test","qualifications":"MBBS","speciality":"General","medical_registration_number":"L2-R","state_medical_council":"MP","consult_mode":"online"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, review_round,
  business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'draft', 1, 'L2 Test ' || a.name, '+919500000001', '9 Test Road', 'Bhopal', 'MP',
  '462001', a.details
from apps a join u on u.name = a.owner;

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated',
    'aal', 'aal1', 'session_id', (select sid from u where name = p_name))::text, true) $$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.missing(p_name text) returns text[] language sql security definer as $$
  select public.partner_missing_sections((select id from apps where name = p_name)) $$;
create function pg_temp.key(p_name text) returns text language sql security definer as $$
  select key from public.partner_listing_address((select id from apps where name = p_name)) $$;
create function pg_temp.req(p_name text default 'A') returns uuid language sql security definer as $$
  select id from public.partner_location_requests where application_id = (select id from apps where name = p_name)
  order by (status = 'pending') desc, created_at desc limit 1 $$;
create function pg_temp.shop(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Pin rules and the requirement to submit (§2.1, §8)
select ok('location' = any (pg_temp.missing('A')), 'a shop without a pin misses the location step');
select ok(not ('location' = any (pg_temp.missing('D'))), 'doctors never need a pin');
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format('update public.partner_applications set location_lat = 23.2599, location_lng = 77.4126 where id = %L', pg_temp.app('A')),
  'the owner places the pin while editing');
select throws_ok(format('update public.partner_applications set location_lat = 51.5, location_lng = -0.1 where id = %L', pg_temp.app('A')),
  '22023', 'invalid_field:location_lat', 'a pin outside India is refused');
select throws_ok(format('update public.partner_applications set location_lat = null where id = %L', pg_temp.app('A')),
  '22023', 'invalid_field:location_lat', 'both coordinates or neither');
select throws_ok(format('update public.partner_applications set location_confirmed_at = now() where id = %L', pg_temp.app('A')),
  '42501', null, 'owners cannot confirm their own pin');
select pg_temp.as_user('OD');
select throws_ok(format('update public.partner_applications set location_lat = 23.2, location_lng = 77.4 where id = %L', pg_temp.app('D')),
  '22023', 'invalid_field:location_lat', 'doctors cannot have a pin');
reset role;
select ok(not ('location' = any (pg_temp.missing('A'))), 'with a pin, nothing is missing for the location step');
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
select ok(not ('location' = any (pg_temp.missing('C'))), 'the setting can switch the requirement off');
update public.app_settings set int_value = 1 where key = 'partner_pin_required';

-- Staff confirm and the approval gate (§3.2)
update public.partner_applications set status = 'submitted', submitted_at = now() where id in (select id from apps where name in ('A', 'B', 'C'));
update public.partner_applications set location_lat = 23.25, location_lng = 77.41 where id = pg_temp.app('C');
set local role authenticated;
select pg_temp.as_user('S1');
select throws_ok(format('select public.review_partner_application(%L, ''approved'', null)', pg_temp.app('A')),
  'P0001', 'location_unconfirmed', 'approval waits for a confirmed pin');
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_confirm_application_location(%L, 23.2601, 77.4130)', pg_temp.app('A')), 'staff confirm (and move) the pin');
reset role;
select ok((select location_confirmed_at is not null and location_lat = 23.2601 from public.partner_applications where id = pg_temp.app('A')),
  'the confirmed position is stored');
update public.partner_applications set address_line1 = '10 Test Road' where id = pg_temp.app('A');
select ok((select location_confirmed_at is null from public.partner_applications where id = pg_temp.app('A')),
  'an address change clears the confirmation');
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_confirm_application_location(%L, 23.2601, 77.4130)', pg_temp.app('A')), 'confirm again');
select throws_ok(format('select public.admin_confirm_application_location(%L, 23.25, 77.41)', pg_temp.app('C')),
  'P0001', 'not_reviewer', 'a shop reviewer cannot confirm a clinic pin');
select throws_ok(format('select public.admin_confirm_application_location(%L, 23.25, 77.41)', pg_temp.app('D')),
  'P0001', 'not_reviewer', 'nor a doctor''s (no permission, and doctors have no pin)');
select pg_temp.as_user('S1');
select lives_ok(format('select public.review_partner_application(%L, ''approved'', null)', pg_temp.app('A')), 'approve with a confirmed pin');
select lives_ok(format('select public.review_partner_application(%L, ''approved'', null)', pg_temp.app('B')), 'a legacy application without a pin is not blocked');
select lives_ok(format('select public.admin_confirm_application_location(%L, 23.25, 77.41)', pg_temp.app('C')), 'a super admin confirms the clinic pin');
select lives_ok(format('select public.review_partner_application(%L, ''approved'', null)', pg_temp.app('C')), 'approve the clinic');
reset role;
select ok((select pin_state = 'confirmed' and lat = 23.2601 and pin_address_key = pg_temp.key('A') from public.partner_listings where application_id = pg_temp.app('A')),
  'the listing starts with the confirmed pin');
select is((select pin_state from public.partner_listings where application_id = pg_temp.app('B')), 'none', 'without a pin the listing waits for staff (L1)');

-- Location change requests (§3.1, §3.2)
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format('select public.request_location_change(%L, 23.27, 77.42, ''Moved next door'', ''stale'')', pg_temp.app('A')),
  'P0001', 'stale_request', 'a request for an old address is refused');
select lives_ok(format('select public.request_location_change(%L, 23.27, 77.42, ''Moved next door'', %L)', pg_temp.app('A'), pg_temp.key('A')),
  'the owner asks to move the pin');
select throws_ok(format('select public.request_location_change(%L, 23.28, 77.43, ''Again'', %L)', pg_temp.app('A'), pg_temp.key('A')),
  'P0001', 'already_pending', 'one pending request at a time');
select is(jsonb_array_length(public.my_location_requests(pg_temp.app('A')) -> 'requests'), 1, 'the owner sees the request');
select is((public.my_location_requests(pg_temp.shop('A')) ->> 'application_id')::uuid,
  pg_temp.app('A'), 'a shop owner can use the shop record id (the workspace id)');
select pg_temp.as_user('OB');
select throws_ok(format('select public.my_location_requests(%L)', pg_temp.app('A')), 'P0001', 'not_found', 'nobody else does');
select pg_temp.as_user('RV');
select is((select count(*) from jsonb_array_elements(public.admin_location_requests() -> 'rows') r where (r ->> 'application_id')::uuid = pg_temp.app('A')),
  1::bigint, 'staff see it in the queue');
select throws_ok(format('select public.admin_decide_location_request(%L, ''reject'', ''no'')', pg_temp.req()),
  'P0001', 'reason_required', 'rejecting needs a reason');
select lives_ok(format('select public.admin_decide_location_request(%L, ''approve'', null)', pg_temp.req()), 'approve the move');
reset role;
select ok((select lat = 23.27 and pin_state = 'confirmed' from public.partner_listings where application_id = pg_temp.app('A')),
  'the public pin moved');
select ok(exists (select 1 from public.partner_notifications where partner_id = (select id from public.partners where application_id = pg_temp.app('A'))
  and kind = 'location_approved'), 'the shop is told');
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format('select public.withdraw_location_request(%L)', pg_temp.req()), 'P0001', 'invalid_transition', 'a decided request cannot be withdrawn');
select lives_ok(format('select public.request_location_change(%L, 23.28, 77.43, ''Wrong door'', %L)', pg_temp.app('A'), pg_temp.key('A')), 'a new request');
select lives_ok(format('select public.withdraw_location_request(%L)', pg_temp.req()), 'withdraw it');
select pg_temp.as_user('OC');
select lives_ok(format('select public.request_location_change(%L, 23.26, 77.40, ''Shifted clinic gate'', %L)', pg_temp.app('C'), pg_temp.key('C')),
  'clinics can ask too');
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_decide_location_request(%L, ''approve'', null)',
  pg_temp.req('C')),
  'P0001', 'not_found', 'a shop reviewer cannot decide a clinic request');
reset role;

-- Grants
select ok(not has_table_privilege('authenticated', 'public.partner_location_requests', 'select')
      and has_function_privilege('authenticated', 'public.request_location_change(uuid, double precision, double precision, text, text)', 'execute')
      and not has_function_privilege('anon', 'public.admin_decide_location_request(uuid, text, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.partner_listing_take_pin(uuid)', 'execute'),
  'requests only through functions; helpers internal');

select * from finish();
rollback;
