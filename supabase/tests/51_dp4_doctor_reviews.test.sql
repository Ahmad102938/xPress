-- DP4b (docs/specs/doctor-dp4-saved-and-reviews.md): reviews of completed visits, HCQ decides, nothing private leaves the
-- database. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(96);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'fda00000-0000-4000-8000-000000000001', 'fdb00000-0000-4000-8000-000000000001', 'dp4.s1@example.test'),
  ('CR', 'fda00000-0000-4000-8000-000000000002', 'fdb00000-0000-4000-8000-000000000002', 'dp4.cr@example.test'),
  ('OC', 'fda00000-0000-4000-8000-000000000011', 'fdb00000-0000-4000-8000-000000000011', 'dp4.oc@example.test'),
  ('OE', 'fda00000-0000-4000-8000-000000000012', 'fdb00000-0000-4000-8000-000000000012', 'dp4.oe@example.test'),
  ('MD', 'fda00000-0000-4000-8000-000000000003', 'fdb00000-0000-4000-8000-000000000003', 'dp4.md@example.test'),
  ('OD', 'fda00000-0000-4000-8000-000000000021', 'fdb00000-0000-4000-8000-000000000021', 'dp4.od@example.test'),
  ('PA', 'fda00000-0000-4000-8000-000000000031', 'fdb00000-0000-4000-8000-000000000031', 'dp4.pa@example.test'),
  ('PB', 'fda00000-0000-4000-8000-000000000032', 'fdb00000-0000-4000-8000-000000000032', 'dp4.pb@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB', 'OC');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'DP4 ' || name, 'active' from u where name in ('S1', 'CR', 'MD');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'CR' then 'clinic_reviewer' else 'super_admin' end from u where name in ('S1', 'CR', 'MD');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR', 'MD');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'fdc00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"DP4-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('E', 'fdc00000-0000-4000-8000-000000000003', 'OE', 'clinic',
   '{"clinic_registration_number":"DP4-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'fdc00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Review Eight","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"DP4-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'DP4 Test ' || a.name, '+9196970000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'dp4.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/dp4-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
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

-- Visits: PA for herself, for her child, not completed yet, long ago; PB's own; OC (the clinic's owner) as a patient.
create temporary table v (name text primary key, id uuid) on commit drop;
grant select on v to authenticated;
select pg_temp.as_user('OC');
set local role authenticated;
select public.finish_signup('Test Clinic Owner', false, 'email');
reset role;
update public.profiles set full_name = 'Dr. Asha Test Verma' where id = (select id from u where name = 'PA');
alter table public.appointments disable trigger user;
with x (name, who, profile, status, days) as (values
  ('self', 'PA', pg_temp.selfp('PA'), 'completed', 3), ('child', 'PA', (select id from ids where name = 'dep'), 'completed', 4),
  ('ahead', 'PA', pg_temp.selfp('PA'), 'confirmed', -3), ('noshow', 'PA', pg_temp.selfp('PA'), 'no_show', 5),
  ('old', 'PA', pg_temp.selfp('PA'), 'completed', 91), ('other', 'PB', pg_temp.selfp('PB'), 'completed', 6),
  ('own', 'OC', pg_temp.selfp('OC'), 'completed', 7)
), done as (
  insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id, starts_at, ends_at,
    fee_paise, fee_id, status)
  select 'APT-DPFRV' || translate(lpad(row_number() over ()::text, 3, '0'), '01', 'AB'), x.profile, (select id from u where name = x.who),
    case x.name when 'child' then 'Test Child A' else 'Test Patient' end, l.doctor_id, l.clinic_id, l.id,
    now() - make_interval(days => x.days), now() - make_interval(days => x.days) + interval '30 minutes', 50000, f.id, x.status
  from x, public.clinic_doctor_links l join public.doctor_fees f on f.link_id = l.id
  where l.clinic_id = pg_temp.pid('C') and l.doctor_id = pg_temp.pid('D')
  returning id, booked_by, patient_profile_id, status, starts_at)
insert into v select x.name, d.id from x join done d on d.booked_by = (select id from u where name = x.who) and d.patient_profile_id = x.profile
  and d.status = x.status and d.starts_at = now() - make_interval(days => x.days);
alter table public.appointments enable trigger user;
create function pg_temp.vis(p text) returns uuid language sql as $$ select id from v where name = p $$;
create function pg_temp.mine(p text) returns jsonb language sql as $$ select public.my_reviews(pg_temp.vis(p)) -> 0 $$;
create function pg_temp.rv(p text) returns public.doctor_reviews language sql security definer as $$
  select r from public.doctor_reviews r where r.appointment_id = pg_temp.vis(p) $$;
