-- OF1a, OF1b (docs/specs/offers-of1-discounts.md §3 to §5, §10): offers, who may start them, the price, codes and limits,
-- reservations with the visit hold, booking, moving, cancelling, and what each side sees. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(142);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fda00000-0000-4000-8000-000000000001', 'fdb00000-0000-4000-8000-000000000001', 'of1.s1@example.test'),
  ('S2', 'fda00000-0000-4000-8000-000000000003', 'fdb00000-0000-4000-8000-000000000003', 'of1.s2@example.test'),
  ('CR', 'fda00000-0000-4000-8000-000000000002', 'fdb00000-0000-4000-8000-000000000002', 'of1.cr@example.test'),
  ('OC', 'fda00000-0000-4000-8000-000000000011', 'fdb00000-0000-4000-8000-000000000011', 'of1.oc@example.test'),
  ('OE', 'fda00000-0000-4000-8000-000000000012', 'fdb00000-0000-4000-8000-000000000012', 'of1.oe@example.test'),
  ('OD', 'fda00000-0000-4000-8000-000000000021', 'fdb00000-0000-4000-8000-000000000021', 'of1.od@example.test'),
  ('PA', 'fda00000-0000-4000-8000-000000000031', 'fdb00000-0000-4000-8000-000000000031', 'of1.pa@example.test'),
  ('PB', 'fda00000-0000-4000-8000-000000000032', 'fdb00000-0000-4000-8000-000000000032', 'of1.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'OF1 ' || name, 'active' from u where name in ('S1', 'S2', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case when name in ('S1', 'S2') then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'S2', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'S2', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'fdc00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"OF1-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('E', 'fdc00000-0000-4000-8000-000000000003', 'OE', 'clinic',
   '{"clinic_registration_number":"OF1-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fdc00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"OF1-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'OF1 Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'of1.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/of1-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OE', 'OD');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant select, insert on u, apps, ids to authenticated;
create function pg_temp.as_user(p_name text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from u where name = p_name), 'role', 'authenticated', 'aal', 'aal1',
      'session_id', (select sid from u where name = p_name))::text, true);
$$;
create function pg_temp.app(p_name text) returns uuid language sql as $$ select id from apps where name = p_name $$;
create function pg_temp.pid(p_name text) returns uuid language sql security definer as $$
  select id from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.ref(p_name text) returns text language sql security definer as $$
  select reference from public.partners where application_id = (select id from apps where name = p_name) $$;
create function pg_temp.at(p_days integer, p_time text) returns timestamptz language sql security definer as $$
  select ((public.ist_today() + p_days)::timestamp + p_time::time) at time zone 'Asia/Kolkata' $$;
create function pg_temp.selfp(p_name text) returns uuid language sql security definer as $$
  select patient_profile_id from public.profile_access where account_id = (select id from u where name = p_name) and relationship = 'self' $$;
create function pg_temp.appt(p_ref text) returns public.appointments language sql security definer as $$
  select * from public.appointments where reference = p_ref $$;
create function pg_temp.bookable(p_days integer) returns text language sql security definer as $$
  select public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + p_days, 1) ->> 'bookable' $$;
create function pg_temp.today() returns date language sql security definer as $$ select public.ist_today() $$;
create function pg_temp.free(p_days integer) returns bigint language sql security definer as $$
  select jsonb_array_length(public.directory_free_slots(pg_temp.ref('C'), pg_temp.ref('D'), public.ist_today() + p_days, 1) -> 'slots')::bigint $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
