-- SAMPLE online consultation (docs/specs/consult-video-livekit.md §12). Local and staging ONLY: it refuses to run unless the
-- Vault secret app_environment is 'local' or 'staging' (production never has it). Everything it creates says "Sample".
-- One confirmed online booking, 30 minutes, starting in 5 minutes. An open one is left alone; once it is over, running this
-- again adds the next.
-- Local:   pnpm db:sample:online   (sign in with the addresses it prints; the codes are in Mailpit)
-- Staging: only after the owner approves it, with existing staging test accounts that can receive a code:
--          -v patient_email=... -v doctor_email=...   (the doctor approved, with an online fee)
\if :{?patient_email}
\else
\set patient_email 'sample.online.patient@example.test'
\endif
\if :{?doctor_email}
\else
\set doctor_email 'sample.online.doctor@example.test'
\endif
begin;
select set_config('sample.patient', lower(:'patient_email'), true), set_config('sample.doctor', lower(:'doctor_email'), true) \g /dev/null
do $$
declare
  v_pm text := current_setting('sample.patient');
  v_dm text := current_setting('sample.doctor');
  v_pu uuid;
  v_du uuid;
  v_app uuid;
  v_doctor uuid;
  v_profile uuid;
  v_name text;
  v_fee public.doctor_fees;
  v_start timestamptz;
  v_sid uuid;
  v_uid uuid;
begin
  if coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'app_environment'), '') not in ('local', 'staging') then
    raise exception 'Refusing: sample data is for local and staging only.';
  end if;

  -- The sample accounts. They are created only for the two built-in addresses, never for an address passed in.
  -- instance_id: without it the sign-in service does not find the account.
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token)
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', e, now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', ''
  from unnest(array['sample.online.patient@example.test', 'sample.online.doctor@example.test']) e
  where e in (v_pm, v_dm) and not exists (select 1 from auth.users u where u.email = e);
  insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
  select u.id, 'email', u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now() from auth.users u
  where u.email in ('sample.online.patient@example.test', 'sample.online.doctor@example.test')
    and not exists (select 1 from auth.identities i where i.user_id = u.id);
  select id into v_pu from auth.users where email = v_pm;
  select id into v_du from auth.users where email = v_dm;
  if v_pu is null or v_du is null then raise exception 'No account with that email address.'; end if;

  -- Both sample accounts have accepted the Terms, as after a normal sign-up.
  for v_uid, v_name in select u.id, x.n from (values ('sample.online.patient@example.test', 'Sample Online Patient'), ('sample.online.doctor@example.test', 'Dr Sample Online')) x(e, n)
    join auth.users u on u.email = x.e where x.e in (v_pm, v_dm) and not exists (select 1 from public.profile_access pa where pa.account_id = u.id) loop
    v_sid := gen_random_uuid();
    insert into auth.sessions (id, user_id, created_at, updated_at) values (v_sid, v_uid, now(), now());
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sid)::text, true);
    perform public.finish_signup(v_name, false, 'email');
    perform set_config('request.jwt.claims', '', true);
    delete from auth.sessions where id = v_sid;
  end loop;
  select pp.id, pp.full_name into v_profile, v_name from public.profile_access pa join public.patient_profiles pp on pp.id = pa.patient_profile_id
  where pa.account_id = v_pu and pa.relationship = 'self';
  if v_profile is null then raise exception 'The patient account has not finished signing up.'; end if;

  if v_dm = 'sample.online.doctor@example.test' and not exists (select 1 from public.partner_applications where owner_user_id = v_du) then
    insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round, business_name, business_mobile,
      business_email, address_line1, address_line2, city, state_code, pincode, type_details)
    values (v_du, 'independent_doctor', 'submitted', now() - interval '1 day', 1, 'Dr Sample Online', '+919000009971', v_dm, '1 Sample Road', 'Sample Colony',
      'Bhopal', 'MP', '462001', '{"full_name":"Dr Sample Online","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"SAMPLE-VID-1","state_medical_council":"Sample Medical Council","consult_mode":"online"}')
    returning id into v_app;
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state,
      pending_expires_at, uploaded_at)
    select v_app, v_du, d, v_du::text || '/sample-' || d || '.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
    from unnest(array['medical_registration_certificate', 'qualification_certificate', 'id_proof']) d;
    update public.partner_documents set verified_at = now() where application_id = v_app;
    insert into public.consents (user_id, consent_type, document_version, granted, source) values (v_du, 'partner_listing', 'draft-2026-11', true, 'email');
    update public.partner_applications set status = 'under_review' where id = v_app;
    update public.partner_applications set status = 'approved', reviewed_at = now() where id = v_app;
    insert into public.user_roles (user_id, role) values (v_du, 'partner') on conflict do nothing;  -- as the HCQ decision does
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select id, null, 40000, v_du from public.partners where application_id = v_app;
  end if;
  select p.id into v_doctor from public.partners p join public.partner_applications a on a.id = p.application_id
  where a.owner_user_id = v_du and a.partner_type = 'independent_doctor' and a.status = 'approved' limit 1;
  if v_doctor is null then raise exception 'The doctor account has no approved doctor profile.'; end if;

  if not exists (select 1 from public.consultations c join public.appointments a on a.id = c.appointment_id
                 where a.doctor_id = v_doctor and a.booked_by = v_pu and c.status in ('scheduled', 'waiting', 'live')
                   and public.consultation_closes_at(a.ends_at) > now()) then
    select * into v_fee from public.doctor_fees where doctor_id = v_doctor and link_id is null order by set_at desc limit 1;
    if v_fee.id is null then raise exception 'The doctor has no online fee.'; end if;
    select greatest(date_trunc('minute', now()) + interval '5 minutes', coalesce(max(a.ends_at), '-infinity')) into v_start
    from public.appointments a where a.doctor_id = v_doctor and a.booked_by = v_pu and a.mode = 'online' and a.status <> 'cancelled';
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, payment_mode, starts_at, ends_at, fee_paise, fee_id)
    values (public.appointment_new_reference(), v_profile, v_pu, v_name, v_doctor, 'online', 'prepaid', v_start, v_start + interval '30 minutes', v_fee.amount_paise, v_fee.id);
  end if;
end $$;
commit;

select a.reference, to_char(a.starts_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') as starts_ist, c.status,
  '/consultations/' || c.id as patient_page, '/w/' || p.application_id || '/doctor/consultations/online/' || c.id as doctor_page
from public.consultations c join public.appointments a on a.id = c.appointment_id join public.partners p on p.id = a.doctor_id
join auth.users pu on pu.id = a.booked_by join public.partner_applications pa on pa.id = p.application_id join auth.users du on du.id = pa.owner_user_id
where pu.email = lower(:'patient_email') and du.email = lower(:'doctor_email') order by a.starts_at desc limit 1;