create function pg_temp.wsp() returns uuid language sql as $$ select pg_temp.app('D') $$;
create function pg_temp.pub() returns jsonb language sql security definer as $$ select public.directory_doctor_reviews(pg_temp.ref('D')) -> 'reviews' $$;
create function pg_temp.detail(p_sql text) returns text language plpgsql security definer as $$
declare m text; d text; c text;
begin execute p_sql; return 'none';
exception when others then get stacked diagnostics m = message_text, d = pg_exception_detail, c = pg_exception_context; return m || '|' || d; end $$;
create function pg_temp.decide(p text, p_what text, p_reason text default null) returns void language sql as $$
  select public.admin_decide_review((pg_temp.rv(p)).id, (pg_temp.rv(p)).version, p_what, p_reason) $$;
grant execute on all functions in schema pg_temp to authenticated;
-- @tests
select is((select count(*) from v), 7::bigint, 'the seven visits exist');
select is((select relrowsecurity from pg_class where oid = 'public.doctor_reviews'::regclass), true, 'RLS is on');
select is_empty($$ select r, p from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
  where has_table_privilege(r, 'public.doctor_reviews', p) $$, 'no API role has any privilege on doctor_reviews');
select is((select array_agg(split_part(f, '(', 1) || ':' || has_function_privilege('authenticated', 'public.' || f, 'execute')::text || ':'
    || has_function_privilege('service_role', 'public.' || f, 'execute')::text || ':' || has_function_privilege('anon', 'public.' || f, 'execute')::text order by f)
  from unnest(array['account_closing(uuid)', 'review_text_clean(text)', 'review_first_name(uuid)', 'review_conflict(uuid,uuid)', 'my_reviews(uuid)',
    'directory_doctor_reviews(text)', 'purge_account_saved_and_reviews(uuid)', 'admin_decide_review(uuid,integer,text,text)']) f),
  array['account_closing:false:false:false', 'admin_decide_review:true:false:false', 'directory_doctor_reviews:false:true:false', 'my_reviews:true:false:false',
    'purge_account_saved_and_reviews:false:true:false', 'review_conflict:false:false:false', 'review_first_name:false:false:false', 'review_text_clean:false:false:false'],
  'grants: helpers internal, the public read for the web server only');

-- Text
select is(public.review_text_clean(E'  Listened  carefully\n and explained every step.  '), 'Listened carefully and explained every step.', 'white space is collapsed');
select throws_ok($$ select public.review_text_clean('Too short') $$, '22023', 'invalid_field:body', 'too short');
select throws_ok($$ select public.review_text_clean(repeat('long ', 201)) $$, '22023', 'invalid_field:body', 'too long');
select throws_ok($$ select public.review_text_clean('Text with a hidden ' || chr(8238) || ' direction change') $$, '22023', 'invalid_field:body', 'direction characters');
select throws_ok($$ select public.review_text_clean('Call me on +91 90000-000 77 for details') $$, 'P0001', 'contact_details', 'a phone number');
select throws_ok($$ select public.review_text_clean('मुझे ९०००० ०००७७ पर फोन करें, धन्यवाद') $$, 'P0001', 'contact_details', 'a phone number in Hindi digits');
select throws_ok($$ select public.review_text_clean('Write to me at test@example.test please') $$, 'P0001', 'contact_details', 'an email address');
select throws_ok($$ select public.review_text_clean('See my page on example.com for the story') $$, 'P0001', 'contact_details', 'a link');
select lives_ok($$ select public.review_text_clean('Seen on 12-11-2026 and 13/11/2026, paid 15000 in all.') $$, 'dates and amounts are fine');
select lives_ok($$ select public.review_text_clean('डॉक्टर ने ध्यान से सुना और सब समझाया।') $$, 'Hindi is fine');

set local role authenticated;
select pg_temp.as_user('PA');
select throws_ok('select * from public.doctor_reviews', '42501', null, 'a patient cannot read the table');
-- Who may write
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('other'), 'A review of somebody else''s visit.') $$, 'P0001', 'not_found', 'another account''s visit');
select throws_ok($$ select public.save_doctor_review(gen_random_uuid(), 'A review of a visit that is not there.') $$, 'P0001', 'not_found', 'an unknown visit gives the same answer');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('ahead'), 'A review before the visit took place.') $$, 'P0001', 'not_completed', 'a visit that is only booked');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('noshow'), 'A review of a visit nobody came to.') $$, 'P0001', 'not_completed', 'a missed visit');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('old'), 'A review more than ninety days later.') $$, 'P0001', 'review_closed', 'after 90 days');
select is((select array_agg(r ->> 'appointment_id' order by r ->> 'appointment_id') from jsonb_array_elements(public.my_reviews()) r),
  (select array_agg(id::text order by id::text) from v where name in ('self', 'child', 'old')), 'my_reviews: the caller''s completed visits only');
