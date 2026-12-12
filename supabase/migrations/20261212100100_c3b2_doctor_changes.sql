-- C3b-2 reviewed doctor credential changes and the signed agreement
-- (docs/specs/doctor-c3b2-credential-changes-and-agreement.md §10 is the build contract).
-- A doctor asks to change name, registration, qualifications/speciality (with proof) or consultation mode;
-- a doctor reviewer approves (after opening the proof) or rejects. Approved values are written into the
-- application's type_details (every reader already reads them there). An approved credential change ends
-- Verified and switches bookings off (Addendum B step 6). Verify now needs an uploaded, opened agreement PDF.
-- Replaced (latest bodies from 20261212090000_c3b1_doctor_verification.sql unless noted):
--   shop_files_validate (20261207120200), doctor_verifications_validate, doctor_verification_current,
--   doctor_verification_state, doctor_staff_record, admin_verify_doctor, my_doctor_profile, admin_doctor_list,
--   admin_doctor_get.
-- Needs 20261212100000_c3b2_enums.sql (shop_file_purpose credential_proof, agreement).

-- ---------------------------------------------------------------------------------------------
-- Data
-- ---------------------------------------------------------------------------------------------
alter table public.doctor_profiles
  add column agreement_file_id uuid references public.shop_files (id) on delete restrict,
  add column agreement_uploaded_at timestamptz;
comment on column public.doctor_profiles.agreement_file_id is 'C3b-2: the doctor''s latest uploaded signed agreement (shop_files, purpose agreement, PDF).';

alter table public.doctor_verifications
  add column agreement_file_id uuid references public.shop_files (id) on delete restrict;
comment on column public.doctor_verifications.agreement_file_id is 'C3b-2: the agreement file HCQ confirmed at verification (null for C3b-1 rows).';

create table public.doctor_change_requests (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind text not null check (kind in ('name', 'registration', 'qualifications', 'consult_mode')),
  proposed jsonb not null check (jsonb_typeof(proposed) = 'object'),
  previous jsonb not null check (jsonb_typeof(previous) = 'object'),
  file_id uuid references public.shop_files (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by uuid not null references auth.users (id) on delete restrict,
  requested_at timestamptz not null default clock_timestamp(),
  decided_by uuid references auth.users (id) on delete restrict,
  decided_at timestamptz,
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  check ((kind = 'consult_mode') = (file_id is null)),
  check ((status = 'pending') = (decided_at is null))
);
comment on table public.doctor_change_requests is 'C3b-2: a doctor''s request to change a reviewed detail (name, registration, qualifications, consult_mode). Only a pending row changes, and only its decision columns. No API role has any privilege.';
create unique index doctor_change_requests_one_open_idx on public.doctor_change_requests (partner_id, kind) where status = 'pending';
create index doctor_change_requests_partner_idx on public.doctor_change_requests (partner_id, requested_at desc);
create index doctor_change_requests_approved_idx on public.doctor_change_requests (partner_id, decided_at desc) where status = 'approved';
alter table public.doctor_change_requests enable row level security;
revoke all on public.doctor_change_requests from public, anon, authenticated, service_role;

create function public.doctor_change_requests_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'pending'
     or (new.id, new.partner_id, new.kind, new.proposed, new.previous, new.file_id, new.requested_by, new.requested_at)
        is distinct from (old.id, old.partner_id, old.kind, old.proposed, old.previous, old.file_id, old.requested_by, old.requested_at) then
    raise exception 'invalid_field:status' using errcode = '22023';  -- only a pending row is decided, once
  end if;
  return new;
end;
$$;
revoke execute on function public.doctor_change_requests_freeze() from public, anon, authenticated, service_role;
create trigger doctor_change_requests_freeze before update on public.doctor_change_requests
  for each row execute function public.doctor_change_requests_freeze();
create trigger doctor_change_requests_no_delete before delete on public.doctor_change_requests
  for each row execute function public.reject_mutation();

-- shop_files_validate: latest body from 20261207120200_shop_profile_tables.sql; C3b-2 edits marked.
create or replace function public.shop_files_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path !~ ('^' || new.owner_user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$') then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if not (new.declared_mime = any (case new.purpose when 'logo' then array['image/jpeg', 'image/png']
                                    when 'agreement' then array['application/pdf']  -- C3b-2
                                    else array['application/pdf', 'image/jpeg', 'image/png'] end)) then
    raise exception 'invalid_field:declared_mime' using errcode = '22023';
  end if;
  if new.purpose = 'agreement' and new.storage_path !~ '\.pdf$' then  -- C3b-2
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if new.declared_size not between 1 and 5242880 then
    raise exception 'invalid_field:declared_size' using errcode = '22023';
  end if;
  if new.state not in ('pending_check', 'uploaded') then
    raise exception 'invalid_field:state' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.owner_user_id <> old.owner_user_id
     or new.storage_path <> old.storage_path or new.purpose <> old.purpose) then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- doctor_verifications_validate: C3b-1 body; agreement_file_id is frozen too.
