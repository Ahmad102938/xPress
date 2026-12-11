-- A2 partner review tests (docs/specs/admin-a2-review-queues.md §11.1).
-- Synthetic users only (example.test emails). Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;

select plan(96);

-- ---------------------------------------------------------------------------------------------
-- Fixtures (as postgres). Recipe as A1 (admin-foundation §13.1): auth user -> auth session ->
-- staff member -> roles -> staff session -> JWT claims with session_id.
--   S1 Super Admin   RV Medical Shop Admin   VW shop read only (test role)   CR Clinic Admin
--   DE deactivated shop reviewer   SA shop reviewer who is also an applicant   PT patient
--   O1..O9 applicants (one active application each)
-- ---------------------------------------------------------------------------------------------
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'review.s1@example.test'),
  ('RV', 'a1000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000002', 'review.rv@example.test'),
  ('VW', 'a1000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000003', 'review.vw@example.test'),
  ('CR', 'a1000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-000000000004', 'review.cr@example.test'),
  ('DE', 'a1000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000005', 'review.de@example.test'),
  ('SA', 'a1000000-0000-4000-8000-000000000006', 'a2000000-0000-4000-8000-000000000006', 'review.sa@example.test'),
  ('PT', 'a1000000-0000-4000-8000-000000000007', 'a2000000-0000-4000-8000-000000000007', 'review.pt@example.test'),
  ('O1', 'a1000000-0000-4000-8000-000000000011', 'a2000000-0000-4000-8000-000000000011', 'review.o1@example.test'),
  ('O2', 'a1000000-0000-4000-8000-000000000012', 'a2000000-0000-4000-8000-000000000012', 'review.o2@example.test'),
  ('O3', 'a1000000-0000-4000-8000-000000000013', 'a2000000-0000-4000-8000-000000000013', 'review.o3@example.test'),
  ('O4', 'a1000000-0000-4000-8000-000000000014', 'a2000000-0000-4000-8000-000000000014', 'review.o4@example.test'),
  ('O5', 'a1000000-0000-4000-8000-000000000015', 'a2000000-0000-4000-8000-000000000015', 'review.o5@example.test'),
  ('O6', 'a1000000-0000-4000-8000-000000000016', 'a2000000-0000-4000-8000-000000000016', 'review.o6@example.test'),
  ('O7', 'a1000000-0000-4000-8000-000000000017', 'a2000000-0000-4000-8000-000000000017', 'review.o7@example.test'),
  ('O8', 'a1000000-0000-4000-8000-000000000018', 'a2000000-0000-4000-8000-000000000018', 'review.o8@example.test'),
  ('O9', 'a1000000-0000-4000-8000-000000000019', 'a2000000-0000-4000-8000-000000000019', 'review.o9@example.test');
grant select on u to authenticated;

insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
-- A fresh RV session that is NOT registered as a staff session.
insert into auth.sessions (id, user_id, created_at, updated_at)
values ('a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', now(), now());
insert into public.user_roles (user_id, role) values ('a1000000-0000-4000-8000-000000000007', 'patient');

insert into public.staff_roles (key, label, description, sort_order)
values ('test_shop_viewer', 'Test shop viewer', 'Test only: partner.shop.read.', 98);
insert into public.staff_role_permissions values ('test_shop_viewer', 'partner.shop.read');

insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'Staff ' || name, case when name = 'DE' then 'deactivated'::public.staff_status else 'active' end
from u where name in ('S1', 'RV', 'VW', 'CR', 'DE', 'SA');
insert into public.staff_role_assignments (user_id, role_key)
select u.id, r.role_key from u join (values
  ('S1', 'super_admin'), ('RV', 'shop_reviewer'), ('VW', 'test_shop_viewer'), ('CR', 'clinic_reviewer'),
  ('DE', 'shop_reviewer'), ('SA', 'shop_reviewer')
) r(name, role_key) on r.name = u.name;
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'VW', 'CR', 'DE', 'SA');

