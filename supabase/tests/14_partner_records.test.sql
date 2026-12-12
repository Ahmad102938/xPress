-- P1 records (docs/specs/shop-partner-p1.md §5, §6.1-§6.3, §7.1, §8.1-§8.3, §8.6-§8.7, §16.3): record creation
-- on approval, references, owner isolation (not_found, no lock), table privileges (D16), the profile state
-- machine, own_record, workspaces and notifications. Synthetic users only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(92);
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

-- ---------------------------------------------------------------------------------------------
-- Creation on approval (§8.1)
-- ---------------------------------------------------------------------------------------------
select is((select count(*)::int from public.partners where application_id in (pg_temp.app('A'), pg_temp.app('B'), pg_temp.app('W'))), 3,
  'approving a shop application creates one record each');
-- C2a (docs/specs/clinic-c2a-record-and-team.md §6.2): a clinic approval creates a clinic record with the
-- listing's CLN- reference, never a shop record.
select is((select partner_type::text || '|' || (reference = (select l.reference from public.partner_listings l where l.application_id = pg_temp.app('C')))::text
           from public.partners where application_id = pg_temp.app('C')), 'clinic|true', 'a clinic approval creates a clinic record with the listing reference');
select ok((select reference ~ '^SHP-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' from public.partners where id = pg_temp.pid('A')), 'reference is SHP- plus 6 unambiguous characters');
select is((select profile_state::text from public.partners where id = pg_temp.pid('A')), 'draft', 'a new record starts as draft');
select is((select owner_user_id from public.partners where id = pg_temp.pid('A')), pg_temp.uid('OA'), 'the record belongs to the applicant');
select is((select display_name || '|' || primary_phone || '|' || city || '|' || state_code || '|' || pincode from public.shop_profiles where partner_id = pg_temp.pid('A')),
  'Test Shop A|+919800000001|Bhopal|MP|462001', 'profile values are copied and whitespace-normalised');
select is((select string_agg(kind::text || ':' || coalesce(number, '-'), ',' order by kind) from public.shop_licences where partner_id = pg_temp.pid('A')),
  'drug_licence:TEST-DL-A,shop_registration:-', 'two licence rows; the drug licence number is copied');
select is((select expires_on from public.shop_licences where partner_id = pg_temp.pid('A') and kind = 'drug_licence'), current_date + 400, 'licence expiry is copied');
select is(pg_temp.audits('A', 'shop.created'), 1::bigint, 'shop.created is audited once');
select is((select metadata ->> 'via' from public.audit_log where subject_id = pg_temp.pid('A') and action = 'shop.created'), 'approval', 'shop.created records via approval');
select is(public.partner_create_shop_record(pg_temp.app('A'), 'backfill'), pg_temp.pid('A'), 'creation is idempotent');
select is(public.partner_backfill_shop_records(), 0, 'the backfill finds nothing left to create');
select is((select count(*)::int from public.shop_profiles s join public.partners p on p.id = s.partner_id where p.application_id = pg_temp.app('C')), 0,
  'no shop profile for a clinic application (C2a: its record is a clinic record)');

-- Backfill of an approved application that has no record (a record created before the trigger existed).
alter table public.partner_applications disable trigger partner_applications_create_shop;
insert into apps values ('L', 'f3000000-0000-4000-8000-000000000005', 'NX', 'shop');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, reviewed_at, review_round, business_name, city)
values (pg_temp.app('L'), pg_temp.uid('NX'), 'shop', 'approved', now() - interval '2 days', now() - interval '1 day', 1, 'Legacy Shop', 'Indore');
alter table public.partner_applications enable trigger partner_applications_create_shop;
select is(public.partner_backfill_shop_records(), 1, 'the backfill creates the missing record');
select is((select metadata ->> 'via' from public.audit_log where subject_id = pg_temp.pid('L') and action = 'shop.created'), 'backfill', 'shop.created records via backfill');
select is((select primary_phone from public.shop_profiles where partner_id = pg_temp.pid('L')), '', 'a missing value is copied as empty, not invented');
select is(public.partner_backfill_shop_records(), 0, 'a second backfill run creates nothing');

