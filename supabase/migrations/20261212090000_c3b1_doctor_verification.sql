-- C3b-1 A-CureXpress Verified doctors (docs/specs/doctor-c3b1-verification.md §6). HCQ records the checks and
-- the signed agreement; verification counts only while not revoked, within valid_until, the application is
-- approved and the three credential documents are still verified (Addendum B step 6). Booking switch stored.
-- Replaced (latest C3a bodies): my_doctor_profile, admin_doctor_list, admin_doctor_get, directory_row.

insert into public.app_settings (key, int_value, is_public) values
  ('doctor_verification_months', 12, false),
  ('staff_doctor_decisions_per_hour', 120, false)
on conflict (key) do nothing;

alter table public.doctor_profiles
  add column booking_enabled boolean not null default false,
  add column booking_set_by uuid references public.staff_members (user_id) on delete restrict,
  add column booking_set_at timestamptz;

create table public.doctor_verifications (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  agreement_version text not null check (char_length(btrim(agreement_version)) between 1 and 40),
  agreement_signed_on date not null,
  valid_until date not null,
  checks jsonb not null check (checks = '["registration_certificate", "qualification_certificate", "identity"]'::jsonb),
  verified_by uuid not null references public.staff_members (user_id) on delete restrict,
  verified_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  revoked_by uuid references public.staff_members (user_id) on delete restrict,
  revoke_reason text,
  check (valid_until > agreement_signed_on),
  check ((revoked_at is null) = (revoked_by is null) and (revoked_at is null) = (revoke_reason is null))
);
comment on table public.doctor_verifications is 'C3b-1: HCQ "A-CureXpress Verified" records (Addendum B: checks, agreement version and date, reviewer, validity, revocation). Append-only except the revoke columns. No API role has any privilege.';
create index doctor_verifications_partner_idx on public.doctor_verifications (partner_id, verified_at desc, id desc);
alter table public.doctor_verifications enable row level security;
revoke all on public.doctor_verifications from public, anon, authenticated, service_role;

create function public.doctor_verifications_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.partner_id, new.agreement_version, new.agreement_signed_on, new.valid_until, new.checks, new.verified_by, new.verified_at)
     is distinct from (old.id, old.partner_id, old.agreement_version, old.agreement_signed_on, old.valid_until, old.checks, old.verified_by, old.verified_at)
     or old.revoked_at is not null then
    raise exception 'invalid_field:revoked_at' using errcode = '22023';  -- only an unrevoked row is revoked, once
  end if;
  return new;
end;
$$;
revoke execute on function public.doctor_verifications_validate() from public, anon, authenticated, service_role;
create trigger doctor_verifications_validate before update on public.doctor_verifications
  for each row execute function public.doctor_verifications_validate();
create trigger doctor_verifications_no_delete before delete on public.doctor_verifications
  for each row execute function public.reject_mutation();

create function public.doctor_document_verified(p_application uuid, p_doc_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partner_documents d where d.application_id = p_application and d.doc_type = p_doc_type
                 and d.deleted_at is null and d.review_state = 'uploaded' and d.verified_at is not null);
$$;

create function public.doctor_missing_checks(p_application uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when not public.doctor_document_verified(p_application, 'medical_registration_certificate') then 'registration_certificate' end,
    case when not public.doctor_document_verified(p_application, 'qualification_certificate') then 'qualification_certificate' end,
    case when not public.doctor_document_verified(p_application, 'id_proof') then 'identity' end], null);
$$;
comment on function public.doctor_missing_checks(uuid) is 'C3b-1: internal. Verification checks not (or no longer) met, in order: registration_certificate, qualification_certificate, identity.';

create function public.doctor_verification_current(p_partner uuid)
returns public.doctor_verifications
language sql
stable
security definer
set search_path = ''
as $$
  select v.* from public.doctor_verifications v
  join public.partners p on p.id = v.partner_id
  join public.partner_applications a on a.id = p.application_id
  where v.partner_id = p_partner and v.revoked_at is null and v.valid_until >= public.ist_today()
    and a.status = 'approved' and cardinality(public.doctor_missing_checks(a.id)) = 0
    and v.id = (select x.id from public.doctor_verifications x where x.partner_id = p_partner order by x.verified_at desc, x.id desc limit 1);