create temporary table apps (name text primary key, id uuid) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A_REV', 'b1000000-0000-4000-8000-000000000001'),
  ('A_SUB', 'b1000000-0000-4000-8000-000000000002'),
  ('SELF',  'b1000000-0000-4000-8000-000000000003'),
  ('A_CHG', 'b1000000-0000-4000-8000-000000000004'),
  ('A_APR', 'b1000000-0000-4000-8000-000000000005'),
  ('A_REJ', 'b1000000-0000-4000-8000-000000000006'),
  ('A_WD',  'b1000000-0000-4000-8000-000000000007'),
  ('A_DRAFT', 'b1000000-0000-4000-8000-000000000008'),
  ('A_WDD', 'b1000000-0000-4000-8000-000000000009'),
  ('C_SUB', 'b1000000-0000-4000-8000-00000000000a');

insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, reviewed_at, reviewed_by, review_round, business_name, city)
values
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000011', 'shop', 'under_review', now() - interval '3 days', now() - interval '1 hour', 'a1000000-0000-4000-8000-000000000002', 1, 'Rao Medicals', 'Indore'),
  ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000012', 'shop', 'submitted', now() - interval '2 days', null, null, 2, 'Alpha Pharma', 'Bhopal'),
  ('b1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000006', 'shop', 'submitted', now() - interval '1 day', null, null, 1, 'Staff Own Shop', 'Sagar'),
  ('b1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000013', 'shop', 'needs_changes', now() - interval '5 days', now() - interval '4 days', 'a1000000-0000-4000-8000-000000000002', 1, 'Change Me Store', 'Ujjain'),
  ('b1000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000014', 'shop', 'approved', now() - interval '8 days', now() - interval '6 days', 'a1000000-0000-4000-8000-000000000002', 1, 'Approved Chemist', 'Bhopal'),
  ('b1000000-0000-4000-8000-000000000006', 'a1000000-0000-4000-8000-000000000015', 'shop', 'rejected', now() - interval '7 days', now() - interval '2 days', 'a1000000-0000-4000-8000-000000000002', 1, 'Rejected Store', 'Rewa'),
  ('b1000000-0000-4000-8000-000000000007', 'a1000000-0000-4000-8000-000000000016', 'shop', 'rejected', now() - interval '9 days', now() - interval '1 day', null, 1, 'Withdrawn Store', 'Satna'),
  ('b1000000-0000-4000-8000-000000000008', 'a1000000-0000-4000-8000-000000000017', 'shop', 'draft', null, null, null, 0, 'Draft Store', 'Bhopal'),
  ('b1000000-0000-4000-8000-000000000009', 'a1000000-0000-4000-8000-000000000018', 'shop', 'rejected', null, now(), null, 0, 'Withdrawn Draft', 'Bhopal'),
  ('b1000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-000000000019', 'clinic', 'submitted', now() - interval '2 days', null, null, 1, 'City Clinic', 'Bhopal');
update public.partner_applications set pan = 'ABCDE1234F', gstin = '23ABCDE1234F1Z8'
where id = 'b1000000-0000-4000-8000-000000000002';

insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id, reason, withdrawn) values
  ('b1000000-0000-4000-8000-000000000004', 1, 'under_review', 'needs_changes', 'a1000000-0000-4000-8000-000000000002', 'Fix the PAN', false),
  ('b1000000-0000-4000-8000-000000000007', 1, 'needs_changes', 'rejected', 'a1000000-0000-4000-8000-000000000016', null, true);
insert into public.partner_review_items (application_id, review_round, target_type, target_key, partner_note)
values ('b1000000-0000-4000-8000-000000000002', 1, 'section', 'pan', 'Re-enter the PAN');

create temporary table docs (name text primary key, id uuid, path text) on commit drop;
grant select on docs to authenticated;
insert into docs values
  ('D_UP',    'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000012/c1000000-0000-4000-8000-000000000001.pdf'),
  ('D_NR',    'c1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000012/c1000000-0000-4000-8000-000000000002.pdf'),
  ('D_PEND',  'c1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000012/c1000000-0000-4000-8000-000000000003.pdf'),
  ('D_DEL',   'c1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000012/c1000000-0000-4000-8000-000000000004.pdf'),
  ('D_DRAFT', 'c1000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000017/c1000000-0000-4000-8000-000000000005.pdf'),
  ('D_CLIN',  'c1000000-0000-4000-8000-000000000006', 'a1000000-0000-4000-8000-000000000019/c1000000-0000-4000-8000-000000000006.pdf');
