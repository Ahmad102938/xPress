-- C4 (docs/specs/clinic-c4-doctor-links.md §8): doctor-clinic links. Either side requests, the other accepts,
-- HCQ approves; ending keeps history; probing guard; caps; live rule. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

update public.app_settings set int_value = 0 where key = 'partner_require_verified_documents';
update public.app_settings set int_value = 0 where key = 'partner_pin_required';
create temporary table u (name text primary key, id uuid, sid uuid, email text) on commit drop;
insert into u values
  ('S1', 'f5a00000-0000-4000-8000-000000000001', 'f5b00000-0000-4000-8000-000000000001', 'c4.s1@example.test'),
  ('CR', 'f5a00000-0000-4000-8000-000000000002', 'f5b00000-0000-4000-8000-000000000002', 'c4.cr@example.test'),
  ('DR', 'f5a00000-0000-4000-8000-000000000003', 'f5b00000-0000-4000-8000-000000000003', 'c4.dr@example.test'),
  ('OC', 'f5a00000-0000-4000-8000-000000000011', 'f5b00000-0000-4000-8000-000000000011', 'c4.oc@example.test'),
  ('OA', 'f5a00000-0000-4000-8000-000000000012', 'f5b00000-0000-4000-8000-000000000012', 'c4.oa@example.test'),
  ('OK', 'f5a00000-0000-4000-8000-000000000013', 'f5b00000-0000-4000-8000-000000000013', 'c4.ok@example.test'),
  ('OD', 'f5a00000-0000-4000-8000-000000000021', 'f5b00000-0000-4000-8000-000000000021', 'c4.od@example.test'),
  ('OU', 'f5a00000-0000-4000-8000-000000000022', 'f5b00000-0000-4000-8000-000000000022', 'c4.ou@example.test');
grant select on u to authenticated;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, now(), '{}', now(), now() from u;
insert into auth.sessions (id, user_id, created_at, updated_at) select sid, id, now(), now() from u;
insert into public.staff_members (user_id, login_email, display_name, status)
select id, email, 'C4 ' || name, 'active' from u where name in ('S1', 'CR', 'DR');
insert into public.staff_role_assignments (user_id, role_key)
select id, case name when 'S1' then 'super_admin' when 'CR' then 'clinic_reviewer' else 'doctor_reviewer' end
from u where name in ('S1', 'CR', 'DR');
insert into public.staff_sessions (session_id, user_id, chain_started_at) select sid, id, now() from u where name in ('S1', 'CR', 'DR');

create temporary table apps (name text primary key, id uuid, owner text, ptype text, details jsonb) on commit drop;
grant select on apps to authenticated;
insert into apps values
  ('C', 'f5c00000-0000-4000-8000-000000000001', 'OC', 'clinic',
   '{"clinic_registration_number":"C4-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('K', 'f5c00000-0000-4000-8000-000000000002', 'OK', 'clinic',
   '{"clinic_registration_number":"C4-CL-2","owner_admin_name":"Test Admin","applicant_is_owner":true}'),
  ('D', 'f5c00000-0000-4000-8000-000000000003', 'OD', 'independent_doctor',
   '{"full_name":"Dr Test Cfour","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"MP 4567","state_medical_council":"MP","consult_mode":"both"}'),
  ('U', 'f5c00000-0000-4000-8000-000000000004', 'OU', 'independent_doctor',
   '{"full_name":"Dr Test Unchecked","qualifications":"MBBS","speciality":"ENT","medical_registration_number":"MP-9999","state_medical_council":"MP","consult_mode":"online"}');
insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select a.id, u.id, a.ptype::public.partner_type, 'submitted', now() - interval '1 day', 1,
  'C4 Test ' || a.name, '+9196920000' || lpad(row_number() over (order by a.name)::text, 2, '0'),
  'c4.' || lower(a.name) || '@example.test', '12 Test Street', 'Test Colony ' || a.name, 'Bhopal', 'MP', '462001', a.details
from apps a join u on u.name = a.owner;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
  declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