$$;
comment on function public.doctor_verification_current(uuid) is 'C3b-1: internal. The current verification (latest row, not revoked, valid today in IST, application approved, all checks still met), else a null row.';

create function public.doctor_verification_state(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_last public.doctor_verifications%rowtype;
  v_app uuid;
  v_state text;
begin
  select * into v_last from public.doctor_verifications where partner_id = p_partner order by verified_at desc, id desc limit 1;
  if v_last.id is null then
    return jsonb_build_object('state', 'registered');
  end if;
  select application_id into v_app from public.partners where id = p_partner;
  v_state := case
    when v_last.revoked_at is not null then 'revoked'
    when v_last.valid_until < public.ist_today() then 'expired'
    when cardinality(public.doctor_missing_checks(v_app)) > 0 then 'checks_lapsed'
    when (public.doctor_verification_current(p_partner)).id is not null then 'verified'
    else 'registered' end;
  return jsonb_build_object('state', v_state, 'valid_until', v_last.valid_until, 'agreement_version', v_last.agreement_version,
    'agreement_signed_on', v_last.agreement_signed_on, 'verified_on', public.shop_date_ist(v_last.verified_at),
    'revoke_reason', v_last.revoke_reason);
end;
$$;
comment on function public.doctor_verification_state(uuid) is 'C3b-1: internal. Display state of the latest verification: revoked > expired > checks_lapsed > verified; no row = registered.';

create function public.doctor_staff_record(p_partner uuid)
returns public.partners
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners%rowtype;
begin
  perform public.staff_require('partner.doctor.decide');
  select * into v_p from public.partners where id = p_partner and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select a.owner_user_id from public.partner_applications a where a.id = v_p.application_id) = (select auth.uid()) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['doctor_profile.verified', 'doctor_profile.verification_revoked', 'doctor_profile.booking_set'],
    'staff_doctor_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  return v_p;
end;
$$;
comment on function public.doctor_staff_record(uuid) is 'C3b-1: internal. partner.doctor.decide, not the reviewer''s own record, staff cap, then the record lock.';

create function public.admin_verify_doctor(p_partner uuid, p_agreement_version text, p_signed_on date)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_missing text[];
  v_until date;
  v_version text := btrim(coalesce(p_agreement_version, ''));
  v_id uuid;
