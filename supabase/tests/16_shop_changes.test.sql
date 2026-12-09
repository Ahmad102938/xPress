-- P1 change requests and shop files (docs/specs/shop-partner-p1.md §6.5-§6.6, §7.2, §8.3, §8.5, §16.3): the upload
-- flow and storage policies, request rules, withdraw, approve (applied atomically), reject, stale requests and
-- the recent sign-in rule. Synthetic users and fake objects only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);
-- ---------------------------------------------------------------------------------------------
-- Shared P1 fixture (as postgres; synthetic data only). Staff: S1 super_admin, RV shop_reviewer,
-- RC clinic_reviewer. Shop owners OA, OB; RV also owns shop W (own_record). OC owns a clinic.
-- Applications A, B, W (shop) and C (clinic) are approved by S1, which creates the shop records.
-- ---------------------------------------------------------------------------------------------
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e3000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001', 'p1.s1@example.test'),
  ('RV', 'e3000000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000002', 'p1.rv@example.test'),
  ('RC', 'e3000000-0000-4000-8000-000000000003', 'e4000000-0000-4000-8000-000000000003', 'p1.rc@example.test'),
  ('OA', 'e3000000-0000-4000-8000-000000000011', 'e4000000-0000-4000-8000-000000000011', 'p1.oa@example.test'),
  ('OB', 'e3000000-0000-4000-8000-000000000012', 'e4000000-0000-4000-8000-000000000012', 'p1.ob@example.test'),
  ('OC', 'e3000000-0000-4000-8000-000000000013', 'e4000000-0000-4000-8000-000000000013', 'p1.oc@example.test'),
  ('NX', 'e3000000-0000-4000-8000-000000000014', 'e4000000-0000-4000-8000-000000000014', 'p1.nx@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'P1 ' || name, 'active' from u where name in ('S1', 'RV', 'RC');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'RV' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'RC');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'RC');

create temporary table apps (name text primary key, id uuid, owner text, ptype text) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A', 'f3000000-0000-4000-8000-000000000001', 'OA', 'shop'),
  ('B', 'f3000000-0000-4000-8000-000000000002', 'OB', 'shop'),
  ('W', 'f3000000-0000-4000-8000-000000000003', 'RV', 'shop'),
  ('C', 'f3000000-0000-4000-8000-000000000004', 'OC', 'clinic');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  '  Test   Shop ' || a.name, '+9198000000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'shop.' || lower(a.name) || '@example.test', '12 Test Street', 'Bhopal', 'MP', '462001',
  case when a.ptype = 'shop' then jsonb_build_object('drug_licence_number', 'TEST-DL-' || a.name,
    'drug_licence_issuing_authority', 'Test Drug Authority',
    'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')) else '{}'::jsonb end
from apps a join u on u.name = a.owner;

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.uid(p_name text) returns uuid language sql as $$ select id from u where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select p.id from public.partners p where p.application_id = (select id from apps where name = p_name) $$;
-- Gives both licences of a shop an uploaded file, so the documents checklist step is done.
create function pg_temp.give_docs(p_name text) returns void language plpgsql security definer as $$
declare v_f uuid; v_k public.shop_licence_kind; v_owner uuid;
begin
  select owner_user_id into v_owner from public.partners where id = pg_temp.pid(p_name);
  foreach v_k in array array['drug_licence', 'shop_registration']::public.shop_licence_kind[] loop
    v_f := gen_random_uuid();
    insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size,
      size_bytes, state, pending_expires_at, uploaded_at)
    values (v_f, pg_temp.pid(p_name), v_owner, 'licence', v_owner::text || '/' || v_f::text || '.pdf',
      'application/pdf', 1000, 1000, 'uploaded', now(), now());
    update public.shop_licences set current_file_id = v_f where partner_id = pg_temp.pid(p_name) and kind = v_k;
  end loop;
end;
$$;
create function pg_temp.week() returns jsonb language sql as $$
  select '{"1":[["09:00","13:00"],["14:00","21:00"]],"2":[["09:00","21:00"]],"3":[["09:00","21:00"]],
    "4":[["09:00","21:00"]],"5":[["09:00","21:00"]],"6":[["10:00","18:00"]],"7":[]}'::jsonb $$;
create function pg_temp.audits(p_name text, p_action text) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where subject_id = pg_temp.pid(p_name) and action = p_action $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('A'), 'approved', null);
select public.review_partner_application(pg_temp.app('B'), 'approved', null);
select public.review_partner_application(pg_temp.app('W'), 'approved', null);
select public.review_partner_application(pg_temp.app('C'), 'approved', null);
reset role;

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- Stands in for the browser upload: the stored object with its metadata (as postgres).
create function pg_temp.put_object(p_path text, p_mime text, p_size int) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name, metadata, version)
  values ('partner-documents', p_path, jsonb_build_object('mimetype', p_mime, 'size', p_size), gen_random_uuid()::text) $$;