select pg_temp.as_user('PA');
select public.finish_signup('Test Patient A', false, 'email');
insert into ids select 'dep', public.create_dependent('Test Child A', (current_date - interval '6 years')::date, 'child', null, null, '+919000000077', true);
select pg_temp.as_user('PB');
select public.finish_signup('Test Patient B', false, 'email');
reset role;
update public.partners set profile_state = 'approved' where application_id in (pg_temp.app('C'), pg_temp.app('E'));
insert into public.shop_hours_versions (partner_id, week)
select c, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x)
from (select '[["00:00","24:00"]]'::jsonb x) y, unnest(array[pg_temp.pid('C'), pg_temp.pid('E')]) c;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now()),
  (pg_temp.pid('E'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OE'), (select id from u where name = 'OD'), now());
update public.clinic_doctor_links set state = 'active', decided_at = now() where doctor_id = pg_temp.pid('D');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x), 30, public.ist_today(), 'active', 'clinic',
  (select id from u where name = 'OC') from public.clinic_doctor_links l, (select '[["09:00","12:00"]]'::jsonb x) y where l.doctor_id = pg_temp.pid('D');
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, 50000, (select id from u where name = 'OD') from public.clinic_doctor_links l where l.doctor_id = pg_temp.pid('D');
update public.doctor_profiles set booking_enabled = true, booking_set_by = (select id from u where name = 'S1'), booking_set_at = now()
where partner_id = pg_temp.pid('D');
set local role authenticated;
reset role;
update public.app_settings set int_value = 1 where key = 'clinic_booking_open';

create function pg_temp.off(p_name text) returns public.offers language sql security definer as $$ select * from public.offers where name = p_name $$;
create function pg_temp.fields(p_name text, p_more jsonb) returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'title_en', 'Test offer', 'title_hi', 'Test offer hi', 'kind', 'code', 'amount_paise', 10000,
    'starts_at', now() - interval '1 day', 'ends_at', now() + interval '20 days', 'max_uses', 100, 'max_uses_per_account', 5,
    'budget_paise', 100000, 'clinic_budget_paise', 100000) || p_more $$;
create function pg_temp.start(p_name text, p_more jsonb) returns text language plpgsql as $$
declare r jsonb; begin
  r := public.admin_save_offer(null, null, pg_temp.fields(p_name, p_more));
  return public.admin_submit_offer((r ->> 'id')::uuid, (r ->> 'version')::integer) ->> 'state';
end $$;
create function pg_temp.set_state(p_name text, p_action text) returns void language sql as $$
  select public.admin_set_offer_state((pg_temp.off(p_name)).id, (pg_temp.off(p_name)).version, p_action) $$;

create function pg_temp.hold(p_days integer, p_time text) returns jsonb language sql as $$
  select public.hold_clinic_slot(pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(p_days, p_time)) $$;
create function pg_temp.apply(p_days integer, p_time text, p_code text) returns jsonb language sql as $$
  select public.apply_visit_offer(pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(p_days, p_time), p_code) $$;
create function pg_temp.book(p_who text, p_days integer, p_time text, p_offer text, p_discount integer) returns jsonb language sql as $$
  select public.book_clinic_visit(pg_temp.selfp(p_who), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(p_days, p_time), 50000,
    (pg_temp.off(p_offer)).reference, p_discount) $$;
create function pg_temp.price(p jsonb) returns text language sql as $$
  select concat_ws(' ', p ->> 'fee_paise', p ->> 'discount_paise', p ->> 'to_pay_paise', p ->> 'refused') $$;
create function pg_temp.forget() returns void language sql security definer as $$ delete from public.rate_limits $$;
create function pg_temp.uses() returns bigint language sql security definer as $$ select count(*) from public.offer_uses $$;
create function pg_temp.reserved() returns text language sql security definer as $$
  select string_agg(coalesce(o.name, '-') || ' ' || coalesce(h.discount_paise, 0), ',') from public.slot_holds h left join public.offers o on o.id = h.offer_id $$;
create function pg_temp.disc(p_fee integer, p_amount integer, p_bps integer, p_max integer) returns integer language sql security definer as $$
  select public.offer_discount(jsonb_populate_record(null::public.offers,
    jsonb_build_object('amount_paise', p_amount, 'percent_bps', p_bps, 'max_discount_paise', p_max)), p_fee) $$;
create function pg_temp.setting(p_key text, p_v integer) returns void language sql security definer as $$
  update public.app_settings set int_value = p_v where key = p_key $$;
create function pg_temp.audits(p_action text) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where action = p_action and created_at >= now() $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Closed to every API role ----------------------------------------------------------------------------
select is((select count(*) from pg_class where oid in ('public.offers'::regclass, 'public.offer_uses'::regclass) and relrowsecurity), 2::bigint, 'RLS is on');
select is((select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete']) p,
  unnest(array['public.offers', 'public.offer_uses']) t where has_table_privilege(r, t, p)), 0::bigint, 'no API role can touch the tables');
