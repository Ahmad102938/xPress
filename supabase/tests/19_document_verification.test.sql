-- P3 document verification (docs/specs/partner-p3-document-verification.md §9): verify one document,
-- reject several at once (sends the application back), every error key, the verified_at rules, the
-- approval gate (off by default, DETAIL lists the doc types, restore not gated), the reset when the
-- details behind a document change, carry-over to shop licences, licence verify/reject with notices,
-- checklist, staff list and count, partner reads without staff keys, grants. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(63);

-- Fixture (as postgres; synthetic data only). Staff: S1 super_admin, RV shop_reviewer, RC clinic_reviewer.
-- Owners OA, OB, OD (shops), OC (clinic); RV owns shop application W (own_application / own_record).
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'e5000000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000001', 'p3.s1@example.test'),
  ('RV', 'e5000000-0000-4000-8000-000000000002', 'e6000000-0000-4000-8000-000000000002', 'p3.rv@example.test'),
  ('RC', 'e5000000-0000-4000-8000-000000000003', 'e6000000-0000-4000-8000-000000000003', 'p3.rc@example.test'),
  ('OA', 'e5000000-0000-4000-8000-000000000011', 'e6000000-0000-4000-8000-000000000011', 'p3.oa@example.test'),
  ('OB', 'e5000000-0000-4000-8000-000000000012', 'e6000000-0000-4000-8000-000000000012', 'p3.ob@example.test'),
  ('OC', 'e5000000-0000-4000-8000-000000000013', 'e6000000-0000-4000-8000-000000000013', 'p3.oc@example.test'),
  ('OD', 'e5000000-0000-4000-8000-000000000014', 'e6000000-0000-4000-8000-000000000014', 'p3.od@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'P3 ' || name, 'active' from u where name in ('S1', 'RV', 'RC');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'RV' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'RC');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'RC');

create temporary table apps (name text primary key, id uuid, owner text, ptype text) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('A', 'f5000000-0000-4000-8000-000000000001', 'OA', 'shop'),
  ('B', 'f5000000-0000-4000-8000-000000000002', 'OB', 'shop'),
  ('W', 'f5000000-0000-4000-8000-000000000003', 'RV', 'shop'),
  ('C', 'f5000000-0000-4000-8000-000000000004', 'OC', 'clinic'),
  ('D', 'f5000000-0000-4000-8000-000000000005', 'OD', 'shop');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'P3 Test ' || a.name, '+9197000000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'p3.' || lower(a.name) || '@example.test', '12 Test Street', 'Bhopal', 'MP', '462001',
  case when a.ptype = 'shop' then jsonb_build_object('drug_licence_number', 'TEST-DL-' || a.name,
    'drug_licence_issuing_authority', 'Test Drug Authority',
    'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')) else '{}'::jsonb end
from apps a join u on u.name = a.owner;

-- Documents: A and B have the five shop types, W one, C one clinic type, D only a drug licence.
create temporary table docs (app text, doc_type text, id uuid default gen_random_uuid(), primary key (app, doc_type)) on commit drop;
grant select on docs to authenticated;
insert into docs (app, doc_type)
select a, t from unnest(array['A', 'B']) a,
  unnest(array['id_proof', 'logo', 'drug_licence', 'shop_registration', 'name_board_photo']) t
