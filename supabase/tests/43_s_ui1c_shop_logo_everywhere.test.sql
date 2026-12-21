-- S-UI1c shop logo everywhere (docs/specs/shop-logo-everywhere.md §3.1, §4): the public directory logo and row key
-- for listed shops, admin_shop_logo, and the staff storage read of the current logo only (no audit).
-- Synthetic users and fake objects only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e7000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'sui1c.s1@example.test'),
  ('RV', 'e7000000-0000-4000-8000-000000000002', 'e8000000-0000-4000-8000-000000000002', 'sui1c.rv@example.test'),
  ('RC', 'e7000000-0000-4000-8000-000000000003', 'e8000000-0000-4000-8000-000000000003', 'sui1c.rc@example.test'),
  ('OA', 'e7000000-0000-4000-8000-000000000011', 'e8000000-0000-4000-8000-000000000011', 'sui1c.oa@example.test'),
  ('OB', 'e7000000-0000-4000-8000-000000000012', 'e8000000-0000-4000-8000-000000000012', 'sui1c.ob@example.test'),
  ('NX', 'e7000000-0000-4000-8000-000000000013', 'e8000000-0000-4000-8000-000000000013', 'sui1c.nx@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'S-UI1c ' || name, 'active' from u where name in ('S1', 'RV', 'RC');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'RV' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'RC');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'RC');
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OA', 'OB');

create temporary table apps (name text primary key, id uuid, owner text) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A', 'f7000000-0000-4000-8000-000000000001', 'OA'),
  ('B', 'f7000000-0000-4000-8000-000000000002', 'OB');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, city, state_code, pincode, type_details)
select a.id, u.id, 'shop', 'submitted', now() - interval '1 day', 1, 'Logo Everywhere ' || a.name,
  '+9198200000' || lpad(row_number() over (order by a.name)::text, 2, '0'), 'logoe.' || lower(a.name) || '@example.test',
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

create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = pg_temp.app(p_name) $$;
create function pg_temp.dlogo(p_name text) returns text language sql security definer as $$
  select public.directory_logo(pg_temp.ref(p_name)) ->> 'path' $$;
create function pg_temp.drow(p_name text) returns text language sql security definer as $$
  select public.directory_row(pg_temp.app(p_name), false) ->> 'logo' $$;
create function pg_temp.opened(p_file uuid) returns int language sql security definer as $$
  select count(*)::int from public.audit_log where action = 'shop_file.opened' and subject_id = p_file $$;
create function pg_temp.reads(p_path text) returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'partner-documents' and name = p_path $$;
grant execute on all functions in schema pg_temp to authenticated;
grant select on u, apps, f to service_role;
grant execute on all functions in schema pg_temp to service_role;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('A'), 'approved', null);
select public.review_partner_application(pg_temp.app('B'), 'approved', null);
reset role;
update public.partners set profile_state = 'approved', state_changed_at = now() where application_id in (select id from apps);

-- Shop A: an approved logo (l1) and a pending one (l2).
set local role authenticated;
select pg_temp.as_user('OA');
select pg_temp.upload('l1');
select public.request_shop_change(pg_temp.pid('A'), 'logo', '{}', 'Signboard', pg_temp.file('l1'));
select pg_temp.as_user('RV');
select public.admin_decide_shop_change(pg_temp.req('A'), 'approve', null);
select pg_temp.as_user('OA');
select pg_temp.upload('l2');
select public.request_shop_change(pg_temp.pid('A'), 'logo', '{}', 'Newer signboard', pg_temp.file('l2'));
reset role;

