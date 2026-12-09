-- P1 M3: shop profile, licences, hours, files and change requests (docs/specs/shop-partner-p1.md §6.3-6.6),
-- their validate triggers, the hours and licence helpers, and two owner storage policies on the existing
-- private bucket partner-documents (§6.6). No table privilege for any API role (D16); no CHECK
-- constraints (§6). Every FK is on delete restrict (P-15).
-- Rollback before any record exists: drop the 2 storage policies first, then the helpers and tables.
-- After records exist: drop the 2 storage policies only; keep tables and rows.

-- ---------------------------------------------------------------------------------------------
-- Value helpers (internal)
-- ---------------------------------------------------------------------------------------------
create function public.shop_time_ok(p_value text, p_is_close boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is not null
     and (p_value ~ '^([01][0-9]|2[0-3]):[03]0$' or (p_is_close and p_value = '24:00'));
$$;
comment on function public.shop_time_ok(text, boolean) is 'P1 §6.4: HH:MM on a 30-minute grid; 24:00 only as a close.';
revoke execute on function public.shop_time_ok(text, boolean) from public, anon, authenticated, service_role;

create function public.shop_intervals_ok(p_intervals jsonb, p_max integer)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_prev_close text := null;
  v_open text;
  v_close text;
begin
  if p_intervals is null or jsonb_typeof(p_intervals) <> 'array' or jsonb_array_length(p_intervals) > p_max then
    return false;
  end if;
  for v_item in select value from jsonb_array_elements(p_intervals) loop
    if jsonb_typeof(v_item) <> 'array' or jsonb_array_length(v_item) <> 2
       or jsonb_typeof(v_item -> 0) <> 'string' or jsonb_typeof(v_item -> 1) <> 'string' then
      return false;
    end if;
    v_open := v_item ->> 0;
    v_close := v_item ->> 1;
    if not public.shop_time_ok(v_open, false) or not public.shop_time_ok(v_close, true) or v_open >= v_close then
      return false;
    end if;
    if v_prev_close is not null and v_open < v_prev_close then
      return false;   -- sorted and not overlapping (touching is allowed)
    end if;
    v_prev_close := v_close;
  end loop;
  return true;
end;
$$;
comment on function public.shop_intervals_ok(jsonb, integer) is 'P1 §6.4 (P-5): an array of at most p_max [open, close] pairs, each open < close, sorted, not overlapping.';
revoke execute on function public.shop_intervals_ok(jsonb, integer) from public, anon, authenticated, service_role;

create function public.shop_week_ok(p_week jsonb, p_max integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_week is not null and jsonb_typeof(p_week) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_week) k) = array['1','2','3','4','5','6','7']
     and (select bool_and(public.shop_intervals_ok(p_week -> d, p_max)) from unnest(array['1','2','3','4','5','6','7']) d);
$$;
comment on function public.shop_week_ok(jsonb, integer) is 'P1 §6.4: keys "1".."7" (ISO weekday) all present, each a valid interval list.';
revoke execute on function public.shop_week_ok(jsonb, integer) from public, anon, authenticated, service_role;

create function public.shop_setting(p_key text, p_default integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select int_value from public.app_settings where key = p_key), p_default);
$$;
comment on function public.shop_setting(text, integer) is 'P1: an int setting or its default.';
revoke execute on function public.shop_setting(text, integer) from public, anon, authenticated, service_role;