begin
  v_p := public.doctor_staff_record(p_partner);
  if (select a.status from public.partner_applications a where a.id = v_p.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  v_missing := public.doctor_missing_checks(v_p.application_id);
  if cardinality(v_missing) > 0 then
    raise exception 'checklist_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
  end if;
  if char_length(v_version) not between 1 and 40 then
    raise exception 'invalid_field:agreement_version' using errcode = '22023';
  end if;
  if p_signed_on is null or p_signed_on > public.ist_today() then
    raise exception 'invalid_field:signed_on' using errcode = '22023';
  end if;
  v_until := (p_signed_on + make_interval(months => coalesce((select s.int_value from public.app_settings s
               where s.key = 'doctor_verification_months'), 12)))::date;
  if v_until < public.ist_today() then
    raise exception 'invalid_field:signed_on' using errcode = '22023';
  end if;
  if (public.doctor_verification_current(p_partner)).id is not null then
    raise exception 'already_verified' using errcode = 'P0001';
  end if;
  insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by)
  values (p_partner, v_version, p_signed_on, v_until, '["registration_certificate", "qualification_certificate", "identity"]'::jsonb, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_profile.verified', 'partner', p_partner, '{}'::jsonb);
  return v_id;
end;
$$;
comment on function public.admin_verify_doctor(uuid, text, date) is 'C3b-1: partner.doctor.decide marks a doctor A-CureXpress Verified once all checks hold and the signed agreement (version, date) is recorded; valid for doctor_verification_months.';

create function public.admin_revoke_doctor_verification(p_partner uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cur public.doctor_verifications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.doctor_staff_record(p_partner);
  if not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  v_cur := public.doctor_verification_current(p_partner);
  if v_cur.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.doctor_verifications set revoked_at = clock_timestamp(), revoked_by = v_uid, revoke_reason = v_reason where id = v_cur.id;
  perform public.write_audit(v_uid, 'doctor_profile.verification_revoked', 'partner', p_partner, '{}'::jsonb);
end;
$$;
comment on function public.admin_revoke_doctor_verification(uuid, text) is 'C3b-1: partner.doctor.decide revokes a current verification with a reason (shown to the doctor).';

create function public.admin_set_doctor_booking(p_partner uuid, p_enabled boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
begin
  v_p := public.doctor_staff_record(p_partner);
  if p_enabled is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_enabled and not public.doctor_document_verified(v_p.application_id, 'medical_registration_certificate') then
    raise exception 'checklist_incomplete' using errcode = 'P0001', detail = 'registration_certificate';
  end if;
  update public.doctor_profiles set booking_enabled = p_enabled, booking_set_by = v_uid, booking_set_at = now() where partner_id = p_partner;
  perform public.write_audit(v_uid, 'doctor_profile.booking_set', 'partner', p_partner, '{}'::jsonb);
end;
$$;
comment on function public.admin_set_doctor_booking(uuid, boolean) is 'C3b-1: partner.doctor.decide switches a doctor''s bookings on (registration certificate verified) or off. Counts in C7 only while approved and the certificate is verified.';

create or replace function public.my_doctor_profile(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_d public.doctor_profiles%rowtype;
begin
  v_p := public.doctor_owner_record(p_workspace);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_d from public.doctor_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'reference', v_p.reference,
    'full_name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
    'qualifications', v_a.type_details ->> 'qualifications',
    'speciality', v_a.type_details ->> 'speciality',
    'registration_number', v_a.type_details ->> 'medical_registration_number',
    'state_council', v_a.type_details ->> 'state_medical_council',
    'consult_mode', v_a.type_details ->> 'consult_mode',
    'registration_verified', exists (select 1 from public.partner_documents d where d.application_id = v_a.id
      and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
      and d.verified_at is not null),
    'biography', v_d.biography,
    'languages', coalesce(to_jsonb(v_d.languages), v_a.type_details -> 'languages', '[]'::jsonb),
    'years_experience', coalesce(to_jsonb(v_d.years_experience), v_a.type_details -> 'years_experience'),
    'updated_at', v_d.updated_at,
    'verification', public.doctor_verification_state(v_p.id),  -- C3b-1
    'booking_enabled', v_d.booking_enabled);
end;
$$;

create or replace function public.admin_doctor_list(p_q text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(lower(btrim(coalesce(p_q, ''))), '');
begin
  perform public.staff_require('partner.doctor.read');
  if v_q is not null and char_length(v_q) > 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(row_to_json(z)::jsonb order by z.name, z.reference), '[]'::jsonb) from (
    select p.id, a.id as workspace_id, p.reference,
           coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name) as name,
           a.type_details ->> 'speciality' as speciality, a.type_details ->> 'consult_mode' as consult_mode,
           a.status::text as application_status,
           exists (select 1 from public.partner_documents d where d.application_id = a.id
             and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
             and d.verified_at is not null) as registration_verified,
           (public.doctor_verification_current(p.id)).id is not null as verified  -- C3b-1
    from public.partners p join public.partner_applications a on a.id = p.application_id
    where p.partner_type = 'independent_doctor' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name)) like '%' || v_q || '%'
           or lower(p.reference) like '%' || v_q || '%')
    limit 200) z);
end;
$$;

create or replace function public.admin_doctor_get(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners%rowtype;
  v_a public.partner_applications%rowtype;
  v_d public.doctor_profiles%rowtype;
begin
  perform public.staff_require('partner.doctor.read');
  select * into v_p from public.partners where id = p_partner and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_d from public.doctor_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'id', v_p.id, 'workspace_id', v_a.id, 'reference', v_p.reference, 'application_status', v_a.status,
    'name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
    'qualifications', v_a.type_details ->> 'qualifications', 'speciality', v_a.type_details ->> 'speciality',
    'registration_number', v_a.type_details ->> 'medical_registration_number',
    'state_council', v_a.type_details ->> 'state_medical_council', 'consult_mode', v_a.type_details ->> 'consult_mode',
    'registration_verified', exists (select 1 from public.partner_documents d where d.application_id = v_a.id
      and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
      and d.verified_at is not null),
    'biography', v_d.biography,
    'languages', coalesce(to_jsonb(v_d.languages), v_a.type_details -> 'languages', '[]'::jsonb),
    'years_experience', coalesce(to_jsonb(v_d.years_experience), v_a.type_details -> 'years_experience'),
    'verification', public.doctor_verification_state(v_p.id),  -- C3b-1
    'missing_checks', to_jsonb(public.doctor_missing_checks(v_a.id)),
    'booking_enabled', v_d.booking_enabled,
    'can_decide', public.has_permission('partner.doctor.decide') and v_a.owner_user_id <> (select auth.uid()),
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests r
      where r.account_id = v_p.owner_user_id and r.status = 'requested' and r.cancelled_at is null));