insert into public.partner_documents (id, application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at, deleted_at)
select d.id, a.id, a.owner_user_id, t.doc_type, d.path, 'application/pdf', 100, 100, t.state::public.partner_document_state, now() + interval '1 hour', now(), t.deleted
from docs d
join (values
  ('D_UP', 'A_SUB', 'drug_licence', 'uploaded', null::timestamptz),
  ('D_NR', 'A_SUB', 'shop_registration', 'needs_replacement', null),
  ('D_PEND', 'A_SUB', 'logo', 'pending_check', null),
  ('D_DEL', 'A_SUB', 'id_proof', 'uploaded', now()),
  ('D_DRAFT', 'A_DRAFT', 'drug_licence', 'uploaded', null),
  ('D_CLIN', 'C_SUB', 'clinic_registration_certificate', 'uploaded', null)
) t(name, app, doc_type, state, deleted) on t.name = d.name
join apps ap on ap.name = t.app
join public.partner_applications a on a.id = ap.id;
insert into storage.objects (bucket_id, name) select 'partner-documents', path from docs;

-- One existing note (written as postgres) for the append-only checks.
insert into public.partner_review_notes (id, application_id, author_id, body)
values ('d1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'Called the shop');

create function pg_temp.as_user(p_name text, p_sid uuid default null) returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', coalesce(p_sid, (select sid from u where name = p_name)))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.doc(p_name text) returns uuid language sql as $$ select id from docs where name = p_name $$;
create function pg_temp.path(p_name text) returns text language sql as $$ select path from docs where name = p_name $$;
create function pg_temp.queue_names(p_view text, p_search text default null) returns text[] language sql as $$
  select coalesce(array_agg(ap.name order by q.ord), '{}')
  from public.admin_partner_queue('shop', p_view, p_search) with ordinality as q(id, business_name, city, state_code, status, review_round, sort_at, picked_up_by_name, document_count, withdrawn, is_self, ord)
  join apps ap on ap.id = q.id;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Structure, grants, append-only (as postgres)
-- ---------------------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.partner_review_notes'::regclass), 'RLS is on for partner_review_notes');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'partner_review_notes' and grantee in ('anon', 'authenticated', 'service_role')),
  0, 'no API role has any privilege on partner_review_notes');
select throws_ok($$ update public.partner_review_notes set body = 'changed' $$, '42501', null, 'notes cannot be updated, even by the table owner');
select throws_ok($$ delete from public.partner_review_notes $$, '42501', null, 'notes cannot be deleted, even by the table owner');
select throws_ok($$ truncate public.partner_review_notes $$, '42501', null, 'notes cannot be truncated');
select is((select count(*)::int from public.app_settings where key in
  ('staff_reveals_per_hour', 'staff_document_opens_per_hour', 'staff_notes_per_hour', 'partner_view_audit_minutes') and not is_public),
  4, 'the four A2 settings exist and are not public');
select is(public.partner_allowed_transitions('draft'), '{}'::public.partner_application_status[], 'draft: no decision');
select is(public.partner_allowed_transitions('submitted'), '{under_review,needs_changes,approved,rejected}'::public.partner_application_status[], 'submitted: start review, changes, approve, reject');
select is(public.partner_allowed_transitions('under_review'), '{needs_changes,approved,rejected}'::public.partner_application_status[], 'under_review: changes, approve, reject');
select is(public.partner_allowed_transitions('needs_changes'), '{rejected}'::public.partner_application_status[], 'needs_changes: reject only');
select is(public.partner_allowed_transitions('approved'), '{suspended}'::public.partner_application_status[], 'approved: suspend only');
select is(public.partner_allowed_transitions('suspended'), '{approved,rejected}'::public.partner_application_status[], 'suspended: restore or reject');
select is(public.partner_allowed_transitions('rejected'), '{}'::public.partner_application_status[], 'rejected: no decision');

