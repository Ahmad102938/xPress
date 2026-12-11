-- T4 partner document tests (docs/specs/partner-t4-documents.md §8).
-- Synthetic users only (example.test emails). Storage objects are inserted directly as postgres with
-- fixture paths (the browser upload itself is covered by Step 0 and the T5 e2e). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;

select plan(61);
-- L2 (docs/specs/listing-l2-partner-pins.md): the map pin requirement is covered by 21_partner_pins; off here.
update public.app_settings set int_value = 0 where key = 'partner_pin_required';

-- ---------------------------------------------------------------------------------------------
-- Fixtures: A shop applicant, B clinic applicant, R reviewer.
-- ---------------------------------------------------------------------------------------------
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
  ('81111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'docs.a@example.test', now(), '{}', now(), now()),
  ('82222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'docs.b@example.test', now(), '{}', now(), now()),
  ('84444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'docs.r@example.test', now(), '{}', now(), now());
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now()
from auth.users where email like 'docs.%@example.test';
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('8a111111-1111-4111-8111-111111111111', '81111111-1111-4111-8111-111111111111', now(), now()),
  ('8b111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', now(), now()),
  ('8d111111-1111-4111-8111-111111111111', '84444444-4444-4444-8444-444444444444', now(), now());
-- R is a staff reviewer (docs/specs/admin-foundation.md §13.1 fixture recipe).
insert into public.staff_members (user_id, login_email, display_name) values
  ('84444444-4444-4444-8444-444444444444', 'docs.r@example.test', 'Reviewer R');
insert into public.staff_role_assignments (user_id, role_key) values ('84444444-4444-4444-8444-444444444444', 'ops_admin');
insert into public.staff_sessions (session_id, user_id, chain_started_at) values
  ('8d111111-1111-4111-8111-111111111111', '84444444-4444-4444-8444-444444444444', now());
select vault.create_secret('yes', 'partner_onboarding_env_enabled')
where not exists (select 1 from vault.secrets where name = 'partner_onboarding_env_enabled');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

create function pg_temp.as_user(p_sub text, p_session text, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated', 'aal', p_aal, 'session_id', p_session)::text, true);
$$;
create function pg_temp.err_of(p_sql text) returns text language plpgsql as $$
declare v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return coalesce(sqlerrm, '') || '|' || coalesce(v_detail, '');
end;
$$;
-- A fake uploaded object for a document row, as Storage would record it.
create function pg_temp.put_object(p_doc text, p_mime text, p_size integer) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  select 'partner-documents', d.storage_path, jsonb_build_object('mimetype', p_mime, 'size', p_size)
  from public.partner_documents d where d.id = (select id from ids where name = p_doc);
$$;

set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select public.finish_partner_signup('Docs Shop', 'email');
insert into ids select 'a_app', public.create_partner_application('shop');
update public.partner_applications set
  business_name = 'Docs Test Store', description = 'A neighbourhood medical store for document tests.',
  contact_name = 'Docs Shop', contact_designation = 'Owner', business_mobile = '+919000000301',
  business_email = 'docs.store@example.test', pan = 'ABCDE1234F', address_line1 = '3 Test Lane',
  city = 'Bhopal', state_code = 'MP', pincode = '462001',
  type_details = '{"shop_kind":"medical_shop","owner_name":"Docs Shop","drug_licence_number":"DL-T-3",
    "drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"2099-12-31",
    "pharmacist_name":"Phil Test","pharmacist_registration_number":"PH-T-3"}';
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select public.finish_partner_signup('Docs Clinic', 'email');
insert into ids select 'b_app', public.create_partner_application('clinic');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Bucket
-- ---------------------------------------------------------------------------------------------
select is((select public from storage.buckets where id = 'partner-documents'), false, 'bucket is private');
select is((select file_size_limit from storage.buckets where id = 'partner-documents'), 5242880::bigint, 'bucket limit is 5 MB');
select is((select allowed_mime_types from storage.buckets where id = 'partner-documents'),
  array['application/pdf', 'image/jpeg', 'image/png'], 'bucket allows exactly pdf, jpeg, png');

-- ---------------------------------------------------------------------------------------------
-- Start
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
insert into ids select 'a_id', (public.start_partner_document((select id from ids where name = 'a_app'), 'id_proof', 'application/pdf', 1000) ->> 'id')::uuid;
select ok((select id from ids where name = 'a_id') is not null, 'A starts an id_proof upload');
select matches((select storage_path from public.partner_documents where id = (select id from ids where name = 'a_id')),
  '^81111111-1111-4111-8111-111111111111/[0-9a-f-]{36}\.pdf$', 'path is <owner>/<id>.pdf');
select ok((select pending_expires_at between now() + interval '2 hours 59 minutes' and now() + interval '3 hours 1 minute'
  from public.partner_documents where id = (select id from ids where name = 'a_id')), 'pending expires in about 3 hours');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'clinic_registration_certificate', 'application/pdf', 1000),
  'P0001', 'invalid_doc_type', 'a clinic document type is refused for a shop');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'aadhaar', 'application/pdf', 1000),
  'P0001', 'invalid_doc_type', 'no aadhaar document type');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'id_proof', 'image/gif', 1000),
  'P0001', 'invalid_file', 'gif refused');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'logo', 'application/pdf', 1000),
  'P0001', 'invalid_file', 'a PDF logo is refused');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'id_proof', 'application/pdf', 0),
  'P0001', 'invalid_file', 'size 0 refused');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'id_proof', 'application/pdf', 5242881),
  'P0001', 'invalid_file', 'over 5 MB refused');
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'id_proof', 'application/pdf', 1000),
  'P0001', 'not_found', 'B cannot start a document on A''s application');
