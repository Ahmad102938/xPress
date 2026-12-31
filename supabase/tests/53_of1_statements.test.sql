-- OF1c (docs/specs/offers-of1-discounts.md §6, §10.1): HCQ repays offers with the weekly statement: both directions and zero,
-- unmarked visits, exclusions, adjustments, two people for a payment, corrections by the clinic. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fea00000-0000-4000-8000-000000000001', 'feb00000-0000-4000-8000-000000000001', 'of2.s1@example.test'),
  ('S2', 'fea00000-0000-4000-8000-000000000003', 'feb00000-0000-4000-8000-000000000003', 'of2.s2@example.test'),
  ('CR', 'fea00000-0000-4000-8000-000000000002', 'feb00000-0000-4000-8000-000000000002', 'of2.cr@example.test'),
  ('OC', 'fea00000-0000-4000-8000-000000000011', 'feb00000-0000-4000-8000-000000000011', 'of2.oc@example.test'),
  ('OE', 'fea00000-0000-4000-8000-000000000012', 'feb00000-0000-4000-8000-000000000012', 'of2.oe@example.test'),
  ('OD', 'fea00000-0000-4000-8000-000000000021', 'feb00000-0000-4000-8000-000000000021', 'of2.od@example.test'),
  ('PA', 'fea00000-0000-4000-8000-000000000031', 'feb00000-0000-4000-8000-000000000031', 'of2.pa@example.test'),
  ('PB', 'fea00000-0000-4000-8000-000000000032', 'feb00000-0000-4000-8000-000000000032', 'of2.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'OF2 ' || name, 'active' from u where name in ('S1', 'S2', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case when name in ('S1', 'S2') then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'S2', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'S2', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'fec00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"OF2-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('E', 'fec00000-0000-4000-8000-000000000003', 'OE', 'clinic',
   '{"clinic_registration_number":"OF2-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fec00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"OF2-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'OF2 Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'of2.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/of2-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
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

create function pg_temp.wk(p integer) returns date language sql security definer as $$
  select (date_trunc('week', public.ist_today()::timestamp) - make_interval(days => 7 * p))::date $$;
create function pg_temp.visit(p_ref text, p_clinic text, p_week integer, p_day integer, p_time text, p_status text, p_discount integer) returns void language plpgsql security definer as $$
declare v uuid; begin
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id, status)
  select p_ref, pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'Test Patient A', l.doctor_id, l.clinic_id, l.id,
    ((pg_temp.wk(p_week) + p_day)::timestamp + p_time::time) at time zone 'Asia/Kolkata', ((pg_temp.wk(p_week) + p_day)::timestamp + p_time::time + interval '30 minutes') at time zone 'Asia/Kolkata',
    50000, (select f.id from public.doctor_fees f where f.link_id = l.id limit 1), p_status
  from public.clinic_doctor_links l where l.clinic_id = pg_temp.pid(p_clinic) returning id into v;
  if p_discount > 0 then
    insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise) values (v, (pg_temp.off('Repaid')).id, (select id from u where name = 'PA'), p_discount);
  end if;
end $$;
create function pg_temp.st(p_clinic text, p_week integer) returns public.settlement_statements language sql security definer as $$
  select * from public.settlement_statements where partner_id = pg_temp.pid(p_clinic) and week_start = pg_temp.wk(p_week) $$;
create function pg_temp.row_(p_clinic text, p_week integer) returns text language sql as $$
  select concat_ws(' ', r ->> 'platform_fee_paise', r ->> 'offers_paise', r ->> 'unmarked_offers_paise', r ->> 'adjustments_paise', r ->> 'amount_due_paise', r ->> 'due_to')
  from jsonb_array_elements(public.admin_settlement_week(pg_temp.wk(p_week)) -> 'rows') r where r -> 'clinic' ->> 'reference' = pg_temp.ref(p_clinic) $$;
create function pg_temp.sum_(p_clinic text, p_week integer) returns text language sql security definer as $$
  select concat_ws(' ', platform_fee_paise, offers_paise, unmarked_offers_paise, adjustments_paise, amount_due_paise, due_to, status, bank_reference)
  from public.settlement_statements where partner_id = pg_temp.pid(p_clinic) and week_start = pg_temp.wk(p_week) $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select is(pg_temp.start('Repaid', '{"code": "REPAID"}'), 'active', 'an offer');
reset role;
-- Clinic C, four weeks ago: two paid with Rs 100 off, one left out, one no-show, one never marked. Fees 1,50,000, platform fee 15,000.
select pg_temp.visit('APT-OFSTAAAA', 'C', 4, 0, '09:00', 'completed', 10000);
select pg_temp.visit('APT-OFSTAAAB', 'C', 4, 1, '09:00', 'completed', 10000);
select pg_temp.visit('APT-OFSTAAAC', 'C', 4, 2, '09:00', 'completed', 10000);
select pg_temp.visit('APT-OFSTAAAD', 'C', 4, 3, '09:00', 'no_show', 10000);
select pg_temp.visit('APT-OFSTAAAE', 'C', 4, 4, '09:00', 'confirmed', 10000);
-- Clinic E, four weeks ago: the discount is exactly the platform fee.
select pg_temp.visit('APT-OFSTAAAF', 'E', 4, 0, '11:00', 'completed', 5000);