create temporary table f (name text primary key, id uuid, path text) on commit drop;
grant select, insert on f to authenticated;
create function pg_temp.file(p_name text) returns uuid language sql as $$ select id from f where name = p_name $$;
create function pg_temp.path(p_name text) returns text language sql as $$ select path from f where name = p_name $$;
create function pg_temp.req(p_shop text, p_kind text) returns uuid language sql security definer as $$
  select id from public.shop_change_requests where partner_id = pg_temp.pid(p_shop) and kind::text = p_kind order by created_at desc limit 1 $$;
create function pg_temp.status(p_kind text) returns text language sql security definer as $$
  select status::text from public.shop_change_requests where id = pg_temp.req('A', p_kind) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Files: start, upload, finalise, policies
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.start_shop_file(%L, 'logo', 'application/pdf', 100) $$, pg_temp.pid('A')), 'P0001', 'invalid_file', 'a logo must be an image');
select throws_ok(format($$ select public.start_shop_file(%L, 'licence', 'application/pdf', 6000000) $$, pg_temp.pid('A')), 'P0001', 'invalid_file', 'at most 5 MB');
insert into f select 'logo', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_shop_file(pg_temp.pid('A'), 'logo', 'image/png', 2000) r) x;
insert into f select 'dl', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_shop_file(pg_temp.pid('A'), 'licence', 'application/pdf', 3000) r) x;
insert into f select 'proof', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_shop_file(pg_temp.pid('A'), 'address_proof', 'image/jpeg', 3000) r) x;
select ok(pg_temp.path('logo') ~ ('^' || pg_temp.uid('OA')::text || '/[0-9a-f-]{36}\.png$'), 'the path is <owner>/<uuid>.<ext>');
select ok(public.shop_file_upload_allowed(pg_temp.path('logo')), 'the upload policy allows the owner''s pending path');
select ok(not public.shop_file_upload_allowed(pg_temp.uid('OA')::text || '/' || gen_random_uuid()::text || '.png'), 'the upload policy refuses an unknown path');
select pg_temp.as_user('OB');
select ok(not public.shop_file_upload_allowed(pg_temp.path('logo')), 'another user cannot upload to that path');
select throws_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('logo')), 'P0001', 'not_found', 'another user cannot finalise it');
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('logo')), 'P0001', 'upload_missing', 'finalise needs the stored object');
reset role;
select pg_temp.put_object(pg_temp.path('logo'), 'image/jpeg', 2000);
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('logo')), 'P0001', 'invalid_file', 'the stored type must match the declared type');
reset role;
update storage.objects set metadata = jsonb_build_object('mimetype', 'image/png', 'size', 2000) where name = pg_temp.path('logo');
select pg_temp.put_object(pg_temp.path('dl'), 'application/pdf', 3000);
select pg_temp.put_object(pg_temp.path('proof'), 'image/jpeg', 3000);
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('logo')), 'finalise the logo');
select lives_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('logo')), 'finalise is idempotent');
select lives_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('dl')), 'finalise the licence file');
select lives_ok(format($$ select public.finalize_shop_file(%L) $$, pg_temp.file('proof')), 'finalise the address proof');
select ok(public.shop_file_readable(pg_temp.path('logo')), 'the owner can read their uploaded file');
select ok(not public.shop_file_upload_allowed(pg_temp.path('logo')), 'an uploaded path cannot be written again');
select pg_temp.as_user('OB');
select ok(not public.shop_file_readable(pg_temp.path('logo')), 'another owner cannot read it');
select pg_temp.as_user('OA');

