-- T1: the patient sign-up gate requires the patient role (docs/specs/partner-t1-patient-gate.md).
--
-- Partner sign-up (T3) creates a profiles row and current platform Terms but grants no role. Without
-- this migration such an account would look fully signed up on the patient site. Four existing
-- functions are redefined with the same signatures; no table, grant or policy changes.
--   my_auth_state        has_profile = profile AND patient role (T1-1); adds has_patient_role.
--   ensure_self_profile  creates nothing without the patient role (T1-2, invariant INV-1).
--   record_consent       patient-side accounts only (T1-10).
--   finish_signup        advisory lock, versions first, early path grants the role and records
--                        marketing once, name kept for non-patients (T1-3 to T1-8).

-- ---------------------------------------------------------------------------------------------
-- my_auth_state
-- ---------------------------------------------------------------------------------------------

create or replace function public.my_auth_state()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_is_patient boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  v_is_patient := exists (
    select 1 from public.user_roles ur where ur.user_id = v_uid and ur.role = 'patient'
  );

  return json_build_object(
    'has_profile', v_profile.id is not null and v_is_patient,
    'has_patient_role', v_is_patient,
    'has_current_terms', public.has_current_terms(v_uid),
    'full_name', v_profile.full_name,
    'last_seen_at', v_profile.last_seen_at,
    'needs_step_up', coalesce(
      public.current_session_id() = any (v_profile.step_up_pending_sessions)
      or public.step_up_needed(v_profile.last_seen_at, v_profile.step_up_cleared_session, public.current_session_id()),
      false
    )
  );
end;
$$;
comment on function public.my_auth_state() is 'Gate state for the calling user. has_profile: a profiles row exists AND the user holds the patient role (legacy name: the patient site gate reads it as "finished patient sign-up"). has_patient_role, has_current_terms, full_name, last_seen_at, needs_step_up. Nothing else.';
revoke execute on function public.my_auth_state() from public, anon, authenticated, service_role;
grant execute on function public.my_auth_state() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- ensure_self_profile
-- ---------------------------------------------------------------------------------------------

create or replace function public.ensure_self_profile(p_account uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  if p_account is null or public.self_profile_id(p_account) is not null then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_account) then
    return;
  end if;
  -- INV-1: no patient profile without the patient role.
  if not exists (select 1 from public.user_roles where user_id = p_account and role = 'patient') then
    return;
  end if;

  insert into public.patient_profiles (full_name, consultation_language, created_by)
  select p.full_name, p.preferred_language, p_account
  from public.profiles p
  where p.id = p_account
  returning id into v_profile_id;

  insert into public.profile_access (account_id, patient_profile_id, relationship, role)
  values (p_account, v_profile_id, 'self', 'owner');

  perform public.write_audit(
    p_account, 'patient_profile.created', 'patient_profile', v_profile_id,
    jsonb_build_object('fields', jsonb_build_array('full_name', 'consultation_language'))
  );
