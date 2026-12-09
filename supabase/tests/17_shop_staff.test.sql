-- P1 staff reads (docs/specs/shop-partner-p1.md §8.6, §13, §16.3): list views, search and keyset paging, counts,
-- the record view (audited), history, the change-request list, the audited file open and the staff storage
-- policy, the audit viewer (D5) and the staff decision cap. Synthetic users only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);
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

create function pg_temp.ids(p jsonb) returns text language sql as $$
  select string_agg(x ->> 'reference', ',' order by o) from jsonb_array_elements(p -> 'rows') with ordinality t(x, o) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where id = pg_temp.pid(p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.give_docs('A');
select pg_temp.give_docs('B');
set local role authenticated;
select pg_temp.as_user('OA');
select public.save_shop_hours(pg_temp.pid('A'), pg_temp.week(), null);
select public.submit_shop_profile(pg_temp.pid('A'));
select pg_temp.as_user('OB');
select public.save_shop_hours(pg_temp.pid('B'), pg_temp.week(), null);
select public.submit_shop_profile(pg_temp.pid('B'));
select public.request_shop_change(pg_temp.pid('B'), 'display_name', '{"display_name":"Shop B Renamed"}', 'Rebranded', null);

-- ---------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------
select throws_ok($$ select public.admin_shop_list() $$, 'P0001', null, 'an owner cannot list shops');
select is((select count(*)::int from public.admin_shop_counts()), 0, 'counts are empty without partner.shop.read');
select throws_ok(format($$ select public.admin_shop_get(%L) $$, pg_temp.pid('B')), 'P0001', 'not_found', 'an owner cannot open the staff view');
select pg_temp.as_user('RC');
select throws_ok($$ select public.admin_shop_list() $$, 'P0001', null, 'a clinic reviewer cannot list shops');
select throws_ok(format($$ select public.admin_shop_get(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'a clinic reviewer cannot open a shop');

-- ---------------------------------------------------------------------------------------------
-- Lists, search, paging, counts
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('RV');
select is(jsonb_array_length(public.admin_shop_list('in_review') -> 'rows'), 2, 'two shops in review');
select is(jsonb_array_length(public.admin_shop_list('draft') -> 'rows'), 1, 'one draft shop (W)');
select is(jsonb_array_length(public.admin_shop_list('all') -> 'rows'), 3, 'all shops');
select is(pg_temp.ids(public.admin_shop_list('in_review', null, null, 1)) || ',' ||
  pg_temp.ids(public.admin_shop_list('in_review', null, public.admin_shop_list('in_review', null, null, 1) -> 'next', 1)),
  pg_temp.ids(public.admin_shop_list('in_review')), 'page 2 continues from the page 1 cursor, without gaps or repeats');
select isnt(public.admin_shop_list('in_review', null, null, 1) -> 'next', 'null'::jsonb, 'a cursor is returned while more rows exist');
select is(public.admin_shop_list('in_review', null, null, 2) -> 'next', 'null'::jsonb, 'no cursor after the last page');
select is(pg_temp.ids(public.admin_shop_list('all', pg_temp.ref('B'))), pg_temp.ref('B'), 'search by exact reference');
select is(pg_temp.ids(public.admin_shop_list('all', lower(pg_temp.ref('B')))), pg_temp.ref('B'), 'reference search ignores case');
select is(pg_temp.ids(public.admin_shop_list('all', 'test shop a')), pg_temp.ref('A'), 'search by name prefix');
select is(jsonb_array_length(public.admin_shop_list('all', '%_') -> 'rows'), 0, 'LIKE wildcards are literal');
select throws_ok($$ select public.admin_shop_list('nope') $$, 'P0001', 'invalid_input', 'unknown view');
select throws_ok($$ select public.admin_shop_list('all', 'x') $$, 'P0001', 'invalid_input', 'search needs 2 characters');
select throws_ok($$ select public.admin_shop_list('all', null, '{"at":"garbage","id":"x"}') $$, 'P0001', 'invalid_input', 'a bad cursor is refused');
select is((public.admin_shop_list('all') -> 'rows' -> 0) ? 'owner_user_id', false, 'list rows never carry the owner id');
select is((select item_count from public.admin_shop_counts() where view_name = 'profiles_in_review'), 2::bigint, 'count of profiles in review');
select is((select item_count from public.admin_shop_counts() where view_name = 'changes_pending'), 1::bigint, 'count of pending changes');
reset role;
update public.shop_licences set expires_on = (now() at time zone 'Asia/Kolkata')::date - 1 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
update public.shop_licences set expires_on = (now() at time zone 'Asia/Kolkata')::date + 30 where partner_id = pg_temp.pid('B') and kind = 'drug_licence';
set local role authenticated;
select pg_temp.as_user('RV');
select is(pg_temp.ids(public.admin_shop_list('licence_expired')), pg_temp.ref('A'), 'expired licence view');
select is(pg_temp.ids(public.admin_shop_list('licence_due_soon')), pg_temp.ref('B'), 'due-soon licence view');
select is((select item_count from public.admin_shop_counts() where view_name = 'licences_expired'), 1::bigint, 'count of expired licences');
select is(pg_temp.ids(public.admin_change_requests('pending')), pg_temp.ref('B'), 'pending change requests list');
select is(jsonb_array_length(public.admin_change_requests('decided') -> 'rows'), 0, 'no decided requests yet');
select throws_ok($$ select public.admin_change_requests('open') $$, 'P0001', 'invalid_input', 'unknown change status');

-- ---------------------------------------------------------------------------------------------
-- Record view and history
-- ---------------------------------------------------------------------------------------------
select is(public.admin_shop_get(pg_temp.pid('A')) ->> 'reference', pg_temp.ref('A'), 'the record view');
select is(public.admin_shop_get(pg_temp.pid('A')) ->> 'id', pg_temp.pid('A')::text, 'repeat views');
select ok(not (public.admin_shop_get(pg_temp.pid('A')) ? 'owner_user_id'), 'the record view never carries the owner id');
select is((public.admin_shop_get(pg_temp.pid('A')) ->> 'can_decide')::boolean, true, 'a shop reviewer can decide');
reset role;
select is(pg_temp.audits('A', 'shop.viewed'), 1::bigint, 'shop.viewed is written once per partner_view_audit_minutes');
set local role authenticated;
select pg_temp.as_user('RV');
select public.admin_decide_shop_profile(pg_temp.pid('A'), 'request_changes', 'Licence has expired, please renew');
-- One test transaction stamps every audit row with the same now(), so assertions avoid row positions.
select ok((select bool_and(ok) from (select (x ->> 'created_at', x ->> 'id') >= (lead(x ->> 'created_at') over (order by o), lead(x ->> 'id') over (order by o))
    or lead(x ->> 'id') over (order by o) is null as ok
  from jsonb_array_elements(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') with ordinality t(x, o)) z), 'history: newest first (created_at, id)');
select is((select x ->> 'reason' from jsonb_array_elements(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') x
  where x ->> 'action' = 'shop.profile_state_changed' and x #>> '{metadata,to}' = 'changes_requested'),
  'Licence has expired, please renew', 'history: the reason is looked up through ref');
select ok(not exists (select 1 from jsonb_array_elements(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') x where x ->> 'action' = 'shop.viewed'),
  'history leaves out views');
select ok(not exists (select 1 from jsonb_array_elements(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') x where x -> 'metadata' ? 'ref'),
  'history does not return ref');
select is((select string_agg(distinct x #>> '{actor,kind}', ',') from jsonb_array_elements(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') x
  where x ->> 'action' = 'shop.profile_state_changed'), 'owner,staff', 'history names the actor kind (owner submit, staff decision)');
select is(jsonb_array_length(public.admin_shop_history(pg_temp.pid('A'), public.admin_shop_history(pg_temp.pid('A'), null, 1) -> 'next', 100) -> 'rows'),
  jsonb_array_length(public.admin_shop_history(pg_temp.pid('A')) -> 'rows') - 1, 'history pages by cursor');

-- ---------------------------------------------------------------------------------------------
-- Audited file open and the staff storage policy (D4)
-- ---------------------------------------------------------------------------------------------
reset role;
create temporary table lf (id uuid, path text) on commit drop;
grant select on lf to authenticated;
insert into lf select current_file_id, (select storage_path from public.shop_files where id = l.current_file_id)
  from public.shop_licences l where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
update public.shop_files set object_version = 'v1' where id = (select id from lf);
insert into storage.objects (bucket_id, name, metadata, version)
select 'partner-documents', path, '{"mimetype":"application/pdf","size":1000}', 'v1' from lf;
set local role authenticated;
select pg_temp.as_user('RV');
select ok(not public.shop_file_staff_readable((select path from lf)), 'no staff read before the audited open');
select is((select declared_mime from public.admin_open_shop_file((select id from lf))), 'application/pdf', 'open returns the path and type');
select ok(public.shop_file_staff_readable((select path from lf)), 'the audited open unlocks the policy');
select pg_temp.as_user('RC');
select throws_ok(format($$ select * from public.admin_open_shop_file(%L) $$, (select id from lf)), 'P0001', 'not_found', 'a clinic reviewer cannot open shop files');
select ok(not public.shop_file_staff_readable((select path from lf)), 'nor read them');
select pg_temp.as_user('OB');
select ok(not public.shop_file_staff_readable((select path from lf)), 'an owner never passes the staff policy');
reset role;
update storage.objects set version = 'v2' where name = (select path from lf);
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select * from public.admin_open_shop_file(%L) $$, (select id from lf)), 'P0001', 'invalid_file', 'a replaced object is refused');

-- ---------------------------------------------------------------------------------------------
-- Audit viewer (D5): shop actions visible, patient actions still not
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select ok(exists (select 1 from public.admin_audit_page(null, null, 200) where action = 'shop.profile_state_changed'), 'the audit viewer shows shop actions');
select ok(exists (select 1 from public.admin_audit_page(null, null, 200) where action = 'shop_file.opened'), 'the audit viewer shows shop file actions');
select ok(exists (select 1 from public.admin_audit_page(null, null, 200, 'shop_change.requested')), 'the audit viewer filters on a shop_change action');
select ok(not exists (select 1 from public.admin_audit_page(null, null, 200) where action not like 'staff.%' and action not like 'partner\_%' and action not like 'shop%'),
  'nothing else is shown');
select is((select metadata ->> 'ref' from public.admin_audit_page(null, null, 200, 'shop.profile_state_changed') limit 1), null, 'ref is blanked in the viewer');

-- ---------------------------------------------------------------------------------------------
-- Staff decision cap
-- ---------------------------------------------------------------------------------------------
reset role;
update public.app_settings set int_value = 1 where key = 'staff_shop_decisions_per_hour';
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('B')), 'P0001', 'rate_limited', 'staff_shop_decisions_per_hour is enforced');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('B')), 'the cap is per staff member');
reset role;

select * from finish();
rollback;