-- The week before issue ----------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('S1');
select is(pg_temp.row_('C', 4), '15000 30000 10000 0 15000 partner', 'full platform fee less the offers: HCQ owes the clinic');
select is(pg_temp.row_('E', 4), '5000 5000 0 0 0 hcq', 'nothing either way');
select is((select count(*) from jsonb_array_elements(public.admin_settlement_visits(pg_temp.wk(4), pg_temp.pid('C'))) e where e ? 'patient_name'), 0::bigint, 'visits without patient names');
select throws_ok(format('select public.admin_add_adjustment(%L, 5000, ''Marked wrongly by the clinic'')', (pg_temp.appt('APT-OFSTAAAD')).id), 'P0001', 'too_soon', 'no adjustment before issue');
select throws_ok(format('select public.admin_exclude_offer_visit(%L, ''no'')', (pg_temp.appt('APT-OFSTAAAC')).id), 'P0001', 'reason_required', 'leaving a visit out needs a reason');
select lives_ok(format('select public.admin_exclude_offer_visit(%L, ''The patient says there was no visit'')', (pg_temp.appt('APT-OFSTAAAC')).id), 'one visit is left out');
select throws_ok(format('select public.admin_exclude_offer_visit(%L, ''The patient says there was no visit'')', (pg_temp.appt('APT-OFSTAAAC')).id), 'P0001', 'already_decided', 'once');
select is(pg_temp.row_('C', 4), '15000 20000 10000 0 5000 partner', 'and is not repaid');
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_settlement_visits(%L, %L)', pg_temp.wk(4), pg_temp.pid('C')), 'P0001', 'not_authorised', 'a reviewer sees no money');
select throws_ok(format('select public.admin_confirm_payout(%L, ''X'')', gen_random_uuid()), 'P0001', 'not_authorised', 'and confirms none');

-- Issue, record, confirm -----------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select is(public.admin_issue_settlements(pg_temp.wk(4), 1000) ->> 'issued', '2', 'both statements are issued');
select is(pg_temp.sum_('C', 4), '15000 20000 10000 0 5000 partner issued', 'C is owed Rs 50');
select is(pg_temp.sum_('E', 4), '5000 5000 0 0 0 hcq settled NIL', 'a zero statement is settled at once');
select throws_ok(format('select public.admin_exclude_offer_visit(%L, ''Too late to leave it out now'')', (pg_temp.appt('APT-OFSTAAAA')).id), 'P0001', 'already_decided', 'not after issue');
select throws_ok(format('select public.admin_confirm_payout(%L, ''UTR 1'')', (pg_temp.st('C', 4)).id), 'P0001', 'stale_request', 'nothing to confirm yet');
select lives_ok(format('select public.admin_settle_statement(%L, %L, ''UTR 1'')', (pg_temp.st('C', 4)).id, pg_temp.today()), 'S1 records the payment');
select is((pg_temp.st('C', 4)).status, 'issued', 'which settles nothing yet');
select throws_ok(format('select public.admin_confirm_payout(%L, ''UTR 1'')', (pg_temp.st('C', 4)).id), 'P0001', 'second_person', 'S1 cannot confirm it');
select pg_temp.as_user('OC');
select is(public.my_clinic_statements(pg_temp.app('C')) -> 0 ->> 'status', 'issued', 'the clinic does not see it as paid');
select ok(not (public.my_clinic_statements(pg_temp.app('C')) -> 0 ? 'payout_reference'), 'or half recorded');
select pg_temp.as_user('S2');
select throws_ok(format('select public.admin_confirm_payout(%L, ''UTR 2'')', (pg_temp.st('C', 4)).id), 'P0001', 'stale_request', 'S2 confirms only what S2 saw');
select lives_ok(format('select public.admin_confirm_payout(%L, ''UTR 1'')', (pg_temp.st('C', 4)).id), 'S2 confirms');
select is(pg_temp.sum_('C', 4), '15000 20000 10000 0 5000 partner settled UTR 1', 'settled');
select throws_ok(format('select public.admin_settle_statement(%L, %L, ''UTR 9'')', (pg_temp.st('C', 4)).id, pg_temp.today()), 'P0001', 'already_decided', 'once');
reset role;
select throws_ok($$ update public.settlement_statements set offers_paise = 1 where partner_id = pg_temp.pid('E') $$, '22023', 'invalid_field:status', 'issued amounts are frozen');
select throws_ok($$ update public.settlement_items set offer_paise = 0 $$, '42501', null, 'and their visits');

