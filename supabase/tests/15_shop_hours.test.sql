-- P1 hours and live details (docs/specs/shop-partner-p1.md §6.4, §8.3-§8.4, §16.3): weekly hours, special days,
-- temporary closures, the open/closed precedence, details, nothing-changed saves and the owner write cap.
-- Synthetic users only. Rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);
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

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function pg_temp.at(p_date date, p_time text) returns timestamptz language sql as $$
  select (p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Kolkata' $$;
-- The next date (from tomorrow) with the given ISO weekday.
create function pg_temp.next_dow(p_dow int) returns date language sql as $$
  select d::date from generate_series(pg_temp.today() + 1, pg_temp.today() + 7, interval '1 day') d
  where extract(isodow from d) = p_dow limit 1 $$;
create function pg_temp.open_at(p_name text, p_at timestamptz) returns text language sql security definer as $$
  select o.is_open::text || ':' || o.source from public.shop_open_state(pg_temp.pid(p_name), p_at) o $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('OA');

-- ---------------------------------------------------------------------------------------------
-- Weekly hours
-- ---------------------------------------------------------------------------------------------
select is(public.my_shop_hours(pg_temp.pid('A')) -> 'week', 'null'::jsonb, 'a new shop has no hours');
select is(public.my_shop_hours(pg_temp.pid('A')) #>> '{open_now,source}', 'none', 'no hours: source none');
select throws_ok(format($$ select public.save_shop_hours(%L, '{"1":[]}'::jsonb, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:week', 'all seven days are required');
select throws_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'),
  jsonb_set(pg_temp.week(), '{2}', '[["10:00","09:00"]]')), '22023', 'invalid_field:week', 'open after close is refused');
select throws_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'),
  jsonb_set(pg_temp.week(), '{2}', '[["09:00","12:00"],["11:30","14:00"]]')), '22023', 'invalid_field:week', 'overlapping intervals are refused');
select throws_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'),
  jsonb_set(pg_temp.week(), '{2}', '[["09:15","12:00"]]')), '22023', 'invalid_field:week', 'times are on the half hour');
select throws_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'),
  jsonb_set(pg_temp.week(), '{2}', '[["06:00","07:00"],["08:00","09:00"],["10:00","11:00"],["12:00","13:00"]]')), '22023', 'invalid_field:week', 'at most shop_max_intervals_per_day intervals');
select lives_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'),
  jsonb_set(pg_temp.week(), '{7}', '[["22:00","24:00"]]')), '24:00 is a valid close');
select lives_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'), pg_temp.week()), 'owner saves the week');
select is(public.my_shop_hours(pg_temp.pid('A')) -> 'week', pg_temp.week(), 'the saved week is returned');
select is(pg_temp.audits('A', 'shop.hours_saved'), 2::bigint, 'each real save is audited');
select lives_ok(format($$ select public.save_shop_hours(%L, %L::jsonb, null) $$, pg_temp.pid('A'), pg_temp.week()), 'saving the same week again');
select is(pg_temp.audits('A', 'shop.hours_saved'), 2::bigint, 'an unchanged save writes nothing');
reset role;
select is((select count(*)::int from public.shop_hours_versions where partner_id = pg_temp.pid('A')), 2, 'each change adds a version (history kept)');
set local role authenticated;
select pg_temp.as_user('OA');

-- Open/closed (Monday 09:00-13:00 and 14:00-21:00; Sunday closed).
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(1), '09:00')), 'true:weekly', 'open at the opening time (inclusive)');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(1), '13:00')), 'false:weekly', 'closed at the closing time (exclusive)');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(1), '13:30')), 'false:weekly', 'closed during the break');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(1), '20:59')), 'true:weekly', 'open just before closing');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(7), '12:00')), 'false:weekly', 'closed on a day without hours');

