-- C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6): pause, close, deletion flagging, the closed-clinic
-- guards and the clinic workspace role matrix. Rolled back.
-- database level; caps; snapshots; patient cancel; clinic and doctor transitions; who sees what. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f9a00000-0000-4000-8000-000000000001', 'f9b00000-0000-4000-8000-000000000001', 'c7a.s1@example.test'),
  ('CR', 'f9a00000-0000-4000-8000-000000000002', 'f9b00000-0000-4000-8000-000000000002', 'c7a.cr@example.test'),
  ('OC', 'f9a00000-0000-4000-8000-000000000011', 'f9b00000-0000-4000-8000-000000000011', 'c7a.oc@example.test'),
  ('OD', 'f9a00000-0000-4000-8000-000000000021', 'f9b00000-0000-4000-8000-000000000021', 'c7a.od@example.test'),
  ('PA', 'f9a00000-0000-4000-8000-000000000031', 'f9b00000-0000-4000-8000-000000000031', 'c7a.pa@example.test'),
  ('PB', 'f9a00000-0000-4000-8000-000000000032', 'f9b00000-0000-4000-8000-000000000032', 'c7a.pb@example.test'),
  ('AC', 'f9a00000-0000-4000-8000-000000000041', 'f9b00000-0000-4000-8000-000000000041', 'c10a.ac@example.test'),
  ('SC', 'f9a00000-0000-4000-8000-000000000042', 'f9b00000-0000-4000-8000-000000000042', 'c10a.sc@example.test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
select id, 'email', id::text, jsonb_build_object('sub', id::text), now(), now() from u where name in ('PA', 'PB');
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C7a ' || name, 'active' from u where name in ('S1', 'CR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' else 'clinic_reviewer' end from u where name in ('S1', 'CR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
insert into apps values
  ('C', 'f9c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C7A-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f9c00000-0000-4000-8000-000000000002', 'OD', 'independent_doctor',
   '{"full_name":"Dr Book Seven","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"C7A-REG-D","state_medical_council":"MP","consult_mode":"both"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C7a Test ' || a.name, '+9196960000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c7a.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c7a-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps);
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OD');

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
update public.partners set profile_state = 'approved' where application_id = pg_temp.app('C');
insert into public.shop_hours_versions (partner_id, week)
select pg_temp.pid('C'), jsonb_build_object('1', x, '2', x, '3', x, '4', x, '5', x, '6', x, '7', x) from (select '[["08:00","20:00"]]'::jsonb x) y;
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
values (pg_temp.pid('C'), pg_temp.pid('D'), 'pending_hcq', 'clinic', (select id from u where name = 'OC'), (select id from u where name = 'OD'), now());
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
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
select pg_temp.pid('C'), id, email, case name when 'AC' then 'clinic_admin' else 'clinic_staff' end, 'active', (select id from u where name = 'OC'), now(), now()
from u where name in ('AC', 'SC');
create function pg_temp.lc() returns jsonb language sql security definer as $$ select public.clinic_lifecycle_json(pg_temp.pid('C')) $$;
create function pg_temp.reasons() returns text[] language sql security definer as $$ select public.partner_listing_reasons(pg_temp.app('C')) $$;
create function pg_temp.flagged() returns bigint language sql security definer as $$
  select count(*) from public.appointments where clinic_id = pg_temp.pid('C') and attention_at is not null $$;
create function pg_temp.notices(p_kind text) returns bigint language sql security definer as $$
  select count(*) from public.partner_notifications where partner_id = pg_temp.pid('C') and kind::text = p_kind $$;
-- Role matrix: call every workspace function on the clinic workspace with empty arguments; refused = not_found /
-- not_authorised. A probe that passes is rolled back by raising probe_ok.
create function pg_temp.probe(p_fn regprocedure) returns text language plpgsql as $$
declare
  v_args text;
begin
  select string_agg(case when i = 1 then quote_literal(pg_temp.app('C')) || '::uuid' else 'null::' || format_type(t, null) end, ', ' order by i)
    into v_args from unnest((select proargtypes::oid[] from pg_proc where oid = p_fn)) with ordinality x(t, i);
  begin
    execute format('select %s(%s)', (select 'public.' || quote_ident(proname) from pg_proc where oid = p_fn), v_args);
    raise exception 'probe_ok';
  exception when others then
    return case when sqlerrm in ('not_found', 'not_authorised') then 'deny' else 'allow' end;
  end;
end;
$$;
create function pg_temp.matrix(p_user text) returns text[] language plpgsql as $$
declare
  v text[] := '{}';
  f regprocedure;
begin
  perform pg_temp.as_user(p_user);
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and 'p_workspace' = any(p.proargnames)
           and has_function_privilege('authenticated', p.oid, 'execute') order by p.proname, p.oid::regprocedure::text loop
    if pg_temp.probe(f) = 'allow' then v := v || (select proname::text from pg_proc where oid = f); end if;
  end loop;
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.as_user('PA');
create temporary table bk on commit drop as
select public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(1, '09:00'), 50000) as b;

-- Clinic pause --------------------------------------------------------------------------------------
select pg_temp.as_user('SC');
select throws_ok(format('select public.clinic_set_paused(%L, true)', pg_temp.app('C')), 'P0001', 'not_found', 'front-desk staff cannot pause');
select pg_temp.as_user('AC');
select is(public.clinic_set_paused(pg_temp.app('C'), true) ->> 'paused_side', 'clinic', 'a clinic admin pauses the clinic');
select throws_ok(format('select public.clinic_set_paused(%L, true)', pg_temp.app('C')), 'P0001', 'invalid_transition', 'already paused');
select ok('paused' = any(pg_temp.reasons()), 'a paused clinic leaves the directory');
select is(pg_temp.bookable(2), 'false', 'and cannot be booked');
select is(pg_temp.flagged(), 0::bigint, 'its booked visit is kept, not flagged');
select pg_temp.as_user('OC');
select is(public.clinic_set_paused(pg_temp.app('C'), false) ->> 'paused_at', null, 'the owner resumes it');
select ok(not ('paused' = any(pg_temp.reasons())), 'listed again');

-- HCQ pause, close, reopen -------------------------------------------------------------------------
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_clinic_lifecycle(%L, ''pause'', null)', pg_temp.pid('C')), 'P0001', 'reason_required', 'HCQ gives a reason');
select throws_ok(format('select public.admin_clinic_lifecycle(%L, ''shut'', ''Some reason here'')', pg_temp.pid('C')), 'P0001', 'invalid_input', 'known actions only');
select is(public.admin_clinic_lifecycle(pg_temp.pid('C'), 'pause', 'Licence renewal pending') ->> 'state', 'paused', 'HCQ pauses the clinic');
select pg_temp.as_user('OC');
select throws_ok(format('select public.clinic_set_paused(%L, false)', pg_temp.app('C')), 'P0001', 'not_allowed', 'the clinic cannot resume an HCQ pause');
select is(public.my_clinic_profile(pg_temp.app('C')) -> 'lifecycle' ->> 'pause_reason', 'Licence renewal pending', 'the clinic sees the reason');
select is(pg_temp.notices('clinic_paused'), 2::bigint, 'owner and clinic admin are told');
select pg_temp.as_user('CR');
select is((public.admin_clinic_lifecycle(pg_temp.pid('C'), 'close', 'Clinic asked to close') ->> 'flagged')::int, 1, 'close flags the future visit');
select is(pg_temp.lc() ->> 'paused_at', null, 'close clears the pause');
select ok('closed' = any(pg_temp.reasons()), 'a closed clinic leaves the directory');
select throws_ok(format('select public.admin_clinic_lifecycle(%L, ''close'', ''Clinic asked to close'')', pg_temp.pid('C')), 'P0001',
  'invalid_transition', 'closed once');
select pg_temp.as_user('OC');
select throws_ok(format('select public.save_clinic_profile(%L, ''{"description":"New text"}'')', pg_temp.app('C')), 'P0001', 'not_editable',
  'a closed clinic cannot edit its profile');
select throws_ok(format('select public.clinic_invite_member(%L, ''new.admin@example.test'')', pg_temp.app('C')), 'P0001', 'not_editable',
  'nor invite people');
select throws_ok(format('select public.clinic_set_paused(%L, true)', pg_temp.app('C')), 'P0001', 'not_editable', 'nor pause');
select lives_ok(format('select public.set_clinic_appointment_status(%L, %L, ''cancelled'', ''clinic_closed'')', pg_temp.app('C'),
  (pg_temp.appt((select b ->> 'reference' from bk))).id), 'but can still cancel its remaining visit');
select pg_temp.as_user('CR');
select is(public.admin_clinic_lifecycle(pg_temp.pid('C'), 'reopen', 'Clinic reopened after review') ->> 'state', 'open', 'HCQ reopens it');
select ok(not ('closed' = any(pg_temp.reasons())), 'listed again');

-- An owner's deletion request flags the doctor's future visits once -----------------------------
select pg_temp.as_user('PA');
create temporary table bk2 on commit drop as
select public.book_clinic_appointment(pg_temp.selfp('PA'), pg_temp.ref('C'), pg_temp.ref('D'), pg_temp.at(2, '10:00'), 50000) as b;
reset role;
insert into public.account_deletion_requests (account_id) select id from u where name = 'OD';
select is((pg_temp.appt((select b ->> 'reference' from bk2))).attention_at is not null, true, 'a departing doctor''s visit is flagged');
select is((select count(*) from public.patient_notifications where appointment_id = (pg_temp.appt((select b ->> 'reference' from bk2))).id
  and kind = 'needs_attention'), 1::bigint, 'the patient is told once');

-- Role matrix ----------------------------------------------------------------------------------------
set local role authenticated;
select is(pg_temp.matrix('SC'), array['leave_clinic', 'mark_workspace_notifications_read', 'my_clinic_appointments', 'my_clinic_offers_unmarked',
  'my_workspace_appointment', 'my_workspace_appointment_list', 'my_workspace_notifications', 'set_clinic_appointment_status'], 'front-desk staff reach only appointments, notices and leaving');
select is(pg_temp.matrix('PB'), '{}'::text[], 'an outsider reaches nothing');
select is(pg_temp.matrix('OD'), '{}'::text[], 'a doctor reaches nothing in a clinic workspace');
-- With empty arguments a missing target also reads as not_found: the owner's cancel-invite and remove-member probes
-- stop there, the clinic admin's stop on a later rule. Both lists are pinned; a new workspace function changes them.
-- C10b: both see an ownership proposal; only a clinic admin can answer one. C11: photo functions.
select is(pg_temp.matrix('OC'), array['clinic_invite_member','clinic_invite_staff','clinic_set_paused','clinic_team','leave_clinic','mark_workspace_notifications_read','move_clinic_photo',
  'my_clinic_appointments','my_clinic_doctor_links','my_clinic_doctor_schedules','my_clinic_hours','my_clinic_logo_files','my_clinic_offers_unmarked','my_clinic_owner_transfer','my_clinic_photo_file','my_clinic_photos','my_clinic_profile',
  'my_clinic_statements','my_listing_status','my_workspace_appointment','my_workspace_appointment_list','my_workspace_notifications','propose_doctor_schedule','request_clinic_change',
  'request_clinic_doctor_link','save_clinic_hours','save_clinic_profile','save_clinic_special_day','set_clinic_appointment_status',
  'set_clinic_doctor_visits','set_clinic_offers','start_clinic_logo','start_clinic_photo','submit_clinic_profile'], 'the owner reaches the clinic functions');
select is(pg_temp.matrix('AC'), array['clinic_cancel_invite','clinic_invite_member','clinic_invite_staff','clinic_remove_member','clinic_set_paused','clinic_team','leave_clinic','mark_workspace_notifications_read','move_clinic_photo',
  'my_clinic_appointments','my_clinic_doctor_links','my_clinic_doctor_schedules','my_clinic_hours','my_clinic_logo_files','my_clinic_offers_unmarked','my_clinic_owner_transfer','my_clinic_photo_file','my_clinic_photos','my_clinic_profile',
  'my_clinic_statements','my_listing_status','my_workspace_appointment','my_workspace_appointment_list','my_workspace_notifications','propose_doctor_schedule','request_clinic_change',
  'request_clinic_doctor_link','respond_clinic_owner_transfer','save_clinic_hours','save_clinic_profile','save_clinic_special_day','set_clinic_appointment_status',
  'set_clinic_doctor_visits','start_clinic_logo','start_clinic_photo','submit_clinic_profile'], 'a clinic admin reaches the same clinic functions');

select * from finish();
rollback;
