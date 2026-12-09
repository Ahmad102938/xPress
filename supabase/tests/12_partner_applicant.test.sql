-- A2 §8.5a admin_partner_applicant tests (docs/specs/admin-a2-review-queues.md, rev 4).
-- Synthetic users only (example.test emails). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

-- Fixtures (as postgres): S1 Super Admin, RV shop reviewer, CR clinic reviewer, AP applicant.
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e1000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'acct.s1@example.test'),
  ('RV', 'e1000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000002', 'acct.rv@example.test'),
  ('CR', 'e1000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000003', 'acct.cr@example.test'),
  ('AP', 'e1000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000004', 'acct.ap@example.test');
grant select on u to authenticated;

insert into auth.users (id, aud, role, email, email_confirmed_at, phone, phone_confirmed_at, raw_user_meta_data, created_at, updated_at, last_sign_in_at)
select id, 'authenticated', 'authenticated', email, now(),
       case when name = 'AP' then '919000000101' end, case when name = 'AP' then now() end,
       '{}', now() - interval '10 days', now(), now() - interval '1 hour'
from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
values (gen_random_uuid(), 'e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004',
        '{"sub": "e1000000-0000-4000-8000-000000000004"}', 'email', now(), now());
insert into public.profiles (id, full_name, email, phone) values
  ('e1000000-0000-4000-8000-000000000004', 'Test Applicant', 'acct.ap@example.test', '+919000000101');
insert into public.user_roles (user_id, role) values ('e1000000-0000-4000-8000-000000000004', 'patient');
insert into public.consents (user_id, consent_type, document_version, granted, source, created_at) values
  ('e1000000-0000-4000-8000-000000000004', 'terms_privacy', 'old-1', true, 'email', now() - interval '9 days'),
  ('e1000000-0000-4000-8000-000000000004', 'terms_privacy', 'v-2', true, 'email', now() - interval '2 days'),
  ('e1000000-0000-4000-8000-000000000004', 'partner_agreement', 'pa-1', true, 'partner_onboarding', now() - interval '1 day'),
  ('e1000000-0000-4000-8000-000000000004', 'marketing', 'm-1', true, 'profile', now() - interval '1 day');

insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'Staff ' || name, 'active' from u where name in ('S1', 'RV', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select u.id, r.role_key from u join (values ('S1', 'super_admin'), ('RV', 'shop_reviewer'), ('CR', 'clinic_reviewer')) r(name, role_key) on r.name = u.name;
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'RV', 'CR');

-- The current shop application, an earlier rejected shop one, a rejected clinic one, and a draft.
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, reviewed_at, business_name) values
  ('f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000004', 'shop', 'submitted', now() - interval '1 day', null, 'Current Shop'),
  ('f1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000004', 'shop', 'rejected', now() - interval '8 days', now() - interval '7 days', 'Old Shop'),
  ('f1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000004', 'clinic', 'rejected', now() - interval '6 days', now() - interval '5 days', 'Old Clinic'),
  ('f1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004', 'shop', 'rejected', null, now(), 'Withdrawn Draft');
insert into public.partner_documents (id, application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
values ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000004', 'drug_licence',
        'e1000000-0000-4000-8000-000000000004/f2000000-0000-4000-8000-000000000001.pdf', 'application/pdf', 10, 10, 'uploaded', now() + interval '1 hour', now());

-- Journey rows: three by the applicant, one by staff (must not appear), one secret key (nulled).
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at) values
  ('e1000000-0000-4000-8000-000000000004', 'partner_application.created', 'partner_application', 'f1000000-0000-4000-8000-000000000001', '{"type": "shop"}', now() - interval '30 hours'),
  ('e1000000-0000-4000-8000-000000000004', 'partner_document.uploaded', 'partner_document', 'f2000000-0000-4000-8000-000000000001', '{"doc_type": "drug_licence"}', now() - interval '29 hours'),
  ('e1000000-0000-4000-8000-000000000004', 'partner_application.submitted', 'partner_application', 'f1000000-0000-4000-8000-000000000001', '{"secret": "ABCDE1234F"}', now() - interval '24 hours'),
  ('e1000000-0000-4000-8000-000000000002', 'partner_application.viewed', 'partner_application', 'f1000000-0000-4000-8000-000000000001', '{"round": 1}', now() - interval '1 hour');

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.acct(p_id uuid) returns jsonb language sql as $$ select public.admin_partner_applicant(p_id) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('RV');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.acct('f1000000-0000-4000-8000-000000000001')) k),
  array['account', 'consents', 'journey', 'other_applications'], 'exact top-level keys');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'account') k),
  array['account_created_at', 'email', 'email_verified', 'full_name', 'last_sign_in_at', 'phone', 'phone_verified', 'preferred_language', 'sign_in_methods'],
  'account keys: never the user id');
select is(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'account' ->> 'full_name', 'Test Applicant', 'full name from the profile');
select is((pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'account' ->> 'email_verified')::boolean, true, 'email verification flag');
select is(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'account' ->> 'phone', '+919000000101', 'phone from the profile');
select is(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'account' -> 'sign_in_methods', '["email"]'::jsonb, 'sign-in methods from identities');
select is((select array_agg(c ->> 'consent_type' || ':' || (c ->> 'document_version') order by c ->> 'consent_type')
  from jsonb_array_elements(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'consents') c),
  array['partner_agreement:pa-1', 'terms_privacy:v-2'], 'latest terms and partner consents; never marketing');
select is((select array_agg(j ->> 'action') from jsonb_array_elements(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'journey') j),
  array['partner_application.created', 'partner_document.uploaded', 'partner_application.submitted'], 'journey: the applicant''s own steps, oldest first, no staff rows');
select ok(pg_temp.acct('f1000000-0000-4000-8000-000000000001')::text !~ 'ABCDE1234F', 'journey metadata keeps only allow-listed values');
select is((select array_agg(o ->> 'id') from jsonb_array_elements(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'other_applications') o),
  array['f1000000-0000-4000-8000-000000000002'], 'other applications: only types the reviewer can read; never a withdrawn draft');
select ok(pg_temp.acct('f1000000-0000-4000-8000-000000000001')::text !~* 'patient', 'nothing about the patient side of the account');
select throws_ok($$ select public.admin_partner_applicant('f1000000-0000-4000-8000-0000000000ff') $$, 'P0001', 'not_found', 'missing id: not_found');
select throws_ok($$ select public.admin_partner_applicant('f1000000-0000-4000-8000-000000000004') $$, 'P0001', 'not_found', 'withdrawn draft: not_found');
select pg_temp.as_user('CR');
select throws_ok($$ select public.admin_partner_applicant('f1000000-0000-4000-8000-000000000001') $$, 'P0001', 'not_found', 'another type: the same not_found');
select pg_temp.as_user('S1');
select is(jsonb_array_length(pg_temp.acct('f1000000-0000-4000-8000-000000000001') -> 'other_applications'), 2, 'a Super Admin sees other applications of every type');
select pg_temp.as_user('AP');
select throws_ok($$ select public.admin_partner_applicant('f1000000-0000-4000-8000-000000000001') $$, 'P0001', 'not_found', 'the applicant (not staff) cannot call it');

select * from finish();
rollback;