create function public.shop_licence_status(p_expires_on date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_expires_on is null then 'valid'
    when p_expires_on <= public.ist_today() then 'expired'
    when p_expires_on <= public.ist_today() + public.shop_setting('shop_licence_reminder_days', 60) then 'due_soon'
    else 'valid' end;
$$;
comment on function public.shop_licence_status(date) is 'P1 §8.0 (P-9): expired on or before today (IST, same boundary as the T3 submit check), due_soon within shop_licence_reminder_days, else valid. Null expiry is valid ("No expiry date recorded").';
revoke execute on function public.shop_licence_status(date) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- shop_files
-- ---------------------------------------------------------------------------------------------
create table public.shop_files (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  purpose public.shop_file_purpose not null,
  storage_path text not null unique,
  declared_mime text not null,
  declared_size integer not null,
  size_bytes integer,
  object_version text,
  state public.partner_document_state not null default 'pending_check',
  pending_expires_at timestamptz not null,
  uploaded_at timestamptz,
  source_document_id uuid references public.partner_documents (id) on delete restrict,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.shop_files is 'P1 §6.6: files of a shop record (photo, licence renewals, address proof) in the private bucket partner-documents, path <owner_user_id>/<uuid>.<ext> (SUPABASE.md §11). source_document_id marks the application logo carried over by reference (D17). The client file name is never stored.';
comment on column public.shop_files.object_version is 'storage.objects.version at finalise; re-checked before the file is applied or opened (§6.6).';
create index shop_files_partner_idx on public.shop_files (partner_id, purpose);
create index shop_files_owner_idx on public.shop_files (owner_user_id, created_at);

alter table public.shop_files enable row level security;
revoke all on public.shop_files from public, anon, authenticated, service_role;

create function public.shop_files_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path !~ ('^' || new.owner_user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$') then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if not (new.declared_mime = any (case new.purpose when 'logo' then array['image/jpeg', 'image/png']
                                    else array['application/pdf', 'image/jpeg', 'image/png'] end)) then
    raise exception 'invalid_field:declared_mime' using errcode = '22023';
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
revoke execute on function public.shop_files_validate() from public, anon, authenticated, service_role;
create trigger shop_files_validate before insert or update on public.shop_files
  for each row execute function public.shop_files_validate();
create trigger shop_files_set_updated_at before update on public.shop_files
  for each row execute function public.set_updated_at();
create trigger shop_files_no_delete before delete on public.shop_files
  for each row execute function public.reject_mutation();   -- P-15: no hard deletes

-- ---------------------------------------------------------------------------------------------
-- shop_profiles
-- ---------------------------------------------------------------------------------------------
create table public.shop_profiles (
  partner_id uuid primary key references public.partners (id) on delete restrict,
  display_name text not null,
  description text,
  primary_phone text not null,
  alternate_phone text,
  business_email text,
  logo_file_id uuid references public.shop_files (id) on delete restrict,
  address_line1 text not null,
  address_line2 text,
  landmark text,
  city text not null,
  state_code text not null,
  pincode text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.shop_profiles is 'P1 §6.3: the business profile of a shop record. Inserted only by partner_create_shop_record (normalised copies of HCQ-reviewed application values, never refused); every UPDATE is validated.';
create index shop_profiles_name_idx on public.shop_profiles (lower(display_name) text_pattern_ops);

alter table public.shop_profiles enable row level security;
revoke all on public.shop_profiles from public, anon, authenticated, service_role;

create function public.shop_profile_value_error(
  p_display_name text, p_description text, p_primary_phone text, p_alternate_phone text, p_business_email text,
  p_address_line1 text, p_address_line2 text, p_landmark text, p_city text, p_state_code text, p_pincode text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_display_name is null or char_length(btrim(p_display_name)) not between 2 and 120 then 'display_name'
    when p_description is not null and char_length(p_description) > 500 then 'description'
    when p_primary_phone is null or p_primary_phone !~ '^\+91[6-9][0-9]{9}$' then 'primary_phone'
    when p_alternate_phone is not null and p_alternate_phone !~ '^\+91[6-9][0-9]{9}$' then 'alternate_phone'
    when p_business_email is not null and (char_length(p_business_email) > 254
         or p_business_email !~ '^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$') then 'business_email'
    when p_address_line1 is null or char_length(btrim(p_address_line1)) not between 3 and 120 then 'address_line1'
    when p_address_line2 is not null and char_length(p_address_line2) > 120 then 'address_line2'
    when p_landmark is not null and char_length(p_landmark) > 120 then 'landmark'
    when p_city is null or char_length(btrim(p_city)) not between 2 and 60 then 'city'
    when p_state_code is null or not (p_state_code = any (array[
       'AN','AP','AR','AS','BR','CH','CT','DN','DL','GA','GJ','HR','HP','JK','JH','KA','KL','LA',
       'LD','MP','MH','MN','ML','MZ','NL','OR','PY','PB','RJ','SK','TN','TG','TR','UP','UT','WB'])) then 'state_code'
    when p_pincode is null or p_pincode !~ '^[1-9][0-9]{5}$' then 'pincode'
  end;
$$;
comment on function public.shop_profile_value_error(text, text, text, text, text, text, text, text, text, text, text) is 'P1 §6.3: the first profile column whose value breaks its rule (same patterns as partner_applications_validate), or null.';
revoke execute on function public.shop_profile_value_error(text, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated, service_role;

create function public.shop_profiles_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_col text;
begin
  if new.partner_id <> old.partner_id then
    raise exception 'invalid_field:partner_id' using errcode = '22023';
  end if;
  if (new.display_name, new.description, new.primary_phone, new.alternate_phone, new.business_email,
      new.address_line1, new.address_line2, new.landmark, new.city, new.state_code, new.pincode)
     is distinct from
     (old.display_name, old.description, old.primary_phone, old.alternate_phone, old.business_email,
      old.address_line1, old.address_line2, old.landmark, old.city, old.state_code, old.pincode) then
    v_col := public.shop_profile_value_error(new.display_name, new.description, new.primary_phone,
      new.alternate_phone, new.business_email, new.address_line1, new.address_line2, new.landmark,
      new.city, new.state_code, new.pincode);
    if v_col is not null then
      raise exception 'invalid_field:%', v_col using errcode = '22023';
    end if;
  end if;
  if new.logo_file_id is distinct from old.logo_file_id and new.logo_file_id is not null and not exists (
      select 1 from public.shop_files f
      where f.id = new.logo_file_id and f.partner_id = new.partner_id and f.purpose = 'logo') then
    raise exception 'invalid_field:logo_file_id' using errcode = '22023';
  end if;
  return new;
end;
$$;
comment on function public.shop_profiles_validate() is 'P1 §6.3: validates every UPDATE that changes a profile value (owner edits and approved changes). INSERT, and an UPDATE of logo_file_id alone (the carried-over logo, §8.1), do not re-validate the copied values.';
revoke execute on function public.shop_profiles_validate() from public, anon, authenticated, service_role;
create trigger shop_profiles_validate before update on public.shop_profiles
  for each row execute function public.shop_profiles_validate();
create trigger shop_profiles_set_updated_at before update on public.shop_profiles
  for each row execute function public.set_updated_at();
create trigger shop_profiles_no_delete before delete on public.shop_profiles
  for each row execute function public.reject_mutation();   -- P-15: no hard deletes

-- ---------------------------------------------------------------------------------------------
-- shop_licences
-- ---------------------------------------------------------------------------------------------
create table public.shop_licences (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind public.shop_licence_kind not null,
  number text,
  issuing_authority text,
  issued_on date,
  expires_on date,
  last_verified_at timestamptz,
  source_document_id uuid references public.partner_documents (id) on delete restrict,
  current_file_id uuid references public.shop_files (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (partner_id, kind)
);
comment on table public.shop_licences is 'P1 §6.3: licence details per shop record. Status is computed (shop_licence_status), never stored. source_document_id = the application scan; current_file_id = the latest approved renewal scan.';
create index shop_licences_expiry_idx on public.shop_licences (expires_on, partner_id);

alter table public.shop_licences enable row level security;
revoke all on public.shop_licences from public, anon, authenticated, service_role;

create function public.shop_licence_value_error(
  p_kind public.shop_licence_kind, p_number text, p_authority text, p_issued_on date, p_expires_on date
)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_number is not null and char_length(btrim(p_number)) not between 3 and 60 then 'number'
    when p_authority is not null and char_length(btrim(p_authority)) not between 2 and 120 then 'issuing_authority'
    when p_issued_on is not null and p_issued_on > public.ist_today() then 'issued_on'
    when p_issued_on is not null and p_expires_on is not null and p_expires_on <= p_issued_on then 'expires_on'
  end;
$$;
comment on function public.shop_licence_value_error(public.shop_licence_kind, text, text, date, date) is 'P1 §6.3: the first licence column whose value breaks its rule, or null. Change requests add the per-kind required fields (§6.5).';
revoke execute on function public.shop_licence_value_error(public.shop_licence_kind, text, text, date, date) from public, anon, authenticated, service_role;

create function public.shop_licences_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_col text;
begin
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.kind <> old.kind) then
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  -- Validated on UPDATE only: the creator copies HCQ-reviewed values (§8.1).
  if tg_op = 'UPDATE' then
    v_col := public.shop_licence_value_error(new.kind, new.number, new.issuing_authority, new.issued_on, new.expires_on);
    if v_col is not null then
      raise exception 'invalid_field:%', v_col using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_licences_validate() from public, anon, authenticated, service_role;
create trigger shop_licences_validate before insert or update on public.shop_licences
  for each row execute function public.shop_licences_validate();
create trigger shop_licences_set_updated_at before update on public.shop_licences
  for each row execute function public.set_updated_at();
create trigger shop_licences_no_delete before delete on public.shop_licences
  for each row execute function public.reject_mutation();   -- P-15: no hard deletes

-- ---------------------------------------------------------------------------------------------
-- Opening hours (§6.4)
-- ---------------------------------------------------------------------------------------------
create table public.shop_hours_versions (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  week jsonb not null,
  created_by uuid,
  created_at timestamptz not null default clock_timestamp()   -- ordered within one transaction too
);
comment on table public.shop_hours_versions is 'P1 §6.4: append-only weekly hours; the current week is the row with the latest (created_at, id). week = {"1": [["09:00","13:00"], ...], ..., "7": []}, ISO weekday, local time Asia/Kolkata.';
create index shop_hours_versions_current_idx on public.shop_hours_versions (partner_id, created_at desc, id desc);

alter table public.shop_hours_versions enable row level security;
revoke all on public.shop_hours_versions from public, anon, authenticated, service_role;

create function public.shop_hours_versions_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.shop_week_ok(new.week, public.shop_setting('shop_max_intervals_per_day', 3)) then
    raise exception 'invalid_field:week' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_hours_versions_validate() from public, anon, authenticated, service_role;
create trigger shop_hours_versions_validate before insert on public.shop_hours_versions
  for each row execute function public.shop_hours_versions_validate();
create trigger shop_hours_versions_append_only before update or delete on public.shop_hours_versions
  for each row execute function public.reject_mutation();
create trigger shop_hours_versions_no_truncate before truncate on public.shop_hours_versions
  for each statement execute function public.reject_mutation();

create table public.shop_special_days (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  on_date date not null,
  label text not null,
  closed boolean not null,
  intervals jsonb not null default '[]'::jsonb,
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),   -- ordered within one transaction too
  removed_at timestamptz,
  removed_by uuid
);
comment on table public.shop_special_days is 'P1 §6.4: dates with their own hours. A save of an existing day marks the old row removed and inserts a new one; only removed_at/removed_by are ever updated.';
create unique index shop_special_days_live_idx on public.shop_special_days (partner_id, on_date) where removed_at is null;

alter table public.shop_special_days enable row level security;
revoke all on public.shop_special_days from public, anon, authenticated, service_role;

create function public.shop_special_days_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.removed_at is not null
       or (new.partner_id, new.on_date, new.label, new.closed, new.intervals, new.created_by, new.created_at)
          is distinct from (old.partner_id, old.on_date, old.label, old.closed, old.intervals, old.created_by, old.created_at) then
      raise exception 'invalid_field:removed_at' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.label is null or char_length(btrim(new.label)) not between 1 and 60 then
    raise exception 'invalid_field:label' using errcode = '22023';
  end if;
  if new.closed and new.intervals <> '[]'::jsonb then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  if not new.closed and (jsonb_typeof(new.intervals) <> 'array' or jsonb_array_length(new.intervals) < 1
     or not public.shop_intervals_ok(new.intervals, public.shop_setting('shop_max_intervals_per_day', 3))) then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_special_days_validate() from public, anon, authenticated, service_role;
create trigger shop_special_days_validate before insert or update on public.shop_special_days
  for each row execute function public.shop_special_days_validate();
create trigger shop_special_days_no_delete before delete on public.shop_special_days
  for each row execute function public.reject_mutation();

create table public.shop_temporary_closures (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  starts_on date not null,
  ends_on date,
  note text,
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),   -- ordered within one transaction too
  ended_at timestamptz,
  ended_by uuid
);
comment on table public.shop_temporary_closures is 'P1 §6.4: temporary closures; ends_on null = until the shop owner reopens. Current or scheduled = ended_at is null and (ends_on is null or ends_on >= ist_today()); writers keep at most one per shop under the partner lock. Only ended_at/ended_by are ever updated.';
create index shop_temporary_closures_partner_idx on public.shop_temporary_closures (partner_id, starts_on);

alter table public.shop_temporary_closures enable row level security;
revoke all on public.shop_temporary_closures from public, anon, authenticated, service_role;

create function public.shop_temporary_closures_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.ended_at is not null
       or (new.partner_id, new.starts_on, new.ends_on, new.note, new.created_by, new.created_at)
          is distinct from (old.partner_id, old.starts_on, old.ends_on, old.note, old.created_by, old.created_at) then
      raise exception 'invalid_field:ended_at' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.ends_on is not null and new.ends_on < new.starts_on then
    raise exception 'invalid_field:ends_on' using errcode = '22023';
  end if;
  if new.note is not null and char_length(new.note) > 200 then
    raise exception 'invalid_field:note' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_temporary_closures_validate() from public, anon, authenticated, service_role;
create trigger shop_temporary_closures_validate before insert or update on public.shop_temporary_closures
  for each row execute function public.shop_temporary_closures_validate();
create trigger shop_temporary_closures_no_delete before delete on public.shop_temporary_closures
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- shop_change_requests (§6.5)
-- ---------------------------------------------------------------------------------------------
create table public.shop_change_requests (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind public.shop_change_kind not null,
  proposed jsonb not null,
  previous jsonb,
  file_id uuid references public.shop_files (id) on delete restrict,
  owner_reason text not null,
  status public.shop_change_status not null default 'pending',
  created_by uuid not null,
  decided_by uuid,
  decided_at timestamptz,
  decision_reason text,
  withdrawn_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),   -- ordered within one transaction too
  updated_at timestamptz not null default now()
);
comment on table public.shop_change_requests is 'P1 §6.5 (P-6, P-7, P-9): a shop owner''s proposal to change a reviewed field. Final rows (approved, rejected, withdrawn) are frozen by shop_change_requests_freeze.';
create unique index shop_change_requests_one_open_idx on public.shop_change_requests (partner_id, kind) where status = 'pending';
create index shop_change_requests_status_idx on public.shop_change_requests (status, created_at, id);
create index shop_change_requests_partner_idx on public.shop_change_requests (partner_id, created_at desc);
create index shop_change_requests_decided_idx on public.shop_change_requests (status, decided_at desc, id) where status <> 'pending';

alter table public.shop_change_requests enable row level security;
revoke all on public.shop_change_requests from public, anon, authenticated, service_role;

create function public.shop_change_requests_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'pending' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
comment on function public.shop_change_requests_freeze() is 'P1 §6.5: a decided or withdrawn change request is never edited again.';
revoke execute on function public.shop_change_requests_freeze() from public, anon, authenticated, service_role;
create trigger shop_change_requests_freeze before update on public.shop_change_requests
  for each row execute function public.shop_change_requests_freeze();

create function public.shop_change_requests_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_reason is null or char_length(btrim(new.owner_reason)) not between 1 and 500 then
    raise exception 'invalid_field:owner_reason' using errcode = '22023';
  end if;
  if jsonb_typeof(new.proposed) <> 'object' then
    raise exception 'invalid_field:proposed' using errcode = '22023';
  end if;
  if (new.status = 'pending') <> (new.decided_at is null and new.withdrawn_at is null)
     or (new.status = 'withdrawn' and new.withdrawn_at is null)
     or (new.status in ('approved', 'rejected') and new.decided_at is null) then
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  if new.status = 'rejected' and new.decision_reason is null then
    raise exception 'invalid_field:decision_reason' using errcode = '22023';
  end if;
  if new.decision_reason is not null and char_length(new.decision_reason) > 500 then
    raise exception 'invalid_field:decision_reason' using errcode = '22023';
  end if;
  if (new.file_id is null) = (new.kind in ('logo', 'drug_licence', 'shop_registration')) and new.kind <> 'address' then
    raise exception 'invalid_field:file_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id, new.kind, new.proposed, new.file_id, new.owner_reason, new.created_by, new.created_at)
     is distinct from (old.partner_id, old.kind, old.proposed, old.file_id, old.owner_reason, old.created_by, old.created_at) then
    raise exception 'invalid_field:proposed' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_change_requests_validate() from public, anon, authenticated, service_role;
create trigger shop_change_requests_validate before insert or update on public.shop_change_requests
  for each row execute function public.shop_change_requests_validate();
create trigger shop_change_requests_set_updated_at before update on public.shop_change_requests
  for each row execute function public.set_updated_at();
create trigger shop_change_requests_no_delete before delete on public.shop_change_requests
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Owner storage policies (§6.6). Each also checks the bucket. The staff policy is in M6.
-- ---------------------------------------------------------------------------------------------
create function public.shop_file_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_files f
    where f.storage_path = p_name
      and f.owner_user_id = (select auth.uid())
      and f.state = 'pending_check'
      and f.deleted_at is null
      and f.pending_expires_at > now()
      and public.partner_effective_state(f.partner_id) <> 'suspended'
  );
$$;
comment on function public.shop_file_upload_allowed(text) is 'Storage policy helper (P1 §6.6): a live, unexpired pending shop file owned by the caller, of a record that is not suspended. partner_onboarding_open() is deliberately not checked: it closes new applications, not upkeep of approved shops.';
revoke execute on function public.shop_file_upload_allowed(text) from public, anon, authenticated, service_role;
grant execute on function public.shop_file_upload_allowed(text) to authenticated;

create function public.shop_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_files f
    where f.storage_path = p_name and f.owner_user_id = (select auth.uid()) and f.deleted_at is null
  );
$$;
comment on function public.shop_file_readable(text) is 'Storage policy helper (P1 §6.6): the caller owns a live shop file with this object name.';
revoke execute on function public.shop_file_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.shop_file_readable(text) to authenticated;

create policy shop_files_upload_own
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'partner-documents' and public.shop_file_upload_allowed(name));

create policy shop_files_read_own
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.shop_file_readable(name));
