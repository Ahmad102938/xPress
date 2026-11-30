-- T3 M3: partner applications (docs/specs/partner-t3-applications.md §6.3 to §6.12).
--
-- Applicants edit their own draft with a direct UPDATE limited by column grants and RLS. Every status
-- change goes through a definer function. pan and gstin are write-only for every API role. No CHECK
-- constraints on partner_applications: one BEFORE trigger validates changed columns and raises
-- "invalid_field:<column>" without echoing any value (T3-6). Nothing here is reachable by anon.

-- ---------------------------------------------------------------------------------------------
-- Settings (T3-16, T3-17, T3-20, T3-21)
-- ---------------------------------------------------------------------------------------------

insert into public.app_settings (key, int_value, is_public) values
  ('partner_onboarding_enabled', 1, false),                -- kill switch layer (a); layer (b) is Vault
  ('partner_gstin_required_shop', 0, true),                -- TODO_HCQ: 1 makes GSTIN required at submit
  ('partner_gstin_required_clinic', 0, true),
  ('partner_gstin_required_independent_doctor', 0, true),
  ('partner_review_working_days', 7, true),                -- TODO_HCQ: target review time
  ('partner_section_audit_minutes', 10, false),
  ('partner_max_applications_per_day', 3, false);

-- ---------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------

-- Kill switch: the global setting AND the per-environment Vault secret. Fails closed.
create function public.partner_onboarding_open()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_open boolean := false;
begin
  if coalesce((select int_value from public.app_settings where key = 'partner_onboarding_enabled'), 0) <> 1 then
    return false;
  end if;
  begin
    select exists (
      select 1 from vault.decrypted_secrets
      where name = 'partner_onboarding_env_enabled' and decrypted_secret = 'yes'
    ) into v_open;
  exception when others then
    v_open := false;
  end;
  return coalesce(v_open, false);
end;
$$;
comment on function public.partner_onboarding_open() is 'Internal: partner onboarding is open when app_settings.partner_onboarding_enabled = 1 AND the Vault secret partner_onboarding_env_enabled = yes (set per environment in the dashboard). Any error counts as closed.';
revoke execute on function public.partner_onboarding_open() from public, anon, authenticated, service_role;