-- ---------------------------------------------------------------------------------------------
-- Request rules
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"New Name"}', '', null) $$, pg_temp.pid('A')), 'P0001', 'reason_required', 'a reason is required');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"name":"New Name"}', 'Rebranded', null) $$, pg_temp.pid('A')), 'P0001', 'invalid_input', 'the keys must match the kind');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"X"}', 'Rebranded', null) $$, pg_temp.pid('A')), '22023', 'invalid_field:display_name', 'the name is validated');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":" Test  Shop A "}', 'Same', null) $$, pg_temp.pid('A')), 'P0001', 'no_change', 'the same name after normalising is no change');
select throws_ok(format($$ select public.request_shop_change(%L, 'primary_phone', '{"primary_phone":"+915000000000"}', 'New number', null) $$, pg_temp.pid('A')), '22023', 'invalid_field:primary_phone', 'the phone is validated');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"New Name"}', 'Rebranded', %L) $$, pg_temp.pid('A'), pg_temp.file('logo')), 'P0001', 'invalid_input', 'a name change takes no file');
select throws_ok(format($$ select public.request_shop_change(%L, 'logo', '{}', 'New logo', null) $$, pg_temp.pid('A')), 'P0001', 'file_required', 'a logo change needs a file');
select throws_ok(format($$ select public.request_shop_change(%L, 'logo', '{}', 'New logo', %L) $$, pg_temp.pid('A'), pg_temp.file('dl')), 'P0001', 'invalid_file', 'the file purpose must match');
select throws_ok(format($$ select public.request_shop_change(%L, 'drug_licence', %L, 'Renewed', %L) $$, pg_temp.pid('A'),
  jsonb_build_object('number', 'TEST-DL-A2', 'issuing_authority', 'Test Drug Authority', 'issued_on', null, 'expires_on', pg_temp.today()), pg_temp.file('dl')),
  '22023', 'invalid_field:expires_on', 'a renewed licence cannot expire today or earlier');
select pg_temp.as_user('OB');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"Taken Over"}', 'Mine now', null) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'another owner cannot request a change');
select pg_temp.as_user('OA');

select lives_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"  New   Name "}', 'Rebranded', null) $$, pg_temp.pid('A')), 'request a name change');
select is((select x #>> '{open,proposed,display_name}' from jsonb_array_elements(public.my_shop_profile(pg_temp.pid('A')) -> 'changes') x where x ->> 'kind' = 'display_name'),
  'New Name', 'the open request is shown, normalised');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'display_name', 'Test Shop A', 'the live name is unchanged until approval');
select throws_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"Other Name"}', 'Again', null) $$, pg_temp.pid('A')), 'P0001', 'already_pending', 'one open request per kind');
select pg_temp.as_user('OB');
select throws_ok(format($$ select public.withdraw_shop_change(%L) $$, pg_temp.req('A', 'display_name')), 'P0001', 'not_found', 'another owner cannot withdraw it');
select pg_temp.as_user('OA');
select lives_ok(format($$ select public.withdraw_shop_change(%L) $$, pg_temp.req('A', 'display_name')), 'the owner withdraws');
select is(pg_temp.status('display_name'), 'withdrawn', 'the request is withdrawn');
select throws_ok(format($$ select public.withdraw_shop_change(%L) $$, pg_temp.req('A', 'display_name')), 'P0001', 'already_decided', 'a closed request cannot be withdrawn');

select lives_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"New Name"}', 'Rebranded', null) $$, pg_temp.pid('A')), 'request the name again');
select lives_ok(format($$ select public.request_shop_change(%L, 'primary_phone', '{"primary_phone":"+919822222222"}', 'New number', null) $$, pg_temp.pid('A')), 'request a phone change');
select lives_ok(format($$ select public.request_shop_change(%L, 'logo', '{}', 'New logo', %L) $$, pg_temp.pid('A'), pg_temp.file('logo')), 'request a logo change');
select throws_ok(format($$ select public.request_shop_change(%L, 'shop_registration', '{"number":null,"issuing_authority":null,"issued_on":null,"expires_on":null}', 'x', %L) $$,
  pg_temp.pid('A'), pg_temp.file('logo')), 'P0001', 'invalid_file', 'a file in an open request cannot be reused');
select lives_ok(format($$ select public.request_shop_change(%L, 'drug_licence', %L, 'Renewed', %L) $$, pg_temp.pid('A'),
  jsonb_build_object('number', 'TEST-DL-A2', 'issuing_authority', 'Test Drug Authority', 'issued_on', pg_temp.today() - 10, 'expires_on', pg_temp.today() + 900), pg_temp.file('dl')),
  'request a licence renewal');
reset role;
update public.app_settings set int_value = 4 where key = 'shop_max_pending_changes';
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.request_shop_change(%L, 'address', %L, 'Moved', %L) $$, pg_temp.pid('A'),
  '{"address_line1":"5 New Road","address_line2":null,"landmark":null,"city":"Bhopal","state_code":"MP","pincode":"462003"}', pg_temp.file('proof')),
  'P0001', 'too_many_pending', 'shop_max_pending_changes is enforced');
reset role;
update public.app_settings set int_value = 5 where key = 'shop_max_pending_changes';
update auth.sessions set created_at = now() - interval '2 hours' where id = (select sid from u where name = 'OA');
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.request_shop_change(%L, 'address', %L, 'Moved', %L) $$, pg_temp.pid('A'),
  '{"address_line1":"5 New Road","address_line2":null,"landmark":null,"city":"Bhopal","state_code":"MP","pincode":"462003"}', pg_temp.file('proof')),
  'P0001', 'reauth_required', 'a change request needs a recent sign-in');
