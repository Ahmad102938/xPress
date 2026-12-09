-- P2 staff alerts and escalation (docs/specs/shop-partner-p2-staff-alerts-escalation.md §9): escalate and send back
-- for change requests and profile reviews, senior-only decisions, no_senior_available, own_record, suspended,
-- pause clears escalation, reasons never reach the partner or audit metadata, derived alerts per role and
-- "new since seen", the cap counts escalations, no API privileges on staff_alert_marks. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);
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
  ('NX', 'e3000000-0000-4000-8000-000000000014', 'e4000000-0000-4000-8000-000000000014', 'p1.nx@example.test'),
  ('R2', 'e3000000-0000-4000-8000-000000000004', 'e4000000-0000-4000-8000-000000000004', 'p2.r2@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'P1 ' || name, 'active' from u where name in ('S1', 'RV', 'RC', 'R2');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'RV' then 'shop_reviewer' when 'R2' then 'shop_reviewer' else 'clinic_reviewer' end
from u where name in ('S1', 'RV', 'RC', 'R2');
insert into public.staff_sessions (session_id, user_id, chain_started_at)
select sid, id, now() from u where name in ('S1', 'RV', 'RC', 'R2');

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

create function pg_temp.req(p_shop text, p_kind text) returns uuid language sql security definer as $$
  select id from public.shop_change_requests where partner_id = pg_temp.pid(p_shop) and kind::text = p_kind
  order by created_at desc limit 1 $$;
create function pg_temp.alerts(p_kind text default null) returns text language sql security definer as $$
  select coalesce(string_agg(a.kind || ':' || coalesce(a.reference, ''), ',' order by a.kind, a.reference), '')
  from public.my_staff_alerts() a where p_kind is null or a.kind = p_kind $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where id = pg_temp.pid(p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.give_docs('A');
select pg_temp.give_docs('B');
set local role authenticated;
select pg_temp.as_user('OA');
select public.save_shop_hours(pg_temp.pid('A'), pg_temp.week(), null);
select public.request_shop_change(pg_temp.pid('A'), 'display_name', '{"display_name":"Shop A Renamed"}', 'Rebranded', null);
select pg_temp.as_user('OB');
select public.save_shop_hours(pg_temp.pid('B'), pg_temp.week(), null);
select public.request_shop_change(pg_temp.pid('B'), 'primary_phone', '{"primary_phone":"+919822222222"}', 'New number', null);

-- ---------------------------------------------------------------------------------------------
-- Alerts (E6): derived, per role
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('R2');
select is(pg_temp.alerts(), (select string_agg('change_requested:' || r, ',' order by r) from unnest(array[pg_temp.ref('A'), pg_temp.ref('B')]) r), 'a reviewer sees both pending change requests');
select is((select new_count from public.my_staff_alert_counts()), 2, 'both are new');
select lives_ok($$ select public.mark_staff_alerts_seen() $$, 'mark the list seen');
select is((select new_count from public.my_staff_alert_counts()), 0, 'nothing is new after opening the list');
select is((select open_count from public.my_staff_alert_counts()), 2, 'still two open items');
select pg_temp.as_user('RC');
select is(pg_temp.alerts(), '', 'a clinic reviewer gets no shop alerts');
select pg_temp.as_user('OA');
select is(pg_temp.alerts(), '', 'a partner gets no staff alerts');
select pg_temp.as_user('RV');
select ok(pg_temp.alerts() not like '%' || pg_temp.ref('W') || '%', 'a reviewer never sees alerts for their own shop');

-- Profile submitted appears for reviewers.
select pg_temp.as_user('OA');
select public.submit_shop_profile(pg_temp.pid('A'));
reset role;
-- One test transaction: submitted_at is the transaction start; a real submission comes after the mark.
update public.partners set submitted_at = clock_timestamp() where id = pg_temp.pid('A');
set local role authenticated;
select pg_temp.as_user('R2');
select is(pg_temp.alerts('profile_submitted'), 'profile_submitted:' || pg_temp.ref('A'), 'a submitted profile is an alert');
select is((select new_count from public.my_staff_alert_counts()), 1, 'and it is new');

-- ---------------------------------------------------------------------------------------------
-- Change request escalation (§3.1)
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'short') $$, pg_temp.req('A', 'display_name')), 'P0001', 'reason_required', 'escalation needs a reason');
select lives_ok(format($$ select public.admin_escalate_shop_change(%L, 'Name looks like another brand') $$, pg_temp.req('A', 'display_name')), 'a reviewer escalates');
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'Name looks like another brand') $$, pg_temp.req('A', 'display_name')), 'P0001', 'already_escalated', 'cannot escalate twice');
select throws_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'display_name')), 'P0001', 'escalated_senior_only', 'an ordinary reviewer cannot decide it now');
select is(pg_temp.alerts('change_escalated'), '', 'escalated items leave ordinary reviewers'' alerts');
select pg_temp.as_user('S1');
select is(pg_temp.alerts('change_escalated'), 'change_escalated:' || pg_temp.ref('A'), 'a senior sees the escalated item');
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'Senior escalating again') $$, pg_temp.req('B', 'primary_phone')), 'P0001', 'invalid_transition', 'a senior does not escalate');
reset role;
select is((select kind::text || '|' || params::text from public.partner_notifications where partner_id = pg_temp.pid('A') and kind = 'change_escalated'),
  'change_escalated|{"change_kind": "display_name"}', 'the partner is told, with the field only');