-- ---------------------------------------------------------------------------------------------
-- Special days
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() - 1, 'Past', true, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:on_date', 'no special day in the past');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() + 400, 'Far', true, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:on_date', 'no special day beyond the horizon');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() + 5, '', true, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:label', 'a label is required');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() + 5, 'Fair', false, '[]') $$, pg_temp.pid('A')), '22023', 'invalid_field:intervals', 'an open special day needs hours');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() + 5, 'Fair', true, '[["09:00","10:00"]]') $$, pg_temp.pid('A')), '22023', 'invalid_field:intervals', 'a closed special day has no hours');
create temporary table sd (name text primary key, id uuid) on commit drop;
grant select, insert on sd to authenticated;
insert into sd select 'holiday', public.save_shop_special_day(pg_temp.pid('A'), null, pg_temp.next_dow(1), 'Holiday', true, null);
insert into sd select 'fair', public.save_shop_special_day(pg_temp.pid('A'), null, pg_temp.next_dow(7), 'Fair', false, '[["10:00","14:00"]]');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(1), '10:00')), 'false:special_day', 'a closed special day overrides the week');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(7), '11:00')), 'true:special_day', 'an open special day overrides a closed weekday');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(7), '15:00')), 'false:special_day', 'only the special day''s hours apply');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, %L, 'Again', true, null) $$, pg_temp.pid('A'), pg_temp.next_dow(1)), 'P0001', 'already_pending', 'one live special day per date');
select is(public.save_shop_special_day(pg_temp.pid('A'), (select id from sd where name = 'holiday'), pg_temp.next_dow(1), 'Holiday', true, null),
  (select id from sd where name = 'holiday'), 'saving it unchanged keeps the same row');
select isnt(public.save_shop_special_day(pg_temp.pid('A'), (select id from sd where name = 'holiday'), pg_temp.next_dow(1), 'Bank holiday', true, null),
  (select id from sd where name = 'holiday'), 'editing replaces the row');
select is(jsonb_array_length(public.my_shop_hours(pg_temp.pid('A')) -> 'special_days'), 2, 'two live special days are listed');
select throws_ok(format($$ select public.remove_shop_special_day(%L, %L) $$, pg_temp.pid('A'), (select id from sd where name = 'holiday')), 'P0001', 'not_found', 'a replaced day cannot be removed again');
select lives_ok(format($$ select public.remove_shop_special_day(%L, %L) $$, pg_temp.pid('A'), (select id from sd where name = 'fair')), 'remove a special day');
select is(jsonb_array_length(public.my_shop_hours(pg_temp.pid('A')) -> 'special_days'), 1, 'one live special day left');
select pg_temp.as_user('OB');
select throws_ok(format($$ select public.remove_shop_special_day(%L, %L) $$, pg_temp.pid('A'), (select id from sd where name = 'fair')), 'P0001', 'not_found', 'another owner cannot remove it');
select throws_ok(format($$ select public.remove_shop_special_day(%L, %L) $$, pg_temp.pid('B'), (select id from sd where name = 'fair')), 'P0001', 'not_found', 'a day of another shop is not found through one''s own shop');
reset role;
update public.app_settings set int_value = 1 where key = 'shop_max_special_days';
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format($$ select public.save_shop_special_day(%L, null, pg_temp.today() + 20, 'Extra', true, null) $$, pg_temp.pid('A')), 'P0001', 'limit_reached', 'shop_max_special_days is enforced');
reset role;
select throws_ok(format($$ delete from public.shop_special_days where partner_id = %L $$, pg_temp.pid('A')), '42501', null, 'special days are never deleted');
set local role authenticated;
select pg_temp.as_user('OA');

