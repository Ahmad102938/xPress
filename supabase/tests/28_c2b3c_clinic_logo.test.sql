-- C2b-3c (docs/specs/clinic-c2b3c-logo.md §5): clinic logo upload, HCQ review and the public read (approved,
-- intact logo of a listed clinic only). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f1a00000-0000-4000-8000-000000000001', 'f1b00000-0000-4000-8000-000000000001', 'c2b3c.s1@example.test', true),
  ('OC', 'f1a00000-0000-4000-8000-000000000011', 'f1b00000-0000-4000-8000-000000000011', 'c2b3c.oc@example.test', true),
  ('AD', 'f1a00000-0000-4000-8000-000000000012', 'f1b00000-0000-4000-8000-000000000012', 'c2b3c.ad@example.test', true),
  ('AX', 'f1a00000-0000-4000-8000-000000000013', 'f1b00000-0000-4000-8000-000000000013', 'c2b3c.ax@example.test', true),
  ('OD', 'f1a00000-0000-4000-8000-000000000014', 'f1b00000-0000-4000-8000-000000000014', 'c2b3c.od@example.test', true),
  ('UN', 'f1a00000-0000-4000-8000-000000000015', 'f1b00000-0000-4000-8000-000000000015', 'c2b3c.un@example.test', false),
  ('OS', 'f1a00000-0000-4000-8000-000000000016', 'f1b00000-0000-4000-8000-000000000016', 'c2b3c.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2b3c ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3c ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';
insert into u values
  ('RV', 'f1a00000-0000-4000-8000-000000000021', 'f1b00000-0000-4000-8000-000000000021', 'c2b3c.rv@example.test', true),
  ('SR', 'f1a00000-0000-4000-8000-000000000022', 'f1b00000-0000-4000-8000-000000000022', 'c2b3c.sr@example.test', true);
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('RV', 'SR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('RV', 'SR');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3c ' || name, 'active' from u where name in ('RV', 'SR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'RV' then 'clinic_reviewer' else 'shop_reviewer' end from u where name in ('RV', 'SR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('RV', 'SR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f1c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2B3C-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f1c00000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2B3C-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f1c00000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2B3C-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2b3c Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196700000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2b3c.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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


create temporary table f (name text primary key, id uuid, path text) on commit drop;
grant all on f to authenticated;
create function pg_temp.store(p_name text, p_mime text, p_size integer) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name, metadata, version)
  select 'partner-documents', path, jsonb_build_object('mimetype', p_mime, 'size', p_size), 'v1' from f where name = p_name $$;
create function pg_temp.fid(p_name text) returns uuid language sql as $$ select id from f where name = p_name $$;
create function pg_temp.req() returns uuid language sql security definer as $$
  select id from public.clinic_change_requests where kind = 'logo' and status = 'pending' order by requested_at desc limit 1 $$;
create function pg_temp.logo(p_name text) returns jsonb language sql security definer as $$
  select public.directory_logo((select reference from public.partner_listings where application_id = (select id from apps where name = p_name))) $$;
grant execute on all functions in schema pg_temp to authenticated;

update public.partners set profile_state = 'approved' where partner_type = 'clinic';
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, 'clinic_registration_certificate', u.id::text || '/c2b3c-' || a.name || '.pdf', 'application/pdf', 100, 100,
  'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner where a.ptype = 'clinic';
update public.partner_documents set verified_at = now() where application_id in (select id from apps);

set local role authenticated;
select pg_temp.as_user('OC');
select public.clinic_invite_member(pg_temp.app('C'), 'c2b3c.ad@example.test');
select pg_temp.as_user('AD');
select public.respond_clinic_invite(pg_temp.member('c2b3c.ad@example.test'), true);

select throws_ok(format('select public.start_clinic_logo(%L, ''application/pdf'', 1000)', pg_temp.app('C')), 'P0001', 'invalid_file', 'a PDF is not a logo');
select throws_ok(format('select public.start_clinic_logo(%L, ''image/png'', 3000000)', pg_temp.app('C')), 'P0001', 'invalid_file', 'over 2 MB is refused');
insert into f select 'A', (r ->> 'id')::uuid, r ->> 'storage_path' from (select public.start_clinic_logo(pg_temp.app('C'), 'image/png', 1000) r) x;
select ok(pg_temp.fid('A') is not null, 'a clinic admin starts a logo upload');
select throws_ok(format('select public.finalize_clinic_logo(%L, %L)', pg_temp.app('C'), pg_temp.fid('A')), 'P0001', 'upload_missing', 'finalize needs the stored object');
reset role;
select pg_temp.store('A', 'image/jpeg', 1000);
set local role authenticated;
select pg_temp.as_user('AD');
select throws_ok(format('select public.finalize_clinic_logo(%L, %L)', pg_temp.app('C'), pg_temp.fid('A')), 'P0001', 'invalid_file', 'a MIME that differs from the declared one is refused');
reset role;
update storage.objects set metadata = jsonb_build_object('mimetype', 'image/png', 'size', 1000) where name = (select path from f where name = 'A');
set local role authenticated;
select pg_temp.as_user('AD');
select lives_ok(format('select public.finalize_clinic_logo(%L, %L)', pg_temp.app('C'), pg_temp.fid('A')), 'the upload is confirmed');
select pg_temp.as_user('OC');
select throws_ok(format('select public.finalize_clinic_logo(%L, %L)', pg_temp.app('C'), pg_temp.fid('A')), 'P0001', 'not_found', 'only the uploader finalizes');
select is(public.my_clinic_logo_files(pg_temp.app('C')) ->> 'current', null, 'no current logo yet');
select lives_ok(format('select public.request_clinic_change(%L, ''logo'', jsonb_build_object(''file_id'', %L))', pg_temp.app('C'), pg_temp.fid('A')),
  'the owner requests the logo uploaded by the admin');
select is(public.my_clinic_logo_files(pg_temp.app('C')) -> 'pending' ->> 'path', (select path from f where name = 'A'), 'every member can preview the pending logo');
select throws_ok(format('select public.request_clinic_change(%L, ''logo'', ''{"file_id":"nope"}'')', pg_temp.app('C')), '22023', 'invalid_field:file_id', 'a bad file id is refused');
select throws_ok(format('select public.discard_clinic_logo(%L, %L)', pg_temp.app('C'), pg_temp.fid('A')), 'P0001', 'not_editable', 'a logo on a pending request cannot be discarded');
select ok(public.clinic_logo_readable((select path from f where name = 'A')), 'the owner (not the uploader) may read the logo file');
select pg_temp.as_user('OD');
select ok(not public.clinic_logo_readable((select path from f where name = 'A')), 'another clinic''s owner may not');
select throws_ok(format('select public.request_clinic_change(%L, ''logo'', jsonb_build_object(''file_id'', %L))', pg_temp.app('D'), pg_temp.fid('A')),
  'P0001', 'invalid_file', 'another clinic cannot use this file');
select throws_ok(format('select public.my_clinic_logo_files(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'another clinic cannot preview it');

-- Staff
select pg_temp.as_user('SR');
select throws_ok(format('select public.admin_open_clinic_logo(%L)', pg_temp.req()), 'P0001', 'not_authorised', 'a shop reviewer cannot open it');
select pg_temp.as_user('RV');
select is(public.admin_open_clinic_logo(pg_temp.req()), (select path from f where name = 'A'), 'a clinic reviewer opens it (audited)');
select ok(public.shop_file_staff_readable((select path from f where name = 'A')), 'and may now read the object for 2 minutes');
reset role;
select is(pg_temp.logo('C'), null, 'nothing is public before approval');
update storage.objects set version = 'v2' where name = (select path from f where name = 'A');
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req()), 'P0001', 'stale_request', 'a replaced object cannot be approved');
reset role;
update public.shop_files set object_version = 'v2' where id = pg_temp.fid('A');
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_decide_clinic_change(%L, ''approve'', null)', pg_temp.req()), 'the reviewer approves the logo');
reset role;
select is(public.partner_listing_reasons(pg_temp.app('C')), '{}'::text[], 'the clinic is listed');
select is(pg_temp.logo('C') ->> 'mime', 'image/png', 'the approved logo of a listed clinic is served with its declared type');
select is(public.directory_row(pg_temp.app('C'), false) ->> 'logo', left(pg_temp.fid('A')::text, 8), 'the directory row carries the logo key');
select ok((select licence_number from public.clinic_profiles c join public.partners p on p.id = c.partner_id where p.application_id = pg_temp.app('C')) is not null,
  'approving a logo leaves the licence untouched');
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at)
select id, 'partner_listing', 'draft-2026-11', false, 'email', now() + interval '1 second' from u where name = 'OC';
select is(pg_temp.logo('C'), null, 'an unlisted clinic''s logo is not served');

select * from finish();
rollback;