select ok(not exists (select 1 from public.audit_log where action = 'shop_change.escalated' and subject_id = pg_temp.pid('A')
  and metadata::text ~ 'another brand'), 'the reason never reaches audit metadata');
set local role authenticated;
select pg_temp.as_user('OA');
select ok(public.my_shop_profile(pg_temp.pid('A'))::text !~ 'another brand', 'the partner never sees the reason');
select is((select (x #>> '{open,escalated}')::boolean from jsonb_array_elements(public.my_shop_profile(pg_temp.pid('A')) -> 'changes') x where x ->> 'kind' = 'display_name'), true, 'the partner sees that it is escalated');
select pg_temp.as_user('S1');
select is((select x ->> 'escalation_reason' from jsonb_array_elements(public.admin_shop_get(pg_temp.pid('A')) -> 'change_requests') x where x ->> 'kind' = 'display_name'),
  'Name looks like another brand', 'staff see the reason');
select lives_ok(format($$ select public.admin_send_back_shop_change(%L, 'Fine for a normal review') $$, pg_temp.req('A', 'display_name')), 'a senior sends it back');
select pg_temp.as_user('R2');
select throws_ok(format($$ select public.admin_send_back_shop_change(%L, 'Fine for a normal review') $$, pg_temp.req('A', 'display_name')), 'P0001', 'escalated_senior_only', 'only a senior sends back');
select is(pg_temp.alerts('change_requested'), (select string_agg('change_requested:' || r, ',' order by r) from unnest(array[pg_temp.ref('A'), pg_temp.ref('B')]) r), 'it is back in the reviewers'' list');
select lives_ok(format($$ select public.admin_escalate_shop_change(%L, 'Still unsure about the name') $$, pg_temp.req('A', 'display_name')), 'escalated again');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.admin_decide_shop_change(%L, 'approve', null) $$, pg_temp.req('A', 'display_name')), 'a senior approves it');
select pg_temp.as_user('R2');
select is(pg_temp.alerts('change_escalated') || pg_temp.alerts('change_requested'), 'change_requested:' || pg_temp.ref('B'), 'decided items vanish from every list');

-- ---------------------------------------------------------------------------------------------
-- Profile escalation (§3.2) and pause (E8)
-- ---------------------------------------------------------------------------------------------
select lives_ok(format($$ select public.admin_escalate_shop_profile(%L, 'Licence scan unclear') $$, pg_temp.pid('A')), 'a reviewer escalates a profile');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('A')), 'P0001', 'escalated_senior_only', 'only a senior approves it');
select throws_ok(format($$ select public.admin_decide_shop_profile(%L, 'request_changes', 'Upload a new scan please') $$, pg_temp.pid('A')), 'P0001', 'escalated_senior_only', 'or requests changes');
reset role;
select is((select count(*)::int from public.partner_notifications where partner_id = pg_temp.pid('A') and kind = 'profile_escalated'), 1, 'the partner is told');
select is((select reason from public.partner_record_events where partner_id = pg_temp.pid('A') and kind = 'escalated'), 'Licence scan unclear', 'the reason is a record event');
set local role authenticated;
select pg_temp.as_user('OA');
select is((public.my_shop_dashboard(pg_temp.pid('A')) ->> 'escalated')::boolean, true, 'the partner dashboard shows escalated');
select pg_temp.as_user('R2');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'pause', 'Complaint under review') $$, pg_temp.pid('A')), 'any reviewer may pause');
reset role;
select is((select escalated_at from public.partners where id = pg_temp.pid('A')), null, 'pausing clears the escalation (E8)');
set local role authenticated;
select pg_temp.as_user('R2');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'resume', 'Complaint closed') $$, pg_temp.pid('A')), 'resume');
select is(pg_temp.alerts('profile_escalated'), '', 'the resumed profile is an ordinary review');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.admin_decide_shop_profile(%L, 'approve', null) $$, pg_temp.pid('A')), 'a senior can approve an ordinary review');

