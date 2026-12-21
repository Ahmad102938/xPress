-- S-UI1b shop logo previews (docs/specs/shop-logo-preview.md §3.1, §4): my_shop_logo_files returns the storage
-- paths of the owner's current logo and of a pending logo change, only for intact files the caller owns.
-- Synthetic users and fake objects only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e5000000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000001', 'sui1b.s1@example.test'),
  ('RV', 'e5000000-0000-4000-8000-000000000002', 'e6000000-0000-4000-8000-000000000002', 'sui1b.rv@example.test'),
  ('OA', 'e5000000-0000-4000-8000-000000000011', 'e6000000-0000-4000-8000-000000000011', 'sui1b.oa@example.test'),
  ('OB', 'e5000000-0000-4000-8000-000000000012', 'e6000000-0000-4000-8000-000000000012', 'sui1b.ob@example.test'),
  ('NX', 'e5000000-0000-4000-8000-000000000013', 'e6000000-0000-4000-8000-000000000013', 'sui1b.nx@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'S-UI1b ' || name, 'active' from u where name in ('S1', 'RV');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'shop_reviewer' end from u where name in ('S1', 'RV');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV');

create temporary table apps (name text primary key, id uuid, owner text) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A', 'f5000000-0000-4000-8000-000000000001', 'OA'),
  ('B', 'f5000000-0000-4000-8000-000000000002', 'OB');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, city, state_code, pincode, type_details)
select a.id, u.id, 'shop', 'submitted', now() - interval '1 day', 1, 'Logo Shop ' || a.name,
  '+9198100000' || lpad(row_number() over (order by a.name)::text, 2, '0'), 'logo.' || lower(a.name) || '@example.test',
  '12 Test Street', 'Bhopal', 'MP', '462001',
  jsonb_build_object('drug_licence_number', 'TEST-DL-' || a.name, 'drug_licence_issuing_authority', 'Test Drug Authority',
    'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))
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
create function pg_temp.put_object(p_path text, p_mime text, p_size int) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name, metadata, version)
  values ('partner-documents', p_path, jsonb_build_object('mimetype', p_mime, 'size', p_size), gen_random_uuid()::text) $$;
create function pg_temp.req(p_shop text) returns uuid language sql security definer as $$
  select id from public.shop_change_requests where partner_id = pg_temp.pid(p_shop) and kind = 'logo' order by created_at desc limit 1 $$;
create function pg_temp.logos(p_shop text) returns jsonb language sql as $$ select public.my_shop_logo_files(pg_temp.pid(p_shop)) $$;
create temporary table f (name text primary key, id uuid, path text) on commit drop;
grant select, insert on f to authenticated;
create function pg_temp.file(p_name text) returns uuid language sql as $$ select id from f where name = p_name $$;
create function pg_temp.path(p_name text) returns text language sql as $$ select path from f where name = p_name $$;
-- Starts, stores and finalises a logo file for shop A as OA (caller must be OA, role authenticated).
create function pg_temp.upload(p_name text) returns void language plpgsql as $$
begin
  insert into f select p_name, (r ->> 'id')::uuid, r ->> 'storage_path'
    from (select public.start_shop_file(pg_temp.pid('A'), 'logo', 'image/png', 2000) r) x;
  perform pg_temp.put_object(pg_temp.path(p_name), 'image/png', 2000);
  perform public.finalize_shop_file(pg_temp.file(p_name));
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- D17: shop B's application carries a reviewed PNG logo, which becomes the shop photo on approval.
insert into f values ('app_logo', gen_random_uuid(), pg_temp.uid('OB')::text || '/' || gen_random_uuid()::text || '.png');
select pg_temp.put_object(pg_temp.path('app_logo'), 'image/png', 1500);
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
  size_bytes, review_state, pending_expires_at, uploaded_at)
values (pg_temp.app('B'), pg_temp.uid('OB'), 'logo', pg_temp.path('app_logo'), 'image/png', 1500, 1500, 'uploaded', now(), now());
update public.partner_documents set verified_at = now() where application_id = pg_temp.app('B');

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('A'), 'approved', null);
select public.review_partner_application(pg_temp.app('B'), 'approved', null);