select is((select array_agg(p.proname::text order by p.proname::text) from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname ~ 'offer' or p.proname in ('book_clinic_visit', 'move_my_visit', 'visit_move_internal', 'visit_price_json', 'visit_lines', 'appointment_correctable'))
    and has_function_privilege('authenticated', p.oid, 'execute')),
  array['admin_copy_offer', 'admin_decide_offer', 'admin_exclude_offer_visit', 'admin_offer', 'admin_offers', 'admin_save_offer', 'admin_set_offer_state',
        'admin_set_offers_open', 'admin_submit_offer', 'apply_visit_offer', 'book_clinic_visit', 'move_my_visit', 'my_clinic_offers_unmarked',
        'set_clinic_offers', 'visit_offers'], 'exactly these functions are for signed-in users; helpers are internal');
select is((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ 'offer'
  and has_function_privilege('anon', p.oid, 'execute')), 0::bigint, 'nothing for signed-out visitors');
select is(public.shop_setting('offers_open', 9), 0, 'offers start switched off');

-- The price rule ---------------------------------------------------------------------------------------
select is(pg_temp.disc(50000, 10000, null, null), 10000, 'a fixed amount');
select is(pg_temp.disc(50000, null, 2000, 20000), 10000, '20 % of Rs 500');
select is(pg_temp.disc(50000, null, 2000, 5000), 5000, 'the maximum holds');
select is(pg_temp.disc(33300, null, 1000, 20000), 3300, 'rounded down to whole rupees');
select is(pg_temp.disc(15000, 10000, null, null), 7500, 'never more than half the fee');
select is(pg_temp.disc(100, 10000, null, null), 0, 'never the whole fee: too small means no offer');
select is(pg_temp.disc(null, 10000, null, null), 0, 'no fee, no discount');
select is((select count(*) from generate_series(10000, 500000, 700) f, unnest(array[100, 1500, 10000]) b
           where pg_temp.disc(f, null, b, 100000) not between 0 and f / 2 or pg_temp.disc(f, null, b, 100000) % 100 <> 0), 0::bigint,
  'over the whole fee range: whole rupees, between nothing and half the fee');

-- Staff ------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('CR');
select throws_ok($$ select public.admin_offers('draft') $$, 'P0001', 'not_authorised', 'a reviewer cannot see offers');
select throws_ok($$ select pg_temp.start('Nope offer', '{}') $$, 'P0001', 'not_authorised', 'or make one');
select throws_ok($$ select public.admin_set_offers_open(true) $$, 'P0001', 'not_authorised', 'or open them');
select pg_temp.as_user('S1');
select throws_ok($$ select pg_temp.start('Bad', '{"amount_paise": 10050}') $$, '22023', 'invalid_field:amount_paise', 'whole rupees only');
select throws_ok($$ select pg_temp.start('Bad', '{"percent": 10}') $$, '22023', 'invalid_field:amount_paise', 'an amount or a percentage, not both');
select throws_ok($$ select pg_temp.start('Bad', '{"amount_paise": null, "percent": 10}') $$, '22023', 'invalid_field:max_discount_paise', 'a percentage needs a maximum');
select throws_ok($$ select pg_temp.start('Bad', '{"code": "ab c"}') $$, '22023', 'invalid_field:code', 'letters and digits only');
select throws_ok($$ select pg_temp.start('Bad', '{"clinic_budget_paise": 200000}') $$, '22023', 'invalid_field:clinic_budget_paise', 'a clinic budget inside the budget');
select throws_ok($$ select pg_temp.start('Bad', '{"clinics": ["CLN-ZZZZZZ"]}') $$, '22023', 'invalid_field:clinics', 'only clinics that exist');
select throws_ok($$ select pg_temp.start('Bad', '{"max_uses": "many"}') $$, 'P0001', 'invalid_input', 'no raw database error');
select throws_ok($$ select pg_temp.start('Bad', '{}') $$, '22023', 'invalid_field:code', 'a code offer needs its code to start');
select is(pg_temp.start('Hundred off', '{"code": "first100", "on_site": true}'), 'active', 'a small offer starts with one person');
select throws_ok($$ select pg_temp.start('Same code', '{"code": "FIRST100"}') $$, 'P0001', 'code_taken', 'a code belongs to one offer');
select throws_ok(format('select public.admin_save_offer(%L, %s, pg_temp.fields(''Hundred off'', ''{"amount_paise": 20000}''))', (pg_temp.off('Hundred off')).id,
  (pg_temp.off('Hundred off')).version), 'P0001', 'not_editable', 'a running offer cannot be edited');
