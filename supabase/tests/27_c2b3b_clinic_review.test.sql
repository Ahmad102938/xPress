-- C2b-3b (docs/specs/clinic-c2b3b-profile-review.md): a new clinic is hidden until HCQ approves its
-- profile; checklist, submit, ask for changes, resubmit, approve; own_record; reviewer roles. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f0d00000-0000-4000-8000-000000000001', 'f0e00000-0000-4000-8000-000000000001', 'c2b3b.s1@example.test', true),
  ('OC', 'f0d00000-0000-4000-8000-000000000011', 'f0e00000-0000-4000-8000-000000000011', 'c2b3b.oc@example.test', true),
  ('AD', 'f0d00000-0000-4000-8000-000000000012', 'f0e00000-0000-4000-8000-000000000012', 'c2b3b.ad@example.test', true),
  ('AX', 'f0d00000-0000-4000-8000-000000000013', 'f0e00000-0000-4000-8000-000000000013', 'c2b3b.ax@example.test', true),
  ('OD', 'f0d00000-0000-4000-8000-000000000014', 'f0e00000-0000-4000-8000-000000000014', 'c2b3b.od@example.test', true),
  ('UN', 'f0d00000-0000-4000-8000-000000000015', 'f0e00000-0000-4000-8000-000000000015', 'c2b3b.un@example.test', false),
  ('OS', 'f0d00000-0000-4000-8000-000000000016', 'f0e00000-0000-4000-8000-000000000016', 'c2b3b.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2b3b ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3b ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';
insert into u values
  ('RV', 'f0d00000-0000-4000-8000-000000000021', 'f0e00000-0000-4000-8000-000000000021', 'c2b3b.rv@example.test', true),
  ('SR', 'f0d00000-0000-4000-8000-000000000022', 'f0e00000-0000-4000-8000-000000000022', 'c2b3b.sr@example.test', true);
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u where name in ('RV', 'SR');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u where name in ('RV', 'SR');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b3b ' || name, 'active' from u where name in ('RV', 'SR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'RV' then 'clinic_reviewer' else 'shop_reviewer' end from u where name in ('RV', 'SR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('RV', 'SR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f0f00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2B3B-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f0f00000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2B3B-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f0f00000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2B3B-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2b3b Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196600000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2b3b.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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


create function pg_temp.reasons(p_name text) returns jsonb language sql security definer as $$
  select to_jsonb(public.partner_listing_reasons((select id from apps where name = p_name))) $$;
create function pg_temp.state(p_name text) returns text language sql security definer as $$
  select profile_state::text from public.partners where application_id = (select id from apps where name = p_name) $$;
grant execute on all functions in schema pg_temp to authenticated;

select is(pg_temp.state('C'), 'draft', 'a clinic approved after C2b-3b starts as draft');
select ok(pg_temp.reasons('C') ? 'clinic_profile', 'and is not listed until its profile is approved');

set local role authenticated;
select pg_temp.as_user('OC');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'review' -> 'missing', '["hours", "location"]'::jsonb, 'the checklist names the missing steps');
select throws_ok(format('select public.submit_clinic_profile(%L)', pg_temp.app('C')), 'P0001', 'checklist_incomplete', 'an incomplete profile cannot be submitted');
select lives_ok(format($$ select public.save_clinic_hours(%L, '{"1":[["09:00","17:00"]],"2":[],"3":[],"4":[],"5":[],"6":[],"7":[]}', null) $$, pg_temp.app('C')), 'hours added');
reset role;
update public.partner_listings l set lat = 23.25, lng = 77.41, pin_state = 'confirmed',
  pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
where l.application_id = pg_temp.app('C');
set local role authenticated;
select pg_temp.as_user('OC');
select lives_ok(format('select public.submit_clinic_profile(%L)', pg_temp.app('C')), 'the owner submits the complete profile');
select is(pg_temp.state('C'), 'in_review', 'the profile is in review');
select throws_ok(format('select public.submit_clinic_profile(%L)', pg_temp.app('C')), 'P0001', 'invalid_transition', 'it cannot be submitted twice');

select pg_temp.as_user('SR');
select throws_ok(format('select public.admin_decide_clinic_profile(%L, ''approve'', null)', pg_temp.pid('C')), 'P0001', 'not_authorised', 'a shop reviewer cannot decide');
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_decide_clinic_profile(%L, ''changes'', ''short'')', pg_temp.pid('C')), 'P0001', 'reason_required', 'asking for changes needs a reason');
select lives_ok(format('select public.admin_decide_clinic_profile(%L, ''changes'', ''Please add a clearer description of services'')', pg_temp.pid('C')),
  'the reviewer asks for changes');
select pg_temp.as_user('OC');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'review' ->> 'reason', 'Please add a clearer description of services', 'the clinic sees the reason');
select lives_ok(format('select public.submit_clinic_profile(%L)', pg_temp.app('C')), 'and resubmits');
select pg_temp.as_user('RV');
select lives_ok(format('select public.admin_decide_clinic_profile(%L, ''approve'', null)', pg_temp.pid('C')), 'the reviewer approves');
select throws_ok(format('select public.admin_decide_clinic_profile(%L, ''approve'', null)', pg_temp.pid('C')), 'P0001', 'invalid_transition', 'an approved profile cannot be approved again');
reset role;
select ok(not (pg_temp.reasons('C') ? 'clinic_profile'), 'the approved profile no longer hides the clinic');
select is((select count(*)::int from public.partner_record_events e join public.partners p on p.id = e.partner_id
           where p.application_id = pg_temp.app('C') and e.kind = 'state_changed'), 4, 'each state change is in the record history');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('C') and action in
  ('clinic_profile.submitted', 'clinic_profile.profile_approved', 'clinic_profile.profile_changes_requested')), 4, 'submits and decisions are audited');

-- A reviewer on the clinic team may not decide.
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_at, responded_at)
select pg_temp.pid('D'), id, email, 'clinic_admin', 'active', now(), now() from u where name = 'RV';
update public.partners set profile_state = 'in_review' where id = pg_temp.pid('D');
set local role authenticated;
select pg_temp.as_user('RV');
select throws_ok(format('select public.admin_decide_clinic_profile(%L, ''approve'', null)', pg_temp.pid('D')), 'P0001', 'own_record', 'a team member cannot decide');
reset role;

select * from finish();
rollback;