select is(pg_temp.mine('self') ->> 'shown_name', 'Asha', 'the form shows the first name without the title');
select is(pg_temp.mine('self') ->> 'can_write', 'true', 'a completed visit can be reviewed');
select is(pg_temp.mine('old') ->> 'can_write', 'false', 'an old one cannot');
select lives_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'Listened carefully and explained every step.') $$, 'the patient sends a review');
select is(pg_temp.mine('self') ->> 'state', 'pending', 'it waits for HCQ');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'A second review of the very same visit.') $$, 'P0001', 'already_reviewed', 'one review per visit');
select lives_ok($$ select public.save_doctor_review(pg_temp.vis('child'), 'Was very patient with my child today.') $$, 'a review of a family member''s visit');
reset role;
select is((pg_temp.rv('child')).shown_name, 'Asha', 'shows the account holder''s first name, not the child''s');
select throws_ok($$ insert into public.doctor_reviews (appointment_id, account_id, doctor_id, body)
  select appointment_id, account_id, doctor_id, body from public.doctor_reviews limit 1 $$, '23505', null, 'the database itself refuses a second row for a visit');
select is(pg_temp.detail($$ update public.doctor_reviews set status = 'rejected', version = version + 1 $$), 'invalid_field:decided_at|', 'a refused row never puts its text in the error');
select is(pg_temp.pub(), '[]'::jsonb, 'nothing is public before approval');

-- The clinic's owner and the doctor cannot review
set local role authenticated;
select pg_temp.as_user('OC');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('own'), 'Our own doctor is simply wonderful.') $$, 'P0001', 'own_record', 'someone from the clinic cannot review its doctor');
select pg_temp.as_user('OD');
select is(public.my_doctor_reviews(pg_temp.wsp()), '[]'::jsonb, 'the doctor does not see waiting reviews');
select throws_ok($$ select public.my_doctor_reviews(pg_temp.app('C')) $$, 'P0001', 'not_found', 'nor another workspace');
select pg_temp.as_user('PA');
select throws_ok($$ select public.my_doctor_reviews(pg_temp.wsp()) $$, 'P0001', 'not_found', 'a patient has no doctor view');
select throws_ok($$ select public.admin_reviews('pending') $$, 'P0001', 'not_authorised', 'nor the staff list');

-- HCQ
select pg_temp.as_user('CR');
select throws_ok($$ select public.admin_reviews('pending') $$, 'P0001', 'not_authorised', 'staff without the permission cannot read reviews');
select throws_ok($$ select public.admin_decide_review((pg_temp.rv('self')).id, 1, 'approve') $$, 'P0001', 'not_authorised', 'nor decide them');
select is((select count(*) from public.my_staff_alerts() where kind like 'reviews%'), 0::bigint, 'nor see an alert');
select pg_temp.as_user('S1');
select is(jsonb_array_length(public.admin_reviews('pending') -> 'rows'), 2, 'two wait');
select is((select array_agg(k order by k) from jsonb_object_keys(public.admin_reviews('pending') -> 'rows' -> 0) k),
  array['body', 'decided_at', 'decided_by', 'doctor', 'id', 'name', 'own_record', 'reject_reason', 'rejections', 'report_code', 'report_state', 'reported_at', 'status', 'submitted_at', 'version'],
  'staff see no patient, visit or account');