union all values ('W', 'drug_licence'), ('C', 'clinic_registration_certificate'), ('D', 'drug_licence');
insert into public.partner_documents (id, application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select d.id, a.id, u.id, d.doc_type, u.id::text || '/' || d.id::text || case when d.doc_type in ('logo', 'name_board_photo') then '.png' else '.pdf' end,
  case when d.doc_type in ('logo', 'name_board_photo') then 'image/png' else 'application/pdf' end,
  1000, 1000, 'uploaded', now() + interval '1 hour', now()
from docs d join apps a on a.name = d.app join u on u.name = a.owner;

create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.doc(p_app text, p_type text) returns uuid language sql as $$
  select id from docs where app = p_app and doc_type = p_type $$;
create function pg_temp.verified_at(p_app text, p_type text) returns timestamptz language sql security definer as $$
  select verified_at from public.partner_documents where id = pg_temp.doc(p_app, p_type) $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select p.id from public.partners p where p.application_id = (select id from apps where name = p_name) $$;
create function pg_temp.audits(p_action text, p_subject uuid) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where action = p_action and subject_id = p_subject $$;
create function pg_temp.gate(p_on integer) returns void language sql security definer as $$
  update public.app_settings set int_value = p_on where key = 'partner_require_verified_documents' $$;
-- Runs a decision and returns 'ok' or 'message|detail' (security invoker: the caller's JWT applies).
create function pg_temp.try_decide(p_app text, p_decision text, p_reason text default null) returns text
language plpgsql as $$
declare v_msg text; v_detail text;
begin
  perform public.review_partner_application(pg_temp.app(p_app), p_decision::public.partner_application_status, p_reason);
  return 'ok';
exception when others then
  get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
  return v_msg || '|' || coalesce(v_detail, '');
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Verify one document (§3.2)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('A', 'drug_licence')),
  'P0001', 'not_authenticated', 'signed out: not_authenticated');
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('A', 'drug_licence')),
  'a shop reviewer verifies a drug licence');
select ok(pg_temp.verified_at('A', 'drug_licence') is not null, 'verified_at is set');
create temporary table first_at on commit drop as select pg_temp.verified_at('A', 'drug_licence') as at;
select lives_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('A', 'drug_licence')),
  'verifying again is allowed');
select is(pg_temp.verified_at('A', 'drug_licence'), (select at from first_at), 'and changes nothing');
select is(pg_temp.audits('partner_document.verified', pg_temp.doc('A', 'drug_licence')), 1::bigint, 'one audit row, no doc data but the type');
select throws_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('C', 'clinic_registration_certificate')),
  'P0001', 'not_reviewer', 'a shop reviewer cannot verify a clinic document');
select throws_ok($$ select public.admin_verify_partner_document('00000000-0000-4000-8000-0000000000aa') $$,
  'P0001', 'not_reviewer', 'a missing id raises the same key');
select throws_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('W', 'drug_licence')),
  'P0001', 'own_application', 'nobody verifies documents of their own application');
select pg_temp.as_user('OA');
select throws_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('A', 'logo')),
  'P0001', 'not_reviewer', 'a partner cannot verify');

-- ---------------------------------------------------------------------------------------------
-- Reject several at once (§3.2, V1, V5)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('B'), '[]'),
  'P0001', 'invalid_item', 'an empty batch is refused');
select throws_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('B'),
  jsonb_build_array(jsonb_build_object('document_id', pg_temp.doc('A', 'logo'), 'partner_note', 'Blurred'))),
  'P0001', 'invalid_item', 'a document of another application is refused');
select throws_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('B'),
  jsonb_build_array(jsonb_build_object('document_id', pg_temp.doc('B', 'logo'), 'partner_note', 'Blurred'),
                    jsonb_build_object('document_id', pg_temp.doc('B', 'logo'), 'partner_note', 'Again'))),
  'P0001', 'invalid_item', 'the same document twice is refused');
select throws_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('B'),
  jsonb_build_array(jsonb_build_object('document_id', pg_temp.doc('B', 'logo'), 'partner_note', '   '))),
  'P0001', 'invalid_item', 'a blank note is refused');
select lives_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('B', d)), 'verify B ' || d)
from unnest(array['drug_licence', 'shop_registration']) d;
select lives_ok(format('select public.admin_reject_partner_documents(%L, %L)', pg_temp.app('B'),
  jsonb_build_array(jsonb_build_object('document_id', pg_temp.doc('B', 'id_proof'), 'partner_note', 'The ID proof is cut off.'),
                    jsonb_build_object('document_id', pg_temp.doc('B', 'name_board_photo'), 'partner_note', 'Show the full name board.'))),
  'reject two documents in one step');
reset role;
select is((select status::text from public.partner_applications where id = pg_temp.app('B')), 'needs_changes',
  'the application goes back to the partner at once');
select is((select string_agg(doc_type, ',' order by doc_type) from public.partner_documents
           where application_id = pg_temp.app('B') and review_state = 'needs_replacement'),
  'id_proof,name_board_photo', 'exactly the rejected documents need replacement');
select is((select string_agg(partner_note, ' / ' order by partner_note) from public.partner_review_items
           where application_id = pg_temp.app('B') and target_type = 'document'),
  'Show the full name board. / The ID proof is cut off.', 'each document keeps its own note for the partner');