-- ---------------------------------------------------------------------------------------------
-- Queue (as RV)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RV');
select is(pg_temp.queue_names('hcq'), array['A_REV', 'A_SUB', 'SELF'], 'hcq: submitted and under review, longest wait first');
select is(pg_temp.queue_names('applicant'), array['A_CHG'], 'applicant: needs_changes');
select is(pg_temp.queue_names('approved'), array['A_APR'], 'approved view');
select is(pg_temp.queue_names('rejected'), array['A_WD', 'A_REJ'], 'rejected: newest decision first; withdrawn draft excluded');
select is(pg_temp.queue_names('suspended'), '{}'::text[], 'suspended view empty');
select is((select picked_up_by_name from public.admin_partner_queue('shop', 'hcq') where id = pg_temp.app('A_REV')), 'Staff RV', 'under review rows show who picked them up');
select is((select document_count from public.admin_partner_queue('shop', 'hcq') where id = pg_temp.app('A_SUB')), 2, 'document_count counts openable documents only');
select is((select withdrawn from public.admin_partner_queue('shop', 'rejected') where id = pg_temp.app('A_WD')), true, 'withdrawn rejections are flagged');
select is((select is_self from public.admin_partner_queue('shop', 'hcq') where id = pg_temp.app('A_SUB')), false, 'is_self is false for another applicant');
select is(
  (select array_agg(ap.name) from public.admin_partner_queue('shop', 'hcq', null, null, null, 1) q join apps ap on ap.id = q.id)
  || (select array_agg(ap.name) from public.admin_partner_queue('shop', 'hcq', null, now() - interval '3 days', pg_temp.app('A_REV'), 1) q join apps ap on ap.id = q.id),
  array['A_REV', 'A_SUB'], 'keyset paging continues after the cursor');
select is(pg_temp.queue_names('hcq', 'alpha'), array['A_SUB'], 'search matches the business name, case-insensitively');
select is(pg_temp.queue_names('hcq', 'sagar'), array['SELF'], 'search matches the city');
select is(pg_temp.queue_names('hcq', '%%'), '{}'::text[], '% in search is literal');
select is(pg_temp.queue_names('hcq', 'b1000000'), array['A_REV', 'A_SUB', 'SELF'], 'an 8-hex search matches id prefixes');
select throws_ok($$ select * from public.admin_partner_queue('shop', 'hcq', null, now(), null) $$, 'P0001', 'invalid_input', 'half a cursor is refused');
select throws_ok($$ select * from public.admin_partner_queue('shop', 'hcq', 'a') $$, 'P0001', 'invalid_input', 'a 1-character search is refused');
select throws_ok($$ select * from public.admin_partner_queue('shop', 'everything') $$, 'P0001', 'invalid_input', 'an unknown view is refused');
select is(
  (select array_agg(view_name || ':' || app_count order by view_name) from public.admin_partner_queue_summary('shop')),
  array['applicant:1', 'approved:1', 'hcq:3', 'rejected:2', 'suspended:0'], 'summary counts per view');
select ok(
  (select oldest_at from public.admin_partner_queue_summary('shop') where view_name = 'hcq') < now() - interval '71 hours'
  and (select oldest_at from public.admin_partner_queue_summary('shop') where view_name = 'approved') is null,
  'summary oldest_at for hcq; null for closed views');

select pg_temp.as_user('SA');
select is((select is_self from public.admin_partner_queue('shop', 'hcq') where id = pg_temp.app('SELF')), true, 'is_self marks the caller''s own application');