select is(public.admin_review_counts(), '{"pending": 2, "reported": 0}'::jsonb, 'the counts');
select is((select shop_name from public.my_staff_alerts() where kind = 'reviews_pending'), 'Dr Review Eight', 'one alert for the doctor');
select throws_ok($$ select public.admin_decide_review((pg_temp.rv('self')).id, 9, 'approve') $$, 'P0001', 'stale_request', 'a decision on another version is refused');
select throws_ok($$ select pg_temp.decide('self', 'reject', '') $$, 'P0001', 'reason_required', 'a rejection needs a reason');
select throws_ok($$ select pg_temp.decide('self', 'keep') $$, 'P0001', 'stale_request', 'there is no report to close');
select lives_ok($$ select pg_temp.decide('self', 'reject', 'Please leave out the name of the nurse.') $$, 'rejected with a reason');
select pg_temp.as_user('PA');
select is(pg_temp.mine('self') ->> 'reject_reason', 'Please leave out the name of the nurse.', 'the patient reads the reason');
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('child'), 'A new text while the first one waits.') $$, 'P0001', 'already_reviewed', 'a waiting review cannot be edited');
select lives_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'Listened carefully and explained each step again.') $$, 'a rejected one can');
select is(pg_temp.mine('self') ->> 'state', 'pending', 'and waits again');
select is(pg_temp.mine('self') ->> 'reject_reason', null, 'without the old reason for the patient');
select pg_temp.as_user('S1');
select is((select r ->> 'rejections' || ':' || (r ->> 'reject_reason') from jsonb_array_elements(public.admin_reviews('pending') -> 'rows') r where r ->> 'body' like '%again.'),
  '1:Please leave out the name of the nurse.', 'staff see it was rejected before, and why');
select lives_ok($$ select pg_temp.decide('self', 'approve') $$, 'approved');
select lives_ok($$ select pg_temp.decide('child', 'approve') $$, 'the other one too');
select throws_ok($$ select pg_temp.decide('self', 'approve') $$, 'P0001', 'stale_request', 'approving twice');

-- Public
reset role;
select is(jsonb_array_length(pg_temp.pub()), 2, 'both are public');
select is((select array_agg(distinct k order by k) from jsonb_array_elements(pg_temp.pub()) r, jsonb_object_keys(r) k), array['body', 'month', 'name'], 'the public gets a name, a month and the text only');
select is(pg_temp.pub() -> 0 ->> 'name', 'Asha', 'the first name');
select is(pg_temp.pub() -> 0 ->> 'month', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'), 'the month in India');
select is(public.directory_doctor_reviews('DOC-ZZZZZZ'), null, 'an unknown doctor has none');
update public.profiles set full_name = 'Rude Word Verma' where id = (select id from u where name = 'PA');
select is(pg_temp.pub() -> 0 ->> 'name', 'Asha', 'a later name change does not reach the page');

-- The doctor
set local role authenticated;
select pg_temp.as_user('OD');
select is((select array_agg(k order by k) from jsonb_object_keys(public.my_doctor_reviews(pg_temp.wsp()) -> 0) k),
  array['body', 'id', 'month', 'name', 'report_state', 'version'], 'the doctor sees what the public sees, and an id to report');
select throws_ok($$ select public.report_doctor_review(pg_temp.wsp(), (pg_temp.rv('self')).id, (pg_temp.rv('self')).version, 'free text') $$, '22023', 'invalid_field:code', 'only listed reasons');
select throws_ok($$ select public.report_doctor_review(pg_temp.wsp(), (pg_temp.rv('self')).id, 1, 'untrue') $$, 'P0001', 'stale_request', 'a report on a text not read');
select lives_ok($$ select public.report_doctor_review(pg_temp.wsp(), (pg_temp.rv('self')).id, (pg_temp.rv('self')).version, 'untrue') $$, 'the doctor reports one');
select throws_ok($$ select public.report_doctor_review(pg_temp.wsp(), (pg_temp.rv('self')).id, (pg_temp.rv('self')).version, 'untrue') $$, 'P0001', 'already_reported', 'once');
select pg_temp.as_user('PB');
select throws_ok($$ select public.report_doctor_review(pg_temp.wsp(), (pg_temp.rv('child')).id, (pg_temp.rv('child')).version, 'untrue') $$, 'P0001', 'not_found', 'nobody else can');
reset role;
select is(jsonb_array_length(pg_temp.pub()), 2, 'a reported review stays public');
set local role authenticated;
select pg_temp.as_user('S1');
select is(public.admin_review_counts(), '{"pending": 0, "reported": 1}'::jsonb, 'HCQ sees the report');
select is((select count(*) from public.my_staff_alerts() where kind = 'reviews_reported'), 1::bigint, 'and an alert');
select lives_ok($$ select pg_temp.decide('self', 'keep') $$, 'HCQ keeps it');
select is(jsonb_array_length(public.admin_reviews('reported') -> 'rows'), 0, 'the report is closed');
select lives_ok($$ select pg_temp.decide('self', 'reject', 'Names another patient in the text.') $$, 'an approved review can still be taken down');
reset role;
select is(jsonb_array_length(pg_temp.pub()), 1, 'and leaves the page');

-- Deleting, and sending again
set local role authenticated;
select pg_temp.as_user('PB');
select throws_ok($$ select public.delete_doctor_review(pg_temp.vis('self')) $$, 'P0001', 'not_found', 'nobody deletes another''s review');
select pg_temp.as_user('PA');
select lives_ok($$ select public.delete_doctor_review(pg_temp.vis('self')) $$, 'the patient deletes theirs');
reset role;
select is((select (r.body is null and r.shown_name is null and r.reject_reason is null)::text || ':' || r.rejections from pg_temp.rv('self') r), 'true:2', 'no text or name stays, only the count of rejections');
set local role authenticated;
select is(pg_temp.mine('self') ->> 'state', 'none', 'the visit has no review');
select lives_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'Another try after deleting the first one.') $$, 'and can be reviewed again');
reset role;
update public.app_settings set int_value = 1 where key = 'review_writes_per_day';
set local role authenticated;
select public.delete_doctor_review(pg_temp.vis('self'));
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'And another one, deleting resets nothing.') $$, 'P0001', 'rate_limited', 'deleting does not reset the daily limit');
reset role;
update public.app_settings set int_value = 10 where key = 'review_writes_per_day';