select is((select count(*)::int from public.partner_documents), 0, 'B sees none of A''s documents');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Storage policy helpers and RLS
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select is(public.partner_document_upload_allowed((select storage_path from public.partner_documents where id = (select id from ids where name = 'a_id'))), true, 'A may upload to the pending path');
select is(public.partner_document_upload_allowed('81111111-1111-4111-8111-111111111111/00000000-0000-4000-8000-000000000000.pdf'), false, 'no upload without a row');
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select is(public.partner_document_upload_allowed((select storage_path from public.partner_documents where id = (select id from ids where name = 'a_id'))), false, 'B may not upload to A''s path');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Finalize
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_id')), 'P0001', 'upload_missing', 'finalize needs the object');
reset role;
select pg_temp.put_object('a_id', 'image/png', 1000);
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_id')), 'P0001', 'invalid_file', 'stored type must equal the declared type');
reset role;
update storage.objects set metadata = jsonb_build_object('mimetype', 'application/pdf', 'size', 1000)
  where name = (select storage_path from public.partner_documents where id = (select id from ids where name = 'a_id'));
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_id')), 'A finalizes the id proof');
select is((select review_state::text || '/' || size_bytes from public.partner_documents where id = (select id from ids where name = 'a_id')), 'uploaded/1000', 'state uploaded, size from the object');
select lives_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_id')), 'a retry after success is accepted');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents'), 1, 'A can read their own object through RLS');
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents'), 0, 'B cannot read A''s object');
reset role;
select is((select count(*)::int from public.audit_log where action = 'partner_document.uploaded' and subject_id = (select id from ids where name = 'a_id')), 1, 'one uploaded audit row despite the retry');

-- Oversized stored object.
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
insert into ids select 'a_big', (public.start_partner_document((select id from ids where name = 'a_app'), 'logo', 'image/png', 1000) ->> 'id')::uuid;
reset role;
select pg_temp.put_object('a_big', 'image/png', 6000000);
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_big')), 'P0001', 'invalid_file', 'a stored object over 5 MB is refused');
select lives_ok(format('select public.discard_partner_document(%L, %L)', (select id from ids where name = 'a_big'), 'check_failed'), 'the UX check can discard it');
select throws_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_big')), 'P0001', 'upload_expired', 'a discarded row cannot be finalized');
select throws_ok(format('select public.discard_partner_document(%L, %L)', (select id from ids where name = 'a_id'), 'hacked'), 'P0001', 'invalid_input', 'unknown discard reason refused');
reset role;
select is((select metadata ->> 'reason' from public.audit_log where action = 'partner_document.deleted' and subject_id = (select id from ids where name = 'a_big')), 'check_failed', 'the discard reason is audited');