end;
$$;
comment on function public.ensure_self_profile(uuid) is 'Internal: idempotently creates the self patient profile and owner grant for an account that has a profiles row AND holds the patient role. Creates nothing for any other account (partner-first, staff). Called by finish_signup; the one-time backfill in 20261124092147 ran before partner accounts existed.';
revoke execute on function public.ensure_self_profile(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- record_consent: Profile marketing toggle, patient-side accounts only
-- ---------------------------------------------------------------------------------------------

create or replace function public.record_consent(p_granted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_version text;
  v_latest boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_granted is null then
    raise exception 'invalid choice' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid)
     or not exists (select 1 from public.user_roles where user_id = v_uid and role = 'patient')
     or not public.has_current_terms(v_uid) then
    raise exception 'finish sign-up first' using errcode = '42501';
  end if;

  select c.granted into v_latest
  from public.consents c
  where c.user_id = v_uid and c.consent_type = 'marketing'
  order by c.created_at desc, c.id desc
  limit 1;

  if v_latest is not distinct from p_granted then
    return;
  end if;

  select version into v_version from public.legal_versions where consent_type = 'marketing';

  insert into public.consents (user_id, consent_type, document_version, granted, source)
  values (v_uid, 'marketing', v_version, p_granted, 'profile');

  perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', 'marketing'));
end;
$$;
comment on function public.record_consent(boolean) is 'Records a marketing choice for the calling user at the current version, only when it differs from the latest one. Patient-side accounts only.';
revoke execute on function public.record_consent(boolean) from public, anon, authenticated, service_role;
grant execute on function public.record_consent(boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- finish_signup
-- ---------------------------------------------------------------------------------------------

create or replace function public.finish_signup(p_full_name text, p_marketing boolean, p_source public.consent_source)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_user auth.users%rowtype;
  v_name text;
  v_terms_version text;
  v_marketing_version text;
  v_avatar text;
  v_roles_added integer;
  v_was_patient boolean;
  v_has_profile boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_source is null or p_source = 'profile' then
    raise exception 'invalid source' using errcode = '22023';
  end if;
  if p_marketing is null then
    raise exception 'invalid marketing choice' using errcode = '22023';
  end if;

  v_name := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'invalid name' using errcode = '22023';
  end if;

  select * into v_user from auth.users where id = v_uid;
  if v_user.id is null or (v_user.email_confirmed_at is null and v_user.phone_confirmed_at is null) then
    raise exception 'identity not confirmed' using errcode = '42501';
  end if;

  -- The source must be a method this user actually has (R2-M2).
  if not exists (
    select 1 from auth.identities i
    where i.user_id = v_uid and i.provider = p_source::text
  ) then
    raise exception 'source does not match an identity' using errcode = '22023';
  end if;

  -- One call per account at a time, on either path (T1-6). finish_partner_signup takes the same key.
  perform pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0));

  -- Versions are checked before choosing the path (T1-8).
  select version into v_terms_version from public.legal_versions where consent_type = 'terms_privacy';
  select version into v_marketing_version from public.legal_versions where consent_type = 'marketing';
  if v_terms_version is null or v_marketing_version is null then
    raise exception 'legal versions missing' using errcode = 'P0001';
  end if;

  v_was_patient := exists (select 1 from public.user_roles where user_id = v_uid and role = 'patient');
  v_has_profile := exists (select 1 from public.profiles where id = v_uid);

  -- Early path (T1-4, T1-7): profile and current Terms exist. Never changes the stored name.
  if v_has_profile and public.has_current_terms(v_uid) then
    insert into public.user_roles (user_id, role)
    values (v_uid, 'patient')
    on conflict do nothing;
    get diagnostics v_roles_added = row_count;
    if v_roles_added > 0 then
      perform public.write_audit(v_uid, 'role.granted', 'user', v_uid,
        jsonb_build_object('role', 'patient', 'path', 'early'));
    end if;

    perform public.ensure_self_profile(v_uid);

    if not exists (
      select 1 from public.consents c where c.user_id = v_uid and c.consent_type = 'marketing'
    ) then
      insert into public.consents (user_id, consent_type, document_version, granted, source)
      values (v_uid, 'marketing', v_marketing_version, p_marketing, p_source);
      perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid,
        jsonb_build_object('type', 'marketing', 'path', 'early'));
    end if;
    return;
  end if;

  -- Full path.
  v_avatar := v_user.raw_user_meta_data ->> 'avatar_url';
  if v_avatar is not null and v_avatar !~ '^https://' then
    v_avatar := null;
  end if;

  insert into public.profiles (id, full_name, email, phone, avatar_url, last_seen_at)
  values (
    v_uid,
    v_name,
    case when v_user.email_confirmed_at is not null then v_user.email end,
    case
      when v_user.phone_confirmed_at is not null and coalesce(v_user.phone, '') <> ''
        then '+' || ltrim(v_user.phone, '+')
    end,
    v_avatar,
    now()
  )
  on conflict (id) do update
    -- T1-5: the typed name replaces the stored one only for an account that was already a patient.
    set full_name = case when v_was_patient then excluded.full_name else public.profiles.full_name end;

  -- T1-3: the role comes before the self profile, which requires it (T1-2).
  insert into public.user_roles (user_id, role)
  values (v_uid, 'patient')
  on conflict do nothing;
  get diagnostics v_roles_added = row_count;
  if v_roles_added > 0 then
    perform public.write_audit(v_uid, 'role.granted', 'user', v_uid, jsonb_build_object('role', 'patient'));
  end if;

  perform public.ensure_self_profile(v_uid);

  insert into public.consents (user_id, consent_type, document_version, granted, source)
  values
    (v_uid, 'terms_privacy', v_terms_version, true, p_source),
    (v_uid, 'marketing', v_marketing_version, p_marketing, p_source);

  perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', 'terms_privacy'));
  perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', 'marketing'));
end;
$$;
comment on function public.finish_signup(text, boolean, public.consent_source) is 'Finish sign-up for the calling, confirmed user. Full path: profile (name replaced only for an existing patient), patient role, self profile, Terms and marketing at the current versions. Early path (profile and current Terms exist): patient role, self profile, marketing only if none exists; never changes the name. Serialised per user. Repeat calls add no rows.';
revoke execute on function public.finish_signup(text, boolean, public.consent_source) from public, anon, authenticated, service_role;
grant execute on function public.finish_signup(text, boolean, public.consent_source) to authenticated;
