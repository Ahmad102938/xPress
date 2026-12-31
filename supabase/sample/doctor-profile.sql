-- SAMPLE DATA for the public doctor page (docs/specs/doctor-dp1-profile-details.md §9). Local and staging ONLY:
-- it refuses to run unless the Vault secret app_environment is 'local' or 'staging' (production never has it).
-- Everything is invented and says "Sample" on screen. No active staff account is created and nobody can sign in with
-- these users (example.test addresses, no password). Fixed ids: running it again changes nothing.
-- Sample doctors have no photo: a photo needs a real stored file, uploaded and reviewed in the apps.
-- Local: pnpm db:sample (remove it with pnpm db:reset; run the tests on a reset database).
begin;
do $$
begin
  if coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'app_environment'), '') not in ('local', 'staging') then
    raise exception 'Refusing: sample data is for local and staging only.';
  end if;
end $$;

create temporary table s (key text primary key, uid uuid, app uuid, ptype text, name text, city text, pincode text, details jsonb) on commit drop;
insert into s values
  ('c1', '5a000000-0000-4000-8000-000000000001', '5a100000-0000-4000-8000-000000000001', 'clinic', 'Sample Lake View Clinic', 'Bhopal', '462001',
   '{"clinic_registration_number":"SAMPLE-CL-1","owner_admin_name":"Sample Admin","applicant_is_owner":true}'),
  ('c2', '5a000000-0000-4000-8000-000000000002', '5a100000-0000-4000-8000-000000000002', 'clinic', 'Sample Arera Clinic', 'Bhopal', '462016',
   '{"clinic_registration_number":"SAMPLE-CL-2","owner_admin_name":"Sample Admin","applicant_is_owner":true}'),
  ('d1', '5a000000-0000-4000-8000-000000000011', '5a100000-0000-4000-8000-000000000011', 'independent_doctor', 'Dr Sample Asha Verma', 'Bhopal', '462001',
   '{"full_name":"Dr Sample Asha Verma","qualifications":"MBBS, MD (Medicine)","speciality":"General physician","medical_registration_number":"SAMPLE-0001","state_medical_council":"Sample Medical Council","consult_mode":"both"}'),
  ('d2', '5a000000-0000-4000-8000-000000000012', '5a100000-0000-4000-8000-000000000012', 'independent_doctor', 'Dr Sample Minimal', 'Bhopal', '462001',
   '{"full_name":"Dr Sample Minimal","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"SAMPLE-0002","state_medical_council":"Sample Medical Council","consult_mode":"at_clinic"}'),
  ('d3', '5a000000-0000-4000-8000-000000000013', '5a100000-0000-4000-8000-000000000013', 'independent_doctor', 'Dr Sample Kabir Rao', 'Bhopal', '462016',
   '{"full_name":"Dr Sample Kabir Rao","qualifications":"MBBS, MS (ENT)","speciality":"ENT specialist","medical_registration_number":"SAMPLE-0003","state_medical_council":"Sample Medical Council","consult_mode":"at_clinic"}'),
  ('d4', '5a000000-0000-4000-8000-000000000014', '5a100000-0000-4000-8000-000000000014', 'independent_doctor', 'Dr Sample Online Only', 'Bhopal', '462001',
   '{"full_name":"Dr Sample Online Only","qualifications":"MBBS, DDVL","speciality":"Dermatologist","medical_registration_number":"SAMPLE-0004","state_medical_council":"Sample Medical Council","consult_mode":"online"}');
delete from s where exists (select 1 from auth.users u where u.id = '5a000000-0000-4000-8000-000000000001');  -- already loaded

-- The last user is the "verified by" of the sample decisions: a DEACTIVATED staff row with no role, so no access.
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
select uid, 'authenticated', 'authenticated', 'sample.' || key || '@example.test', now(), '{}'::jsonb, now(), now() from s
union all
select '5a000000-0000-4000-8000-000000000099', 'authenticated', 'authenticated', 'sample.decider@example.test', now(), '{}'::jsonb, now(), now() where exists (select 1 from s);

insert into public.staff_members (user_id, login_email, display_name, status, deactivated_at, deactivation_reason)
select '5a000000-0000-4000-8000-000000000099', 'sample.decider@example.test', 'Sample reviewer (no access)', 'deactivated', now(), 'Sample data only'
where exists (select 1 from s);

insert into public.partner_applications (id, owner_user_id, partner_type, status, submitted_at, review_round,
  business_name, business_mobile, business_email, address_line1, address_line2, city, state_code, pincode, type_details)
select app, uid, ptype::public.partner_type, 'submitted', now() - interval '1 day', 1, name,
  '+9190000099' || lpad(row_number() over (order by key)::text, 2, '0'), 'sample.' || key || '@example.test',
  '1 Sample Road', 'Sample Colony', city, 'MP', pincode, details from s;
insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes,
  review_state, pending_expires_at, uploaded_at)
select s.app, s.uid, t.doc_type, s.uid::text || '/sample-' || t.doc_type || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
from s join (values ('clinic', 'clinic_registration_certificate'), ('independent_doctor', 'medical_registration_certificate'),
  ('independent_doctor', 'qualification_certificate'), ('independent_doctor', 'id_proof')) t(ptype, doc_type) on t.ptype = s.ptype;
update public.partner_documents set verified_at = now() where application_id in (select app from s);
insert into public.consents (user_id, consent_type, document_version, granted, source) select uid, 'partner_listing', 'draft-2026-11', true, 'email' from s;
update public.partner_applications set status = 'under_review' where id in (select app from s);
update public.partner_applications set status = 'approved' where id in (select app from s);