reset role;
select throws_ok($$ update public.offers set amount_paise = 20000, version = version + 1 where name = 'Hundred off' $$, 'P0001', 'not_editable', 'not even in the database');
select throws_ok($$ delete from public.offers where name = 'Hundred off' $$, 'P0001', 'not_allowed', 'and never deleted');
set local role authenticated;
select pg_temp.as_user('S1');
-- 1,00,000 paise is running; the limit for one person is 10,00,000.
select is(pg_temp.start('Nearly big', '{"code": "NEARLY", "budget_paise": 950000, "clinic_budget_paise": 950000}'), 'waiting', 'budgets add up: a split budget needs a second person');
select throws_ok(format('select public.admin_decide_offer(%L, %s, ''approve'')', (pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version),
  'P0001', 'second_person', 'not the person who made it');
select is((public.admin_offer((pg_temp.off('Nearly big')).id) ->> 'can_decide'), 'false', 'and the page says so');
select pg_temp.as_user('S2');
select is((public.admin_offer((pg_temp.off('Nearly big')).id) ->> 'can_decide'), 'true', 'another Super Admin can');
select throws_ok(format('select public.admin_decide_offer(%L, %s, ''reject'', ''no'')', (pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version),
  'P0001', 'reason_required', 'a rejection needs a reason');
select lives_ok(format('select public.admin_decide_offer(%L, %s, ''reject'', ''Too much for one month'')', (pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version),
  'rejected goes back to the draft');
select is((pg_temp.off('Nearly big')).state || ' ' || (pg_temp.off('Nearly big')).reject_reason, 'draft Too much for one month', 'with the reason');
select lives_ok(format('select public.admin_save_offer(%L, %s, pg_temp.fields(''Nearly big'', ''{"code": "NEARLY", "budget_paise": 950000, "clinic_budget_paise": 950000}''))',
  (pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version), 'S2 edits it');
select throws_ok(format('select public.admin_submit_offer(%L, 1)', (pg_temp.off('Nearly big')).id), 'P0001', 'stale_request', 'an old page cannot start it');
select pg_temp.as_user('S1');
select is(public.admin_submit_offer((pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version) ->> 'state', 'waiting', 'S1 asks again');
select pg_temp.as_user('S2');
select throws_ok(format('select public.admin_decide_offer(%L, %s, ''approve'')', (pg_temp.off('Nearly big')).id, (pg_temp.off('Nearly big')).version),
  'P0001', 'second_person', 'an editor cannot approve either');
select lives_ok($$ select pg_temp.set_state('Nearly big', 'withdraw') $$, 'a waiting offer can be withdrawn');
select lives_ok($$ select pg_temp.set_state('Nearly big', 'discard') $$, 'a draft can be discarded');
select throws_ok($$ select pg_temp.set_state('Nearly big', 'resume') $$, 'P0001', 'stale_request', 'and stays discarded');
select is(jsonb_array_length(public.admin_offers('running') -> 'rows'), 1, 'the running list');
select ok((public.admin_copy_offer((pg_temp.off('Hundred off')).id) ->> 'id') is not null, 'an offer can be copied');
reset role;
select is((select count(*) from public.offers where name = 'Hundred off' and state = 'draft' and code is null), 1::bigint, 'the copy is a draft without the code');
update public.offers set name = 'The copy', version = version + 1 where name = 'Hundred off' and state = 'draft';
set local role authenticated;

-- The clinic decides -----------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'FIRST100')), '50000 0 50000 not_valid', 'switched off: full price');
select pg_temp.as_user('S1');
select lives_ok($$ select public.admin_set_offers_open(true) $$, 'a Super Admin opens offers');
select pg_temp.as_user('PA');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'FIRST100')), '50000 0 50000 not_valid', 'the clinic has not agreed: full price');
select throws_ok(format('select public.set_clinic_offers(%L, true)', pg_temp.app('C')), 'P0001', 'not_found', 'a patient cannot agree for it');
select pg_temp.as_user('OC');
select lives_ok(format('select public.set_clinic_offers(%L, true)', pg_temp.app('C')), 'the owner agrees');
select is(public.my_clinic_profile(pg_temp.app('C')) ->> 'accepts_offers', 'true', 'and sees it');
select is(pg_temp.audits('clinic_profile.offers_accepted'), 1::bigint, 'audited');