-- A late rejection leaves time to correct
insert into public.doctor_reviews (appointment_id, account_id, doctor_id, body, status, decided_at, decided_by, reject_reason)
select pg_temp.vis('old'), id, pg_temp.pid('D'), 'An old review that HCQ looked at late.', 'rejected', now() - interval '13 days', id, 'A reason long enough.' from u where name = 'PA';
set local role authenticated;
select is(pg_temp.mine('old') ->> 'can_write', 'true', 'a rejected review can be corrected for 14 days');

-- Own records: a moderator who is the doctor's clinic partner
reset role;
insert into public.staff_members (user_id, login_email, display_name, status) select id, email, 'DP4 OC', 'active' from u where name = 'OC';
insert into public.staff_role_assignments (user_id, role_key) select id, 'super_admin' from u where name = 'OC';
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name = 'OC';
set local role authenticated;
select pg_temp.as_user('PB');
select public.save_doctor_review(pg_temp.vis('other'), 'Clear advice and no waiting at the clinic.');
select pg_temp.as_user('OC');
select throws_ok($$ select pg_temp.decide('other', 'approve') $$, 'P0001', 'own_record', 'nobody decides reviews of their own clinic''s doctor');
select is(public.admin_review_counts() ->> 'pending', '0', 'nor counts them');

-- Closing the account
select pg_temp.as_user('PA');
select public.request_account_deletion();
select throws_ok($$ select public.save_doctor_review(pg_temp.vis('self'), 'A last word before the account goes away.') $$, 'P0001', 'deletion_requested', 'no new review while the account is closing');
reset role;
select is(pg_temp.pub(), '[]'::jsonb, 'its reviews leave the public page at once');
set local role authenticated;
select pg_temp.as_user('OD');
select is(public.my_doctor_reviews(pg_temp.wsp()), '[]'::jsonb, 'and the doctor''s page');
reset role;
select throws_ok($$ select public.purge_account_saved_and_reviews((select id from u where name = 'PB')) $$, 'P0001', 'not_requested', 'the purge needs an open request');
insert into public.saved_doctors select id, pg_temp.pid('D') from u where name = 'PA';
select lives_ok($$ select public.purge_account_saved_and_reviews((select id from u where name = 'PA')) $$, 'the purge runs for an account with visits');
select is((select count(*) from public.doctor_reviews where account_id = (select id from u where name = 'PA'))
  + (select count(*) from public.saved_doctors where account_id = (select id from u where name = 'PA')), 0::bigint, 'and leaves nothing');

-- Audit
select is((select count(*) from public.audit_log where action like 'review.%' and metadata - 'side' <> '{}'::jsonb), 0::bigint, 'the audit holds only the side');
select set_eq($$ select distinct action from public.audit_log where action like 'review.%' $$,
  array['review.submitted', 'review.edited', 'review.deleted', 'review.reported', 'review.approved', 'review.rejected', 'review.report_kept'], 'every step is audited');
set local role authenticated;
select pg_temp.as_user('MD');
select is((select count(*) from public.admin_audit_page(p_action => 'review.submitted') where actor_id is not null), 0::bigint, 'the viewer does not say which patient');
select is((select count(*) from public.admin_audit_page(p_actor => (select id from u where name = 'PA')) where action like 'review.%'), 0::bigint, 'nor finds reviews by patient');
select is((select count(*) from public.admin_audit_page(p_action => 'review.approved') where actor_id is null), 0::bigint, 'staff decisions show who decided');
reset role;
select * from finish();
rollback;
