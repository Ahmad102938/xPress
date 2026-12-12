
-- C2b-1 (docs/specs/clinic-c2b1-hours-and-public-profile.md): clinic hours through the clinic functions,
-- reusing the P1 hours tables; directory rows show clinic hours and the clinic's own profile. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text, confirmed boolean) on commit drop;
insert into u values
  ('S1', 'f0400000-0000-4000-8000-000000000001', 'f0500000-0000-4000-8000-000000000001', 'c2b1.s1@example.test', true),
  ('OC', 'f0400000-0000-4000-8000-000000000011', 'f0500000-0000-4000-8000-000000000011', 'c2b1.oc@example.test', true),
  ('AD', 'f0400000-0000-4000-8000-000000000012', 'f0500000-0000-4000-8000-000000000012', 'c2b1.ad@example.test', true),
  ('AX', 'f0400000-0000-4000-8000-000000000013', 'f0500000-0000-4000-8000-000000000013', 'c2b1.ax@example.test', true),
  ('OD', 'f0400000-0000-4000-8000-000000000014', 'f0500000-0000-4000-8000-000000000014', 'c2b1.od@example.test', true),
  ('UN', 'f0400000-0000-4000-8000-000000000015', 'f0500000-0000-4000-8000-000000000015', 'c2b1.un@example.test', false),
  ('OS', 'f0400000-0000-4000-8000-000000000016', 'f0500000-0000-4000-8000-000000000016', 'c2b1.os@example.test', true);
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, case when confirmed then now() end, '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.profiles (id, full_name, email) select id, 'C2b1 ' || name, email from u where name in ('OC', 'AD', 'AX');
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C2b1 ' || name, 'active' from u where name = 'S1';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'S1';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'S1';

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f0600000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C2B1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f0600000-0000-4000-8000-000000000002', 'OD', 'clinic',
   '{"clinic_registration_number":"C2B1-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('S', 'f0600000-0000-4000-8000-000000000003', 'OS', 'shop',
   jsonb_build_object('drug_licence_number', 'C2B1-DL-S', 'drug_licence_issuing_authority', 'Test Authority',
     'drug_licence_expiry', to_char(current_date + 400, 'YYYY-MM-DD')));
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, description, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C2b1 Test ' || a.name, 'A test clinic description for ' || a.name || ' that is long enough.',
  '+9196300000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c2b1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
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


create function pg_temp.row(p_name text, p_detail boolean) returns jsonb language sql security definer as $$
  select public.directory_row((select id from apps where name = p_name), p_detail) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- An admin joins clinic C (owner OC invites AD; AD accepts).
set local role authenticated;
select pg_temp.as_user('OC');
select public.clinic_invite_member(pg_temp.app('C'), 'c2b1.ad@example.test');
select pg_temp.as_user('AD');
select public.respond_clinic_invite(pg_temp.member('c2b1.ad@example.test'), true);
reset role;

select is(pg_temp.row('C', false) ->> 'has_hours', 'false', 'a clinic without hours: has_hours false');
select is(pg_temp.row('C', false) ->> 'open_now', 'false', 'and not open now');

set local role authenticated;
select pg_temp.as_user('AD');
select lives_ok(format($$ select public.save_clinic_hours(%L, '{"1":[["00:00","24:00"]],"2":[["00:00","24:00"]],"3":[["00:00","24:00"]],"4":[["00:00","24:00"]],"5":[["00:00","24:00"]],"6":[["00:00","24:00"]],"7":[["00:00","24:00"]]}', null) $$, pg_temp.app('C')),
  'a clinic admin saves weekly hours');
select is(jsonb_typeof(public.my_clinic_hours(pg_temp.app('C')) -> 'week'), 'object', 'the hours read back');
select throws_ok(format($$ select public.save_clinic_hours(%L, '{"1":[["10:00","09:00"]]}', null) $$, pg_temp.app('C')),
  '22023', 'invalid_field:week', 'an invalid week is refused');
select lives_ok(format($$ select public.save_clinic_special_day(%L, null, current_date + 3, 'Festival', true, null) $$, pg_temp.app('C')),
  'a special closed day is saved');
select throws_ok(format($$ select public.save_clinic_special_day(%L, null, current_date + 3, 'Again', true, null) $$, pg_temp.app('C')),
  'P0001', 'already_pending', 'one special day per date');
select throws_ok(format($$ select public.save_clinic_special_day(%L, null, current_date - 1, 'Past', true, null) $$, pg_temp.app('C')),
  '22023', 'invalid_field:on_date', 'a past date is refused');
select lives_ok(format($$ select public.save_clinic_hours(%L, null, jsonb_build_object('on', true, 'starts_on', to_char(current_date + 10, 'YYYY-MM-DD'), 'ends_on', to_char(current_date + 12, 'YYYY-MM-DD'), 'note', 'Renovation')) $$, pg_temp.app('C')),
  'a scheduled closure is saved');
select lives_ok(format($$ select public.save_clinic_profile(%L, '{"description":"Family clinic.","facilities":["parking"],"appointment_instructions":"Bring old reports."}') $$, pg_temp.app('C')),
  'profile fields saved');
select pg_temp.as_user('OD');
select throws_ok(format($$ select public.save_clinic_hours(%L, '{"1":[]}', null) $$, pg_temp.app('C')), 'P0001', 'not_found', 'another clinic''s owner is refused');
select throws_ok(format('select public.my_clinic_hours(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'and cannot read the hours');
select pg_temp.as_user('OC');
select throws_ok(format($$ select public.save_shop_hours(%L, '{"1":[]}', null) $$, pg_temp.pid('C')), 'P0001', null, 'the shop function refuses a clinic record');
select lives_ok(format('select public.clinic_remove_member(%L, %L)', pg_temp.app('C'), pg_temp.member('c2b1.ad@example.test')), 'the owner removes the admin');
select pg_temp.as_user('AD');
select throws_ok(format($$ select public.save_clinic_hours(%L, '{"1":[]}', null) $$, pg_temp.app('C')), 'P0001', 'not_found', 'a removed admin cannot save hours');
reset role;

-- Directory rows
select is(pg_temp.row('C', false) ->> 'has_hours', 'true', 'the clinic row now has hours');
select is(pg_temp.row('C', false) ->> 'open_now', 'true', 'open all day: open now');
select is(jsonb_typeof(pg_temp.row('C', true) -> 'hours'), 'object', 'details carry the week');
select is(jsonb_array_length(pg_temp.row('C', true) -> 'special_days'), 1, 'details carry the special day');
select is(pg_temp.row('C', true) -> 'closure' ->> 'ends_on', to_char(current_date + 12, 'YYYY-MM-DD'), 'details carry the scheduled closure');
select is(pg_temp.row('C', true) ->> 'description', 'Family clinic.', 'details carry the description');
select is(pg_temp.row('C', true) -> 'facilities', '["parking"]'::jsonb, 'details carry the facilities');
select ok(not (pg_temp.row('C', true) ? 'email'), 'no email in the public payload');
select is((select count(*)::int from public.audit_log where subject_id = pg_temp.pid('C') and action like 'clinic\_profile.%'), 4,
  'hours, special day, closure and profile writes are audited');
select ok(not (pg_temp.row('S', false) ? 'description'), 'a shop row is unchanged');

select * from finish();
rollback;