create or replace function public.doctor_verifications_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.partner_id, new.agreement_version, new.agreement_signed_on, new.valid_until, new.checks, new.verified_by, new.verified_at, new.agreement_file_id)
     is distinct from (old.id, old.partner_id, old.agreement_version, old.agreement_signed_on, old.valid_until, old.checks, old.verified_by, old.verified_at, old.agreement_file_id)
     or old.revoked_at is not null then
    raise exception 'invalid_field:revoked_at' using errcode = '22023';  -- only an unrevoked row is revoked, once
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------
create function public.doctor_credentials_changed_since(p_partner uuid, p_since timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.doctor_change_requests r where r.partner_id = p_partner and r.status = 'approved'
                 and r.kind in ('name', 'registration', 'qualifications') and r.decided_at > p_since);
$$;
comment on function public.doctor_credentials_changed_since(uuid, timestamptz) is 'C3b-2: internal. A name, registration or qualifications change was approved after the given time.';

-- The values of one kind, in the request's key format, as they are now.
create function public.doctor_change_current(p_application uuid, p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'name' then jsonb_build_object('full_name', coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name))
    when 'registration' then jsonb_build_object('registration_number', a.type_details ->> 'medical_registration_number',
                                                'state_council', a.type_details ->> 'state_medical_council')
    when 'qualifications' then jsonb_build_object('qualifications', a.type_details ->> 'qualifications',
                                                  'speciality', a.type_details ->> 'speciality')
    when 'consult_mode' then jsonb_build_object('consult_mode', a.type_details ->> 'consult_mode') end
  from public.partner_applications a where a.id = p_application;
$$;