select pg_temp.as_user('CR');
select throws_ok($$ select * from public.admin_partner_queue('shop') $$, 'P0001', 'not_authorised', 'a clinic reviewer cannot read the shop queue');
select throws_ok($$ select * from public.admin_partner_queue_summary('shop') $$, 'P0001', 'not_authorised', 'nor its summary');
select pg_temp.as_user('PT');
select throws_ok($$ select * from public.admin_partner_queue('shop') $$, 'P0001', 'not_authorised', 'a patient cannot read a queue');
select pg_temp.as_user('DE');
select throws_ok($$ select * from public.admin_partner_queue('shop') $$, 'P0001', 'not_authorised', 'deactivated staff cannot read a queue');
select pg_temp.as_user('RV', 'a3000000-0000-4000-8000-000000000001');
select throws_ok($$ select * from public.admin_partner_queue('shop') $$, 'P0001', 'not_authorised', 'a session that is not a registered staff session cannot read a queue');

-- ---------------------------------------------------------------------------------------------
-- Detail (as RV)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('RV');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.admin_partner_application(pg_temp.app('A_SUB'))) k),
  array['allowed_decisions', 'application', 'can_decide', 'decisions', 'documents', 'is_self', 'location', 'missing_documents', 'notes', 'notes_total', 'picked_up_by_name', 'review_items'],
  'detail returns exactly the specified keys');
select ok(
  not (public.admin_partner_application(pg_temp.app('A_SUB')) -> 'application' ?| array['pan', 'gstin', 'owner_user_id', 'reviewed_by', 'audit_pending_fields']),
  'detail never returns pan, gstin, owner_user_id, reviewed_by or audit columns');
select is(public.admin_partner_application(pg_temp.app('A_SUB')) -> 'application' ->> 'pan_last4', '234F', 'detail returns the last 4 of the PAN');
select is(jsonb_array_length(public.admin_partner_application(pg_temp.app('A_SUB')) -> 'documents'), 2, 'detail lists openable documents only');
select ok(not (public.admin_partner_application(pg_temp.app('A_SUB')) -> 'documents' -> 0 ? 'storage_path'), 'documents never carry a storage path');
select is(public.admin_partner_application(pg_temp.app('A_SUB')) -> 'allowed_decisions', '["under_review", "needs_changes", "approved", "rejected"]'::jsonb, 'submitted: the four staff decisions');
select is(public.admin_partner_application(pg_temp.app('A_APR')) -> 'allowed_decisions', '[]'::jsonb, 'approved: suspend is not offered in A2');
select is((public.admin_partner_application(pg_temp.app('A_SUB')) ->> 'can_decide')::boolean, true, 'a decider can decide');
select is(public.admin_partner_application(pg_temp.app('A_SUB')) -> 'review_items' -> 0 ->> 'target_key', 'pan', 'after a resubmission the last round''s items are still shown');
select is(public.admin_partner_application(pg_temp.app('A_CHG')) -> 'decisions' -> 0 ->> 'actor_kind', 'staff', 'a staff decision has actor_kind staff');
select is(public.admin_partner_application(pg_temp.app('A_CHG')) -> 'decisions' -> 0 ->> 'actor_name', 'Staff RV', 'and the staff display name');
select is(public.admin_partner_application(pg_temp.app('A_WD')) -> 'decisions' -> 0 ->> 'actor_kind', 'applicant', 'a withdrawal has actor_kind applicant');
select is((public.admin_partner_application(pg_temp.app('A_SUB')) ->> 'notes_total')::int, 1, 'notes_total counts the notes');
select throws_ok(format('select public.admin_partner_application(%L)', 'b1000000-0000-4000-8000-0000000000ff'), 'P0001', 'not_found', 'a missing id is not_found');
select throws_ok(format('select public.admin_partner_application(%L)', pg_temp.app('C_SUB')), 'P0001', 'not_found', 'another type is the same not_found');
select throws_ok(format('select public.admin_partner_application(%L)', pg_temp.app('A_DRAFT')), 'P0001', 'not_found', 'a draft is not_found');
select throws_ok(format('select public.admin_partner_application(%L)', pg_temp.app('A_WDD')), 'P0001', 'not_found', 'a withdrawn draft is not_found');