-- What the clinic sees ---------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('OC');
select is((select string_agg(concat_ws(' ', i ->> 'reference', i ->> 'fee_paise', i ->> 'offer_paise', i ->> 'offer_excluded'), ', ' order by i ->> 'reference')
  from jsonb_array_elements(public.my_clinic_statement(pg_temp.app('C'), (pg_temp.st('C', 4)).id) -> 'items') i),
  'APT-OFSTAAAA 50000 10000, APT-OFSTAAAB 50000 10000, APT-OFSTAAAC 50000 0 The patient says there was no visit', 'each visit with its repayment, and why one is not repaid');

-- Adjustments -------------------------------------------------------------------------------------------------------
select pg_temp.as_user('S1');
select throws_ok(format('select public.admin_add_adjustment(%L, 60000, ''Marked wrongly by the clinic'')', (pg_temp.appt('APT-OFSTAAAE')).id), '22023', 'invalid_field:amount', 'never more than the fee');
select lives_ok(format('select public.admin_add_adjustment(%L, 10000, ''The visit took place, marked late'')', (pg_temp.appt('APT-OFSTAAAE')).id), 'the late visit is repaid');
select throws_ok(format('select public.admin_add_adjustment(%L, 45000, ''Another one for the same visit'')', (pg_temp.appt('APT-OFSTAAAE')).id), '22023', 'invalid_field:amount', 'also not in two steps');
select is(pg_temp.row_('C', 4), '15000 20000 10000 0 5000 partner', 'the issued week does not change');
select is(pg_temp.row_('C', 3), '0 0 0 10000 10000 partner', 'the next week carries it, even without visits');
select is(public.admin_issue_settlements(pg_temp.wk(3), 1000) ->> 'issued', '1', 'and has a statement');
select is(pg_temp.sum_('C', 3), '0 0 0 10000 10000 partner issued', 'with the correction');
select is(pg_temp.row_('C', 2), null, 'counted once');
select pg_temp.as_user('OC');
select is(public.my_clinic_statement(pg_temp.app('C'), (pg_temp.st('C', 3)).id) -> 'adjustments' -> 0 ->> 'reason', 'The visit took place, marked late', 'the clinic sees why');
reset role;
select throws_ok($$ update public.settlement_adjustments set amount_paise = 1 $$, 'P0001', 'not_allowed', 'an adjustment never changes');
select throws_ok($$ delete from public.settlement_adjustments $$, 'P0001', 'not_allowed', 'or disappears');
select throws_ok($$ update public.settlement_exclusions set reason = 'Something else now' $$, '42501', null, 'nor an exclusion');

-- Corrections inside the window ---------------------------------------------------------------------------------------
insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id, status)
select r, pg_temp.selfp('PA'), (select id from u where name = 'PA'), 'Test Patient A', l.doctor_id, l.clinic_id, l.id, now() - h, now() - h + interval '30 minutes', 50000,
  (select id from public.doctor_fees limit 1), s
from public.clinic_doctor_links l, (values ('APT-OFCRAAAA', interval '2 days', 'completed'), ('APT-OFCRAAAB', interval '8 days', 'completed'), ('APT-OFCRAAAC', interval '3 days', 'confirmed')) x(r, h, s)
where l.clinic_id = pg_temp.pid('C');
insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise) select id, (pg_temp.off('Repaid')).id, booked_by, 10000 from public.appointments where reference = 'APT-OFCRAAAC';
select is(public.appointment_partner_row((pg_temp.appt('APT-OFCRAAAA')).id) ->> 'can_correct', 'true', 'a recent outcome can be corrected');
select is(public.appointment_partner_row((pg_temp.appt('APT-OFCRAAAB')).id) ->> 'can_correct', 'false', 'not after seven days');
select is(public.appointment_partner_row((pg_temp.appt('APT-OFCRAAAC')).id) ->> 'can_correct', 'false', 'and not without an outcome');
set local role authenticated;
select pg_temp.as_user('OD');
select throws_ok(format('select public.set_doctor_appointment_status(%L, %L, ''no_show'')', pg_temp.app('D'), (pg_temp.appt('APT-OFCRAAAA')).id), 'P0001', 'invalid_transition', 'the doctor cannot correct it');
select pg_temp.as_user('OC');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''no_show'')', pg_temp.app('C'), (pg_temp.appt('APT-OFCRAAAA')).id), 'the clinic can');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''completed'')', pg_temp.app('C'), (pg_temp.appt('APT-OFCRAAAA')).id), 'both ways');
select throws_ok(format('select public.set_clinic_appointment_status(%L, %L, ''no_show'')', pg_temp.app('C'), (pg_temp.appt('APT-OFCRAAAB')).id), 'P0001', 'invalid_transition', 'not after the window');
select is(public.my_clinic_offers_unmarked(pg_temp.app('C')) - 'first_deadline', '{"visits": 1, "offers_paise": 10000}'::jsonb, 'the dashboard warns about the unmarked offer visit');
select pg_temp.as_user('PA');
select throws_ok(format('select public.my_clinic_offers_unmarked(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'only for the clinic');
reset role;
select is((select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete']) p,
  unnest(array['public.settlement_adjustments', 'public.settlement_exclusions']) t where has_table_privilege(r, t, p)), 0::bigint, 'no API role can touch the new tables');

select * from finish();
rollback;