-- ---------------------------------------------------------------------------------------------
-- Temporary closures (precedence over everything)
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.set_shop_closure(%L, pg_temp.today() - 1, null, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:starts_on', 'a new closure cannot start in the past');
select throws_ok(format($$ select public.set_shop_closure(%L, pg_temp.today() + 3, pg_temp.today() + 2, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:ends_on', 'end before start is refused');
select lives_ok(format($$ select public.set_shop_closure(%L, %L, null, 'Renovation') $$, pg_temp.pid('A'), pg_temp.next_dow(7)), 'set an open-ended closure');
select is(pg_temp.open_at('A', pg_temp.at(pg_temp.next_dow(7), '11:00')), 'false:temporary_closure', 'a closure overrides a special day');
select is(public.my_shop_hours(pg_temp.pid('A')) #>> '{closure,note}', 'Renovation', 'the closure is returned');
select lives_ok(format($$ select public.save_shop_hours(%L, null, %L::jsonb) $$, pg_temp.pid('A'),
  jsonb_build_object('on', true, 'starts_on', pg_temp.next_dow(7), 'ends_on', pg_temp.next_dow(7) + 2, 'note', 'Renovation')), 'the hours bar changes the closure end');
reset role;
select is((select count(*)::int from public.shop_temporary_closures where partner_id = pg_temp.pid('A') and ended_at is null), 1, 'replacing a closure ends the old one');
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format($$ select public.end_shop_closure(%L) $$, pg_temp.pid('A')), 'end the closure');
select throws_ok(format($$ select public.end_shop_closure(%L) $$, pg_temp.pid('A')), 'P0001', 'not_found', 'nothing left to end');
select is(public.my_shop_hours(pg_temp.pid('A')) -> 'closure', 'null'::jsonb, 'no closure afterwards');
select lives_ok(format($$ select public.save_shop_hours(%L, null, '{"on": false}'::jsonb) $$, pg_temp.pid('A')), 'turning off a closure that is already off');
select throws_ok(format($$ select public.save_shop_hours(%L, null, '{"on": "yes"}'::jsonb) $$, pg_temp.pid('A')), 'P0001', 'invalid_input', 'the closure switch must be a boolean');

-- Closed today: the dashboard Today card.
select lives_ok(format($$ select public.set_shop_closure(%L, pg_temp.today(), pg_temp.today(), null) $$, pg_temp.pid('A')), 'close for today');
select is(public.my_shop_dashboard(pg_temp.pid('A')) #>> '{today,source}', 'temporary_closure', 'Today shows the closure');
select is(public.my_shop_dashboard(pg_temp.pid('A')) #>> '{today,is_open}', 'false', 'Today shows closed');

-- ---------------------------------------------------------------------------------------------
-- Live details (P-6)
-- ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.update_shop_details(%L, null, '12345', null) $$, pg_temp.pid('A')), '22023', 'invalid_field:alternate_phone', 'alternate phone must be an Indian mobile');
select throws_ok(format($$ select public.update_shop_details(%L, null, null, 'not-an-email') $$, pg_temp.pid('A')), '22023', 'invalid_field:business_email', 'email is checked');
select throws_ok(format($$ select public.update_shop_details(%L, repeat('x', 501), null, null) $$, pg_temp.pid('A')), '22023', 'invalid_field:description', 'description is at most 500 characters');
select lives_ok(format($$ select public.update_shop_details(%L, '  Family-run since 1990  ', '+919811111111', '') $$, pg_temp.pid('A')), 'owner updates live details');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'description', 'Family-run since 1990', 'description is trimmed');
select is(public.my_shop_profile(pg_temp.pid('A')) ->> 'business_email', null, 'an empty email clears it');
reset role;
select is((select metadata from public.audit_log where subject_id = pg_temp.pid('A') and action = 'shop.details_updated'),
  '{"fields": ["description", "alternate_phone", "business_email"]}'::jsonb, 'the audit names the changed fields, never values');
set local role authenticated;
select pg_temp.as_user('OA');
select lives_ok(format($$ select public.update_shop_details(%L, 'Family-run since 1990', '+919811111111', null) $$, pg_temp.pid('A')), 'an unchanged save');
select is(pg_temp.audits('A', 'shop.details_updated'), 1::bigint, 'an unchanged save writes nothing');

-- ---------------------------------------------------------------------------------------------
-- Owner write cap (shop_owner_writes_per_hour)
-- ---------------------------------------------------------------------------------------------
reset role;
update public.app_settings set int_value = 2 where key = 'shop_owner_writes_per_hour';
set local role authenticated;
select pg_temp.as_user('OB');
select lives_ok(format($$ select public.update_shop_details(%L, 'one', null, null) $$, pg_temp.pid('B')), 'write 1 of 2');
select lives_ok(format($$ select public.update_shop_details(%L, 'two', null, null) $$, pg_temp.pid('B')), 'write 2 of 2');
select throws_ok(format($$ select public.update_shop_details(%L, 'three', null, null) $$, pg_temp.pid('B')), 'P0001', 'rate_limited', 'the third audited write in an hour is refused');
select lives_ok(format($$ select public.update_shop_details(%L, 'two', null, null) $$, pg_temp.pid('B')), 'a no-op save is not counted or refused');
select lives_ok(format($$ select public.my_shop_hours(%L) $$, pg_temp.pid('B')), 'reads are not capped');
reset role;

select * from finish();
rollback;