-- GSTIN checksum (spec §6.4).
create function public.gstin_checksum_valid(p_gstin text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_chars constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_sum integer := 0;
  v_product integer;
  i integer;
begin
  if p_gstin is null or p_gstin !~ '^[0-9A-Z]{15}$' then
    return false;
  end if;
  for i in 1..14 loop
    v_product := (strpos(v_chars, substr(p_gstin, i, 1)) - 1) * (case when i % 2 = 1 then 1 else 2 end);
    v_sum := v_sum + (v_product / 36) + (v_product % 36);
  end loop;
  return substr(v_chars, ((36 - (v_sum % 36)) % 36) + 1, 1) = substr(p_gstin, 15, 1);
end;
$$;
comment on function public.gstin_checksum_valid(text) is 'Internal: GSTIN check character (mod 36). Format and checksum only; HCQ verifies the registration.';
revoke execute on function public.gstin_checksum_valid(text) from public, anon, authenticated, service_role;

-- A real calendar date in YYYY-MM-DD form. Never echoes the input.
create function public.is_iso_date(p_value text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_date date;
begin
  if p_value is null or p_value !~ '^\d{4}-\d{2}-\d{2}$' then
    return false;
  end if;
  begin
    v_date := p_value::date;
  exception when others then
    return false;
  end;
  return to_char(v_date, 'YYYY-MM-DD') = p_value;
end;
$$;
comment on function public.is_iso_date(text) is 'Internal: true for a real calendar date written as YYYY-MM-DD.';
revoke execute on function public.is_iso_date(text) from public, anon, authenticated, service_role;

-- type_details rules per partner type (spec §6.6). p_strict adds the submit-time required keys.
create function public.partner_type_details_ok(p_type public.partner_type, p_details jsonb, p_strict boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_allowed text[];
  v_required text[];
  v_key text;
  v_value jsonb;
  v_text text;
  v_item jsonb;
  v_lo integer;
  v_hi integer;
begin
  if p_details is null or jsonb_typeof(p_details) <> 'object' or octet_length(p_details::text) > 4096 then
    return false;
  end if;

  if p_type = 'shop' then
    v_allowed := array['shop_kind', 'owner_name', 'drug_licence_number', 'drug_licence_issuing_authority',
                       'drug_licence_expiry', 'pharmacist_name', 'pharmacist_registration_number'];
    v_required := v_allowed;
  elsif p_type = 'clinic' then
    v_allowed := array['clinic_registration_number', 'owner_admin_name', 'applicant_is_owner', 'specialities'];
    v_required := array['clinic_registration_number', 'owner_admin_name', 'applicant_is_owner'];
  else
    v_allowed := array['full_name', 'qualifications', 'speciality', 'medical_registration_number',
                       'state_medical_council', 'years_experience', 'consult_mode', 'languages'];
    v_required := array['full_name', 'qualifications', 'speciality', 'medical_registration_number',
                        'state_medical_council'];
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_details) loop
    if not (v_key = any (v_allowed)) then
      return false;
    end if;
    if jsonb_typeof(v_value) = 'null' then
      continue;
    end if;

    if v_key = 'shop_kind' then
      if jsonb_typeof(v_value) <> 'string' or (v_value #>> '{}') not in ('medical_shop', 'pharmacy', 'both') then
        return false;
      end if;
    elsif v_key = 'consult_mode' then
      if jsonb_typeof(v_value) <> 'string' or (v_value #>> '{}') not in ('online', 'at_clinic', 'both') then
        return false;
      end if;
    elsif v_key = 'applicant_is_owner' then
      if jsonb_typeof(v_value) <> 'boolean' then
        return false;
      end if;
    elsif v_key = 'years_experience' then
      if jsonb_typeof(v_value) <> 'number' or (v_value #>> '{}') !~ '^[0-9]{1,2}$'
         or (v_value #>> '{}')::integer > 70 then
        return false;
      end if;
    elsif v_key = 'drug_licence_expiry' then
      if jsonb_typeof(v_value) <> 'string' or not public.is_iso_date(v_value #>> '{}') then
        return false;
      end if;
    elsif v_key in ('specialities', 'languages') then
      if jsonb_typeof(v_value) <> 'array'
         or jsonb_array_length(v_value) > (case when v_key = 'specialities' then 20 else 10 end) then
        return false;
      end if;
      v_hi := case when v_key = 'specialities' then 60 else 40 end;
      for v_item in select value from jsonb_array_elements(v_value) loop
        if jsonb_typeof(v_item) <> 'string' or char_length(btrim(v_item #>> '{}')) not between 2 and v_hi then
          return false;
        end if;
      end loop;
    else
      v_lo := case
        when v_key in ('drug_licence_number', 'pharmacist_registration_number', 'clinic_registration_number',
                       'medical_registration_number') then 3
        else 2 end;
      v_hi := case
        when v_key in ('drug_licence_number', 'pharmacist_registration_number', 'clinic_registration_number',
                       'medical_registration_number', 'speciality') then 60
        when v_key in ('drug_licence_issuing_authority', 'state_medical_council') then 120
        when v_key = 'qualifications' then 200
        else 80 end;
      if jsonb_typeof(v_value) <> 'string' then
        return false;
      end if;
      v_text := btrim(v_value #>> '{}');
      if char_length(v_text) not between v_lo and v_hi then
        return false;
      end if;
    end if;
  end loop;

  if p_strict then
    foreach v_key in array v_required loop
      v_value := p_details -> v_key;
      if v_value is null or jsonb_typeof(v_value) = 'null'
         or (jsonb_typeof(v_value) = 'string' and btrim(v_value #>> '{}') = '') then
        return false;
      end if;
    end loop;
  end if;
  return true;
end;
$$;
comment on function public.partner_type_details_ok(public.partner_type, jsonb, boolean) is 'Internal: type_details has only the keys and JSON types allowed for the partner type (spec §6.6), at most 4 KB. With strict, every required key is present and non-empty.';
revoke execute on function public.partner_type_details_ok(public.partner_type, jsonb, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- partner_applications
-- ---------------------------------------------------------------------------------------------

create table public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  partner_type public.partner_type not null,
  status public.partner_application_status not null default 'draft',
  review_round integer not null default 0,
  business_name text,
  description text,
  website text,
  contact_name text,
  contact_designation text,
  business_mobile text,
  business_email text,
  pan text,
  pan_last4 text generated always as (right(pan, 4)) stored,
  gstin text,
  gstin_last4 text generated always as (right(gstin, 4)) stored,
  address_line1 text,
  address_line2 text,
  landmark text,
  city text,
  state_code text,
  pincode text,
  requested_capabilities text[] not null default '{}',
  type_details jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid,
  decision_reason text,
  audit_pending_fields text[] not null default '{}',
  audit_flushed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_applications enable row level security;
comment on table public.partner_applications is 'Partner applications (shop, clinic, independent doctor). The applicant edits fields directly while draft or needs_changes; status, round and review columns change only through definer functions. Values are applicant claims for HCQ review, never shown to patients as verified.';
comment on column public.partner_applications.pan is 'Sensitive: write-only. No API role may select it; the UI shows pan_last4.';
comment on column public.partner_applications.gstin is 'Sensitive (contains the PAN): write-only like pan. Format and checksum check only; HCQ verifies.';
comment on column public.partner_applications.requested_capabilities is 'Capabilities the applicant REQUESTS (online_medicine_orders, pharmacy_dispensing). Never read as granted; each is approved separately later (D2).';
comment on column public.partner_applications.owner_user_id is 'Applicant. on delete restrict: applications are retained (P6, retention TODO_HCQ).';
comment on column public.partner_applications.audit_pending_fields is 'Field names changed since the last section_saved audit row (T3-17). Names only, never values.';

create unique index partner_applications_one_active_idx
  on public.partner_applications (owner_user_id) where status <> 'rejected';
create index partner_applications_owner_created_idx
  on public.partner_applications (owner_user_id, created_at desc);

-- Validation (T3-6): only changed columns, regex and length checks, never echoes a value.
create function public.partner_applications_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new boolean := tg_op = 'INSERT';
  v_cap text;
  v_kind text;
begin
  if (v_new or new.business_name is distinct from old.business_name) and new.business_name is not null
     and char_length(btrim(new.business_name)) not between 2 and 120 then
    raise exception 'invalid_field:business_name' using errcode = '22023';
  end if;
  if (v_new or new.description is distinct from old.description) and new.description is not null
     and char_length(new.description) > 500 then
    raise exception 'invalid_field:description' using errcode = '22023';
  end if;
  if (v_new or new.website is distinct from old.website) and new.website is not null
     and new.website !~ '^https?://[^\s]{3,190}$' then
    raise exception 'invalid_field:website' using errcode = '22023';
  end if;
  if (v_new or new.contact_name is distinct from old.contact_name) and new.contact_name is not null
     and char_length(btrim(new.contact_name)) not between 2 and 80 then
    raise exception 'invalid_field:contact_name' using errcode = '22023';
  end if;
  if (v_new or new.contact_designation is distinct from old.contact_designation) and new.contact_designation is not null
     and char_length(btrim(new.contact_designation)) not between 2 and 80 then
    raise exception 'invalid_field:contact_designation' using errcode = '22023';
  end if;
  if (v_new or new.business_mobile is distinct from old.business_mobile) and new.business_mobile is not null
     and new.business_mobile !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'invalid_field:business_mobile' using errcode = '22023';
  end if;
  if (v_new or new.business_email is distinct from old.business_email) and new.business_email is not null
     and (char_length(new.business_email) > 254 or new.business_email !~ '^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$') then
    raise exception 'invalid_field:business_email' using errcode = '22023';
  end if;
  if (v_new or new.pan is distinct from old.pan) and new.pan is not null
     and new.pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then
    raise exception 'invalid_field:pan' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin) and new.gstin is not null
     and (new.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' or not public.gstin_checksum_valid(new.gstin)) then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin or new.pan is distinct from old.pan)
     and new.gstin is not null and new.pan is not null and substr(new.gstin, 3, 10) <> new.pan then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.address_line1 is distinct from old.address_line1) and new.address_line1 is not null
     and char_length(btrim(new.address_line1)) not between 3 and 120 then
    raise exception 'invalid_field:address_line1' using errcode = '22023';
  end if;
  if (v_new or new.address_line2 is distinct from old.address_line2) and new.address_line2 is not null
     and char_length(new.address_line2) > 120 then
    raise exception 'invalid_field:address_line2' using errcode = '22023';
  end if;
  if (v_new or new.landmark is distinct from old.landmark) and new.landmark is not null
     and char_length(new.landmark) > 120 then
    raise exception 'invalid_field:landmark' using errcode = '22023';
  end if;
  if (v_new or new.city is distinct from old.city) and new.city is not null
     and char_length(btrim(new.city)) not between 2 and 60 then
    raise exception 'invalid_field:city' using errcode = '22023';
  end if;
  if (v_new or new.state_code is distinct from old.state_code) and new.state_code is not null
     and not (new.state_code = any (array[
       'AN','AP','AR','AS','BR','CH','CT','DN','DL','GA','GJ','HR','HP','JK','JH','KA','KL','LA',
       'LD','MP','MH','MN','ML','MZ','NL','OR','PY','PB','RJ','SK','TN','TG','TR','UP','UT','WB'])) then
    raise exception 'invalid_field:state_code' using errcode = '22023';
  end if;
  if (v_new or new.pincode is distinct from old.pincode) and new.pincode is not null
     and new.pincode !~ '^[1-9][0-9]{5}$' then
    raise exception 'invalid_field:pincode' using errcode = '22023';
  end if;

  if v_new or new.type_details is distinct from old.type_details then
    if not public.partner_type_details_ok(new.partner_type, new.type_details, false) then
      raise exception 'invalid_field:type_details' using errcode = '22023';
    end if;
  end if;

  if v_new or new.requested_capabilities is distinct from old.requested_capabilities
     or new.type_details is distinct from old.type_details then
    foreach v_cap in array new.requested_capabilities loop
      if v_cap not in ('online_medicine_orders', 'pharmacy_dispensing') then
        raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
      end if;
    end loop;
    if new.partner_type <> 'shop' and cardinality(new.requested_capabilities) > 0 then
      raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
    end if;
    -- T3-10: dispensing is requested exactly when the shop says it is a pharmacy.
    if new.partner_type = 'shop' then
      v_kind := new.type_details ->> 'shop_kind';
      new.requested_capabilities := array(
        select distinct c from unnest(new.requested_capabilities) c where c <> 'pharmacy_dispensing'
        union
        select 'pharmacy_dispensing' where v_kind in ('pharmacy', 'both')
        order by 1
      );
    end if;
  end if;

  return new;
end;
$$;
comment on function public.partner_applications_validate() is 'Trigger: validates changed applicant columns (spec §6.3, §6.6) and raises 22023 invalid_field:<column> without any value. Sets the pharmacy_dispensing request from shop_kind (T3-10).';
revoke execute on function public.partner_applications_validate() from public, anon, authenticated, service_role;

-- Section audit (T3-17): collect changed field names, write at most one row per throttle window.
create function public.partner_applications_section_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed text[] := '{}';
  v_minutes integer;
begin
  if new.business_name is distinct from old.business_name then v_changed := array_append(v_changed, 'business_name'); end if;
  if new.description is distinct from old.description then v_changed := array_append(v_changed, 'description'); end if;
  if new.website is distinct from old.website then v_changed := array_append(v_changed, 'website'); end if;
  if new.contact_name is distinct from old.contact_name then v_changed := array_append(v_changed, 'contact_name'); end if;
  if new.contact_designation is distinct from old.contact_designation then v_changed := array_append(v_changed, 'contact_designation'); end if;
  if new.business_mobile is distinct from old.business_mobile then v_changed := array_append(v_changed, 'business_mobile'); end if;
  if new.business_email is distinct from old.business_email then v_changed := array_append(v_changed, 'business_email'); end if;
  if new.pan is distinct from old.pan then v_changed := array_append(v_changed, 'pan'); end if;
  if new.gstin is distinct from old.gstin then v_changed := array_append(v_changed, 'gstin'); end if;
  if new.address_line1 is distinct from old.address_line1 then v_changed := array_append(v_changed, 'address_line1'); end if;
  if new.address_line2 is distinct from old.address_line2 then v_changed := array_append(v_changed, 'address_line2'); end if;
  if new.landmark is distinct from old.landmark then v_changed := array_append(v_changed, 'landmark'); end if;
  if new.city is distinct from old.city then v_changed := array_append(v_changed, 'city'); end if;
  if new.state_code is distinct from old.state_code then v_changed := array_append(v_changed, 'state_code'); end if;
  if new.pincode is distinct from old.pincode then v_changed := array_append(v_changed, 'pincode'); end if;
  if new.requested_capabilities is distinct from old.requested_capabilities then v_changed := array_append(v_changed, 'requested_capabilities'); end if;
  if new.type_details is distinct from old.type_details then v_changed := array_append(v_changed, 'type_details'); end if;

  if cardinality(v_changed) = 0 then
    return new;
  end if;

  new.audit_pending_fields := array(
    select distinct f from unnest(new.audit_pending_fields || v_changed) f order by 1
  );

  v_minutes := coalesce((select int_value from public.app_settings where key = 'partner_section_audit_minutes'), 10);
  if new.audit_flushed_at <= now() - make_interval(mins => v_minutes) then
    perform public.write_audit(new.owner_user_id, 'partner_application.section_saved', 'partner_application', new.id,
      jsonb_build_object('fields', to_jsonb(new.audit_pending_fields)));
    new.audit_pending_fields := '{}';
    new.audit_flushed_at := now();
  end if;
  return new;
end;
$$;
comment on function public.partner_applications_section_audit() is 'Trigger: merges changed applicant field names into audit_pending_fields and writes one partner_application.section_saved row per partner_section_audit_minutes (T3-17). Names only.';
revoke execute on function public.partner_applications_section_audit() from public, anon, authenticated, service_role;

create trigger partner_applications_section_audit
  before update of business_name, description, website, contact_name, contact_designation, business_mobile,
    business_email, pan, gstin, address_line1, address_line2, landmark, city, state_code, pincode,
    requested_capabilities, type_details
  on public.partner_applications
  for each row execute function public.partner_applications_section_audit();
create trigger partner_applications_validate
  before insert or update on public.partner_applications
  for each row execute function public.partner_applications_validate();
create trigger partner_applications_set_updated_at
  before update on public.partner_applications
  for each row execute function public.set_updated_at();

revoke all on table public.partner_applications from public, anon, authenticated, service_role;
grant select (id, owner_user_id, partner_type, status, review_round, business_name, description, website,
  contact_name, contact_designation, business_mobile, business_email, pan_last4, gstin_last4,
  address_line1, address_line2, landmark, city, state_code, pincode, requested_capabilities,
  type_details, submitted_at, reviewed_at, decision_reason, created_at, updated_at)
  on public.partner_applications to authenticated, service_role;
grant update (business_name, description, website, contact_name, contact_designation, business_mobile,
  business_email, pan, gstin, address_line1, address_line2, landmark, city, state_code, pincode,
  requested_capabilities, type_details)
  on public.partner_applications to authenticated;

create policy partner_applications_select_own
  on public.partner_applications
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

create policy partner_applications_update_own_editable
  on public.partner_applications
  for update
  to authenticated
  using (owner_user_id = (select auth.uid()) and status in ('draft', 'needs_changes'))
  with check (owner_user_id = (select auth.uid()) and status in ('draft', 'needs_changes'));

-- ---------------------------------------------------------------------------------------------
-- partner_decisions: append-only log of every status change with its reason (T3-12)
-- ---------------------------------------------------------------------------------------------

create table public.partner_decisions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.partner_applications (id) on delete restrict,
  review_round integer not null,
  from_status public.partner_application_status,
  to_status public.partner_application_status not null,
  actor_id uuid,
  reason text check (reason is null or char_length(reason) between 1 and 1000),
  withdrawn boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.partner_decisions enable row level security;
comment on table public.partner_decisions is 'Append-only: one row per partner application status change, with the reason (Product Context §20). Written only by definer functions. The applicant reads their own rows without actor_id.';

create index partner_decisions_application_id_idx on public.partner_decisions (application_id, created_at);

revoke all on table public.partner_decisions from public, anon, authenticated, service_role;
grant select (id, application_id, review_round, from_status, to_status, reason, withdrawn, created_at)
  on public.partner_decisions to authenticated;
grant select on public.partner_decisions to service_role;

create policy partner_decisions_select_own
  on public.partner_decisions
  for select
  to authenticated
  using (application_id in (
    select a.id from public.partner_applications a where a.owner_user_id = (select auth.uid())
  ));

create trigger partner_decisions_append_only
  before update or delete on public.partner_decisions
  for each row execute function public.reject_mutation();
create trigger partner_decisions_no_truncate
  before truncate on public.partner_decisions
  for each statement execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- partner_review_items: append-only, by round (T3-14)
-- ---------------------------------------------------------------------------------------------

create table public.partner_review_items (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.partner_applications (id) on delete restrict,
  review_round integer not null,
  target_type public.partner_review_target not null,
  target_key text not null check (char_length(target_key) between 1 and 64),
  partner_note text not null check (char_length(partner_note) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.partner_review_items enable row level security;
comment on table public.partner_review_items is 'Append-only: what a reviewer asked the applicant to change, per round. The applicant sees the latest round. Written only by review_partner_application.';

create index partner_review_items_application_id_idx on public.partner_review_items (application_id, review_round);

revoke all on table public.partner_review_items from public, anon, authenticated, service_role;
grant select on public.partner_review_items to authenticated, service_role;

create policy partner_review_items_select_own
  on public.partner_review_items
  for select
  to authenticated
  using (application_id in (
    select a.id from public.partner_applications a where a.owner_user_id = (select auth.uid())
  ));

create trigger partner_review_items_append_only
  before update or delete on public.partner_review_items
  for each row execute function public.reject_mutation();
create trigger partner_review_items_no_truncate
  before truncate on public.partner_review_items
  for each statement execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- T4 hooks (T3-24)
-- ---------------------------------------------------------------------------------------------

create function public.partner_documents_missing(p_application_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select '{}'::text[];
$$;
comment on function public.partner_documents_missing(uuid) is 'Internal hook: required documents still missing for the application. Returns none until T4 replaces it.';
revoke execute on function public.partner_documents_missing(uuid) from public, anon, authenticated, service_role;

create function public.partner_review_target_valid(p_application_id uuid, p_type public.partner_review_target, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_type = 'section'
    and p_key = any (array['business', 'gstin', 'pan', 'address', 'contact', 'type_details']);
$$;
comment on function public.partner_review_target_valid(uuid, public.partner_review_target, text) is 'Internal hook: a review item target is valid. Section keys only until T4 adds documents.';
revoke execute on function public.partner_review_target_valid(uuid, public.partner_review_target, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Shared internals for the state-changing functions
-- ---------------------------------------------------------------------------------------------

-- Writes the pending section audit row now (submit, withdraw, review).
create function public.partner_flush_section_audit(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_fields text[];
begin
  select owner_user_id, audit_pending_fields into v_owner, v_fields
  from public.partner_applications where id = p_application_id;
  if cardinality(v_fields) > 0 then
    perform public.write_audit(v_owner, 'partner_application.section_saved', 'partner_application', p_application_id,
      jsonb_build_object('fields', to_jsonb(v_fields)));
    update public.partner_applications
      set audit_pending_fields = '{}', audit_flushed_at = now()
      where id = p_application_id;
  end if;
end;
$$;
comment on function public.partner_flush_section_audit(uuid) is 'Internal: writes and clears the pending section_saved audit row for an application.';
revoke execute on function public.partner_flush_section_audit(uuid) from public, anon, authenticated, service_role;

-- Sections still incomplete for submit (spec §6.3, §6.6), plus missing documents (T4).
create function public.partner_missing_sections(p_application_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.partner_applications%rowtype;
  v_missing text[] := '{}';
  v_gstin_required integer;
  v_expiry text;
begin
  select * into a from public.partner_applications where id = p_application_id;

  if a.business_name is null or a.description is null or char_length(btrim(a.description)) < 20 then
    v_missing := array_append(v_missing, 'business');
  end if;
  if a.pan is null then
    v_missing := array_append(v_missing, 'pan');
  end if;
  v_gstin_required := coalesce((select int_value from public.app_settings
                                where key = 'partner_gstin_required_' || a.partner_type::text), 0);
  if v_gstin_required = 1 and a.gstin is null then
    v_missing := array_append(v_missing, 'gstin');
  end if;
  if a.address_line1 is null or a.city is null or a.state_code is null or a.pincode is null then
    v_missing := array_append(v_missing, 'address');
  end if;
  if a.contact_name is null or a.contact_designation is null or a.business_mobile is null or a.business_email is null then
    v_missing := array_append(v_missing, 'contact');
  end if;
  if not public.partner_type_details_ok(a.partner_type, a.type_details, true) then
    v_missing := array_append(v_missing, 'type_details');
  elsif a.partner_type = 'shop' then
    v_expiry := a.type_details ->> 'drug_licence_expiry';
    if v_expiry::date <= public.ist_today() then
      v_missing := array_append(v_missing, 'type_details');
    end if;
  end if;

  return v_missing || public.partner_documents_missing(p_application_id);
end;
$$;
comment on function public.partner_missing_sections(uuid) is 'Internal: section keys (and, from T4, document keys) that block submit. Never values.';
revoke execute on function public.partner_missing_sections(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- finish_partner_signup (G1)
-- ---------------------------------------------------------------------------------------------

create function public.finish_partner_signup(p_full_name text, p_source public.consent_source)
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
  v_avatar text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0));

  if not public.partner_onboarding_open() then
    raise exception 'onboarding_closed' using errcode = 'P0001';
  end if;
  if p_source is null or p_source in ('profile', 'partner_onboarding') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  v_name := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  select * into v_user from auth.users where id = v_uid;
  if v_user.id is null or (v_user.email_confirmed_at is null and v_user.phone_confirmed_at is null) then
    raise exception 'identity_not_confirmed' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from auth.identities i where i.user_id = v_uid and i.provider = p_source::text
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  select version into v_terms_version from public.legal_versions where consent_type = 'terms_privacy';

  v_avatar := v_user.raw_user_meta_data ->> 'avatar_url';
  if v_avatar is not null and v_avatar !~ '^https://' then
    v_avatar := null;
  end if;

  -- Never overwrites an existing profile (T1 contract C5).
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
  on conflict (id) do nothing;

  if not public.has_current_terms(v_uid) then
    insert into public.consents (user_id, consent_type, document_version, granted, source)
    values (v_uid, 'terms_privacy', v_terms_version, true, p_source);
    perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', 'terms_privacy'));
  end if;
end;
$$;
comment on function public.finish_partner_signup(text, public.consent_source) is 'Partner sign-up for the calling, confirmed user: creates the profiles row if missing (never changes an existing one) and records platform Terms at the current version. Grants no role and creates no patient profile. Gated by partner_onboarding_open(). Serialised with finish_signup.';
revoke execute on function public.finish_partner_signup(text, public.consent_source) from public, anon, authenticated, service_role;
grant execute on function public.finish_partner_signup(text, public.consent_source) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- my_partner_state (G6)
-- ---------------------------------------------------------------------------------------------

create function public.my_partner_state()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_app public.partner_applications%rowtype;
  v_withdrawn boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles where id = v_uid;

  select * into v_app from public.partner_applications
  where owner_user_id = v_uid and status <> 'rejected';
  if v_app.id is null then
    select * into v_app from public.partner_applications
    where owner_user_id = v_uid and status = 'rejected'
    order by created_at desc, id desc
    limit 1;
  end if;
  if v_app.id is not null then
    -- A withdrawn application is terminal, so any withdrawn row decides it (no timestamp ordering).
    v_withdrawn := exists (
      select 1 from public.partner_decisions d where d.application_id = v_app.id and d.withdrawn
    );
  end if;

  return json_build_object(
    'has_account_profile', v_profile.id is not null,
    'has_current_terms', public.has_current_terms(v_uid),
    'needs_step_up', coalesce(
      public.current_session_id() = any (v_profile.step_up_pending_sessions)
      or public.step_up_needed(v_profile.last_seen_at, v_profile.step_up_cleared_session, public.current_session_id()),
      false
    ),
    'recent_sign_in', public.session_is_recent(),
    'has_partner_role', exists (select 1 from public.user_roles where user_id = v_uid and role = 'partner'),
    'onboarding_open', public.partner_onboarding_open(),
    'agreement_current', public.has_current_consent(v_uid, 'partner_agreement'),
    'listing_current', public.has_current_consent(v_uid, 'partner_listing'),
    'review_working_days', (select int_value from public.app_settings where key = 'partner_review_working_days'),
    'application', case when v_app.id is null then null else json_build_object(
      'id', v_app.id,
      'status', v_app.status,
      'partner_type', v_app.partner_type,
      'review_round', v_app.review_round,
      'submitted_at', v_app.submitted_at,
      'reviewed_at', v_app.reviewed_at,
      'decision_reason', v_app.decision_reason,
      'withdrawn', coalesce(v_withdrawn, false)
    ) end
  );
end;
$$;
comment on function public.my_partner_state() is 'Partner site gate state for the calling user: has_account_profile, has_current_terms, needs_step_up, recent_sign_in, has_partner_role, onboarding_open, agreement_current, listing_current, review_working_days, and the active application (else the latest rejected, else null).';
revoke execute on function public.my_partner_state() from public, anon, authenticated, service_role;
grant execute on function public.my_partner_state() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- create_partner_application
-- ---------------------------------------------------------------------------------------------

create function public.create_partner_application(p_type public.partner_type)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_cap integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_type is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) or not public.has_current_terms(v_uid) then
    raise exception 'signup_incomplete' using errcode = 'P0001';
  end if;
  if not public.partner_onboarding_open() then
    raise exception 'onboarding_closed' using errcode = 'P0001';
  end if;

  -- One create per user at a time, so the daily cap cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('partner_create:' || v_uid::text, 0));
  v_cap := coalesce((select int_value from public.app_settings where key = 'partner_max_applications_per_day'), 3);
  if (select count(*) from public.partner_applications
      where owner_user_id = v_uid and created_at > now() - interval '24 hours') >= v_cap then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  begin
    insert into public.partner_applications (owner_user_id, partner_type)
    values (v_uid, p_type)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already_active' using errcode = 'P0001';
  end;

  insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id)
  values (v_id, 0, null, 'draft', v_uid);
  perform public.write_audit(v_uid, 'partner_application.created', 'partner_application', v_id,
    jsonb_build_object('type', p_type));
  return v_id;
end;
$$;
comment on function public.create_partner_application(public.partner_type) is 'Creates a draft partner application for the caller. One active application per user; at most partner_max_applications_per_day per 24 h. Gated by partner_onboarding_open().';
revoke execute on function public.create_partner_application(public.partner_type) from public, anon, authenticated, service_role;
grant execute on function public.create_partner_application(public.partner_type) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- submit_partner_application
-- ---------------------------------------------------------------------------------------------

create function public.submit_partner_application(p_id uuid, p_agreement_version text, p_listing_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
  v_missing text[];
  v_type public.consent_type;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select * into v_app from public.partner_applications where id = p_id for update;
  if v_app.id is null or v_app.owner_user_id <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_app.status = 'submitted' then
    return;   -- idempotent double submit
  end if;
  if v_app.status not in ('draft', 'needs_changes') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if not public.partner_onboarding_open() then
    raise exception 'onboarding_closed' using errcode = 'P0001';
  end if;
  if not public.session_is_recent() then
    raise exception 'reauth_required' using errcode = 'P0001';
  end if;
  if p_agreement_version is distinct from (select version from public.legal_versions where consent_type = 'partner_agreement')
     or p_listing_version is distinct from (select version from public.legal_versions where consent_type = 'partner_listing') then
    raise exception 'consent_version_mismatch' using errcode = 'P0001';
  end if;

  v_missing := public.partner_missing_sections(p_id);
  if cardinality(v_missing) > 0 then
    raise exception 'incomplete' using errcode = 'P0001', detail = to_jsonb(v_missing)::text;
  end if;

  foreach v_type in array array['partner_agreement', 'partner_listing']::public.consent_type[] loop
    if not public.has_current_consent(v_uid, v_type) then
      insert into public.consents (user_id, consent_type, document_version, granted, source)
      values (v_uid, v_type, (select version from public.legal_versions where consent_type = v_type), true, 'partner_onboarding');
      perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', v_type));
    end if;
  end loop;

  perform public.partner_flush_section_audit(p_id);

  update public.partner_applications
    set status = 'submitted',
        submitted_at = now(),
        review_round = v_app.review_round + 1
    where id = p_id;

  insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id)
  values (p_id, v_app.review_round + 1, v_app.status, 'submitted', v_uid);
  perform public.write_audit(v_uid, 'partner_application.submitted', 'partner_application', p_id,
    jsonb_build_object('round', v_app.review_round + 1));
end;
$$;
comment on function public.submit_partner_application(uuid, text, text) is 'Submits the caller''s draft or needs_changes application: recent sign-in, current consent versions (recorded here), completeness (incomplete lists section keys in DETAIL). Idempotent when already submitted.';
revoke execute on function public.submit_partner_application(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_partner_application(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- withdraw_partner_application
-- ---------------------------------------------------------------------------------------------

create function public.withdraw_partner_application(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications where id = p_id for update;
  if v_app.id is null or v_app.owner_user_id <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_app.status not in ('draft', 'needs_changes') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;

  perform public.partner_flush_section_audit(p_id);
  update public.partner_applications
    set status = 'rejected', reviewed_at = now(), reviewed_by = null, decision_reason = null
    where id = p_id;
  insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id, withdrawn)
  values (p_id, v_app.review_round, v_app.status, 'rejected', v_uid, true);
  perform public.write_audit(v_uid, 'partner_application.status_changed', 'partner_application', p_id,
    jsonb_build_object('from', v_app.status, 'to', 'rejected', 'withdrawn', true));
end;
$$;
comment on function public.withdraw_partner_application(uuid) is 'Applicant withdraws a draft or needs_changes application: it becomes rejected with withdrawn = true in partner_decisions, which frees the one-active slot.';
revoke execute on function public.withdraw_partner_application(uuid) from public, anon, authenticated, service_role;
grant execute on function public.withdraw_partner_application(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- review_partner_application (§6.12)
-- ---------------------------------------------------------------------------------------------

create function public.review_partner_application(
  p_id uuid,
  p_decision public.partner_application_status,
  p_reason text,
  p_items jsonb default '[]'::jsonb,
  p_internal_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
  v_from public.partner_application_status;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_item jsonb;
  v_target public.partner_review_target;
  v_key text;
  v_note text;
  v_count integer;
  v_restore boolean;
  v_rows integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if not (public.has_role('partner_reviewer') or public.has_role('admin')) then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  if p_internal_note is not null then
    raise exception 'not_supported' using errcode = 'P0001';
  end if;

  select * into v_app from public.partner_applications where id = p_id for update;
  if v_app.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_app.owner_user_id = v_uid then
    raise exception 'own_application' using errcode = 'P0001';
  end if;
  v_from := v_app.status;

  if p_decision is null or not (
       (v_from = 'submitted' and p_decision = 'under_review')
    or (v_from in ('submitted', 'under_review') and p_decision in ('needs_changes', 'approved', 'rejected'))
    or (v_from = 'needs_changes' and p_decision = 'rejected')
    or (v_from = 'approved' and p_decision = 'suspended')
    or (v_from = 'suspended' and p_decision in ('approved', 'rejected'))
  ) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_restore := v_from = 'suspended' and p_decision = 'approved';

  if v_reason is not null and char_length(v_reason) > 1000 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_reason is null and (p_decision in ('rejected', 'needs_changes', 'suspended') or v_restore) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;
  v_count := jsonb_array_length(v_items);
  if p_decision = 'needs_changes' and v_count = 0 then
    raise exception 'items_required' using errcode = 'P0001';
  end if;
  if p_decision <> 'needs_changes' and v_count > 0 then
    raise exception 'items_not_allowed' using errcode = 'P0001';
  end if;
  if v_count > 30 then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    begin
      v_target := (v_item ->> 'target_type')::public.partner_review_target;
    exception when others then
      raise exception 'invalid_item' using errcode = 'P0001';
    end;
    v_key := v_item ->> 'target_key';
    v_note := btrim(coalesce(v_item ->> 'partner_note', ''));
    if v_target is null or v_key is null or char_length(v_note) not between 1 and 500
       or not public.partner_review_target_valid(p_id, v_target, v_key) then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    insert into public.partner_review_items (application_id, review_round, target_type, target_key, partner_note)
    values (p_id, v_app.review_round, v_target, v_key, v_note);
  end loop;

  perform public.partner_flush_section_audit(p_id);

  update public.partner_applications
    set status = p_decision, reviewed_by = v_uid, reviewed_at = now(), decision_reason = v_reason
    where id = p_id;

  insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id, reason)
  values (p_id, v_app.review_round, v_from, p_decision, v_uid, v_reason);
  perform public.write_audit(v_uid, 'partner_application.status_changed', 'partner_application', p_id,
    jsonb_build_object('from', v_from, 'to', p_decision, 'round', v_app.review_round, 'items', v_count));

  if p_decision = 'approved' then
    insert into public.user_roles (user_id, role) values (v_app.owner_user_id, 'partner')
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.write_audit(v_uid, 'role.granted', 'user', v_app.owner_user_id, jsonb_build_object('role', 'partner'));
    end if;
  elsif p_decision = 'suspended' then
    delete from public.user_roles where user_id = v_app.owner_user_id and role = 'partner';
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.write_audit(v_uid, 'role.revoked', 'user', v_app.owner_user_id, jsonb_build_object('role', 'partner'));
    end if;
  end if;
end;
$$;
comment on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) is 'Reviewer decision on a partner application (partner_reviewer or admin, aal2). Transitions, reason and item rules per docs/specs/partner-t3-applications.md §6.12. approved grants the partner role; suspended revokes it. p_internal_note is reserved for the admin task.';
revoke execute on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Comments made stale by partner sign-up
-- ---------------------------------------------------------------------------------------------

comment on table public.profiles is 'Account profile, created by finish_signup() (patient site) or finish_partner_signup() (partner site). Holds personal data (name, confirmed email and phone). Patient-side access is decided by the patient role, not by this row.';