-- ---------------------------------------------------------------------------------------------
-- own_record, suspended, no senior available, cap, privileges
-- ---------------------------------------------------------------------------------------------
select pg_temp.as_user('RV');
select public.request_shop_change(pg_temp.pid('W'), 'display_name', '{"display_name":"Reviewer Shop"}', 'Rename', null);
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'Escalating my own shop') $$, pg_temp.req('W', 'display_name')), 'P0001', 'own_record', 'no escalation on your own shop');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.review_partner_application(%L, 'suspended', 'Investigation') $$, pg_temp.app('B')), 'suspend shop B');
select pg_temp.as_user('R2');
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'Escalating while suspended') $$, pg_temp.req('B', 'primary_phone')), 'P0001', 'not_editable', 'nothing happens while suspended');
select ok(pg_temp.alerts() not like '%' || pg_temp.ref('B') || '%', 'a suspended shop leaves the alert list');
select pg_temp.as_user('S1');
select lives_ok(format($$ select public.review_partner_application(%L, 'approved', 'Cleared') $$, pg_temp.app('B')), 'restore shop B');
reset role;
update public.staff_role_assignments set revoked_at = now(), revoke_reason = 'test' where user_id = pg_temp.uid('S1');
insert into public.staff_role_assignments (user_id, role_key) select pg_temp.uid('S1'), 'shop_reviewer';
set local role authenticated;
select pg_temp.as_user('R2');
select throws_ok(format($$ select public.admin_escalate_shop_change(%L, 'Nobody senior is around') $$, pg_temp.req('B', 'primary_phone')), 'P0001', 'no_senior_available', 'no escalation when no senior can decide (E7)');
reset role;
select ok((select prosrc from pg_proc where proname = 'shop_staff_decisions_cap') ~ 'shop_change.escalated', 'escalations count towards the hourly cap (E9)');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and table_name = 'staff_alert_marks'
  and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')), 0, 'no API privilege on staff_alert_marks');
select ok((select relrowsecurity from pg_class where oid = 'public.staff_alert_marks'::regclass), 'RLS on staff_alert_marks');
select throws_ok(format($$ insert into public.shop_change_requests (partner_id, kind, proposed, owner_reason, created_by, escalated_at, escalated_by, escalation_reason)
  values (%L, 'display_name', '{"display_name":"X Y"}', 'r', %L, now(), %L, 'x') $$, pg_temp.pid('B'), pg_temp.uid('OB'), pg_temp.uid('R2')),
  '22023', 'invalid_field:escalated_at', 'a new request cannot start escalated');

select * from finish();
rollback;
