-- C1 owner listing status (docs/specs/clinic-c1-truthful-workspace.md §4, §7): owner reads for an
-- approved clinic and doctor, exact keys, reasons mirror partner_listing_reasons, hidden listing, every
-- miss is the same not_found (foreign, unknown, unapproved, suspended, shop), anon refused. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'ec000000-0000-4000-8000-000000000001', 'ed000000-0000-4000-8000-000000000001', 'c1.s1@example.test'),
  ('OC', 'ec000000-0000-4000-8000-000000000011', 'ed000000-0000-4000-8000-000000000011', 'c1.oc@example.test'),
  ('OD', 'ec000000-0000-4000-8000-000000000012', 'ed000000-0000-4000-8000-000000000012', 'c1.od@example.test'),
  ('OS', 'ec000000-0000-4000-8000-000000000013', 'ed000000-0000-4000-8000-000000000013', 'c1.os@example.test'),
  ('OP', 'ec000000-0000-4000-8000-000000000014', 'ed000000-0000-4000-8000-000000000014', 'c1.op@example.test'),
  ('OX', 'ec000000-0000-4000-8000-000000000015', 'ed000000-0000-4000-8000-000000000015', 'c1.ox@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C1 ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'ee000000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'ee000000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Cone","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"C1-REG-D","state_medical_council":"MP","consult_mode":"online"}'),
  ('S', 'ee000000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C1-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD'))),
  ('P', 'ee000000-0000-4000-8000-000000000004', 'OP', 'clinic',
   '{"clinic_registration_number":"C1-CL-P","owner_admin_name":"Test Admin","applicant_is_owner":true}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C1 Test ' || a.name, '+9196100000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c1-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner where a.ptype <> 'shop';
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD', 'OS', 'OP');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partner_listings where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.reasons(p_name text) returns jsonb language sql security definer as $$
  select to_jsonb(public.partner_listing_reasons((select id from apps where name = p_name))) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps where name in ('C', 'D', 'S', 'P');
reset role;
-- P is suspended after approval.
set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(pg_temp.app('P'), 'suspended', 'C1 test suspension');
reset role;

-- Owner reads
set local role authenticated;
select pg_temp.as_user('OC');
select is((select array_agg(k order by k) from jsonb_object_keys(public.my_listing_status(pg_temp.app('C'))) k),
  array['listed', 'on_map', 'reasons', 'reference', 'type'], 'exactly the five keys, no coordinates or contact data');
select is(public.my_listing_status(pg_temp.app('C')) ->> 'reference', pg_temp.ref('C'), 'clinic owner gets the CLN- reference');
select is(public.my_listing_status(pg_temp.app('C')) ->> 'type', 'clinic', 'type is clinic');
select is(public.my_listing_status(pg_temp.app('C')) -> 'reasons', pg_temp.reasons('C'), 'reasons equal partner_listing_reasons');
select is((public.my_listing_status(pg_temp.app('C')) ->> 'listed')::boolean,
  jsonb_array_length(pg_temp.reasons('C')) = 0, 'listed follows the reasons');
select pg_temp.as_user('OD');
select matches(public.my_listing_status(pg_temp.app('D')) ->> 'reference', '^DOC-', 'doctor owner gets the DOC- reference');
select is((public.my_listing_status(pg_temp.app('D')) ->> 'on_map')::boolean, false, 'a doctor is never on the map');
reset role;

-- Hidden listing
update public.partner_listings set hidden_at = now(), hidden_reason = 'C1 test', hidden_by = (select id from u where name = 'S1') where application_id = pg_temp.app('C');
set local role authenticated;
select pg_temp.as_user('OC');
select ok(public.my_listing_status(pg_temp.app('C')) -> 'reasons' ? 'hidden', 'a hidden listing reports hidden');
select is((public.my_listing_status(pg_temp.app('C')) ->> 'listed')::boolean, false, 'a hidden listing is not listed');

-- Misses: all the same not_found
select pg_temp.as_user('OX');
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'someone else''s clinic: not_found');
select throws_ok($$ select public.my_listing_status('ee000000-0000-4000-8000-0000000000ff') $$, 'P0001', 'not_found', 'unknown id: not_found');
select pg_temp.as_user('OS');
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('S')), 'P0001', 'not_found', 'a shop (own, approved): not_found');
select pg_temp.as_user('OP');
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('P')), 'P0001', 'not_found', 'own suspended clinic: not_found');
select set_config('request.jwt.claims', '', true);
select throws_ok(format('select public.my_listing_status(%L)', pg_temp.app('C')), 'P0001', 'not_authenticated', 'no user: not_authenticated');
reset role;
set local role anon;
select throws_ok(format('select public.my_listing_status(%L)', 'ee000000-0000-4000-8000-000000000001'), '42501', null, 'anon cannot execute');
reset role;
select ok(not has_function_privilege('service_role', 'public.my_listing_status(uuid)', 'execute'), 'service_role cannot execute');

select * from finish();
rollback;