-- Expired pending.
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
insert into ids select 'a_old', (public.start_partner_document((select id from ids where name = 'a_app'), 'logo', 'image/png', 1000) ->> 'id')::uuid;
reset role;
update public.partner_documents set pending_expires_at = now() - interval '1 minute' where id = (select id from ids where name = 'a_old');
select pg_temp.put_object('a_old', 'image/png', 1000);
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select throws_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_old')), 'P0001', 'upload_expired', 'an expired pending row cannot be finalized');
select is(public.partner_document_upload_allowed((select storage_path from public.partner_documents where id = (select id from ids where name = 'a_old'))), false, 'no upload link for an expired row');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Submit hook
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select is(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11')),
  'incomplete|["doc:logo", "doc:drug_licence", "doc:shop_registration", "doc:name_board_photo"]', 'missing documents listed in order; the expired pending row does not block');
insert into ids select 'a_pending', (public.start_partner_document((select id from ids where name = 'a_app'), 'gst_certificate', 'application/pdf', 1000) ->> 'id')::uuid;
select ok(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11')) like '%"pending_uploads"]', 'an unexpired pending upload blocks submit');
select lives_ok(format('select public.discard_partner_document(%L)', (select id from ids where name = 'a_pending')), 'A discards the pending optional upload');
reset role;

-- Complete the shop documents (rows inserted directly as uploaded).
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select (select id from ids where name = 'a_app'), '81111111-1111-4111-8111-111111111111', t,
       '81111111-1111-4111-8111-111111111111/' || gen_random_uuid() || '.png', 'image/png', 1000, 1000, 'uploaded', now(), now()
from unnest(array['logo', 'drug_licence', 'shop_registration', 'name_board_photo']) t;

-- Clinic: the authorisation letter is required only when the applicant is not the owner.
set local role authenticated;
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
update public.partner_applications set type_details = '{"applicant_is_owner": true}';
select ok(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'b_app'), 'draft-2026-11', 'draft-2026-11')) not like '%authorisation_letter%', 'owner applicant: no authorisation letter needed');
update public.partner_applications set type_details = '{"applicant_is_owner": false}';
select ok(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'b_app'), 'draft-2026-11', 'draft-2026-11')) like '%"doc:authorisation_letter"%', 'non-owner applicant: authorisation letter required');
reset role;

set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'A submits with every required document');
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'a_app'), 'gst_certificate', 'application/pdf', 1000),
  'P0001', 'not_editable', 'no new documents after submit');
select is((select count(*)::int from storage.objects where bucket_id = 'partner-documents'), 2, 'A can still read own objects after submit');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Document review and replacement
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('84444444-4444-4444-8444-444444444444', '8d111111-1111-4111-8111-111111111111', 'aal2');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix',
  '[{"target_type":"document","target_key":"not-a-uuid","partner_note":"x"}]'), 'P0001', 'invalid_item', 'a non-UUID document key is invalid_item, not a cast error');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix',
  json_build_array(json_build_object('target_type', 'document', 'target_key', (select id from ids where name = 'a_old'), 'partner_note', 'x'))), 'P0001', 'invalid_item', 'a pending document cannot be flagged');
select throws_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'Fix',
  json_build_array(json_build_object('target_type', 'document', 'target_key', (select id from ids where name = 'a_big'), 'partner_note', 'x'))), 'P0001', 'invalid_item', 'a deleted document cannot be flagged');
select lives_ok(format('select public.review_partner_application(%L, %L, %L, %L)', (select id from ids where name = 'a_app'), 'needs_changes', 'ID proof is unreadable',
  json_build_array(json_build_object('target_type', 'document', 'target_key', (select id from ids where name = 'a_id'), 'partner_note', 'Upload a clearer scan'))), 'R flags the id proof');
reset role;
select is((select review_state::text from public.partner_documents where id = (select id from ids where name = 'a_id')), 'needs_replacement', 'the flagged document is needs_replacement');