select is((select decision_reason from public.partner_applications where id = pg_temp.app('B')), 'The ID proof is cut off.',
  'the first note is the decision reason');
select is((select count(*) from public.audit_log where action = 'partner_document.rejected'
           and subject_id in (pg_temp.doc('B', 'id_proof'), pg_temp.doc('B', 'name_board_photo'))), 2::bigint,
  'one rejected audit row per document');
select ok(pg_temp.verified_at('B', 'drug_licence') is not null, 'verified documents stay verified after a send-back');
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('B', 'logo')),
  'P0001', 'invalid_transition', 'no verifying while the application is with the partner');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Reset when the details change (§3.4, V7) and the verified_at rules (§3.1)
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('OB');
update public.partner_applications set business_name = 'P3 Test B Renamed' where id = pg_temp.app('B');
select ok(pg_temp.verified_at('B', 'drug_licence') is not null, 'other edits keep the verification');
update public.partner_applications set type_details = type_details || '{"drug_licence_number":"TEST-DL-B2"}'
where id = pg_temp.app('B');
select ok(pg_temp.verified_at('B', 'drug_licence') is null, 'a new licence number clears the drug licence verification');
select ok(pg_temp.verified_at('B', 'shop_registration') is not null, 'other documents stay verified');
select is(pg_temp.audits('partner_document.verification_reset', pg_temp.doc('B', 'drug_licence')), 1::bigint, 'the reset is audited');
select throws_ok(format('update public.partner_documents set verified_at = now() where id = %L', pg_temp.doc('B', 'id_proof')),
  '22023', 'invalid_field:verified_at', 'a document that needs replacement cannot be verified');
select throws_ok(format('update public.partner_documents set verified_at = now() - interval ''1 day'' where id = %L', pg_temp.doc('A', 'drug_licence')),
  '22023', 'invalid_field:verified_at', 'a verification time never changes');
select throws_ok($$ insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
    declared_size, pending_expires_at, verified_at)
  values ('f5000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000011', 'gst_certificate',
    'e5000000-0000-4000-8000-000000000011/x.pdf', 'application/pdf', 10, now(), now()) $$,
  '22023', 'invalid_field:verified_at', 'a new document starts unverified');

-- ---------------------------------------------------------------------------------------------
-- Gate (§3.3, V2, V9)
-- ---------------------------------------------------------------------------------------------
select is((select int_value from public.app_settings where key = 'partner_require_verified_documents'), 1, 'M4 switched the gate on');
select pg_temp.gate(0);  -- the gate-off checks below
set local role authenticated;
select pg_temp.as_user('S1');
select is(public.admin_documents_gate_on(), false, 'staff can read that it is off');
select is(pg_temp.try_decide('C', 'approved'), 'ok', 'gate off: an application with unverified documents is approved as today');
select is(pg_temp.try_decide('D', 'approved'), 'ok', 'gate off: shop D approved with an unverified drug licence');
select is(pg_temp.try_decide('W', 'approved'), 'ok', 'gate off: shop W approved');
select pg_temp.gate(1);
select is(public.admin_documents_gate_on(), true, 'gate on');
select is(pg_temp.try_decide('A', 'approved'), 'documents_unverified|id_proof,logo,name_board_photo,shop_registration',
  'gate on: approval lists the unverified document types');
select is((select count(*) from public.admin_application_documents(pg_temp.app('A')) where not verified), 4::bigint,
  'the admin read shows four documents left');
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_verify_partner_document(%L)', pg_temp.doc('A', d)), 'verify A ' || d)
from unnest(array['id_proof', 'logo', 'name_board_photo', 'shop_registration']) d;
select pg_temp.as_user('RC');
select throws_ok(format('select * from public.admin_application_documents(%L)', pg_temp.app('A')),
  'P0001', 'not_reviewer', 'a clinic reviewer cannot read a shop application''s documents');
select pg_temp.as_user('S1');
select is(pg_temp.try_decide('A', 'approved'), 'ok', 'every document verified: approved');
reset role;
select is((select count(*) from public.shop_licences l where l.partner_id = pg_temp.pid('A')
           and l.last_verified_at = (select d.verified_at from public.partner_documents d where d.id = l.source_document_id)), 2::bigint,
  'both licences carry the document verification date');