select a.id, u.id, case a.ptype when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
  u.id::text || '/c4-' || a.name || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from apps a join u on u.name = a.owner;
update public.partner_documents set verified_at = now() where application_id in (select id from apps where name <> 'U');
insert into public.consents (user_id, consent_type, document_version, granted, source)
select id, 'partner_listing', 'draft-2026-11', true, 'email' from u where name in ('OC', 'OK', 'OD', 'OU');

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
create function pg_temp.link(p_clinic text, p_doctor text) returns public.clinic_doctor_links language sql security definer as $$
  select * from public.clinic_doctor_links where clinic_id = (select id from public.partners where application_id = (select id from apps where name = p_clinic))
    and doctor_id = (select id from public.partners where application_id = (select id from apps where name = p_doctor))
  order by requested_at desc limit 1 $$;
create function pg_temp.live(p_clinic text, p_doctor text) returns boolean language sql security definer as $$
  select public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state) from pg_temp.link(p_clinic, p_doctor) l $$;
create function pg_temp.audits(p_action text) returns bigint language sql security definer as $$
  select count(*) from public.audit_log where action = p_action $$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select pg_temp.as_user('S1');
select public.review_partner_application(id, 'approved', null) from apps order by name;
reset role;
insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_at, responded_at)
select pg_temp.pid('C'), id, email, 'clinic_admin', 'active', now(), now() from u where name = 'OA';
set local role authenticated;

-- Requests ------------------------------------------------------------------------------------
select pg_temp.as_user('OA');
select is(public.request_clinic_doctor_link(pg_temp.app('C'), pg_temp.ref('D'), 'MP 0000'), '{"error": "not_found"}'::jsonb,
  'a wrong registration number finds nobody');
select is(pg_temp.audits('clinic_link.request_failed'), 1::bigint, 'the failed lookup is recorded');
select throws_ok(format('select public.request_clinic_doctor_link(%L, ''CLN-ABCDEF'', ''MP4567'')', pg_temp.app('C')), 'P0001',
  'invalid_input', 'a clinic reference is not a doctor reference');
select throws_ok(format('select public.request_clinic_doctor_link(%L, %L, ''MP-9999'')', pg_temp.app('C'), pg_temp.ref('U')), 'P0001',
  'doctor_not_ready', 'only a Registered Doctor can be linked');
select ok(public.request_clinic_doctor_link(pg_temp.app('C'), lower(pg_temp.ref('D')), 'mp4567') ? 'id',
  'the clinic admin asks to link the doctor (case and spaces ignored)');
select throws_ok(format('select public.request_clinic_doctor_link(%L, %L, ''MP 4567'')', pg_temp.app('C'), pg_temp.ref('D')), 'P0001',
  'already_linked', 'one open link per pair');
select pg_temp.as_user('OD');
select throws_ok(format('select public.request_doctor_clinic_link(%L, %L)', pg_temp.app('D'), pg_temp.ref('C')), 'P0001',
  'already_linked', 'the doctor cannot open a second one');
select throws_ok(format('select public.request_doctor_clinic_link(%L, ''CLN-ZZZZZZ'')', pg_temp.app('D')), 'P0001',
  'not_found', 'an unknown clinic');
select pg_temp.as_user('OK');
select throws_ok(format('select public.withdraw_clinic_doctor_link(%L, %L)', pg_temp.app('K'), (pg_temp.link('C', 'D')).id), 'P0001',
  'not_found', 'another clinic cannot touch the link');

-- Respond -------------------------------------------------------------------------------------
select pg_temp.as_user('OC');
select throws_ok(format('select public.respond_clinic_doctor_link(%L, %L, true)', pg_temp.app('C'), (pg_temp.link('C', 'D')).id), 'P0001',
  'not_found', 'the requesting side cannot accept its own request');