-- Codes ------------------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
select pg_temp.forget();
select is(pg_temp.price(pg_temp.apply(1, '09:00', ' first100 ')), '50000 10000 40000', 'a code works in any case, with spaces');
select is(pg_temp.apply(1, '09:00', 'FIRST100') ->> 'reserved', 'false', 'without a held time nothing is reserved');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'NOSUCH')), '50000 0 50000 not_valid', 'an unknown code');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'NEARLY')), '50000 0 50000 not_valid', 'a code that never started looks the same');
select ok(not (pg_temp.apply(1, '09:00', 'FIRST100') -> 'offer' ?| array['budget_paise', 'max_uses', 'name', 'uses']), 'no internal numbers for patients');
select is(jsonb_array_length(public.visit_offers(pg_temp.ref('C'), pg_temp.ref('D')) -> 'codes'), 1, 'codes marked for the site are listed');
select is((select count(*) from generate_series(1, 8) n where pg_temp.apply(1, '09:00', 'WRONG' || n) ->> 'refused' = 'not_valid'), 8::bigint, 'ten wrong tries');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'FIRST100')), '50000 0 50000 rate_limited', 'then even a right code waits');
select pg_temp.forget();
select pg_temp.as_user('OC');
select is(pg_temp.apply(1, '09:00', 'FIRST100') ->> 'refused', 'not_valid', 'the clinic owner gets no offer at the clinic');
select pg_temp.as_user('OD');
select is(pg_temp.apply(1, '09:00', 'FIRST100') ->> 'refused', 'not_valid', 'nor the doctor who works there');
select set_config('request.jwt.claims', '{}', true);
select throws_ok($$ select pg_temp.apply(1, '09:00', 'FIRST100') $$, 'P0001', 'not_authenticated', 'signed in only');

-- Rules of an offer --------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select is(pg_temp.start('Min fee', '{"code": "MINFEE", "min_fee_paise": 60000, "budget_paise": 1000, "clinic_budget_paise": 1000}'), 'active', 'a minimum fee');
select is(pg_temp.start('Skin only', '{"code": "SKIN", "specialities": ["Dermatology"], "budget_paise": 1000, "clinic_budget_paise": 1000}'), 'active', 'another speciality');
select is(pg_temp.start('Bhopal kids', '{"code": "KIDS", "specialities": ["PAEDIATRICS"], "cities": ["bhopal"]}'), 'active', 'this speciality and city');
select is(pg_temp.start('Tomorrow', jsonb_build_object('code', 'LATER', 'starts_at', now() + interval '1 day', 'budget_paise', 1000, 'clinic_budget_paise', 1000)), 'active', 'starts tomorrow');
select is(public.admin_offer((pg_temp.off('Tomorrow')).id) ->> 'phase', 'scheduled', 'shown as scheduled');
select is(pg_temp.start('Other clinic', jsonb_build_object('code', 'OTHER', 'clinics', jsonb_build_array(pg_temp.ref('E')), 'budget_paise', 1000, 'clinic_budget_paise', 1000)), 'active', 'another clinic');
select is(pg_temp.start('One rupee pot', '{"code": "EMPTY", "budget_paise": 9900, "clinic_budget_paise": 9900}'), 'active', 'a budget too small for one use');
select pg_temp.as_user('PA');
select is(pg_temp.apply(1, '09:00', 'MINFEE') ->> 'refused', 'min_fee', 'below the minimum fee');
select is(pg_temp.apply(1, '09:00', 'SKIN') ->> 'refused', 'not_valid', 'not this speciality');
select is(pg_temp.price(pg_temp.apply(1, '09:00', 'KIDS')), '50000 10000 40000', 'speciality and city match in any case');
select is(pg_temp.apply(1, '09:00', 'LATER') ->> 'refused', 'not_valid', 'not before it starts');
select is(pg_temp.apply(1, '09:00', 'OTHER') ->> 'refused', 'not_valid', 'not at another clinic');
select is(pg_temp.apply(1, '09:00', 'EMPTY') ->> 'refused', 'used_up', 'the budget covers no more');