select ok((select last_verified_at is null from public.shop_licences where partner_id = pg_temp.pid('D') and kind = 'drug_licence'),
  'an unverified document gives an unverified licence');
-- Restore from suspended is not gated (§3.3).
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
  size_bytes, review_state, pending_expires_at, uploaded_at)
values (pg_temp.app('A'), (select id from u where name = 'OA'), 'gst_certificate',
  (select id from u where name = 'OA')::text || '/p3-gst.pdf', 'application/pdf', 10, 10, 'uploaded', now(), now());
set local role authenticated;
select pg_temp.as_user('S1');
select is(pg_temp.try_decide('A', 'suspended', 'Paused for a records check.'), 'ok', 'suspend A');
select is(pg_temp.try_decide('A', 'approved', 'Records check finished.'), 'ok', 'restoring from suspended is not gated');
reset role;
select pg_temp.gate(0);

-- ---------------------------------------------------------------------------------------------
-- Shop licences after approval (§3.5, V3, V8)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_verify_shop_licence(%L, ''drug_licence'')', pg_temp.pid('W')),
  'P0001', 'own_record', 'nobody verifies licences of their own shop');
select throws_ok(format('select public.admin_reject_shop_licence(%L, ''drug_licence'', ''Blurred'')', pg_temp.pid('D')),
  'P0001', 'reason_required', 'a short reason is refused');
select throws_ok(format('select public.admin_verify_shop_licence(%L, ''shop_registration'')', pg_temp.pid('D')),
  'P0001', 'file_required', 'a licence without any file cannot be verified');
select lives_ok(format('select public.admin_reject_shop_licence(%L, ''drug_licence'', %L)', pg_temp.pid('D'),
  'The licence copy is blurred. Please upload a clear copy.'), 'reject the drug licence of shop D');
select is((select (x ->> 'licence_needs_update')::boolean from jsonb_array_elements(public.admin_shop_list('licence_needs_update') -> 'rows') x
           where x ->> 'id' = pg_temp.pid('D')::text), true, 'staff see the shop in the "Licence needs update" view');
select is((select item_count from public.admin_shop_counts() where view_name = 'licences_needs_update'), 1::bigint, 'and in the count');
reset role;
select is((select x ->> 'rejection_reason' from jsonb_array_elements(public.shop_licences_json(pg_temp.pid('D'))) x where x ->> 'kind' = 'drug_licence'),
  'The licence copy is blurred. Please upload a clear copy.', 'the partner read carries the reason and needs_update');
select ok(not exists (select 1 from jsonb_array_elements(public.shop_licences_json(pg_temp.pid('D'))) x
                      where x ? 'rejected_at' or x ? 'document_id' or x ? 'application_id'), 'the partner read has no staff keys');
select is((select (s ->> 'done')::boolean from jsonb_array_elements(public.shop_checklist(pg_temp.pid('D'))) s where s ->> 'key' = 'documents'),
  false, 'a rejected licence keeps the documents step open');
select ok((select metadata::text !~ 'blurred' from public.audit_log where action = 'shop.licence_rejected' and subject_id = pg_temp.pid('D')),
  'the reason is not in audit metadata');
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_verify_shop_licence(%L, ''drug_licence'')', pg_temp.pid('D')), 'verify it');
reset role;
select ok((select rejected_at is null and rejection_reason is null and last_verified_at is not null
           from public.shop_licences where partner_id = pg_temp.pid('D') and kind = 'drug_licence'),
  'verifying clears the rejection and sets the date');
select is((select string_agg(kind::text || ':' || (params ->> 'change_kind'), ',' order by created_at) from public.partner_notifications
           where partner_id = pg_temp.pid('D') and kind in ('licence_rejected', 'licence_verified')),
  'licence_rejected:drug_licence,licence_verified:drug_licence', 'the partner was told both times');

-- Grants (§5)
select ok(not has_function_privilege('anon', 'public.admin_verify_partner_document(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.admin_reject_shop_licence(uuid, public.shop_licence_kind, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.shop_licence_decidable(uuid, public.shop_licence_kind, text, boolean)', 'execute'),
  'no anonymous access; internal helpers are not callable');

select * from finish();
rollback;