select pg_temp.as_user('OD');
select is(public.my_clinic_doctor_links(pg_temp.app('D')) -> 'links' -> 0 ->> 'sent_by_us', 'false', 'the doctor sees an incoming request');
select is(public.my_clinic_doctor_links(pg_temp.app('D')) -> 'links' -> 0 -> 'other' ->> 'name', 'C4 Test C', 'with the clinic''s name');
select lives_ok(format('select public.respond_clinic_doctor_link(%L, %L, true)', pg_temp.app('D'), (pg_temp.link('C', 'D')).id),
  'the doctor accepts');
select is((pg_temp.link('C', 'D')).state, 'pending_hcq', 'now HCQ decides');
select throws_ok(format('select public.respond_clinic_doctor_link(%L, %L, false)', pg_temp.app('D'), (pg_temp.link('C', 'D')).id), 'P0001',
  'already_decided', 'no second answer');

-- HCQ -----------------------------------------------------------------------------------------
select pg_temp.as_user('DR');
select throws_ok(format('select public.admin_decide_clinic_doctor_link(%L, ''approve'', null)', (pg_temp.link('C', 'D')).id), 'P0001',
  'not_authorised', 'a doctor reviewer does not decide links');
select ok(jsonb_array_length(public.admin_link_list('pending_hcq', null)) >= 1, 'but sees the link list');
select pg_temp.as_user('CR');
select throws_ok(format('select public.admin_decide_clinic_doctor_link(%L, ''reject'', null)', (pg_temp.link('C', 'D')).id), 'P0001',
  'reason_required', 'a rejection needs a reason');
select lives_ok(format('select public.admin_decide_clinic_doctor_link(%L, ''approve'', null)', (pg_temp.link('C', 'D')).id),
  'the clinic reviewer approves');
select is((pg_temp.link('C', 'D')).state, 'active', 'the link is active');
select ok(pg_temp.live('C', 'D'), 'and live');
select is(public.admin_link_list(null, pg_temp.pid('D')) -> 0 ->> 'decided_by', 'C4 CR', 'staff see who decided');
select pg_temp.as_user('OD');
select ok(not (public.my_clinic_doctor_links(pg_temp.app('D')) -> 'links' -> 0 ? 'decided_by'), 'partners never see staff names');
select is((public.my_clinic_doctor_links(pg_temp.app('D')) -> 'links' -> 0 ->> 'bookable')::boolean, true, 'the doctor sees it is bookable');

-- Live rule: a lapsed certificate or a suspended party stops it without ending it.
reset role;
update public.partner_documents set verified_at = null where application_id = pg_temp.app('D');
select ok(not pg_temp.live('C', 'D'), 'a lapsed registration certificate is not live');
update public.partner_documents set verified_at = now() where application_id = pg_temp.app('D');
update public.partner_applications set status = 'suspended' where id = pg_temp.app('C');
select ok(not pg_temp.live('C', 'D'), 'a suspended clinic is not live');
set local role authenticated;
select pg_temp.as_user('OC');
select throws_ok(format('select public.my_clinic_doctor_links(%L)', pg_temp.app('C')), 'P0001', 'not_found', 'a suspended clinic sees nothing');
select pg_temp.as_user('CR');
select lives_ok(format('select public.admin_end_clinic_doctor_link(%L, ''The clinic is suspended pending review.'')', (pg_temp.link('C', 'D')).id),
  'HCQ ends a suspended party''s link');
select is((pg_temp.link('C', 'D')).ended_side, 'hcq', 'ended by HCQ, history kept');
reset role;
update public.partner_applications set status = 'approved' where id = pg_temp.app('C');
set local role authenticated;

-- Doctor-side request, decline, cool-down, withdraw, end.
select pg_temp.as_user('OD');
select ok(public.request_doctor_clinic_link(pg_temp.app('D'), pg_temp.ref('K')) ? 'id', 'the doctor asks clinic K');
select pg_temp.as_user('OK');
select lives_ok(format('select public.respond_clinic_doctor_link(%L, %L, false)', pg_temp.app('K'), (pg_temp.link('K', 'D')).id),
  'clinic K declines');
select pg_temp.as_user('OD');
select throws_ok(format('select public.request_doctor_clinic_link(%L, %L)', pg_temp.app('D'), pg_temp.ref('K')), 'P0001',
  'too_soon', 'no re-asking right after a decline');