-- Reservation ---------------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select is(pg_temp.start('Only one', '{"code": "ONLYONE", "max_uses": 1, "amount_paise": 15000, "budget_paise": 50000, "clinic_budget_paise": 50000}'), 'active', 'one use for everyone');
select pg_temp.as_user('PA');
select ok(pg_temp.hold(1, '09:00') ? 'expires_at', 'PA holds a time');
select is(pg_temp.apply(1, '09:00', 'ONLYONE') ->> 'reserved', 'true', 'and the offer with it');
select is(pg_temp.reserved(), 'Only one 15000', 'on the same hold');
select pg_temp.as_user('PB');
select is(pg_temp.price(pg_temp.apply(1, '09:30', 'ONLYONE')), '50000 0 50000 used_up', 'the last use is taken');
select throws_ok($$ select pg_temp.book('PB', 1, '09:30', 'Only one', 15000) $$, 'P0001', 'offer_changed', 'and cannot be booked around the hold');
select is(pg_temp.uses(), 0::bigint, 'nothing is left behind');
select pg_temp.as_user('PA');
select is(pg_temp.price(pg_temp.apply(1, '09:00', null)), '50000 0 50000', 'removing the code');
select is(pg_temp.reserved(), '- 0', 'frees the offer at once');
select pg_temp.as_user('PB');
select is(pg_temp.price(pg_temp.apply(1, '09:30', 'ONLYONE')), '50000 15000 35000', 'and PB can use it');
select pg_temp.as_user('PA');
select is(pg_temp.apply(1, '09:00', 'ONLYONE') ->> 'reserved', 'true', 'second reservation');
select is(pg_temp.apply(1, '09:00', null) ->> 'reserved', 'false', 'given back');
select is(pg_temp.apply(1, '09:00', 'ONLYONE') ->> 'reserved', 'true', 'third');
select is(pg_temp.apply(1, '09:00', null) ->> 'reserved', 'false', 'given back');
select is(pg_temp.apply(1, '09:00', 'ONLYONE') - 'offer', '{"fee_paise": 50000, "discount_paise": 15000, "to_pay_paise": 35000, "reserved": false, "refused": null, "better_kept": false}'::jsonb,
  'after three, the price is still right and booking decides');

-- Booking -------------------------------------------------------------------------------------------------
select throws_ok($$ select pg_temp.book('PA', 1, '09:00', 'Only one', 10000) $$, 'P0001', 'offer_changed', 'the discount agreed to must be the discount');
select throws_ok(format('select public.book_clinic_visit(pg_temp.selfp(''PA''), %L, %L, pg_temp.at(1, ''09:00''), 40000, %L, 15000)', pg_temp.ref('C'), pg_temp.ref('D'),
  (pg_temp.off('Only one')).reference), 'P0001', 'fee_changed', 'and the fee the fee');