create temporary table p on commit drop as
select s.key, s.uid, r.id from s join public.partners r on r.application_id = s.app;
create temporary table w on commit drop as
select k, jsonb_object_agg(d::text, case when d = 7 then '[]'::jsonb else t end) as week
from (values ('clinic', '[["09:00","21:00"]]'::jsonb), ('day', '[["10:00","13:00"],["17:00","20:00"]]'::jsonb), ('eve', '[["17:00","20:00"]]'::jsonb)) x(k, t),
  generate_series(1, 7) d group by k;

update public.partners set profile_state = 'approved' where id in (select id from p where key in ('c1', 'c2'));
insert into public.shop_hours_versions (partner_id, week) select p.id, w.week from p, w where p.key in ('c1', 'c2') and w.k = 'clinic';
insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
select c.id, d.id, 'pending_hcq', 'clinic', c.uid, d.uid, now()
from (values ('c1', 'd1'), ('c2', 'd1'), ('c1', 'd2'), ('c2', 'd3')) x(ck, dk) join p c on c.key = x.ck join p d on d.key = x.dk;
update public.clinic_doctor_links set state = 'active', decided_at = now() where clinic_id in (select id from p) and state = 'pending_hcq';
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, w.week, 15, public.ist_today(), 'active', 'clinic', c.uid
from public.clinic_doctor_links l join p c on c.id = l.clinic_id join p d on d.id = l.doctor_id
join w on w.k = case when c.key = 'c2' and d.key = 'd1' then 'eve' when c.key = 'c1' and d.key = 'd1' then 'day' else 'eve' end
where not (c.key = 'c1' and d.key = 'd1');
insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
select l.doctor_id, l.id, jsonb_build_object('1', m, '2', m, '3', m, '4', m, '5', m, '6', m, '7', '[]'::jsonb), 15, public.ist_today(), 'active', 'clinic', c.uid
from public.clinic_doctor_links l join p c on c.id = l.clinic_id and c.key = 'c1' join p d on d.id = l.doctor_id and d.key = 'd1', (select '[["10:00","13:00"]]'::jsonb m) z;
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
select l.doctor_id, l.id, case d.key when 'd1' then 50000 when 'd2' then 30000 else 60000 end, d.uid
from public.clinic_doctor_links l join p d on d.id = l.doctor_id;
insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) select id, null, 40000, uid from p where key in ('d1', 'd4');

update public.doctor_profiles f set
  booking_enabled = true, booking_set_by = null, booking_set_at = now(),
  biography = case p.key when 'd2' then null else 'Sample profile for testing. This is not a real doctor. The text is long enough to try the Read more link: it describes consultations for adults, follow-up visits, and advice on daily habits, without making any medical claim.' end,
  languages = case p.key when 'd2' then null else array['Hindi', 'English'] end,
  years_experience = case p.key when 'd2' then null else 14 end,
  registration_year = case p.key when 'd2' then null else 2010 end
from p where f.partner_id = p.id and p.key like 'd%';
insert into public.doctor_conditions (partner_id, condition_slug, position)
select p.id, x.slug, x.n from p join (values ('d1', 'diabetes', 1), ('d1', 'high-blood-pressure', 2), ('d1', 'thyroid-problems', 3), ('d1', 'general-fever', 4),
  ('d1', 'migraine', 5), ('d3', 'ear-pain', 1), ('d3', 'sinus-problems', 2)) x(key, slug, n) on x.key = p.key;
insert into public.doctor_experience (partner_id, position, role, place, start_year, end_year)
select p.id, x.n, x.role, x.place, x.a, x.b from p join (values ('d1', 1, 'Consultant physician', 'Sample City Hospital', 2016, null),
  ('d1', 2, 'Senior resident', 'Sample Teaching Hospital', 2013, 2016)) x(key, n, role, place, a, b) on x.key = p.key;

-- Education always comes from an approved request, so the sample has one (its proof has no stored file).
insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, state, pending_expires_at)
select '5a200000-0000-4000-8000-000000000001', id, uid, 'credential_proof', uid::text || '/5a200000-0000-4000-8000-000000000001.pdf', 'application/pdf', 100, 'uploaded', now()
from p where key = 'd1';
insert into public.doctor_change_requests (id, partner_id, kind, proposed, previous, file_id, requested_by, status, decided_at, decided_by, decision_reason)
select '5a300000-0000-4000-8000-000000000001', id, 'education',
  '{"entries":[{"degree":"MD (Medicine)","institution":"Sample Medical College","start_year":2010,"end_year":2013},{"degree":"MBBS","institution":"Sample Medical College","start_year":2004,"end_year":2009}]}',
  '{"entries":[]}', '5a200000-0000-4000-8000-000000000001', uid, 'approved', now(), '5a000000-0000-4000-8000-000000000099', 'Sample data'
from p where key = 'd1';
insert into public.doctor_education (partner_id, position, degree, institution, start_year, end_year, request_id)
select r.partner_id, n, e ->> 'degree', e ->> 'institution', (e ->> 'start_year')::smallint, (e ->> 'end_year')::smallint, r.id
from public.doctor_change_requests r, jsonb_array_elements(r.proposed -> 'entries') with ordinality x(e, n)
where r.partner_id in (select id from p where key = 'd1');

insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by)
select id, 'sample', public.ist_today(), public.ist_today() + 300, '["registration_certificate", "qualification_certificate", "identity"]'::jsonb,
  '5a000000-0000-4000-8000-000000000099' from p where key = 'd1';
commit;

select l.reference, a.business_name as sample_partner, cardinality(public.partner_listing_reasons(l.application_id)) = 0 as listed
from public.partner_listings l join public.partner_applications a on a.id = l.application_id
where a.id::text like '5a100000-%' order by a.business_name;