reset role;
update auth.sessions set created_at = now() where id = (select sid from u where name = 'OA');
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format($$ select public.request_shop_change(%L, 'address', %L, 'Moved', %L) $$, pg_temp.pid('A'),
  '{"address_line1":"5 New Road","address_line2":null,"landmark":null,"city":"Bhopal","state_code":"MP","pincode":"462003"}', pg_temp.file('proof')),
  'request an address change with proof');
select throws_ok(format($$ select public.discard_shop_file(%L) $$, pg_temp.file('logo')), 'P0001', 'not_editable', 'a file in an open request cannot be discarded');
reset role;
select is((select metadata from public.audit_log where subject_id = pg_temp.pid('A') and action = 'shop_change.requested' order by created_at limit 1) - 'ref',
  '{"fields": ["display_name"]}'::jsonb, 'the request audit holds the kind and a ref, never values');

-- ---------------------------------------------------------------------------------------------
-- Staff decisions
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RC');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'display_name')), 'P0001', 'not_found', 'a clinic reviewer cannot decide shop changes');
select pg_temp.as_user('RV');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'display_name')), 'approve the name change');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'reject', 'Too late now') $$, pg_temp.req('A', 'display_name')), 'P0001', 'already_decided', 'a decided request is final');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'reject', '') $$, pg_temp.req('A', 'primary_phone')), 'P0001', 'reason_required', 'a rejection needs a reason');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'reject', 'Number does not answer') $$, pg_temp.req('A', 'primary_phone')), 'reject the phone change');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'logo')), 'approve the logo');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', 'Checked with the authority') $$, pg_temp.req('A', 'drug_licence')), 'approve the licence renewal');
reset role;
-- Someone replaces the stored proof after it was finalised: approving must not apply it.
update storage.objects set version = gen_random_uuid()::text where name = pg_temp.path('proof');
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'address')), 'P0001', 'stale_request', 'a changed file makes the request stale');
select is(pg_temp.status('address'), 'pending', 'a stale approval changes nothing');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'reject', 'The proof changed; please upload it again') $$, pg_temp.req('A', 'address')), 'reject the stale request');

select pg_temp.as_user('OA');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'display_name', 'New Name', 'the approved name is live');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'primary_phone', '+919800000001', 'the rejected phone is not applied');
select is(public.my_shop_profile(pg_temp.pid('A')) #>> '{logo,file_id}', pg_temp.file('logo')::text, 'the approved logo is live');
select is((select x ->> 'number' from jsonb_array_elements(public.my_shop_profile(pg_temp.pid('A')) -> 'licences') x where x ->> 'kind' = 'drug_licence'),
  'TEST-DL-A2', 'the renewed licence number is live');
select is((select x #>> '{last_decided,decision_reason}' from jsonb_array_elements(public.my_shop_profile(pg_temp.pid('A')) -> 'changes') x where x ->> 'kind' = 'primary_phone'),
  'Number does not answer', 'the owner sees the rejection reason');
select is((select x #>> '{params,change_kind}' from jsonb_array_elements(public.my_shop_dashboard(pg_temp.pid('A')) -> 'notifications') x
  where x ->> 'kind' = 'change_rejected' limit 1), 'address', 'the owner is notified with the kind only');
reset role;
select is((select previous from public.shop_change_requests where id = pg_temp.req('A', 'display_name')), '{"display_name": "Test Shop A"}'::jsonb, 'approval keeps the previous value');
select ok((select last_verified_at is not null and current_file_id = pg_temp.file('dl') from public.shop_licences where partner_id = pg_temp.pid('A') and kind = 'drug_licence'),
  'the renewal sets the licence file and its verification time');
select throws_ok(format($$ update public.shop_change_requests set proposed = '{"display_name":"Hacked"}' where id = %L $$, pg_temp.req('A', 'display_name')), 'P0001', 'invalid_transition', 'a decided request is frozen');
select throws_ok(format($$ update public.shop_profiles set display_name = 'X' where partner_id = %L $$, pg_temp.pid('A')), '22023', 'invalid_field:display_name', 'profile values are validated on every update');

-- own_record: RV owns shop W.
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format($$ select public.request_shop_change(%L, 'display_name', '{"display_name":"Reviewer Shop"}', 'Rename', null) $$, pg_temp.pid('W')), 'a staff member can request changes to their own shop');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('W', 'display_name')), 'P0001', 'own_record', 'but cannot decide them');
reset role;

select * from finish();
rollback;