select throws_ok($$ select pg_temp.book('PB', 1, '09:00', 'Only one', 15000) $$, 'P0001', 'not_found', 'only for a profile you may book for');
select is(pg_temp.price(pg_temp.book('PA', 1, '09:00', 'Only one', 15000)), '50000 15000 35000', 'booked with the offer');
select is(pg_temp.price(pg_temp.book('PA', 1, '09:00', 'Only one', 15000)), '50000 15000 35000', 'a double click returns the same visit and price');
select is(pg_temp.uses(), 1::bigint, 'one use');
select is(pg_temp.reserved(), null, 'the hold is gone');
select is(pg_temp.audits('offer.used'), 1::bigint, 'audited once');
select is(pg_temp.price((public.my_appointments('upcoming') -> 0)), '50000 15000 35000', 'my visits show it');
select is(public.my_appointments('upcoming') -> 0 -> 'offer' ->> 'title_en', 'Test offer', 'with the offer''s name');
select is(pg_temp.price(public.my_appointment_detail((public.my_appointments('upcoming') -> 0 ->> 'id')::uuid)), '50000 15000 35000', 'and the visit page');
select pg_temp.as_user('PB');
select is(pg_temp.apply(1, '09:30', 'ONLYONE') ->> 'refused', 'used_up', 'used up now');
select pg_temp.as_user('S1');
select is((select jsonb_agg(r - 'id' - 'created_at' - 'subject_id' - 'metadata') from (select to_jsonb(x) r from public.admin_audit_page(p_action => 'offer.used') x) z),
  '[{"actor_id": null, "action": "offer.used", "subject_type": "offer"}]'::jsonb, 'staff see the use, not the patient');
select is(public.admin_offer((pg_temp.off('Only one')).id) ->> 'phase', 'used_up', 'the offer page says used up');
select is((public.admin_offer((pg_temp.off('Only one')).id) -> 'by_clinic' -> 0 ->> 'booked'), '1', 'by clinic');
reset role;
select is(pg_temp.price((select public.appointment_partner_row(id) from public.appointments where booked_by = (select id from u where name = 'PA') and status = 'confirmed')),
  '50000 15000 35000', 'the clinic sees what to collect');
select throws_ok($$ update public.offer_uses set discount_paise = 100 $$, 'P0001', 'not_allowed', 'an agreed discount never changes');
select throws_ok($$ delete from public.offer_uses $$, 'P0001', 'not_allowed', 'or disappears');
set local role authenticated;

-- Moving and cancelling --------------------------------------------------------------------------------------
select pg_temp.as_user('PA');
create temporary table v as select (public.my_appointments('upcoming') -> 0 ->> 'id')::uuid as id;
select throws_ok(format('select public.move_my_visit(%L, pg_temp.at(1, ''10:00''), 50000, 0)', (select id from v)), 'P0001', 'offer_changed', 'a move shows the right price first');
select is(pg_temp.price(public.move_my_visit((select id from v), pg_temp.at(1, '10:00'), 50000, 15000)), '50000 15000 35000', 'a moved visit keeps its offer');
select is(pg_temp.price(public.move_my_visit((select id from v), pg_temp.at(1, '10:00'), 50000, 15000)), '50000 15000 35000', 'also on a double click');
select is(pg_temp.price(public.reschedule_my_appointment((public.my_appointments('upcoming') -> 0 ->> 'id')::uuid, pg_temp.at(1, '10:30'), 50000)), '50000 15000 35000',
  'and through the deployed app');
select is(pg_temp.uses(), 3::bigint, 'each visit has its own row');
select pg_temp.as_user('PB');
select is(pg_temp.apply(1, '09:30', 'ONLYONE') ->> 'refused', 'used_up', 'a move is still one use');
reset role;
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by, set_at)
select l.doctor_id, l.id, 20000, (select id from u where name = 'OD'), clock_timestamp() + interval '1 second' from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok(format('select public.reschedule_my_appointment(%L, pg_temp.at(1, ''11:00''), 20000)', (public.my_appointments('upcoming') -> 0 ->> 'id')::uuid), 'P0001', 'fee_changed',
  'the deployed app cannot agree to a smaller discount');
select is(pg_temp.price(public.move_my_visit((public.my_appointments('upcoming') -> 0 ->> 'id')::uuid, pg_temp.at(1, '11:00'), 20000, 10000)), '20000 10000 10000',
  'the new one can: half of the new fee');
reset role;
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by, set_at)
select l.doctor_id, l.id, 50000, (select id from u where name = 'OD'), clock_timestamp() + interval '2 seconds' from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid('C');
set local role authenticated;
select pg_temp.as_user('PA');
select lives_ok(format('select public.cancel_my_appointment(%L)', (public.my_appointments('upcoming') -> 0 ->> 'id')::uuid), 'PA cancels');
select pg_temp.as_user('PB');
select is(pg_temp.price(pg_temp.apply(1, '09:30', 'ONLYONE')), '50000 15000 35000', 'a cancelled visit gives the use back');