end;
$$;

create or replace function public.directory_row(p_application uuid, p_detail boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_l public.partner_listings%rowtype;
  v_a public.partner_applications%rowtype;
  v_s public.shop_profiles%rowtype;
  v_pin boolean;
  v_out jsonb;
  v_open record;
  v_week jsonb;
  v_lic public.shop_licences%rowtype;
  v_clinic uuid;  -- C2b-1
  v_c public.clinic_profiles%rowtype;  -- C2b-1
  v_d public.doctor_profiles%rowtype;  -- C3a
  v_ver public.doctor_verifications%rowtype;  -- C3b-1
begin
  select * into v_l from public.partner_listings where application_id = p_application;
  select * into v_a from public.partner_applications where id = p_application;
  v_pin := v_l.partner_type <> 'independent_doctor' and public.partner_listing_pin_current(p_application);
  if v_l.partner_type = 'shop' then
    select * into v_s from public.shop_profiles where partner_id = v_l.partner_id;
    select * into v_open from public.shop_open_state(v_l.partner_id, now());
    v_week := public.shop_current_week(v_l.partner_id);
    v_out := jsonb_build_object(
      'reference', v_l.reference, 'type', 'shop', 'name', v_s.display_name,
      'area', coalesce(nullif(btrim(v_s.address_line2), ''), nullif(btrim(v_s.landmark), '')),
      'city', v_s.city, 'pincode', v_s.pincode, 'phone', v_s.primary_phone,
      'open_now', coalesce(v_open.is_open, false),
      'has_hours', coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(v_week)), false));
    if p_detail then
      select * into v_lic from public.shop_licences where partner_id = v_l.partner_id and kind = 'drug_licence';
      v_out := v_out || jsonb_build_object(
        'address', jsonb_build_object('line1', v_s.address_line1, 'line2', v_s.address_line2, 'landmark', v_s.landmark,
          'city', v_s.city, 'state_code', v_s.state_code, 'pincode', v_s.pincode),
        'hours', v_week,
        'special_days', coalesce((select jsonb_agg(jsonb_build_object('on_date', d.on_date, 'label', d.label,
            'closed', d.closed, 'intervals', d.intervals) order by d.on_date)
          from public.shop_special_days d
          where d.partner_id = v_l.partner_id and d.removed_at is null
            and d.on_date between public.ist_today() and public.ist_today() + 30), '[]'::jsonb),
        'closure', (select jsonb_build_object('starts_on', c.starts_on, 'ends_on', c.ends_on)
                    from public.shop_current_closure(v_l.partner_id) c where c.id is not null),
        'licence_checked_on', case when v_lic.last_verified_at is not null and v_lic.rejected_at is null
                                    and public.shop_licence_status(v_lic.expires_on) <> 'expired'
                                   then public.shop_date_ist(v_lic.last_verified_at) end);
    end if;
  elsif v_l.partner_type = 'clinic' then
    -- C2b-1: hours and the clinic's own profile come from its clinic record (C2a), when it has one.
    select p.id into v_clinic from public.partners p where p.application_id = p_application and p.partner_type = 'clinic';
    if v_clinic is not null then
      select * into v_open from public.shop_open_state(v_clinic, now());
      v_week := public.shop_current_week(v_clinic);
      select * into v_c from public.clinic_profiles where partner_id = v_clinic;
    end if;
    v_out := jsonb_build_object(
      'reference', v_l.reference, 'type', 'clinic', 'name', coalesce(v_c.display_name, v_a.business_name),  -- C2b-2
      'area', coalesce(nullif(btrim(v_a.address_line2), ''), nullif(btrim(v_a.landmark), '')),
      'city', v_a.city, 'pincode', v_a.pincode, 'phone', coalesce(v_c.main_phone, v_a.business_mobile),  -- C2b-2
      'specialities', v_a.type_details -> 'specialities',
      'open_now', coalesce(v_open.is_open, false),
      'has_hours', coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(v_week)), false),
      'logo', case when v_c.logo_file_id is not null and public.shop_file_intact(v_c.logo_file_id)
                   then left(v_c.logo_file_id::text, 8) end);  -- C2b-3c: cache key of the approved logo
    if p_detail then
      v_out := v_out || jsonb_build_object(
        'address', jsonb_build_object('line1', v_a.address_line1, 'line2', v_a.address_line2, 'landmark', v_a.landmark,
          'city', v_a.city, 'state_code', v_a.state_code, 'pincode', v_a.pincode));
      if v_clinic is not null then
        v_out := v_out || jsonb_build_object(
          'hours', coalesce(v_week, '{}'::jsonb),
          'special_days', coalesce((select jsonb_agg(jsonb_build_object('on_date', d.on_date, 'label', d.label,
              'closed', d.closed, 'intervals', d.intervals) order by d.on_date)
            from public.shop_special_days d
            where d.partner_id = v_clinic and d.removed_at is null
              and d.on_date between public.ist_today() and public.ist_today() + 30), '[]'::jsonb),
          'closure', (select jsonb_build_object('starts_on', c.starts_on, 'ends_on', c.ends_on)
                      from public.shop_current_closure(v_clinic) c where c.id is not null),
          'description', v_c.description,
          'facilities', case when cardinality(v_c.facilities) > 0 then to_jsonb(v_c.facilities) end,
          'accessibility', case when cardinality(v_c.accessibility) > 0 then to_jsonb(v_c.accessibility) end,
          'appointment_instructions', v_c.appointment_instructions);
      end if;
    end if;
  else
    -- C3a: the doctor's own profile (biography, languages, experience) when set, else the application.
    select d.* into v_d from public.partners p join public.doctor_profiles d on d.partner_id = p.id
    where p.application_id = p_application and p.partner_type = 'independent_doctor';
    v_out := jsonb_build_object(
      'reference', v_l.reference, 'type', 'doctor',
      'name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
      'speciality', v_a.type_details ->> 'speciality',
      'qualifications', v_a.type_details ->> 'qualifications',
      'years_experience', coalesce(to_jsonb(v_d.years_experience), v_a.type_details -> 'years_experience'),
      'languages', coalesce(to_jsonb(v_d.languages), v_a.type_details -> 'languages'),
      'consult_mode', v_a.type_details ->> 'consult_mode',
      'online_only', (v_a.type_details ->> 'consult_mode') = 'online',
      'city', case when (v_a.type_details ->> 'consult_mode') = 'online' then null else v_a.city end,
      'badge', 'registered');
    -- C3b-1: only while currently verified; 'badge' stays 'registered' for older web builds.
    select * into v_ver from public.doctor_verification_current(
      (select p.id from public.partners p where p.application_id = p_application and p.partner_type = 'independent_doctor'));
    if v_ver.id is not null then
      v_out := v_out || jsonb_build_object('verification', jsonb_build_object('checked', v_ver.checks, 'valid_until', v_ver.valid_until));
    end if;
    if p_detail and v_d.biography is not null then
      v_out := v_out || jsonb_build_object('biography', v_d.biography);  -- C3a
    end if;
  end if;
  if v_pin then
    v_out := v_out || jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng);
  end if;
  return jsonb_strip_nulls(v_out);
end;
$$;

revoke execute on function public.doctor_missing_checks(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_document_verified(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_verification_current(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_verification_state(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_staff_record(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_verify_doctor(uuid, text, date) from public, anon, authenticated, service_role;
revoke execute on function public.admin_revoke_doctor_verification(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_set_doctor_booking(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_verify_doctor(uuid, text, date) to authenticated;
grant execute on function public.admin_revoke_doctor_verification(uuid, text) to authenticated;
grant execute on function public.admin_set_doctor_booking(uuid, boolean) to authenticated;