set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select ok(pg_temp.err_of(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11')) like '%"replace:id_proof"%', 'a flagged document blocks resubmit');
-- Fill the per-type cap with live uploads of id_proof: the flagged row must not count.
insert into ids select 'a_new', (public.start_partner_document((select id from ids where name = 'a_app'), 'id_proof', 'application/pdf', 1000) ->> 'id')::uuid;
select ok((select id from ids where name = 'a_new') is not null, 'the flagged row does not block a replacement upload');
reset role;
select pg_temp.put_object('a_new', 'application/pdf', 1000);
set local role authenticated;
select pg_temp.as_user('81111111-1111-4111-8111-111111111111', '8a111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.finalize_partner_document(%L)', (select id from ids where name = 'a_new')), 'A uploads the replacement');
select ok((select deleted_at is not null from public.partner_documents where id = (select id from ids where name = 'a_id')), 'the flagged row is replaced (soft-deleted)');
select lives_ok(format('select public.submit_partner_application(%L, %L, %L)', (select id from ids where name = 'a_app'), 'draft-2026-11', 'draft-2026-11'), 'A resubmits');
reset role;
select is((select (metadata ->> 'replaced')::int from public.audit_log where action = 'partner_document.uploaded' and subject_id = (select id from ids where name = 'a_new')), 1, 'the audit row counts the replaced document');

-- ---------------------------------------------------------------------------------------------
-- Caps
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select public.start_partner_document((select id from ids where name = 'b_app'), 'id_proof', 'application/pdf', 1000);
select public.start_partner_document((select id from ids where name = 'b_app'), 'id_proof', 'application/pdf', 1000);
select public.start_partner_document((select id from ids where name = 'b_app'), 'id_proof', 'application/pdf', 1000);
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'b_app'), 'id_proof', 'application/pdf', 1000),
  'P0001', 'too_many_files', 'the 4th live document of one type is refused');
reset role;
update public.app_settings set int_value = 6 where key = 'partner_max_uploads_per_hour';
set local role authenticated;
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select public.start_partner_document((select id from ids where name = 'b_app'), 'logo', 'image/png', 1000);
select public.start_partner_document((select id from ids where name = 'b_app'), 'logo', 'image/png', 1000);
select public.start_partner_document((select id from ids where name = 'b_app'), 'logo', 'image/png', 1000);
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'b_app'), 'gst_certificate', 'application/pdf', 1000),
  'P0001', 'rate_limited', 'the hourly cap is rate_limited');
reset role;
update public.app_settings set int_value = 20 where key = 'partner_max_uploads_per_hour';
update public.app_settings set int_value = 8 where key = 'partner_max_docs_per_application';
-- Discard everything and loop: discarded rows still count toward the application total.
update public.partner_documents set deleted_at = now() where application_id = (select id from ids where name = 'b_app');
set local role authenticated;
select pg_temp.as_user('82222222-2222-4222-8222-222222222222', '8b111111-1111-4111-8111-111111111111');
select public.start_partner_document((select id from ids where name = 'b_app'), 'gst_certificate', 'application/pdf', 1000);
select public.start_partner_document((select id from ids where name = 'b_app'), 'gst_certificate', 'application/pdf', 1000);
select throws_ok(format('select public.start_partner_document(%L, %L, %L, %s)', (select id from ids where name = 'b_app'), 'gst_certificate', 'application/pdf', 1000),
  'P0001', 'too_many_files', 'the application total counts discarded rows');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Grants, isolation, audit
-- ---------------------------------------------------------------------------------------------
select ok(not has_table_privilege('authenticated', 'public.partner_documents', 'insert')
  and not has_table_privilege('authenticated', 'public.partner_documents', 'update')
  and not has_table_privilege('authenticated', 'public.partner_documents', 'delete'), 'no write grants on partner_documents');
select ok(not has_table_privilege('anon', 'public.partner_documents', 'select'), 'anon has no access');
select ok(has_function_privilege('authenticated', 'public.partner_document_upload_allowed(text)', 'execute')
  and has_function_privilege('authenticated', 'public.partner_document_readable(text)', 'execute'), 'policy helpers are executable');
select ok(not has_function_privilege('authenticated', 'public.partner_documents_missing(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.partner_doc_type_mimes(public.partner_type, text)', 'execute'), 'internal helpers are not');
select is(
  (select count(*)::int from public.audit_log where action like 'partner_document.%'
     and exists (select 1 from jsonb_object_keys(metadata) k where k not in ('doc_type', 'replaced', 'reason', 'request_id'))),
  0, 'document audit payload keys come from the allowed list');
select is((select count(*)::int from public.app_settings where key in
  ('partner_max_docs_per_application', 'partner_max_uploads_per_hour', 'partner_max_uploads_per_day',
   'partner_max_live_docs_per_type', 'partner_pending_upload_hours', 'partner_document_retention_days')), 6, 'all document settings exist');
select ok(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'partner_documents_upload_own')
  and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'partner_documents_read_own')
  and not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'partner_documents%' and cmd in ('UPDATE', 'DELETE')),
  'only insert and select storage policies for partner documents');

select * from finish();
rollback;