-- Automatic offers, first visit, account limit, pause ------------------------------------------------------------
select pg_temp.as_user('S1');
select is(pg_temp.start('First visit', '{"kind": "automatic", "amount_paise": 5000, "first_visit_only": true, "on_site": true, "budget_paise": 20000, "clinic_budget_paise": 20000}'), 'active', 'an automatic first-visit offer');
select is(pg_temp.start('Twenty', '{"code": "TWENTY", "amount_paise": 2000, "max_uses_per_account": 1, "budget_paise": 20000, "clinic_budget_paise": 20000}'), 'active', 'a smaller code');
select pg_temp.as_user('PB');
select is(pg_temp.price(public.visit_offers(pg_temp.ref('C'), pg_temp.ref('D'))), '50000 5000 45000', 'shown without a code');
select is(pg_temp.apply(1, '09:30', 'TWENTY') - 'offer' - 'reserved', '{"fee_paise": 50000, "discount_paise": 5000, "to_pay_paise": 45000, "refused": null, "better_kept": true}'::jsonb,
  'the better price wins');
select is(pg_temp.price(pg_temp.apply(1, '09:30', 'NOSUCH')), '50000 5000 45000 not_valid', 'a wrong code keeps the automatic offer');
select is(pg_temp.price(pg_temp.book('PB', 1, '09:30', 'First visit', 5000)), '50000 5000 45000', 'PB books the first visit');
select is(pg_temp.price(public.visit_offers(pg_temp.ref('C'), pg_temp.ref('D'))), '50000 0 50000', 'not a second time');
select throws_ok($$ select pg_temp.book('PB', 2, '09:30', 'First visit', 5000) $$, 'P0001', 'offer_changed', 'not at booking either');
select is(pg_temp.price(pg_temp.book('PB', 2, '09:30', 'Twenty', 2000)), '50000 2000 48000', 'the code for the second visit');
select is(pg_temp.apply(3, '09:30', 'TWENTY') ->> 'refused', 'already_used', 'once per account');
select is(pg_temp.price(public.book_clinic_visit(pg_temp.selfp('PB'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(3, '09:30'), 50000)), '50000 0 50000', 'without an offer: the full fee');
select pg_temp.as_user('S1');
select lives_ok($$ select pg_temp.set_state('Hundred off', 'pause') $$, 'a Super Admin pauses');
select pg_temp.as_user('PA');
select pg_temp.forget();
select is(pg_temp.apply(4, '09:30', 'FIRST100') ->> 'refused', 'not_valid', 'paused stops at once');
select throws_ok($$ select pg_temp.book('PA', 4, '09:30', 'Hundred off', 10000) $$, 'P0001', 'offer_changed', 'for a page opened before too');
select pg_temp.as_user('S1');
select lives_ok($$ select pg_temp.set_state('Hundred off', 'resume') $$, 'and resumes');
reset role;
select is(jsonb_array_length(public.directory_offers(null)), 2, 'the site shows running offers marked for it');
select is(public.directory_offers(pg_temp.ref('D')) -> 0 -> 'clinics', jsonb_build_array(pg_temp.ref('C')), 'a doctor page names the clinics that take part');
select is(public.directory_offers('DOC-ZZZZZZ'), '[]'::jsonb, 'none for an unknown doctor');
select pg_temp.setting('offers_open', 0);
select is(public.directory_offers(null), '[]'::jsonb, 'the switch hides them');
set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok($$ select pg_temp.book('PA', 4, '09:30', 'Hundred off', 10000) $$, 'P0001', 'offer_changed', 'and stops booking with them');
select is(public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(4, '09:30'), 50000) ->> 'fee_paise', '50000', 'the deployed booking still works');
reset role;
update public.partner_applications set owner_user_id = (select id from u where name = 'PB') where id = pg_temp.app('C');
select is((select accepts_offers from public.clinic_profiles where partner_id = pg_temp.pid('C')), false, 'a new owner decides again');

select * from finish();
rollback;