-- ---------------------------------------------------------------------------------------------
-- Privileges (D16) and immutability
-- ---------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('partners', 'partner_record_events', 'shop_files', 'shop_profiles', 'shop_licences',
    'shop_hours_versions', 'shop_special_days', 'shop_temporary_closures', 'shop_change_requests', 'partner_notifications')
    and c.relrowsecurity), 10, 'RLS is enabled on all ten P1 tables');
select is((select count(*)::int from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')
    and table_name in ('partners', 'partner_record_events', 'shop_files', 'shop_profiles', 'shop_licences',
    'shop_hours_versions', 'shop_special_days', 'shop_temporary_closures', 'shop_change_requests', 'partner_notifications')), 0,
  'no API role has any privilege on a P1 table');
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok($$ select count(*) from public.partners $$, '42501', null, 'the owner cannot read partners directly');
select throws_ok($$ select count(*) from public.shop_profiles $$, '42501', null, 'the owner cannot read shop_profiles directly');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.shop_change_requests $$, '42501', null, 'anon cannot read shop_change_requests');
reset role;
select throws_ok(format($$ update public.partners set reference = 'SHP-AAAAAA' where id = %L $$, pg_temp.pid('A')), '22023', 'invalid_field:reference', 'the reference never changes');
select throws_ok(format($$ update public.partners set owner_user_id = %L where id = %L $$, pg_temp.uid('OB'), pg_temp.pid('A')), '22023', 'invalid_field:owner_user_id', 'the owner never changes');
select throws_ok(format($$ insert into public.partners (partner_type, application_id, owner_user_id, reference) values ('shop', %L, %L, 'SHP-ILOVE1') $$, pg_temp.app('C'), pg_temp.uid('OC')),
  '22023', 'invalid_field:reference', 'a reference with ambiguous characters is refused');