select ok(public.request_doctor_clinic_link(pg_temp.app('D'), pg_temp.ref('C')) ? 'id', 'the doctor asks clinic C again (re-link)');
select lives_ok(format('select public.withdraw_clinic_doctor_link(%L, %L)', pg_temp.app('D'), (pg_temp.link('C', 'D')).id),
  'and withdraws it');
select pg_temp.as_user('OC');
select ok(public.request_clinic_doctor_link(pg_temp.app('C'), pg_temp.ref('D'), 'MP4567') ? 'id', 'the clinic asks once more');
select pg_temp.as_user('OD');
select public.respond_clinic_doctor_link(pg_temp.app('D'), (pg_temp.link('C', 'D')).id, true);
select pg_temp.as_user('S1');
select public.admin_decide_clinic_doctor_link((pg_temp.link('C', 'D')).id, 'approve', null);
select pg_temp.as_user('OD');
select lives_ok(format('select public.end_clinic_doctor_link(%L, %L, ''Moving to another city.'')', pg_temp.app('D'), (pg_temp.link('C', 'D')).id),
  'the doctor ends the link');
select is((select count(*) from public.my_clinic_doctor_links(pg_temp.app('D')) x, jsonb_array_elements(x -> 'links') e
           where e ->> 'state' = 'ended'), 2::bigint, 'both ended links stay in history');

-- Expiry, caps, probing guard.
reset role;
update public.app_settings set int_value = 1 where key = 'doctor_max_clinic_links';
set local role authenticated;
select pg_temp.as_user('OD');
select ok(public.request_doctor_clinic_link(pg_temp.app('D'), pg_temp.ref('C')) ? 'id', 'one request within the cap');
reset role;
alter table public.clinic_doctor_links disable trigger clinic_doctor_links_guard;
update public.clinic_doctor_links set requested_at = now() - interval '31 days' where id = (pg_temp.link('C', 'D')).id;
alter table public.clinic_doctor_links enable trigger clinic_doctor_links_guard;
set local role authenticated;
select pg_temp.as_user('OD');
select is((select e ->> 'state' from jsonb_array_elements(public.my_clinic_doctor_links(pg_temp.app('D')) -> 'links') e
           where (e ->> 'requested_at')::timestamptz < now() - interval '30 days'), 'expired', 'an old request shows as expired');
select ok(public.request_doctor_clinic_link(pg_temp.app('D'), pg_temp.ref('C')) ? 'id', 'an expired request frees the pair and the cap');
select pg_temp.as_user('OK');
reset role;
update public.app_settings set int_value = 1 where key = 'clinic_max_doctor_links';
update public.app_settings set int_value = 2 where key = 'doctor_max_clinic_links';
set local role authenticated;
select pg_temp.as_user('OA');
select is(public.request_clinic_doctor_link(pg_temp.app('C'), pg_temp.ref('D'), 'nope-1'), '{"error": "not_found"}'::jsonb, 'another miss');
reset role;
insert into public.audit_log (actor_id, action, subject_type, subject_id)
select (select id from u where name = 'OA'), 'clinic_link.request_failed', 'partner', pg_temp.pid('C') from generate_series(1, 8);
set local role authenticated;
select pg_temp.as_user('OA');
select throws_ok(format('select public.request_clinic_doctor_link(%L, %L, ''MP4567'')', pg_temp.app('C'), pg_temp.ref('D')), 'P0001',
  'rate_limited', 'ten misses a day per clinic, then no more lookups');

select pg_temp.as_user('S1');
select ok(exists (select 1 from public.admin_audit_page(null, null, 100, 'clinic_link.ended', null, null, null) a
                 where a.metadata ->> 'side' = 'doctor'), 'the audit viewer shows the side');
reset role;
select is((select count(*) from information_schema.role_routine_grants where routine_schema = 'public' and grantee = 'anon'
  and routine_name like '%link%'), 0::bigint, 'nothing is granted to anon');

select * from finish();
rollback;