select pg_temp.as_user('VW');
select is((public.admin_partner_application(pg_temp.app('A_SUB')) ->> 'can_decide')::boolean, false, 'a read-only reviewer cannot decide');
select is(public.admin_partner_application(pg_temp.app('A_SUB')) -> 'allowed_decisions', '[]'::jsonb, 'and is offered no decision');
select pg_temp.as_user('SA');
select is((public.admin_partner_application(pg_temp.app('SELF')) ->> 'is_self')::boolean, true, 'own application: is_self');
select is((public.admin_partner_application(pg_temp.app('SELF')) ->> 'can_decide')::boolean, false, 'own application: cannot decide');

-- ---------------------------------------------------------------------------------------------
-- Reveal, document open, storage helper
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('RV');
select is((select pan from public.admin_reveal_partner_tax_ids(pg_temp.app('A_SUB'))), 'ABCDE1234F', 'reveal returns the PAN');
select pg_temp.as_user('VW');
select is((select gstin from public.admin_reveal_partner_tax_ids(pg_temp.app('A_SUB'))), '23ABCDE1234F1Z8', 'a read-only reviewer can reveal');
select pg_temp.as_user('CR');
select throws_ok(format('select * from public.admin_reveal_partner_tax_ids(%L)', pg_temp.app('A_SUB')), 'P0001', 'not_found', 'another type cannot reveal');

select pg_temp.as_user('RV');
select is((select storage_path from public.admin_open_partner_document(pg_temp.doc('D_UP'))), pg_temp.path('D_UP'), 'open returns the path of an uploaded document');
select is((select declared_mime from public.admin_open_partner_document(pg_temp.doc('D_NR'))), 'application/pdf', 'a needs_replacement document can be opened');
select throws_ok(format('select * from public.admin_open_partner_document(%L)', pg_temp.doc('D_PEND')), 'P0001', 'not_found', 'a pending_check document is not_found');
select throws_ok(format('select * from public.admin_open_partner_document(%L)', pg_temp.doc('D_DEL')), 'P0001', 'not_found', 'a deleted document is not_found');
select throws_ok(format('select * from public.admin_open_partner_document(%L)', pg_temp.doc('D_DRAFT')), 'P0001', 'not_found', 'a draft application''s document is not_found');
select throws_ok(format('select * from public.admin_open_partner_document(%L)', pg_temp.doc('D_CLIN')), 'P0001', 'not_found', 'another type''s document is not_found');

select ok(public.partner_document_staff_readable(pg_temp.path('D_UP')), 'storage: readable within 2 minutes of the caller''s own open');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents' and name = pg_temp.path('D_UP')), 1, 'storage: the policy lets the opener select the object');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents' and name = pg_temp.path('D_PEND')), 0, 'storage: never a document that was not opened');
select pg_temp.as_user('S1');
select ok(not public.partner_document_staff_readable(pg_temp.path('D_UP')), 'storage: another staff member''s open does not count');
select pg_temp.as_user('O2');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents' and name = pg_temp.path('D_PEND')), 1, 'storage: the applicant still reads their own object');
reset role;

-- Back-dated open rows (audit_log rejects updates, so the test inserts them directly).
insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata, created_at) values
  ('a1000000-0000-4000-8000-000000000001', 'partner_document.opened', 'partner_document', 'c1000000-0000-4000-8000-000000000001', '{}', now() - interval '3 minutes'),
  ('a1000000-0000-4000-8000-000000000002', 'partner_document.opened', 'partner_document', 'c1000000-0000-4000-8000-000000000004', '{}', now());
select is((select count(*)::int from public.audit_log where action = 'partner_document.opened'
  and actor_id = 'a1000000-0000-4000-8000-000000000002' and subject_type = 'partner_document'
  and subject_id in ('c1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002') and metadata ? 'doc_type'), 2, 'each open writes one audit row on the document');
select is((select count(*)::int from public.audit_log where action = 'partner_application.tax_ids_revealed'
  and metadata::text ~ '(ABCDE1234F|23ABCDE1234F1Z8)'), 0, 'reveal audit rows hold no values');