-- ---------------------------------------------------------------------------------------------
-- Owner access: not signed in, foreign, suspended, clinic (§8.0)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(format($$ select public.my_shop_profile(%L) $$, pg_temp.pid('A')), 'P0001', 'not_authenticated', 'signed out: not_authenticated');
select throws_ok($$ select * from public.my_partner_workspaces() $$, 'P0001', 'not_authenticated', 'workspaces need a sign-in');
select pg_temp.as_user('OB');
select throws_ok(format($$ select public.my_shop_profile(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'another owner''s shop: not_found');
select throws_ok(format($$ select public.my_shop_dashboard(%L) $$, gen_random_uuid()), 'P0001', 'not_found', 'a missing id: not_found');
select throws_ok(format($$ select public.update_shop_details(%L, 'x', null, null) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'another owner cannot write');
select pg_temp.as_user('OA');
select is((select count(*)::int from public.my_partner_workspaces()), 1, 'the owner has one workspace');
select ok((select reference ~ '^SHP-' from public.my_partner_workspaces()), 'workspace carries the reference');
select is((public.my_shop_shell(pg_temp.pid('A')) ->> 'display_name'), 'Test Shop A', 'the shell returns the display name');
select ok(not (public.my_shop_profile(pg_temp.pid('A')) ? 'owner_user_id'), 'the profile never returns owner_user_id');
select ok(public.my_shop_profile(pg_temp.pid('A'))::text !~* 'pan|gstin"', 'the profile carries no PAN or full GSTIN');
reset role;

-- The access check takes no lock: a foreign caller is refused at once while the owner holds the row lock.
-- (Simulated in one session: we hold the lock as postgres via the owner function and probe as OB with
-- lock_timeout; a lock attempt would have to wait on a separate backend, so we assert the code path instead.)
select ok((select prosrc from pg_proc where proname = 'shop_owner_access') !~* 'for update|partner_lock',
  'the owner access check takes no row lock');
select ok((select prosrc from pg_proc where proname = 'shop_owner_lock') ~ 'shop_owner_access\(p_partner\);\s+v_row := public\.partner_lock',
  'writes check access before locking');
select ok((select prosrc from pg_proc where proname = 'shop_staff_record') !~* 'for update|partner_lock',
  'the staff access check takes no row lock');

-- ---------------------------------------------------------------------------------------------
-- Profile state machine (§7.1)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OA');
select is((public.my_shop_dashboard(pg_temp.pid('A')) ->> 'can_submit')::boolean, false, 'cannot submit before hours and documents');
select throws_ok(format($$ select public.submit_shop_profile(%L) $$, pg_temp.pid('A')), 'P0001', 'checklist_incomplete', 'submit refuses an incomplete checklist');
select lives_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'), pg_temp.week()), 'owner saves hours');
reset role;
select pg_temp.give_docs('A');
select pg_temp.give_docs('B');
select pg_temp.give_docs('W');
set local role authenticated;
select pg_temp.as_user('OA');
select is((select string_agg((s ->> 'key') || '=' || (s ->> 'done'), ',') from jsonb_array_elements(public.my_shop_dashboard(pg_temp.pid('A')) -> 'checklist') s),
  'shop_profile=true,address=true,hours=true,documents=true,photo=false', 'checklist: all required steps done; photo optional');
select is((public.my_shop_dashboard(pg_temp.pid('A')) ->> 'can_submit')::boolean, true, 'can_submit once the checklist is done');
select lives_ok(format($$ select public.submit_shop_profile(%L) $$, pg_temp.pid('A')), 'owner submits');
select lives_ok(format($$ select public.submit_shop_profile(%L) $$, pg_temp.pid('A')), 'a double submit is a no-op');
select is(pg_temp.audits('A', 'shop.profile_state_changed'), 1::bigint, 'the double submit wrote one audit row');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'effective_state', 'in_review', 'the owner sees in_review');

select pg_temp.as_user('RC');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'a clinic reviewer cannot decide a shop');
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'request_changes', '') $$, pg_temp.pid('A')), 'P0001', 'reason_required', 'request_changes needs a reason');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'bogus', null) $$, pg_temp.pid('A')), 'P0001', 'invalid_input', 'unknown decision');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'request_changes', 'Upload a clearer photo of the licence') $$, pg_temp.pid('A')), 'reviewer requests changes');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('A')), 'P0001', 'invalid_transition', 'cannot approve from changes_requested');
select pg_temp.as_user('OA');
select is(public.my_shop_dashboard(pg_temp.pid('A')) ->> 'state_reason', 'Upload a clearer photo of the licence', 'the owner sees the reason');
select is((select kind from public.my_partner_notifications(pg_temp.pid('A')) limit 1), 'profile_changes_requested', 'the owner is notified');
select lives_ok(format($$ select public.submit_shop_profile(%L) $$, pg_temp.pid('A')), 'owner resubmits');
select pg_temp.as_user('RV');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('A')), 'reviewer approves');
reset role;
select is((select profile_state::text || ':' || (last_verified_at is not null)::text from public.partners where id = pg_temp.pid('A')), 'approved:true', 'approval sets last_verified_at');
select isnt(public.partner_verified_on(pg_temp.pid('A')), null, 'verified_on is set while approved');
select is((select string_agg(from_state || '>' || to_state, ',' order by from_state || '>' || to_state) from public.partner_record_events where partner_id = pg_temp.pid('A')),
  'changes_requested>in_review,draft>in_review,in_review>approved,in_review>changes_requested', 'every transition is an event (sorted: one transaction shares now())');
set local role authenticated;
select pg_temp.as_user('RV');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'pause', 'Complaint under review') $$, pg_temp.pid('A')), 'reviewer pauses');
reset role;
select is(public.partner_verified_on(pg_temp.pid('A')), null, 'verified_on is hidden while paused');
select is((select state_before_pause::text from public.partners where id = pg_temp.pid('A')), 'approved', 'pause remembers the earlier state');
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'pause', 'Pausing a second time') $$, pg_temp.pid('A')), 'P0001', 'invalid_transition', 'cannot pause a paused record');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'resume', 'Complaint closed') $$, pg_temp.pid('A')), 'reviewer resumes');
reset role;
select is((select profile_state::text || ':' || coalesce(state_before_pause::text, '-') from public.partners where id = pg_temp.pid('A')), 'approved:-', 'resume returns to the earlier state');

