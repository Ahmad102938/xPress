-- C2b-3a (docs/specs/clinic-c2b3a-address-change.md): an address change is reviewed with its pin; approval
-- moves the application address and the confirmed listing pin together. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f0a00000-0000-4000-8000-000000000001', 'f0b00000-0000-4000-8000-000000000001', 'c2b3a.s1@example.test', true),
  ('OC', 'f0a00000-0000-4000-8000-000000000011', 'f0b00000-0000-4000-8000-000000000011', 'c2b3a.oc@example.test', true),
  ('AD', 'f0a00000-0000-4000-8000-000000000012', 'f0b00000-0000-4000-8000-000000000012', 'c2b3a.ad@example.test', true),
  ('AX', 'f0a00000-0000-4000-8000-000000000013', 'f0b00000-0000-4000-8000-000000000013', 'c2b3a.ax@example.test', true),
  ('OD', 'f0a00000-0000-4000-8000-000000000014', 'f0b00000-0000-4000-8000-000000000014', 'c2b3a.od@example.test', true),
  ('UN', 'f0a00000-0000-4000-8000-000000000015', 'f0b00000-0000-4000-8000-000000000015', 'c2b3a.un@example.test', false),
  ('OS', 'f0a00000-0000-4000-8000-000000000016', 'f0b00000-0000-4000-8000-000000000016', 'c2b3a.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2b3a ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3a ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';
insert into u values
  ('RV', 'f0a00000-0000-4000-8000-000000000021', 'f0b00000-0000-4000-8000-000000000021', 'c2b3a.rv@example.test', true),
  ('SR', 'f0a00000-0000-4000-8000-000000000022', 'f0b00000-0000-4000-8000-000000000022', 'c2b3a.sr@example.test', true);
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('RV', 'SR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('RV', 'SR');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3a ' || name, 'active' from u where name in ('RV', 'SR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'RV' then 'clinic_reviewer' else 'shop_reviewer' end from u where name in ('RV', 'SR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('RV', 'SR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f0c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2B3A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f0c00000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2B3A-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f0c00000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2B3A-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2b3a Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196500000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2b3a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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


create function pg_temp.app_row(p_name text) returns public.partner_applications language sql security definer as $$
  select * from public.partner_applications where id = (select id from apps where name = p_name) $$;
create function pg_temp.pin_current(p_name text) returns boolean language sql security definer as $$
  select public.partner_listing_pin_current((select id from apps where name = p_name)) $$;
create function pg_temp.addr_req(p_status text) returns uuid language sql security definer as $$
  select id from public.clinic_change_requests where kind = 'address' and status = p_status order by requested_at desc limit 1 $$;
create function pg_temp.audit_rows(p_name text, p_action text) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where subject_id = (select id from apps where name = p_name) and action = p_action $$;
create function pg_temp.pending_moves(p_name text) returns bigint language sql security definer as $$
  select count(*) from public.partner_location_requests where application_id = (select id from apps where name = p_name) and status = 'pending' $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A confirmed pin for the old address, and a pending pin move.
update public.partner_listings l set lat = 23.25, lng = 77.41, pin_state = 'confirmed',
  pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
where l.application_id = pg_temp.app('C');
insert into public.partner_location_requests (application_id, partner_type, lat, lng, address_key, reason, requested_by)
select pg_temp.app('C'), 'clinic', 23.26, 77.42, (select k.key from public.partner_listing_address(pg_temp.app('C')) k), 'Gate moved', id
from u where name = 'OC';
select ok(pg_temp.pin_current('C'), 'the old pin is current');

set local role authenticated;
select pg_temp.as_user('OC');
select throws_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":"5 New Road","city":"Indore","state_code":"MP","pincode":"452001"}') $$, pg_temp.app('C')),
  '22023', 'invalid_field:lat', 'the pin is required');
select throws_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":"5 New Road","city":"Indore","state_code":"MP","pincode":"452001","lat":51.5,"lng":-0.1}') $$, pg_temp.app('C')),
  '22023', 'invalid_field:lat', 'a pin outside India is refused');
select throws_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":"5 New Road","city":"Indore","state_code":"XX","pincode":"452001","lat":22.7,"lng":75.8}') $$, pg_temp.app('C')),
  '22023', 'invalid_field:state_code', 'an unknown state is refused');
select throws_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":"5 New Road","city":"Indore","state_code":"MP","pincode":"052001","lat":22.7,"lng":75.8}') $$, pg_temp.app('C')),
  '22023', 'invalid_field:pincode', 'a bad pincode is refused');
select throws_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":"12 Test Street","line2":"Test Colony C","city":"Bhopal","state_code":"MP","pincode":"462001","lat":23.3,"lng":77.5}') $$, pg_temp.app('C')),
  'P0001', 'no_change', 'the same address with another pin is no change (use Move my pin)');
select lives_ok(format($$ select public.request_clinic_change(%L, 'address', '{"line1":" 5 New Road ","line2":"","landmark":"Near the park","city":"Indore","state_code":"MP","pincode":"452001","lat":22.7196123,"lng":75.8577258}') $$, pg_temp.app('C')),
  'the owner asks for a new address with its pin');
reset role;
select is((select proposed ->> 'line2' from public.clinic_change_requests where kind = 'address'), null, 'an empty line2 is stored as null');

-- Reject leaves everything unchanged.
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''reject'', ''Please send a utility bill'')',
  pg_temp.addr_req('pending')), 'the reviewer rejects');
reset role;
select is((pg_temp.app_row('C')).city, 'Bhopal', 'a rejection keeps the address');

set local role authenticated;
select pg_temp.as_user('OC');
select public.request_clinic_change(pg_temp.app('C'), 'address', '{"line1":"5 New Road","city":"Indore","state_code":"MP","pincode":"452001","lat":22.7196,"lng":75.8577}');
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)',
  pg_temp.addr_req('pending')), 'the reviewer approves address and pin');
reset role;
select is((pg_temp.app_row('C')).city || '|' || (pg_temp.app_row('C')).pincode, 'Indore|452001', 'the application has the new address');
select ok((pg_temp.app_row('C')).location_confirmed_at is not null, 'the application pin is confirmed by staff');
select ok(pg_temp.pin_current('C'), 'the listing pin is current for the new address');
select is(pg_temp.pending_moves('C'), 0::bigint, 'the pending pin move is closed');
select is(public.directory_row(pg_temp.app('C'), false) ->> 'city', 'Indore', 'the directory shows the new city');
select is(pg_temp.audit_rows('C', 'partner_application.section_saved'), 0::bigint, 'no applicant section audit for the staff change');

select * from finish();
rollback;