-- ---------------------------------------------------------------------------------------------
-- Grants and policy
-- ---------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.admin_shop_logo(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_shop_logo(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.admin_shop_logo(uuid)', 'execute'), 'admin_shop_logo: authenticated only');
select ok(has_function_privilege('authenticated', 'public.shop_logo_staff_readable(text)', 'execute')
  and not has_function_privilege('anon', 'public.shop_logo_staff_readable(text)', 'execute'), 'shop_logo_staff_readable: authenticated only');
select ok(has_function_privilege('service_role', 'public.directory_logo(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.directory_logo(text)', 'execute'), 'directory_logo: still service_role only');
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and policyname = 'shop_logo_read_staff' and cmd = 'SELECT'), 'the staff logo read policy exists');

-- ---------------------------------------------------------------------------------------------
-- Public directory
-- ---------------------------------------------------------------------------------------------
set local role service_role;
select is(pg_temp.dlogo('A'), pg_temp.path('l1'), 'a listed shop: its approved logo (never the pending one)');
select is(pg_temp.drow('A'), left(pg_temp.file('l1')::text, 8), 'the shop row carries the logo cache key');
select is(pg_temp.dlogo('B'), pg_temp.path('app_logo'), 'the carried-over application logo is served once listed');
reset role;
update public.partner_listings set hidden_at = now(), hidden_reason = 'Phone number is not answered.', hidden_by = pg_temp.uid('S1') where application_id = pg_temp.app('A');
set local role service_role;
select is(pg_temp.dlogo('A'), null, 'a hidden shop: no logo');
reset role;
update public.partner_listings set hidden_at = null, hidden_reason = null, hidden_by = null where application_id = pg_temp.app('A');
update public.partners set profile_state = 'paused', state_before_pause = 'approved' where id = pg_temp.pid('A');
set local role service_role;
select is(pg_temp.dlogo('A'), null, 'a paused shop: no logo');
reset role;
update public.partners set profile_state = 'approved', state_before_pause = null where id = pg_temp.pid('A');
update public.shop_licences set expires_on = current_date - 1 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
set local role service_role;
select is(pg_temp.dlogo('A'), null, 'an expired drug licence: no logo');
reset role;
update public.shop_licences set expires_on = current_date + 400 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
update storage.objects set version = gen_random_uuid()::text where name = pg_temp.path('l1');
set local role service_role;
select is(pg_temp.dlogo('A'), null, 'a replaced object: no logo');
select is(pg_temp.drow('A'), null, 'and no cache key on the row');
reset role;
update storage.objects set version = (select object_version from public.shop_files where id = pg_temp.file('l1'))
  where name = pg_temp.path('l1');
set local role service_role;
select is(pg_temp.dlogo('A'), pg_temp.path('l1'), 'restored object: served again');

-- ---------------------------------------------------------------------------------------------
-- Admin: admin_shop_logo and the staff storage read
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RV');
select is(public.admin_shop_logo(pg_temp.pid('A')) ->> 'path', pg_temp.path('l1'), 'a shop reviewer gets the current logo');
select is(pg_temp.reads(pg_temp.path('l1')), 1, 'and may read that object without an audit row');
select is(pg_temp.reads(pg_temp.path('l2')), 0, 'but not the pending logo');
select is(pg_temp.opened(pg_temp.file('l1')), 0, 'nothing was audited for the inline logo');
select pg_temp.as_user('RC');
select throws_ok(format($$ select public.admin_shop_logo(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'a clinic reviewer gets not_found');
select is(pg_temp.reads(pg_temp.path('l1')), 0, 'and cannot read the logo object');
select pg_temp.as_user('NX');
select throws_ok(format($$ select public.admin_shop_logo(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'a non-staff user gets not_found');
select is(pg_temp.reads(pg_temp.path('l1')), 0, 'and cannot read the logo object');
reset role;
update public.app_settings set int_value = 1 where key = 'staff_mfa_required';
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_shop_logo(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'with MFA required an aal1 staff session is refused');
select is(pg_temp.reads(pg_temp.path('l1')), 0, 'and cannot read the logo object');
reset role;
update public.app_settings set int_value = 0 where key = 'staff_mfa_required';

select * from finish();
rollback;