-- own_record and the reverification
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'pause', 'Pausing my own shop') $$, pg_temp.pid('W')), 'P0001', 'own_record', 'staff cannot decide their own shop');
select is((public.admin_shop_get(pg_temp.pid('W')) ->> 'can_decide')::boolean, false, 'can_decide is false on one''s own shop');
select throws_ok(format($$ select public.admin_record_shop_reverification(%L, 'Called the shop') $$, pg_temp.pid('B')), 'P0001', 'invalid_transition', 'reverification needs an approved profile');
select lives_ok(format($$ select public.admin_record_shop_reverification(%L, 'Visited the shop') $$, pg_temp.pid('A')), 'reverification on an approved profile');
reset role;
select is((select count(*)::int from public.partner_record_events where partner_id = pg_temp.pid('A') and kind = 'reverified'), 1, 'reverification is an event');

-- ---------------------------------------------------------------------------------------------
-- Suspension hides the record; restore shows it again (D2)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.review_partner_application(%L, 'suspended', 'Investigation') $$, pg_temp.app('A')), 'application suspended');
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.my_shop_profile(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'a suspended record looks like not_found to the owner');
select is((select effective_state::text from public.my_partner_workspaces()), 'suspended', 'workspaces still list it as suspended');
select pg_temp.as_user('RV');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'pause', 'Pausing during the suspension') $$, pg_temp.pid('A')), 'P0001', 'not_editable', 'staff cannot decide while suspended');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', 'Cleared') $$, pg_temp.app('A')), 'application restored');
reset role;
select is((select count(*)::int from public.partners where application_id = pg_temp.app('A')), 1, 'restore reuses the existing record');
select is((select profile_state::text from public.partners where id = pg_temp.pid('A')), 'approved', 'the profile state survives suspension');

-- ---------------------------------------------------------------------------------------------
-- Notifications (§8.7)
-- ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OA');
select ok((public.my_shop_shell(pg_temp.pid('A')) ->> 'unread')::int > 0, 'decisions left unread notifications');
select lives_ok(format($$ select public.mark_partner_notifications_read(%L) $$, pg_temp.pid('A')), 'mark all read');
select is((public.my_shop_shell(pg_temp.pid('A')) ->> 'unread')::int, 0, 'nothing unread afterwards');
select pg_temp.as_user('OB');
select is((select count(*)::int from public.my_partner_notifications(pg_temp.pid('B'))), 0, 'another owner sees none of these notifications');
reset role;
select throws_ok(format($$ insert into public.partner_notifications (user_id, partner_id, kind, params) values (%L, %L, 'change_approved', '{"text":"hi"}') $$,
  pg_temp.uid('OA'), pg_temp.pid('A')), '22023', 'invalid_field:params', 'notifications hold no free text');
-- Licence due item is computed, never stored.
update public.shop_licences set expires_on = current_date + 10 where partner_id = pg_temp.pid('A') and kind = 'drug_licence';
set local role authenticated;
select pg_temp.as_user('OA');
select is((select kind from public.my_partner_notifications(pg_temp.pid('A')) limit 1), 'licence_due', 'a due licence leads the list');
select is((select id from public.my_partner_notifications(pg_temp.pid('A')) limit 1), null, 'the licence item is computed (id null)');
reset role;

-- ---------------------------------------------------------------------------------------------
-- No hard deletes (P-15)
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ delete from public.partners where id = %L $$, pg_temp.pid('B')), '42501', null, 'records are never deleted');
select throws_ok(format($$ delete from public.shop_profiles where partner_id = %L $$, pg_temp.pid('B')), '42501', null, 'profiles are never deleted');
select throws_ok(format($$ delete from public.shop_licences where partner_id = %L $$, pg_temp.pid('B')), '42501', null, 'licences are never deleted');
select throws_ok(format($$ delete from public.shop_files where partner_id = %L $$, pg_temp.pid('B')), '42501', null, 'files are soft-deleted only');
select throws_ok(format($$ delete from public.partner_record_events where partner_id = %L $$, pg_temp.pid('A')), '42501', null, 'record events are append-only');
select throws_ok(format($$ update public.partner_record_events set reason = 'x' where partner_id = %L $$, pg_temp.pid('A')), '42501', null, 'record events cannot be edited');
select throws_ok(format($$ delete from public.partner_notifications where partner_id = %L $$, pg_temp.pid('A')), '42501', null, 'notifications are never deleted');
select throws_ok(format($$ delete from auth.users where id = %L $$, pg_temp.uid('OB')), '23503', null, 'a shop owner''s auth user cannot be hard-deleted (D3)');

select * from finish();
rollback;