select is((select count(*)::int from public.audit_log where action = 'partner_application.tax_ids_revealed'), 2, 'each reveal writes one audit row');
select is((select count(*)::int from public.audit_log where action = 'partner_application.viewed'
  and actor_id = 'a1000000-0000-4000-8000-000000000002' and subject_id = 'b1000000-0000-4000-8000-000000000002'), 1, 'detail views are audited once per window');

set local role authenticated;
select pg_temp.as_user('S1');
select ok(not public.partner_document_staff_readable(pg_temp.path('D_UP')), 'storage: an open older than 2 minutes does not count');
select pg_temp.as_user('RV');
select ok(not public.partner_document_staff_readable(pg_temp.path('D_DEL')), 'storage: never a deleted document, even with an open row');
select ok(public.partner_document_staff_readable(pg_temp.path('D_NR')), 'storage: a needs_replacement document after an open');
reset role;

-- Reveal cap (setting lowered for the test).
update public.app_settings set int_value = 1 where key = 'staff_reveals_per_hour';
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select * from public.admin_reveal_partner_tax_ids(%L)', pg_temp.app('A_SUB')), 'P0001', 'rate_limited', 'reveals over the hourly cap are refused');

-- ---------------------------------------------------------------------------------------------
-- Notes and decision notes
-- ---------------------------------------------------------------------------------------------
select lives_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('A_SUB'), '  Licence renewal in progress  '), 'a reviewer adds a note');
select throws_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('A_SUB'), repeat('a', 2001)), 'P0001', 'invalid_input', 'a 2001-character note is refused');
select throws_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('A_SUB'), '   '), 'P0001', 'invalid_input', 'a blank note is refused');
select throws_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('C_SUB'), 'x'), 'P0001', 'not_found', 'another type cannot add a note');
select pg_temp.as_user('VW');
select lives_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('A_SUB'), 'Read-only reviewers can add notes'), 'a read-only reviewer adds a note');
select pg_temp.as_user('SA');
select throws_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('SELF'), 'x'), 'P0001', 'own_application', 'no notes on your own application');
reset role;

update public.app_settings set int_value = 1 where key = 'staff_notes_per_hour';
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_add_partner_note(%L, %L)', pg_temp.app('A_SUB'), 'Second note'), 'P0001', 'rate_limited', 'standalone notes over the hourly cap are refused');
select lives_ok(format('select public.review_partner_application(%L, %L, %L, %L, %L)', pg_temp.app('A_SUB'), 'under_review', null, '[]', 'Starting the review'), 'a decision note still succeeds over the notes cap');
select lives_ok(format('select public.review_partner_application(%L, %L, %L, %L, %L)', pg_temp.app('A_REV'), 'approved', null, '[]', '   '), 'a blank internal note is treated as none');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L, %L)', pg_temp.app('A_CHG'), 'rejected', 'Licence expired', '[]', repeat('a', 2001)), 'P0001', 'invalid_input', 'a 2001-character internal note is refused');
reset role;

select is((select body from public.partner_review_notes where author_id = 'a1000000-0000-4000-8000-000000000002' and decision_id is null and body like 'Licence%'),
  'Licence renewal in progress', 'notes are stored trimmed');
select is((select count(*)::int from public.partner_review_notes n join public.partner_decisions d on d.id = n.decision_id
  where n.application_id = 'b1000000-0000-4000-8000-000000000002' and d.to_status = 'under_review'), 1, 'a decision note is stored with its decision id');
select is((select count(*)::int from public.partner_review_notes where application_id = 'b1000000-0000-4000-8000-000000000001'), 0, 'a blank internal note stores nothing');
select is((select status::text from public.partner_applications where id = 'b1000000-0000-4000-8000-000000000004'), 'needs_changes', 'a refused internal note blocks the whole decision');
select is((select count(*)::int from public.audit_log where action = 'partner_application.note_added'
  and (metadata::text ~ 'Licence|Starting|Read-only' or not (metadata ? 'round'))), 0, 'note audit rows hold the round and never the text');

select * from finish();
rollback;