-- ---------------------------------------------------------------------------------------------
-- Grants and shape
-- ---------------------------------------------------------------------------------------------
reset role;
select ok(has_function_privilege('authenticated', 'public.my_shop_logo_files(uuid)', 'execute'), 'authenticated may execute');
select ok(not has_function_privilege('anon', 'public.my_shop_logo_files(uuid)', 'execute'), 'anon may not execute');
select ok(not has_function_privilege('service_role', 'public.my_shop_logo_files(uuid)', 'execute'), 'service_role may not execute');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where proname = 'my_shop_logo_files'),
  'security definer with an empty search_path');

-- ---------------------------------------------------------------------------------------------
-- Owner: no logo, pending, withdrawn, rejected, approved
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OA');
select is(pg_temp.logos('A'), '{"current": null, "pending": null}'::jsonb, 'no logo yet: both null');
select pg_temp.upload('l1');
select lives_ok(format($$ select public.request_shop_change(%L, 'logo', '{}', 'New logo', %L) $$, pg_temp.pid('A'), pg_temp.file('l1')), 'request a logo change');
select is(pg_temp.logos('A') #>> '{pending,path}', pg_temp.path('l1'), 'the pending logo path is returned');
select is(pg_temp.logos('A') -> 'current', 'null'::jsonb, 'no current logo while the change is pending');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents' and name = pg_temp.logos('A') #>> '{pending,path}'),
  1, 'the owner''s session can read the returned object (so it can sign the link)');
select lives_ok(format($$ select public.withdraw_shop_change(%L) $$, pg_temp.req('A')), 'withdraw it');
select is(pg_temp.logos('A') -> 'pending', 'null'::jsonb, 'a withdrawn change is not pending');

select pg_temp.upload('l2');
select public.request_shop_change(pg_temp.pid('A'), 'logo', '{}', 'Second try', pg_temp.file('l2'));
select pg_temp.as_user('RV');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'reject', 'Photo is blurred') $$, pg_temp.req('A')), 'staff reject it');
select pg_temp.as_user('OA');
select is(pg_temp.logos('A'), '{"current": null, "pending": null}'::jsonb, 'a rejected change: still no logo');

select pg_temp.upload('l3');
select public.request_shop_change(pg_temp.pid('A'), 'logo', '{}', 'Third try', pg_temp.file('l3'));
select pg_temp.as_user('RV');
select public.admin_decide_shop_change(pg_temp.req('A'), 'approve', null);
select pg_temp.as_user('OA');
select is(pg_temp.logos('A') #>> '{current,path}', pg_temp.path('l3'), 'after approval the new file is current');
select is(pg_temp.logos('A') -> 'pending', 'null'::jsonb, 'and nothing is pending');

-- ---------------------------------------------------------------------------------------------
-- Not intact, other users
-- ---------------------------------------------------------------------------------------------
reset role;
update storage.objects set version = gen_random_uuid()::text where name = pg_temp.path('l3');
set local role authenticated;
select pg_temp.as_user('OA');
select is(pg_temp.logos('A') -> 'current', 'null'::jsonb, 'a replaced object (version changed) is not returned');
select pg_temp.as_user('NX');
select throws_ok(format($$ select public.my_shop_logo_files(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'another user gets not_found');
select set_config('request.jwt.claims', '', true);
select throws_ok(format($$ select public.my_shop_logo_files(%L) $$, pg_temp.pid('A')), 'P0001', 'not_authenticated', 'no session: not_authenticated');

-- ---------------------------------------------------------------------------------------------
-- D17 carried-over logo, paused, suspended
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('OB');
select is(pg_temp.logos('B') #>> '{current,path}', pg_temp.path('app_logo'), 'the carried-over application logo is current');
select pg_temp.as_user('RV');
select public.admin_decide_shop_profile(pg_temp.pid('B'), 'pause', 'Complaint under review');
select pg_temp.as_user('OB');
select is(pg_temp.logos('B') #>> '{current,path}', pg_temp.path('app_logo'), 'a paused shop still gets its logo');
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('B'), 'suspended', 'Investigation');
select pg_temp.as_user('OB');
select throws_ok(format($$ select public.my_shop_logo_files(%L) $$, pg_temp.pid('B')), 'P0001', 'not_found', 'a suspended shop gets not_found');

select * from finish();
rollback;