-- Checks and trims a proposal: exactly the kind's keys, lengths as the application validator.
create function public.doctor_change_normalise(p_kind text, p_proposed jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_keys text[] := case p_kind when 'name' then array['full_name']
                               when 'registration' then array['registration_number', 'state_council']
                               when 'qualifications' then array['qualifications', 'speciality']
                               when 'consult_mode' then array['consult_mode'] end;
  v_key text;
  v_val text;
  v_lo integer;
  v_hi integer;
  v_out jsonb := '{}'::jsonb;
begin
  if v_keys is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_proposed is null or jsonb_typeof(p_proposed) <> 'object' then
    raise exception 'invalid_field:%', v_keys[1] using errcode = '22023';
  end if;
  for v_key in select k from jsonb_object_keys(p_proposed) k loop
    if not (v_key = any (v_keys)) then
      raise exception 'invalid_field:%', v_key using errcode = '22023';
    end if;
  end loop;
  foreach v_key in array v_keys loop
    if jsonb_typeof(p_proposed -> v_key) is distinct from 'string' then
      raise exception 'invalid_field:%', v_key using errcode = '22023';
    end if;
    v_val := btrim(p_proposed ->> v_key);
    if v_key = 'consult_mode' then
      if v_val not in ('online', 'at_clinic', 'both') then
        raise exception 'invalid_field:consult_mode' using errcode = '22023';
      end if;
    else
      v_lo := case v_key when 'registration_number' then 3 else 2 end;
      v_hi := case v_key when 'full_name' then 80 when 'registration_number' then 60 when 'state_council' then 120
                         when 'qualifications' then 200 when 'speciality' then 60 end;
      if char_length(v_val) not between v_lo and v_hi then
        raise exception 'invalid_field:%', v_key using errcode = '22023';
      end if;
    end if;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$$;

-- The proposal in type_details keys.
create function public.doctor_change_details(p_kind text, p_proposed jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'name' then jsonb_build_object('full_name', p_proposed ->> 'full_name')
    when 'registration' then jsonb_build_object('medical_registration_number', p_proposed ->> 'registration_number',
                                                'state_medical_council', p_proposed ->> 'state_council')
    when 'qualifications' then jsonb_build_object('qualifications', p_proposed ->> 'qualifications',
                                                  'speciality', p_proposed ->> 'speciality')
    when 'consult_mode' then jsonb_build_object('consult_mode', p_proposed ->> 'consult_mode') end;
$$;

-- The doctor's own record, locked, checked again under the lock.
create function public.doctor_owner_lock(p_workspace uuid)
returns public.partners
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  perform public.partner_lock(v_p.id);
  return public.doctor_owner_record(p_workspace);
end;
$$;

create function public.doctor_write_cap(p_partner uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.audit_log l where l.subject_id = p_partner and l.actor_id = (select auth.uid())
      and l.action like 'doctor\_profile.%' and l.created_at > now() - interval '1 hour')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'doctor_writes_per_hour'), 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

-- A file is in use (cannot be discarded): on a pending/approved request, the profile's agreement, or a verification.
create function public.doctor_file_in_use(p_file uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.doctor_change_requests r where r.file_id = p_file and r.status in ('pending', 'approved'))
      or exists (select 1 from public.doctor_profiles d where d.agreement_file_id = p_file)
      or exists (select 1 from public.doctor_verifications v where v.agreement_file_id = p_file);
$$;

create function public.staff_opened_file(p_file uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.audit_log l join public.shop_files f on f.id = l.subject_id
                 where l.actor_id = (select auth.uid()) and l.action = 'shop_file.opened'
                   and l.subject_id = p_file and l.created_at >= f.uploaded_at);
$$;
comment on function public.staff_opened_file(uuid) is 'C3b-2: internal. The calling staff member opened this file (audited shop_file.opened) since it was uploaded.';

revoke execute on function public.doctor_credentials_changed_since(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_change_current(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_change_normalise(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_change_details(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_owner_lock(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_write_cap(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_file_in_use(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.staff_opened_file(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Verification rules (replaced)
-- ---------------------------------------------------------------------------------------------
create or replace function public.doctor_verification_current(p_partner uuid)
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
    and not public.doctor_credentials_changed_since(p_partner, v.verified_at)  -- C3b-2
    and v.id = (select x.id from public.doctor_verifications x where x.partner_id = p_partner order by x.verified_at desc, x.id desc limit 1);
$$;
comment on function public.doctor_verification_current(uuid) is 'C3b-1/C3b-2: internal. The current verification (latest row, not revoked, valid today in IST, application approved, all checks still met, no credential change approved since), else a null row.';

create or replace function public.doctor_verification_state(p_partner uuid)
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
    when public.doctor_credentials_changed_since(p_partner, v_last.verified_at) then 'credentials_changed'  -- C3b-2
    when cardinality(public.doctor_missing_checks(v_app)) > 0 then 'checks_lapsed'
    when (public.doctor_verification_current(p_partner)).id is not null then 'verified'
    else 'registered' end;
  return jsonb_build_object('state', v_state, 'valid_until', v_last.valid_until, 'agreement_version', v_last.agreement_version,
    'agreement_signed_on', v_last.agreement_signed_on, 'verified_on', public.shop_date_ist(v_last.verified_at),
    'revoke_reason', v_last.revoke_reason);
end;
$$;
comment on function public.doctor_verification_state(uuid) is 'C3b-1/C3b-2: internal. Display state of the latest verification: revoked > expired > credentials_changed > checks_lapsed > verified; no row = registered.';

create or replace function public.doctor_staff_record(p_partner uuid)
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
  perform public.staff_action_cap(array['doctor_profile.verified', 'doctor_profile.verification_revoked', 'doctor_profile.booking_set',
    'doctor_profile.change_approved', 'doctor_profile.change_rejected'],  -- C3b-2
    'staff_doctor_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  return v_p;
end;
$$;

create or replace function public.admin_verify_doctor(p_partner uuid, p_agreement_version text, p_signed_on date)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_d public.doctor_profiles%rowtype;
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
  -- C3b-2: an uploaded, intact agreement that this reviewer opened; no credential change waiting.
  select * into v_d from public.doctor_profiles where partner_id = p_partner;
  if v_d.agreement_file_id is null or not public.shop_file_intact(v_d.agreement_file_id) then
    raise exception 'agreement_missing' using errcode = 'P0001';
  end if;
  if not public.staff_opened_file(v_d.agreement_file_id) then
    raise exception 'agreement_not_opened' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_change_requests r where r.partner_id = p_partner and r.status = 'pending'
             and r.kind in ('name', 'registration', 'qualifications')) then
    raise exception 'change_pending' using errcode = 'P0001';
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
  insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by, agreement_file_id)
  values (p_partner, v_version, p_signed_on, v_until, '["registration_certificate", "qualification_certificate", "identity"]'::jsonb, v_uid,
          v_d.agreement_file_id)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_profile.verified', 'partner', p_partner, '{}'::jsonb);
  return v_id;
end;
$$;
comment on function public.admin_verify_doctor(uuid, text, date) is 'C3b-1/C3b-2: partner.doctor.decide marks a doctor A-CureXpress Verified once all checks hold, the doctor''s uploaded agreement was opened by this reviewer, no credential change is pending, and the agreement version and signing date are recorded; valid for doctor_verification_months.';

-- ---------------------------------------------------------------------------------------------
-- Doctor: files, agreement, change requests
-- ---------------------------------------------------------------------------------------------
create function public.start_doctor_file(p_workspace uuid, p_purpose text, p_mime text, p_size integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_purpose public.shop_file_purpose;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_expires timestamptz;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  if coalesce(p_purpose, '') not in ('credential_proof', 'agreement') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_purpose := p_purpose::public.shop_file_purpose;
  if p_mime is null or not (p_mime = any (case p_purpose when 'agreement' then array['application/pdf']
                                          else array['application/pdf', 'image/jpeg', 'image/png'] end))
     or p_size is null or p_size < 1 or p_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '1 hour')
     >= public.shop_setting('partner_max_uploads_per_hour', 20)
     or (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.shop_setting('partner_max_uploads_per_day', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where partner_id = v_p.id and purpose = v_purpose
      and state = 'pending_check' and deleted_at is null and pending_expires_at > now()) >= 3 then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_path := v_uid::text || '/' || v_id::text || '.' ||
    case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' else 'png' end;
  v_expires := now() + make_interval(hours => public.shop_setting('partner_pending_upload_hours', 3));
  insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, v_p.id, v_uid, v_purpose, v_path, p_mime, p_size, v_expires);
  perform public.write_audit(v_uid, 'shop_file.upload_started', 'shop_file', v_id, jsonb_build_object('doc_type', p_purpose));
  return jsonb_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$$;
comment on function public.start_doctor_file(uuid, text, text, integer) is 'C3b-2: an approved doctor starts a credential proof (PDF/JPEG/PNG) or agreement (PDF) upload, up to 5 MB, into the private bucket; shop-file upload caps.';

create function public.finalize_doctor_file(p_workspace uuid, p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_file public.shop_files%rowtype;
  v_mime text;
  v_size bigint;
  v_version text;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_file from public.shop_files
  where id = p_file and partner_id = v_p.id and owner_user_id = v_uid and purpose in ('credential_proof', 'agreement') for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.state = 'uploaded' and v_file.deleted_at is null then
    return;
  end if;
  if v_file.deleted_at is not null or v_file.state <> 'pending_check' or v_file.pending_expires_at <= now() then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint, o.version into v_mime, v_size, v_version
  from storage.objects o where o.bucket_id = 'partner-documents' and o.name = v_file.storage_path;
  if not found then
    raise exception 'upload_missing' using errcode = 'P0001';
  end if;
  if v_mime is distinct from v_file.declared_mime or v_size is null or v_size < 1 or v_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  update public.shop_files set state = 'uploaded', size_bytes = v_size, object_version = v_version, uploaded_at = now()
  where id = p_file;
  perform public.write_audit(v_uid, 'shop_file.uploaded', 'shop_file', p_file, jsonb_build_object('doc_type', v_file.purpose));
end;
$$;
comment on function public.finalize_doctor_file(uuid, uuid) is 'C3b-2: the doctor confirms an upload: the object exists with the declared MIME and 1 B to 5 MB (then intact as shop_file_intact). Idempotent once uploaded.';

create function public.discard_doctor_file(p_workspace uuid, p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
  v_file public.shop_files%rowtype;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_file from public.shop_files where id = p_file and partner_id = v_p.id
    and purpose in ('credential_proof', 'agreement') for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.deleted_at is not null then
    return;
  end if;
  if public.doctor_file_in_use(p_file) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.shop_files set deleted_at = now() where id = p_file;
  perform public.write_audit((select auth.uid()), 'shop_file.discarded', 'shop_file', p_file, jsonb_build_object('doc_type', v_file.purpose));
end;
$$;
comment on function public.discard_doctor_file(uuid, uuid) is 'C3b-2: the doctor discards an unused upload (never one on a pending/approved request, the profile''s agreement or a verification).';

create function public.submit_doctor_agreement(p_workspace uuid, p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_file public.shop_files%rowtype;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_file from public.shop_files where id = p_file and partner_id = v_p.id and deleted_at is null;
  if v_file.id is null or v_file.purpose <> 'agreement' or not public.shop_file_intact(p_file) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select agreement_file_id from public.doctor_profiles where partner_id = v_p.id) is not distinct from p_file then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  perform public.doctor_write_cap(v_p.id);
  update public.doctor_profiles set agreement_file_id = p_file, agreement_uploaded_at = clock_timestamp() where partner_id = v_p.id;
  perform public.write_audit(v_uid, 'doctor_profile.agreement_uploaded', 'partner', v_p.id, '{}'::jsonb);
end;
$$;
comment on function public.submit_doctor_agreement(uuid, uuid) is 'C3b-2: the doctor sets their uploaded signed agreement (PDF) for HCQ to confirm at verification. A new file does not affect a current verification.';

create function public.request_doctor_change(p_workspace uuid, p_kind text, p_proposed jsonb, p_file uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_proposed jsonb;
  v_current jsonb;
  v_id uuid;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  v_proposed := public.doctor_change_normalise(p_kind, p_proposed);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  if not public.partner_type_details_ok('independent_doctor', v_a.type_details || public.doctor_change_details(p_kind, v_proposed), false) then
    raise exception 'invalid_field:%', (select k from jsonb_object_keys(v_proposed) k order by k limit 1) using errcode = '22023';
  end if;
  if p_kind = 'consult_mode' and p_file is not null then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if p_kind <> 'consult_mode' and p_file is null then
    raise exception 'file_required' using errcode = 'P0001';
  end if;
  v_current := public.doctor_change_current(v_a.id, p_kind);
  if v_current = v_proposed then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_change_requests where partner_id = v_p.id and kind = p_kind and status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  if p_file is not null and (
       not exists (select 1 from public.shop_files f where f.id = p_file and f.partner_id = v_p.id and f.purpose = 'credential_proof'
                   and f.state = 'uploaded' and f.deleted_at is null)
       or not public.shop_file_intact(p_file)
       or exists (select 1 from public.doctor_change_requests r where r.file_id = p_file and r.status in ('pending', 'approved'))) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  perform public.doctor_write_cap(v_p.id);
  insert into public.doctor_change_requests (partner_id, kind, proposed, previous, file_id, requested_by)
  values (v_p.id, p_kind, v_proposed, coalesce(v_current, '{}'::jsonb), p_file, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_profile.change_requested', 'partner', v_p.id,
    jsonb_build_object('fields', jsonb_build_array(p_kind)));
  return v_id;
end;
$$;
comment on function public.request_doctor_change(uuid, text, jsonb, uuid) is 'C3b-2: an approved doctor asks HCQ to change name, registration or qualifications (with an uploaded proof) or consultation mode (no file). One pending request per kind.';

create function public.withdraw_doctor_change(p_workspace uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_r public.doctor_change_requests%rowtype;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_r from public.doctor_change_requests where id = p_id and partner_id = v_p.id for update;
  if v_r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_r.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  perform public.doctor_write_cap(v_p.id);
  update public.doctor_change_requests set status = 'withdrawn', decided_at = clock_timestamp(), decided_by = v_uid where id = p_id;
  perform public.write_audit(v_uid, 'doctor_profile.change_withdrawn', 'partner', v_p.id,
    jsonb_build_object('fields', jsonb_build_array(v_r.kind)));
end;
$$;
comment on function public.withdraw_doctor_change(uuid, uuid) is 'C3b-2: the doctor withdraws their own pending change request.';

-- ---------------------------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------------------------
create function public.admin_decide_doctor_change(p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.doctor_change_requests%rowtype;
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_details jsonb;
begin
  perform public.staff_require('partner.doctor.decide');
  select * into v_r from public.doctor_change_requests where id = p_id;
  if v_r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_p := public.doctor_staff_record(v_r.partner_id);
  select * into v_r from public.doctor_change_requests where id = p_id for update;
  if v_r.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  select * into v_a from public.partner_applications where id = v_p.application_id for update;
  if v_a.status <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  if p_decision = 'reject' then
    if not public.staff_reason_ok(v_reason) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    update public.doctor_change_requests set status = 'rejected', decided_at = clock_timestamp(), decided_by = v_uid,
      decision_reason = v_reason where id = p_id;
    perform public.write_audit(v_uid, 'doctor_profile.change_rejected', 'partner', v_p.id,
      jsonb_build_object('fields', jsonb_build_array(v_r.kind)));
    return;
  end if;

  if public.doctor_change_current(v_a.id, v_r.kind) is distinct from v_r.previous then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  if v_r.file_id is not null then
    if not public.shop_file_intact(v_r.file_id) then
      raise exception 'stale_request' using errcode = 'P0001';
    end if;
    if not public.staff_opened_file(v_r.file_id) then
      raise exception 'proof_not_opened' using errcode = 'P0001';
    end if;
  end if;
  v_details := public.doctor_change_details(v_r.kind, v_r.proposed);
  -- A staff-approved write: partner_applications_section_audit skips it (the decision is the audit record).
  perform set_config('app.clinic_staff_change', '1', true);
  update public.partner_applications
  set type_details = type_details || v_details,
      business_name = case when v_r.kind = 'name' then v_details ->> 'full_name' else business_name end
  where id = v_a.id;
  perform set_config('app.clinic_staff_change', '', true);
  update public.doctor_change_requests set status = 'approved', decided_at = clock_timestamp(), decided_by = v_uid,
    decision_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'doctor_profile.change_approved', 'partner', v_p.id,
    jsonb_build_object('fields', jsonb_build_array(v_r.kind)));
  -- Addendum B step 6: a credential change ends Verified (by the rule above) and switches bookings off.
  if v_r.kind <> 'consult_mode'
     and coalesce((select booking_enabled from public.doctor_profiles where partner_id = v_p.id), false) then
    update public.doctor_profiles set booking_enabled = false, booking_set_by = v_uid, booking_set_at = now() where partner_id = v_p.id;
    perform public.write_audit(v_uid, 'doctor_profile.booking_set', 'partner', v_p.id, jsonb_build_object('cause', 'credential_change'));
  end if;
end;
$$;
comment on function public.admin_decide_doctor_change(uuid, text, text) is 'C3b-2: partner.doctor.decide approves (values unchanged since the request, proof intact and opened by this reviewer) or rejects (reason) a doctor change request. Approval writes type_details; a credential change ends Verified and switches bookings off.';

create function public.admin_open_doctor_file(p_file uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_file public.shop_files%rowtype;
begin
  perform public.staff_require('partner.doctor.read');
  select f.* into v_file from public.shop_files f join public.partners p on p.id = f.partner_id
  where f.id = p_file and p.partner_type = 'independent_doctor'
    and ((f.purpose = 'credential_proof' and exists (select 1 from public.doctor_change_requests r where r.file_id = f.id))
         or (f.purpose = 'agreement' and (exists (select 1 from public.doctor_profiles d where d.agreement_file_id = f.id)
                                          or exists (select 1 from public.doctor_verifications v where v.agreement_file_id = f.id))));
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.shop_file_intact(v_file.id) then
    raise exception 'file_unavailable' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened', 'shop_file.opened'], 'staff_document_opens_per_hour', 120);
  perform public.write_audit(v_uid, 'shop_file.opened', 'shop_file', v_file.id, jsonb_build_object('doc_type', v_file.purpose));
  return v_file.storage_path;
end;
$$;
comment on function public.admin_open_doctor_file(uuid) is 'C3b-2: partner.doctor.read opens a doctor''s credential proof (on a change request) or agreement (audited shop_file.opened, which the staff storage read requires); returns the storage path for a 60 s signed link.';

-- ---------------------------------------------------------------------------------------------
-- Reads (replaced)
-- ---------------------------------------------------------------------------------------------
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
    'booking_enabled', v_d.booking_enabled,
    -- C3b-2: the agreement on file and the change requests (pending + last 5 decided; no staff names).
    'agreement', case when v_d.agreement_file_id is not null and public.shop_file_intact(v_d.agreement_file_id)
                      then jsonb_build_object('uploaded_on', public.shop_date_ist(v_d.agreement_uploaded_at)) end,
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at,
                  'decision_reason', case when r.status = 'rejected' then r.decision_reason end)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from (select * from public.doctor_change_requests x where x.partner_id = v_p.id
                      and (x.status = 'pending' or x.id in (select y.id from public.doctor_change_requests y
                        where y.partner_id = v_p.id and y.status <> 'pending' order by y.decided_at desc limit 5))) r));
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
  return (select coalesce(jsonb_agg(row_to_json(z)::jsonb order by (z.pending_changes > 0) desc, z.name, z.reference), '[]'::jsonb) from (
    select p.id, a.id as workspace_id, p.reference,
           coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name) as name,
           a.type_details ->> 'speciality' as speciality, a.type_details ->> 'consult_mode' as consult_mode,
           a.status::text as application_status,
           exists (select 1 from public.partner_documents d where d.application_id = a.id
             and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
             and d.verified_at is not null) as registration_verified,
           (public.doctor_verification_current(p.id)).id is not null as verified,  -- C3b-1
           (select count(*) from public.doctor_change_requests r where r.partner_id = p.id and r.status = 'pending')::integer as pending_changes  -- C3b-2
    from public.partners p join public.partner_applications a on a.id = p.application_id
    where p.partner_type = 'independent_doctor' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name)) like '%' || v_q || '%'
           or lower(p.reference) like '%' || v_q || '%')
    order by (select count(*) from public.doctor_change_requests r where r.partner_id = p.id and r.status = 'pending') > 0 desc,
             coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name), p.reference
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
  v_last public.doctor_verifications%rowtype;
begin
  perform public.staff_require('partner.doctor.read');
  select * into v_p from public.partners where id = p_partner and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_d from public.doctor_profiles where partner_id = v_p.id;
  select * into v_last from public.doctor_verifications where partner_id = v_p.id order by verified_at desc, id desc limit 1;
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
    'verification', public.doctor_verification_state(v_p.id) || jsonb_build_object('agreement_file_id', v_last.agreement_file_id),
    'missing_checks', to_jsonb(public.doctor_missing_checks(v_a.id)),
    'booking_enabled', v_d.booking_enabled,
    'can_decide', public.has_permission('partner.doctor.decide') and v_a.owner_user_id <> (select auth.uid()),
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests r
      where r.account_id = v_p.owner_user_id and r.status = 'requested' and r.cancelled_at is null),
    -- C3b-2
    'agreement', case when v_d.agreement_file_id is not null then jsonb_build_object('file_id', v_d.agreement_file_id,
                   'uploaded_on', public.shop_date_ist(v_d.agreement_uploaded_at),
                   'intact', public.shop_file_intact(v_d.agreement_file_id)) end,
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'previous', r.previous, 'current', public.doctor_change_current(v_a.id, r.kind), 'file_id', r.file_id,
                  'status', r.status, 'requested_at', r.requested_at, 'requested_by', rp.full_name,
                  'decided_at', r.decided_at, 'decided_by', ds.display_name, 'decision_reason', r.decision_reason)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from public.doctor_change_requests r
                left join public.profiles rp on rp.id = r.requested_by
                left join public.staff_members ds on ds.user_id = r.decided_by
                where r.partner_id = v_p.id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.start_doctor_file(uuid, text, text, integer) from public, anon, authenticated, service_role;
revoke execute on function public.finalize_doctor_file(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.discard_doctor_file(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.submit_doctor_agreement(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.request_doctor_change(uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.withdraw_doctor_change(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_decide_doctor_change(uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_open_doctor_file(uuid) from public, anon, authenticated, service_role;
grant execute on function public.start_doctor_file(uuid, text, text, integer) to authenticated;
grant execute on function public.finalize_doctor_file(uuid, uuid) to authenticated;
grant execute on function public.discard_doctor_file(uuid, uuid) to authenticated;
grant execute on function public.submit_doctor_agreement(uuid, uuid) to authenticated;
grant execute on function public.request_doctor_change(uuid, text, jsonb, uuid) to authenticated;
grant execute on function public.withdraw_doctor_change(uuid, uuid) to authenticated;
grant execute on function public.admin_decide_doctor_change(uuid, text, text) to authenticated;
grant execute on function public.admin_open_doctor_file(uuid) to authenticated;
