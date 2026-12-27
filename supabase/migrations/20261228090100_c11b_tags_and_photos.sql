-- C11 custom facility tags and clinic photos (docs/specs/clinic-c11-tags-and-photos.md rev 2, approved 2026-12-27).
-- Custom tags: two text[] columns on clinic_profiles, checked only here (clinic_tags_clean), public at once (O1).
-- Photos: clinic_photos rows over shop_files (purpose clinic_photo, private bucket), public at once (O2) for listed
-- clinics; staff get an alert per clinic with unreviewed photos, may hide (and delete) a photo or remove a tag, and
-- open photo bytes only through an audited open (Q1 (b), D25 unchanged). Removed or hidden-and-deleted bytes are
-- purged by a daily job (claim_clinic_photo_purge / complete_clinic_photo_purge, service_role).
-- Departs on purpose from docs/SUPABASE.md §11 ("public buckets for clinic photos"): a public object would outlive
-- a hide, so photos stay in the private bucket behind byte routes.
-- Replaced (latest bodies): save_clinic_profile (20261211130000), my_clinic_profile (20261212190100),
-- admin_clinic_get (20261213090100), directory_row (20261225120100), shop_files_validate (20261212100100),
-- my_staff_alerts (20261209120200).

-- ---------------------------------------------------------------------------------------------
-- Custom tags (§5)
-- ---------------------------------------------------------------------------------------------
alter table public.clinic_profiles
  add column custom_facilities text[] not null default '{}',
  add column custom_accessibility text[] not null default '{}',
  add constraint clinic_profiles_custom_facilities_ck check (cardinality(custom_facilities) <= 10),
  add constraint clinic_profiles_custom_accessibility_ck check (cardinality(custom_accessibility) <= 10);
comment on column public.clinic_profiles.custom_facilities is 'C11 §5: the clinic''s own facility tags (public at once), normalised, in the order entered; checked by clinic_tags_clean.';
comment on column public.clinic_profiles.custom_accessibility is 'C11 §5: the clinic''s own accessibility tags (public at once), normalised, in the order entered; checked by clinic_tags_clean.';

-- The only enforcer of the custom tag rules (§5.2). Raises invalid_field:custom_<group> (22023) for any rejected
-- tag; the message never carries the tag text. The English labels below must match the partner app's
-- portal.clinicProfile.{facilities,accessibility} messages (a partner unit test reads this file).
create function public.clinic_tags_clean(p_group text, p_value jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_field text := 'invalid_field:custom_' || coalesce(p_group, '');
  v_keys text[];
  v_labels text[];
  v_fixed text[];
  v_out text[] := '{}';
  v_seen text[] := '{}';
  v_raw text;
  v_t text;
  v_low text;
  -- Decimal digits of the Indic blocks (U+0966.. to U+0DE6..), mapped to ASCII for the phone-number rule.
  v_from text := (select string_agg(chr(b + d), '' order by b, d)
                  from unnest(array[2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 3558]) b, generate_series(0, 9) d);
  v_to text := repeat('0123456789', 10);
begin
  if p_group = 'facilities' then
    v_keys := array['parking', 'pharmacy', 'laboratory', 'xray', 'ultrasound', 'ecg', 'wheelchair_access', 'waiting_area',
                    'drinking_water', 'toilet', 'card_payment', 'upi_payment'];
    v_labels := array['Parking', 'Pharmacy on site', 'Laboratory', 'X-ray', 'Ultrasound', 'ECG', 'Wheelchair access',
                      'Waiting area', 'Drinking water', 'Toilet', 'Card payment', 'UPI payment'];
  elsif p_group = 'accessibility' then
    v_keys := array['step_free_entry', 'ramp', 'lift', 'accessible_toilet', 'ground_floor', 'sign_language', 'hindi_speaking_staff'];
    v_labels := array['Step-free entry', 'Ramp', 'Lift', 'Accessible toilet', 'Ground floor', 'Sign language', 'Hindi-speaking staff'];
  else
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_fixed := array(select lower(x) from unnest(v_labels) x union select replace(k, '_', ' ') from unnest(v_keys) k);
  if p_value is null or jsonb_typeof(p_value) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'string') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_value) > 30 then
    raise exception '%', v_field using errcode = '22023';
  end if;
  for v_raw in select e from jsonb_array_elements_text(p_value) with ordinality as x(e, n) order by n loop
    v_t := btrim(regexp_replace(normalize(v_raw, NFKC), '\s+', ' ', 'g'));
    if char_length(v_t) not between 2 and 30
       -- letters and digits (Latin, Latin-1/Extended, Indic blocks), space and - & / ( ) , . ' only: no emoji,
       -- no zero-width or direction characters
       or v_t ~ '[^A-Za-z0-9 &/(),.''\u00C0-\u024F\u0900-\u0DFF-]'
       -- phone numbers: 5 or more digits in a row, in any Indic script, ignoring spaces, dots and dashes
       or regexp_replace(translate(v_t, v_from, v_to), '[\s.-]', '', 'g') ~ '[0-9]{5}' then
      raise exception '%', v_field using errcode = '22023';
    end if;
    v_low := replace(lower(v_t), chr(2364), '');  -- nukta removed, so मुफ़्त matches मुफ्त
    if v_low ~ '(@|http|www|\.[a-z]{2,3}(\s|$))'  -- emails and links
       or v_low ~ '\m(verified|certified|guarantee|guarantees|guaranteed|best|number one|cure|cures|cured|cheapest|acurexpress|hcq)\M'
       or v_low ~ '\ma-curexpress\M' or v_low ~ '\mno\.?\s?1\M' or v_low ~ '#\s?1\M' or v_low ~ '100\s?%'
       or v_low ~ '\mfree (consultation|consult|check|checkup|check-up|treatment)'
       or v_low ~ '(सर्वश्रेष्ठ|गारंटी|मुफ्त परामर्श|मुफ्त जांच|मुफ्त इलाज|नंबर 1|नंबर वन)' then
      raise exception '%', v_field using errcode = '22023';
    end if;
    -- Duplicates (case-insensitive) and fixed options are dropped silently; the first occurrence wins.
    if lower(v_t) = any (v_seen) or lower(v_t) = any (v_fixed) then
      continue;
    end if;
    v_seen := v_seen || lower(v_t);
    v_out := v_out || v_t;
  end loop;
  if cardinality(v_out) > 10 then
    raise exception '%', v_field using errcode = '22023';
  end if;
  return v_out;
end;
$$;
comment on function public.clinic_tags_clean(text, jsonb) is 'C11 §5.2: internal. Normalises (NFKC, whitespace) and checks custom tags of one group: 2-30 characters, allowed characters only, no phone numbers, emails, links or claims (en/hi phrase list); drops duplicates and fixed options; at most 10. Raises invalid_field:custom_<group>.';
revoke execute on function public.clinic_tags_clean(text, jsonb) from public, anon, authenticated, service_role;

-- Staff removals of a custom tag (§5.5). The reason is kept here only (never in the audit). Append-only.
create table public.clinic_tag_removals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  tag_group text not null check (tag_group in ('facilities', 'accessibility')),
  tag text not null check (char_length(tag) between 1 and 30),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  removed_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);
comment on table public.clinic_tag_removals is 'C11 §5.5: custom tags HCQ removed, with the staff reason shown to the clinic. Append-only; written only by admin_remove_clinic_custom_tag; no API role has any privilege.';
create index clinic_tag_removals_partner_idx on public.clinic_tag_removals (partner_id, created_at desc);
create index clinic_tag_removals_removed_by_idx on public.clinic_tag_removals (removed_by);
alter table public.clinic_tag_removals enable row level security;
revoke all on public.clinic_tag_removals from public, anon, authenticated, service_role;
create trigger clinic_tag_removals_append_only before update or delete on public.clinic_tag_removals
  for each row execute function public.reject_mutation();
create trigger clinic_tag_removals_no_truncate before truncate on public.clinic_tag_removals
  for each statement execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Photos (§6.1)
-- ---------------------------------------------------------------------------------------------
create table public.clinic_photos (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  file_id uuid not null unique references public.shop_files (id) on delete restrict,
  position smallint not null check (position between 1 and 8),
  confirmed_at timestamptz not null,
  confirm_version smallint not null default 1 check (confirm_version >= 1),
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete restrict,
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete restrict,
  hidden_reason text,
  removed_at timestamptz,
  purge_requested_at timestamptz,
  purge_claimed_until timestamptz,
  bytes_deleted_at timestamptz,
  constraint clinic_photos_reviewed_ck check ((reviewed_at is null) = (reviewed_by is null)),
  constraint clinic_photos_hidden_ck check ((hidden_at is null and hidden_by is null and hidden_reason is null)
    or (hidden_at is not null and hidden_by is not null and char_length(btrim(hidden_reason)) between 1 and 500)),
  constraint clinic_photos_purge_ck check (bytes_deleted_at is null or purge_requested_at is not null)
);
comment on table public.clinic_photos is 'C11 §6.1: a clinic''s gallery (at most 8 not removed, hidden ones included), over shop_files purpose clinic_photo. Public at once for listed clinics while not hidden, removed or purged. Rows are tombstones (no delete). Written only by definer functions; no API role has any privilege.';
comment on column public.clinic_photos.confirmed_at is 'When the uploader confirmed (at upload start) that no patients, other people''s faces or documents are visible; wording version in confirm_version.';
comment on column public.clinic_photos.hidden_reason is 'Staff reason shown to the clinic. Never copied into the audit.';
create index clinic_photos_partner_idx on public.clinic_photos (partner_id);
create index clinic_photos_order_idx on public.clinic_photos (partner_id, position, created_at) where removed_at is null;
create index clinic_photos_purge_idx on public.clinic_photos (purge_requested_at) where bytes_deleted_at is null and purge_requested_at is not null;
create index clinic_photos_unreviewed_idx on public.clinic_photos (created_at) where reviewed_at is null and removed_at is null;
create index clinic_photos_created_by_idx on public.clinic_photos (created_by);
create index clinic_photos_reviewed_by_idx on public.clinic_photos (reviewed_by);
create index clinic_photos_hidden_by_idx on public.clinic_photos (hidden_by);
alter table public.clinic_photos enable row level security;
revoke all on public.clinic_photos from public, anon, authenticated, service_role;

create function public.clinic_photos_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.shop_files f where f.id = new.file_id and f.partner_id = new.partner_id
                 and f.purpose = 'clinic_photo') then
    raise exception 'invalid_field:file_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id, new.file_id, new.confirmed_at, new.confirm_version, new.created_by, new.created_at)
     is distinct from (old.partner_id, old.file_id, old.confirmed_at, old.confirm_version, old.created_by, old.created_at) then
    raise exception 'invalid_field:file_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and ((old.removed_at is not null and new.removed_at is null)
     or (old.bytes_deleted_at is not null and new.bytes_deleted_at is null)
     or (old.purge_requested_at is not null and new.purge_requested_at is null)) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.clinic_photos_validate() from public, anon, authenticated, service_role;
create trigger clinic_photos_validate before insert or update on public.clinic_photos
  for each row execute function public.clinic_photos_validate();
create trigger clinic_photos_updated_at before update on public.clinic_photos
  for each row execute function public.set_updated_at();
create trigger clinic_photos_no_delete before delete on public.clinic_photos
  for each row execute function public.reject_mutation();
create trigger clinic_photos_no_truncate before truncate on public.clinic_photos
  for each statement execute function public.reject_mutation();
-- Closed clinics cannot add photos; removal and staff hide still work (privacy first).
create trigger clinic_photos_closed_guard before insert on public.clinic_photos
  for each row execute function public.clinic_closed_guard('partner_id');

-- Visible to patients: not removed, hidden or purged, and the stored object is intact.
create function public.clinic_photo_visible(p_photo public.clinic_photos)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_photo.removed_at is null and p_photo.hidden_at is null and p_photo.bytes_deleted_at is null
     and public.shop_file_intact(p_photo.file_id);
$$;
revoke execute on function public.clinic_photo_visible(public.clinic_photos) from public, anon, authenticated, service_role;

-- Renumbers the not-removed photos of a clinic 1..n in (position, created_at) order. Call under the partner lock.
create function public.clinic_photos_compact(p_partner uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.clinic_photos c set position = x.n
  from (select id, row_number() over (order by position, created_at, id) as n
        from public.clinic_photos where partner_id = p_partner and removed_at is null) x
  where c.id = x.id and c.position <> x.n;
$$;
revoke execute on function public.clinic_photos_compact(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Photos: clinic (§6.2). Owners and clinic admins only (clinic_member_lock / clinic_member_access).
-- ---------------------------------------------------------------------------------------------
create function public.start_clinic_photo(p_workspace uuid, p_size integer, p_confirmed boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_expires timestamptz;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if p_confirmed is not true then
    raise exception 'confirm_required' using errcode = 'P0001';
  end if;
  if p_size is null or p_size < 1 or p_size > 2097152 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '1 hour')
     >= public.shop_setting('partner_max_uploads_per_hour', 20)
     or (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.shop_setting('partner_max_uploads_per_day', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.clinic_photos where partner_id = v_partner and removed_at is null) >= 8 then
    raise exception 'too_many_photos' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where partner_id = v_partner and purpose = 'clinic_photo'
      and state = 'pending_check' and deleted_at is null and pending_expires_at > now()) >= 3 then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_path := v_uid::text || '/' || v_id::text || '.jpg';
  v_expires := now() + make_interval(hours => public.shop_setting('partner_pending_upload_hours', 3));
  insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, v_partner, v_uid, 'clinic_photo', v_path, 'image/jpeg', p_size, v_expires);
  perform public.write_audit(v_uid, 'shop_file.upload_started', 'shop_file', v_id, jsonb_build_object('doc_type', 'clinic_photo'));
  return jsonb_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$$;
comment on function public.start_clinic_photo(uuid, integer, boolean) is 'C11 §6.2: an active clinic owner or admin, having confirmed the content rule, starts a photo upload (JPEG, 1 B to 2 MB, resized in the browser) into the private bucket. Refuses at 8 photos (hidden included) or 3 pending uploads; same upload caps as shop files.';

create function public.finalize_clinic_photo(p_workspace uuid, p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_file public.shop_files%rowtype;
  v_mime text;
  v_size bigint;
  v_version text;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  select * into v_file from public.shop_files
  where id = p_file and partner_id = v_partner and owner_user_id = v_uid and purpose = 'clinic_photo' for update;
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
  if v_mime is distinct from 'image/jpeg' or v_size is null or v_size < 1 or v_size > 2097152 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  update public.shop_files set state = 'uploaded', size_bytes = v_size, object_version = v_version, uploaded_at = now()
  where id = p_file;
  perform public.write_audit(v_uid, 'shop_file.uploaded', 'shop_file', p_file, jsonb_build_object('doc_type', 'clinic_photo'));
end;
$$;
comment on function public.finalize_clinic_photo(uuid, uuid) is 'C11 §6.2: the uploader confirms a photo upload (object exists, declared JPEG, 1 B to 2 MB). Creates no visible photo: the partner server checks the bytes, then calls add_clinic_photo. Idempotent once uploaded.';

create function public.add_clinic_photo(p_workspace uuid, p_file uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_file public.shop_files%rowtype;
  v_id uuid;
  v_count integer;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  select * into v_file from public.shop_files
  where id = p_file and partner_id = v_partner and owner_user_id = v_uid and purpose = 'clinic_photo' for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select id into v_id from public.clinic_photos where file_id = p_file;
  if v_id is not null then
    return v_id;
  end if;
  if v_file.deleted_at is not null then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  if v_file.state <> 'uploaded' or not public.shop_file_intact(p_file) then
    raise exception 'upload_missing' using errcode = 'P0001';
  end if;
  perform public.clinic_photos_compact(v_partner);
  select count(*) into v_count from public.clinic_photos where partner_id = v_partner and removed_at is null;
  if v_count >= 8 then
    raise exception 'too_many_photos' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  -- The confirmation was given at upload start (start_clinic_photo refuses without it).
  insert into public.clinic_photos (partner_id, file_id, position, confirmed_at, created_by)
  values (v_partner, p_file, v_count + 1, v_file.created_at, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'clinic_profile.photo_added', 'partner', v_partner, jsonb_build_object('photo', v_id));
  return v_id;
end;
$$;
comment on function public.add_clinic_photo(uuid, uuid) is 'C11 §6.2: after the partner server checked the bytes, the uploader adds an uploaded, intact photo file to the gallery (last place). Public at once if the clinic is listed. Idempotent per file.';

create function public.discard_clinic_photo(p_workspace uuid, p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_file public.shop_files%rowtype;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  select * into v_file from public.shop_files where id = p_file and partner_id = v_partner and purpose = 'clinic_photo' for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.deleted_at is not null then
    return;
  end if;
  if exists (select 1 from public.clinic_photos where file_id = p_file) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.shop_files set deleted_at = now() where id = p_file;
  perform public.write_audit((select auth.uid()), 'shop_file.discarded', 'shop_file', p_file, jsonb_build_object('doc_type', 'clinic_photo'));
end;
$$;
comment on function public.discard_clinic_photo(uuid, uuid) is 'C11 §6.2: discards a photo upload that never became a gallery photo (failed byte check, or no slot left).';

create function public.remove_clinic_photo(p_workspace uuid, p_photo uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_row public.clinic_photos%rowtype;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  select * into v_row from public.clinic_photos where id = p_photo and partner_id = v_partner for update;
  if v_row.id is null or v_row.removed_at is not null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  update public.clinic_photos set removed_at = now(), purge_requested_at = coalesce(purge_requested_at, now())
  where id = p_photo;
  perform public.clinic_photos_compact(v_partner);
  perform public.write_audit(v_uid, 'clinic_profile.photo_removed', 'partner', v_partner, jsonb_build_object('photo', p_photo));
end;
$$;
comment on function public.remove_clinic_photo(uuid, uuid) is 'C11 §6.2: an active owner or clinic admin removes a photo (hidden ones too, freeing the slot). The bytes are deleted by the purge job.';

create function public.move_clinic_photo(p_workspace uuid, p_photo uuid, p_direction text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_partner uuid;
  v_row public.clinic_photos%rowtype;
  v_other public.clinic_photos%rowtype;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if p_direction is null or p_direction not in ('earlier', 'later') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.clinic_photos_compact(v_partner);
  select * into v_row from public.clinic_photos where id = p_photo and partner_id = v_partner and removed_at is null for update;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_other from public.clinic_photos
  where partner_id = v_partner and removed_at is null
    and position = v_row.position + case when p_direction = 'earlier' then -1 else 1 end
  for update;
  if v_other.id is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  -- No unique index on position, so two single-row updates are safe under the partner lock.
  update public.clinic_photos set position = v_other.position where id = v_row.id;
  update public.clinic_photos set position = v_row.position where id = v_other.id;
  perform public.write_audit(v_uid, 'clinic_profile.photo_moved', 'partner', v_partner, jsonb_build_object('photo', p_photo));
end;
$$;
comment on function public.move_clinic_photo(uuid, uuid, text) is 'C11 §6.2: moves a photo one place earlier or later (swaps with its neighbour); invalid_transition at either end.';

create function public.my_clinic_photos(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', c.id, 'position', c.position,
            'hidden', c.hidden_at is not null,
            'hidden_reason', c.hidden_reason,
            'available', c.hidden_at is null and c.bytes_deleted_at is null and public.shop_file_intact(c.file_id),
            'created_at', c.created_at)
          order by c.position, c.created_at), '[]'::jsonb)
          from public.clinic_photos c where c.partner_id = v_p.id and c.removed_at is null);
end;
$$;
comment on function public.my_clinic_photos(uuid) is 'C11 §6.2: the clinic''s gallery for its owner and clinic admins, in order, hidden photos included with the HCQ reason (their image is never served to the clinic).';

create function public.my_clinic_photo_file(p_workspace uuid, p_photo uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return (select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime)
          from public.clinic_photos c join public.shop_files f on f.id = c.file_id
          where c.id = p_photo and c.partner_id = v_p.id and public.clinic_photo_visible(c));
end;
$$;
comment on function public.my_clinic_photo_file(uuid, uuid) is 'C11 §6.3: for the partner photo route: storage path and MIME of one not hidden, not removed, intact photo of the caller''s clinic, else null.';

-- Storage read for the partner route (member session): owner or clinic admin of the clinic, the file is an uploaded
-- clinic photo, and it is not on a hidden, removed or purged row. Additive policy: other files are unchanged.
create function public.clinic_photo_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_files f
    join public.partners p on p.id = f.partner_id and p.partner_type = 'clinic'
    join public.partner_members m on m.partner_id = p.id
    where f.storage_path = p_name and f.purpose = 'clinic_photo' and f.deleted_at is null and f.state = 'uploaded'
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'clinic_admin')
      and not exists (select 1 from public.clinic_photos c where c.file_id = f.id
                      and (c.hidden_at is not null or c.removed_at is not null or c.bytes_deleted_at is not null))
  );
$$;
comment on function public.clinic_photo_readable(text) is 'C11 storage policy helper: the object is an uploaded clinic photo of a clinic the caller is an active owner or clinic admin of, and not hidden, removed or purged.';
revoke execute on function public.clinic_photo_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.clinic_photo_readable(text) to authenticated;

create policy clinic_photo_read_member
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.clinic_photo_readable(name));

-- ---------------------------------------------------------------------------------------------
-- Photos and tags: HCQ (§5.5, §6.2, §6.6). Reasons stay in the rows, never in the audit.
-- ---------------------------------------------------------------------------------------------
create function public.admin_open_clinic_photo(p_photo uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.clinic_photos%rowtype;
  v_file public.shop_files%rowtype;
begin
  select * into v_row from public.clinic_photos where id = p_photo;
  if v_row.id is null then
    perform public.staff_require('partner.clinic.read');
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v_row.partner_id, 'read');
  select * into v_file from public.shop_files where id = v_row.file_id;
  if v_row.bytes_deleted_at is not null or not public.shop_file_intact(v_file.id) then
    raise exception 'file_unavailable' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened', 'shop_file.opened'], 'staff_document_opens_per_hour', 120);
  perform public.write_audit(v_uid, 'shop_file.opened', 'shop_file', v_file.id, jsonb_build_object('doc_type', 'clinic_photo'));
  return v_file.storage_path;
end;
$$;
comment on function public.admin_open_clinic_photo(uuid) is 'C11 §6.2 (Q1 b): partner.clinic.read opens one clinic photo (hidden ones too, until purged): audited shop_file.opened, which the staff storage read requires; returns the storage path for a 60 s signed link.';

create function public.admin_mark_clinic_photos_reviewed(p_partner uuid, p_ids uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  if p_ids is null or cardinality(p_ids) not between 1 and 50 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_profile.photos_reviewed', 'clinic_profile.photo_hidden',
    'clinic_profile.photo_unhidden', 'clinic_profile.tag_removed'], 'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  update public.clinic_photos set reviewed_at = now(), reviewed_by = v_uid
  where partner_id = p_partner and id = any (p_ids) and reviewed_at is null and removed_at is null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform public.write_audit(v_uid, 'clinic_profile.photos_reviewed', 'partner', p_partner, jsonb_build_object('count', v_count));
  end if;
  return v_count;
end;
$$;
comment on function public.admin_mark_clinic_photos_reviewed(uuid, uuid[]) is 'C11 §6.6: partner.clinic.decide (not for their own clinic) marks up to 50 photos of one clinic as looked at, which clears its staff alert. Returns how many changed.';

create function public.admin_hide_clinic_photo(p_photo uuid, p_reason text, p_delete boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.clinic_photos%rowtype;
  v_first boolean;
begin
  select * into v_row from public.clinic_photos where id = p_photo;
  if v_row.id is null then
    perform public.staff_require('partner.clinic.decide');
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v_row.partner_id, 'decide');
  if p_delete is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_profile.photos_reviewed', 'clinic_profile.photo_hidden',
    'clinic_profile.photo_unhidden', 'clinic_profile.tag_removed'], 'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(v_row.partner_id);
  select * into v_row from public.clinic_photos where id = p_photo for update;
  if v_row.removed_at is not null or v_row.bytes_deleted_at is not null
     or (v_row.hidden_at is not null and (not p_delete or v_row.purge_requested_at is not null)) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_first := v_row.hidden_at is null;
  update public.clinic_photos set
    hidden_at = coalesce(hidden_at, now()), hidden_by = coalesce(hidden_by, v_uid),
    hidden_reason = coalesce(hidden_reason, btrim(p_reason)),
    reviewed_at = coalesce(reviewed_at, now()), reviewed_by = coalesce(reviewed_by, v_uid),
    purge_requested_at = case when p_delete then coalesce(purge_requested_at, now()) else purge_requested_at end
  where id = p_photo;
  perform public.write_audit(v_uid, 'clinic_profile.photo_hidden', 'partner', v_row.partner_id,
    jsonb_build_object('photo', p_photo, 'deleted', p_delete));
  if v_first then
    perform public.clinic_lifecycle_notify(v_row.partner_id, 'clinic_photo_hidden');
  end if;
end;
$$;
comment on function public.admin_hide_clinic_photo(uuid, text, boolean) is 'C11 §6.2: partner.clinic.decide (not for their own clinic) hides a photo with a reason shown to the clinic; with p_delete its bytes are also purged (no unhide). A hidden photo can be upgraded to deleted. Notifies owners and clinic admins on the first hide.';

create function public.admin_unhide_clinic_photo(p_photo uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.clinic_photos%rowtype;
begin
  select * into v_row from public.clinic_photos where id = p_photo;
  if v_row.id is null then
    perform public.staff_require('partner.clinic.decide');
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v_row.partner_id, 'decide');
  perform public.staff_action_cap(array['clinic_profile.photos_reviewed', 'clinic_profile.photo_hidden',
    'clinic_profile.photo_unhidden', 'clinic_profile.tag_removed'], 'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(v_row.partner_id);
  select * into v_row from public.clinic_photos where id = p_photo for update;
  if v_row.hidden_at is null or v_row.removed_at is not null or v_row.purge_requested_at is not null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.clinic_photos set hidden_at = null, hidden_by = null, hidden_reason = null where id = p_photo;
  perform public.write_audit(v_uid, 'clinic_profile.photo_unhidden', 'partner', v_row.partner_id, jsonb_build_object('photo', p_photo));
end;
$$;
comment on function public.admin_unhide_clinic_photo(uuid) is 'C11 §6.2: partner.clinic.decide shows a hidden photo again (not once removed or marked for deletion). No notice.';

create function public.admin_remove_clinic_custom_tag(p_partner uuid, p_group text, p_tag text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_c public.clinic_profiles%rowtype;
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  if p_group is null or p_group not in ('facilities', 'accessibility') or p_tag is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_profile.photos_reviewed', 'clinic_profile.photo_hidden',
    'clinic_profile.photo_unhidden', 'clinic_profile.tag_removed'], 'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  select * into v_c from public.clinic_profiles where partner_id = p_partner for update;
  if v_c.partner_id is null or not (p_tag = any (case p_group when 'facilities' then v_c.custom_facilities
                                                   else v_c.custom_accessibility end)) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_group = 'facilities' then
    update public.clinic_profiles set custom_facilities = array_remove(custom_facilities, p_tag), updated_at = now()
    where partner_id = p_partner;
  else
    update public.clinic_profiles set custom_accessibility = array_remove(custom_accessibility, p_tag), updated_at = now()
    where partner_id = p_partner;
  end if;
  insert into public.clinic_tag_removals (partner_id, tag_group, tag, reason, removed_by)
  values (p_partner, p_group, p_tag, btrim(p_reason), v_uid);
  perform public.write_audit(v_uid, 'clinic_profile.tag_removed', 'partner', p_partner, jsonb_build_object('group', p_group));
  perform public.clinic_lifecycle_notify(p_partner, 'clinic_custom_tag_removed');
end;
$$;
comment on function public.admin_remove_clinic_custom_tag(uuid, text, text, text) is 'C11 §5.5: partner.clinic.decide (not for their own clinic) removes one custom tag (exact text) with a reason shown to the clinic. Audit holds the group only; notifies owners and clinic admins.';

-- ---------------------------------------------------------------------------------------------
-- Public and the purge job (service_role only)
-- ---------------------------------------------------------------------------------------------
create function public.directory_clinic_photo(p_reference text, p_photo uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime)
  from public.partner_listings l
  join public.partners p on p.application_id = l.application_id and p.partner_type = 'clinic'
  join public.clinic_photos c on c.partner_id = p.id and c.id = p_photo
  join public.shop_files f on f.id = c.file_id
  where l.reference = p_reference and l.partner_type = 'clinic'
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
    and public.clinic_photo_visible(c);
$$;
comment on function public.directory_clinic_photo(text, uuid) is 'C11 §6.3: public read for the web server (service_role only): storage path and MIME of a visible photo of a listed clinic, else null.';

create function public.claim_clinic_photo_purge(p_limit integer)
returns table (photo_id uuid, storage_path text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return query
    with c as (
      select x.id from public.clinic_photos x
      where x.purge_requested_at is not null and x.bytes_deleted_at is null
        and (x.purge_claimed_until is null or x.purge_claimed_until < now())
      order by x.purge_requested_at
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
      for update skip locked
    )
    update public.clinic_photos p set purge_claimed_until = now() + interval '5 minutes'
    from c, public.shop_files f
    where p.id = c.id and f.id = p.file_id
    returning p.id, f.storage_path;
end;
$$;
comment on function public.claim_clinic_photo_purge(integer) is 'C11 §6.2: the purge job leases up to p_limit photos whose bytes must be deleted (removed, or hidden and deleted) for 5 minutes and gets their storage paths.';

create function public.complete_clinic_photo_purge(p_photo uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.clinic_photos%rowtype;
begin
  update public.clinic_photos set bytes_deleted_at = now(), purge_claimed_until = null
  where id = p_photo and purge_requested_at is not null and bytes_deleted_at is null
  returning * into v_row;
  if v_row.id is null then
    return;
  end if;
  update public.shop_files set deleted_at = coalesce(deleted_at, now()) where id = v_row.file_id;
  perform public.write_audit(null, 'shop_file.purged', 'shop_file', v_row.file_id, jsonb_build_object('doc_type', 'clinic_photo'));
end;
$$;
comment on function public.complete_clinic_photo_purge(uuid) is 'C11 §6.2: the purge job records that a photo''s storage object was deleted. Idempotent.';

-- ---------------------------------------------------------------------------------------------
-- Replaced functions (latest bodies, C11 additions marked)
-- ---------------------------------------------------------------------------------------------
create or replace function public.save_clinic_profile(p_workspace uuid, p_fields jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_c public.clinic_profiles%rowtype;
  v_keys text[];
  v_text text;
  v_cf text[];  -- C11
  v_ca text[];  -- C11
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select array_agg(k order by k) into v_keys from jsonb_object_keys(p_fields) k;
  if v_keys is null or not (v_keys <@ array['accessibility', 'appointment_instructions', 'custom_accessibility', 'custom_facilities', 'description', 'email',
                                  'facilities']) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  -- C11 §5.2: custom tags are checked before anything changes (invalid_field:custom_<group>).
  if p_fields ? 'custom_facilities' then
    v_cf := public.clinic_tags_clean('facilities', p_fields -> 'custom_facilities');
  end if;
  if p_fields ? 'custom_accessibility' then
    v_ca := public.clinic_tags_clean('accessibility', p_fields -> 'custom_accessibility');
  end if;
  perform public.partner_lock(v_p.id);
  select * into v_c from public.clinic_profiles where partner_id = v_p.id for update;
  begin
    foreach v_text in array array['description', 'appointment_instructions', 'email'] loop
      if p_fields ? v_text and jsonb_typeof(p_fields -> v_text) not in ('string', 'null') then
        raise exception 'invalid_input' using errcode = 'P0001';
      end if;
    end loop;
    foreach v_text in array array['facilities', 'accessibility'] loop
      if p_fields ? v_text and (jsonb_typeof(p_fields -> v_text) <> 'array'
         or exists (select 1 from jsonb_array_elements(p_fields -> v_text) e where jsonb_typeof(e) <> 'string')) then
        raise exception 'invalid_input' using errcode = 'P0001';
      end if;
    end loop;
    update public.clinic_profiles set
      description = case when p_fields ? 'description' then nullif(btrim(coalesce(p_fields ->> 'description', '')), '') else description end,
      appointment_instructions = case when p_fields ? 'appointment_instructions'
        then nullif(btrim(coalesce(p_fields ->> 'appointment_instructions', '')), '') else appointment_instructions end,
      email = case when p_fields ? 'email' then nullif(lower(btrim(coalesce(p_fields ->> 'email', ''))), '') else email end,
      facilities = case when p_fields ? 'facilities'
        then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(p_fields -> 'facilities') e), '{}') else facilities end,
      accessibility = case when p_fields ? 'accessibility'
        then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(p_fields -> 'accessibility') e), '{}') else accessibility end,
      custom_facilities = case when p_fields ? 'custom_facilities' then v_cf else custom_facilities end,  -- C11
      custom_accessibility = case when p_fields ? 'custom_accessibility' then v_ca else custom_accessibility end,  -- C11
      updated_at = now(),
      updated_by = v_uid
    where partner_id = v_p.id;
  exception when check_violation then
    raise exception 'invalid_input' using errcode = 'P0001';
  end;
  perform public.write_audit(v_uid, 'clinic_profile.saved', 'partner', v_p.id, jsonb_build_object('fields', to_jsonb(v_keys)));
end;
$$;
comment on function public.save_clinic_profile(uuid, jsonb) is 'C2a §6.4, C11: an active owner or clinic admin saves the clinic profile fields present in p_fields (absent kept; null or empty clears), including custom tags (clinic_tags_clean). Audit clinic_profile.saved with field names only.';

CREATE OR REPLACE FUNCTION public.my_clinic_profile(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_c public.clinic_profiles%rowtype;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_c from public.clinic_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'reference', v_p.reference,
    'role', public.clinic_member_role(p_workspace),
    'name', coalesce(v_c.display_name, v_a.business_name),
    'phone', coalesce(v_c.main_phone, v_a.business_mobile),
    'address', concat_ws(', ', nullif(btrim(v_a.address_line1), ''), nullif(btrim(v_a.address_line2), ''),
                         nullif(btrim(v_a.city), ''), nullif(btrim(v_a.pincode), '')),
    'description', v_c.description,
    'email', v_c.email,
    'facilities', to_jsonb(coalesce(v_c.facilities, '{}')),
    'accessibility', to_jsonb(coalesce(v_c.accessibility, '{}')),
    'appointment_instructions', v_c.appointment_instructions,
    'custom_facilities', to_jsonb(coalesce(v_c.custom_facilities, '{}')),  -- C11
    'custom_accessibility', to_jsonb(coalesce(v_c.custom_accessibility, '{}')),  -- C11
    'tag_removals', (select coalesce(jsonb_agg(jsonb_build_object('group', t.tag_group, 'tag', t.tag, 'reason', t.reason,  -- C11
                       'removed_at', t.created_at) order by t.created_at desc), '[]'::jsonb)
                     from public.clinic_tag_removals t where t.partner_id = v_p.id and t.created_at > now() - interval '30 days'),
    'updated_at', v_c.updated_at,
    'licence', public.clinic_licence_json(v_p.id),  -- C2b-2
    'logo', case when v_c.logo_file_id is not null and public.shop_file_intact(v_c.logo_file_id)  -- C2b-3c
                 then jsonb_build_object('file_id', v_c.logo_file_id, 'version', left(v_c.logo_file_id::text, 8)) end,
    'lifecycle', public.clinic_lifecycle_json(v_p.id),  -- C10a
    'review', jsonb_build_object('state', v_p.profile_state,  -- C2b-3b
      'reason', case when v_p.profile_state = 'changes_requested' then v_p.state_reason end,
      'submitted_at', v_p.submitted_at, 'missing', to_jsonb(public.clinic_checklist(v_p.id))),
    'address_parts', jsonb_build_object('line1', v_a.address_line1, 'line2', v_a.address_line2, 'landmark', v_a.landmark,  -- C2b-3a
      'city', v_a.city, 'state_code', v_a.state_code, 'pincode', v_a.pincode),
    'pin', (select jsonb_build_object('lat', l.lat, 'lng', l.lng) from public.partner_listings l
            where l.application_id = v_p.application_id and l.lat is not null),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at,
                  'decision_reason', case when r.status = 'rejected' then r.decision_reason end)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from (select * from public.clinic_change_requests x where x.partner_id = v_p.id
                      and (x.status = 'pending' or x.id in (select y.id from public.clinic_change_requests y
                        where y.partner_id = v_p.id and y.status <> 'pending' order by y.decided_at desc limit 5))) r));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_clinic_get(p_partner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_c public.clinic_profiles%rowtype;
begin
  v_p := public.clinic_staff_record(p_partner, 'read');
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_c from public.clinic_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'id', v_p.id, 'workspace_id', v_a.id, 'reference', v_p.reference,
    'name', coalesce(v_c.display_name, v_a.business_name), 'phone', coalesce(v_c.main_phone, v_a.business_mobile),
    'application_name', v_a.business_name, 'application_status', v_a.status,
    'city', v_a.city, 'description', v_c.description,
    'facilities', to_jsonb(coalesce(v_c.facilities, '{}')), 'accessibility', to_jsonb(coalesce(v_c.accessibility, '{}')),  -- C11
    'custom_facilities', to_jsonb(coalesce(v_c.custom_facilities, '{}')),  -- C11
    'custom_accessibility', to_jsonb(coalesce(v_c.custom_accessibility, '{}')),  -- C11
    'licence', public.clinic_licence_json(v_p.id),
    'logo', case when v_c.logo_file_id is not null then jsonb_build_object('file_id', v_c.logo_file_id) end,  -- C2b-3c
    'lifecycle', public.clinic_lifecycle_json(v_p.id),  -- C10a
    'owner_transfer', public.clinic_owner_transfer_json(v_p.id),  -- C10b
    'transfer_candidates', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', pr.full_name) order by pr.full_name, m.user_id), '[]'::jsonb)
      from public.partner_members m left join public.profiles pr on pr.id = m.user_id
      where m.partner_id = v_p.id and m.role = 'clinic_admin' and m.status = 'active'),  -- C10b
    'review', jsonb_build_object('state', v_p.profile_state, 'reason', v_p.state_reason,  -- C2b-3b
      'submitted_at', v_p.submitted_at, 'missing', to_jsonb(public.clinic_checklist(v_p.id))),
    'can_decide', public.has_permission('partner.clinic.decide') and v_p.owner_user_id <> (select auth.uid())
                  and not exists (select 1 from public.partner_members m where m.partner_id = v_p.id
                                  and m.user_id = (select auth.uid()) and m.status = 'active'),
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests d
                                        where d.account_id = v_p.owner_user_id and d.status = 'requested' and d.cancelled_at is null),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.full_name, 'role', m.role, 'status', m.status)
               order by (m.role = 'owner') desc, m.created_at), '[]'::jsonb)
             from public.partner_members m left join public.profiles pr on pr.id = m.user_id
             where m.partner_id = v_p.id and m.status in ('active', 'invited')),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'current', public.clinic_current_value(v_p.id, r.kind),
                  'status', r.status, 'requested_at', r.requested_at, 'requested_by', rp.full_name,
                  'decided_at', r.decided_at, 'decided_by', ds.display_name, 'decision_reason', r.decision_reason)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from public.clinic_change_requests r
                left join public.profiles rp on rp.id = r.requested_by
                left join public.staff_members ds on ds.user_id = r.decided_by
                where r.partner_id = v_p.id))
  || jsonb_build_object(  -- C11 §5.5, §6.6
    'tag_removals', (select coalesce(jsonb_agg(jsonb_build_object('group', t.tag_group, 'tag', t.tag, 'reason', t.reason,
                       'removed_at', t.created_at, 'removed_by', s.display_name) order by t.created_at desc), '[]'::jsonb)
                     from public.clinic_tag_removals t left join public.staff_members s on s.user_id = t.removed_by
                     where t.partner_id = v_p.id),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position,
                 'state', case when c.bytes_deleted_at is not null then 'deleted' when c.removed_at is not null then 'removed'
                               when c.hidden_at is not null and c.purge_requested_at is not null then 'deleting'
                               when c.hidden_at is not null then 'hidden' when c.reviewed_at is null then 'new' else 'reviewed' end,
                 'uploaded_by', pr.full_name, 'created_at', c.created_at, 'reviewed_at', c.reviewed_at,
                 'hidden_at', c.hidden_at, 'hidden_reason', c.hidden_reason, 'removed_at', c.removed_at)
                 order by (c.removed_at is null) desc, c.position, c.created_at), '[]'::jsonb)
               from public.clinic_photos c left join public.profiles pr on pr.id = c.created_by
               where c.partner_id = v_p.id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.directory_row(p_application uuid, p_detail boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'has_hours', coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(v_week)), false),
      'logo', case when v_s.logo_file_id is not null and public.shop_file_intact(v_s.logo_file_id)
                   then left(v_s.logo_file_id::text, 8) end);  -- S-UI1c: cache key of the approved logo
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
          'appointment_instructions', v_c.appointment_instructions,
          'custom_facilities', case when cardinality(v_c.custom_facilities) > 0 then to_jsonb(v_c.custom_facilities) end,  -- C11
          'custom_accessibility', case when cardinality(v_c.custom_accessibility) > 0 then to_jsonb(v_c.custom_accessibility) end,  -- C11
          'photos', (select jsonb_agg(jsonb_build_object('id', ph.id) order by ph.position, ph.created_at)  -- C11: visible only
                     from public.clinic_photos ph where ph.partner_id = v_clinic and public.clinic_photo_visible(ph)));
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
    -- BP0a B2 (Q-D3): where patients can see this doctor: the cities of their live, listed clinics (at most 3), else
    -- the registration city ('registered'); online-only doctors show no place. 'city' stays for older web builds.
    v_out := v_out || (
      select jsonb_build_object(
        'clinic_cities', case when (v_a.type_details ->> 'consult_mode') <> 'online' and count(*) > 0
                              then jsonb_agg(z.city order by z.city) end,
        'location', case when (v_a.type_details ->> 'consult_mode') = 'online' then 'online'
                         when count(*) > 0 then 'clinics' else 'registered' end)
      from (select distinct ca.city
            from public.partners dp
            join public.clinic_doctor_links l on l.doctor_id = dp.id and l.state = 'active'
            join public.partners cp on cp.id = l.clinic_id
            join public.partner_applications ca on ca.id = cp.application_id
            where dp.application_id = p_application and dp.partner_type = 'independent_doctor'
              and not public.clinic_visits_off(l.id)
              and public.dsched_mode_ok(dp.id, false)
              and cardinality(public.partner_listing_reasons(cp.application_id)) = 0
              and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)
            order by ca.city
            limit 3) z);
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
$function$;
comment on function public.directory_row(uuid, boolean) is 'Internal (L1 §3, C2b-1, C11): the public payload of one listing (list row, or details when p_detail). Clinic details add the clinic''s own profile, custom tags and visible photo ids. Never owner, PAN, GSTIN, email, registration number, documents or staff data; doctors never get address, phone or coordinates; coordinates only for a confirmed current pin; nulls omitted.';

CREATE OR REPLACE FUNCTION public.shop_files_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.storage_path !~ ('^' || new.owner_user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$') then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if not (new.declared_mime = any (case new.purpose when 'logo' then array['image/jpeg', 'image/png']
                                    when 'agreement' then array['application/pdf']  -- C3b-2
                                    when 'clinic_photo' then array['image/jpeg']  -- C11: resized in the browser
                                    else array['application/pdf', 'image/jpeg', 'image/png'] end)) then
    raise exception 'invalid_field:declared_mime' using errcode = '22023';
  end if;
  if new.purpose = 'agreement' and new.storage_path !~ '\.pdf$' then  -- C3b-2
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if new.purpose = 'clinic_photo' and new.storage_path !~ '\.jpg$' then  -- C11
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
$function$;

CREATE OR REPLACE FUNCTION public.my_staff_alerts(p_limit integer DEFAULT 50)
 RETURNS TABLE(kind text, partner_id uuid, ref_id uuid, shop_name text, reference text, change_kind shop_change_kind, since timestamp with time zone, is_new boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_senior boolean;
  v_seen timestamptz;
  v_shop boolean := public.has_permission('partner.shop.decide');
  v_clinic boolean := public.has_permission('partner.clinic.decide');  -- C11
begin
  if v_uid is null or not (v_shop or v_clinic) then
    return;
  end if;
  v_senior := public.shop_is_senior();
  select m.seen_at into v_seen from public.staff_alert_marks m where m.staff_user_id = v_uid;
  return query
    with live as (
      select p.id, p.reference, p.profile_state, p.submitted_at, p.escalated_at, s.display_name
      from public.partners p
      join public.partner_applications a on a.id = p.application_id and a.status = 'approved'
      join public.shop_profiles s on s.partner_id = p.id
      where v_shop and p.partner_type = 'shop' and p.owner_user_id <> v_uid
    ), items as (
      select case when r.escalated_at is null then 'change_requested' else 'change_escalated' end as k,
             l.id as pid, r.id as rid, l.display_name, l.reference, r.kind as ck,
             coalesce(r.escalated_at, r.created_at) as at
      from public.shop_change_requests r join live l on l.id = r.partner_id
      where r.status = 'pending' and (r.escalated_at is null or v_senior)
      union all
      select case when l.escalated_at is null then 'profile_submitted' else 'profile_escalated' end,
             l.id, null::uuid, l.display_name, l.reference, null::public.shop_change_kind,
             coalesce(l.escalated_at, l.submitted_at)
      from live l
      where l.profile_state = 'in_review' and (l.escalated_at is null or v_senior)
      union all
      -- C11 §6.6: one row per clinic with visible photos no one has looked at yet (never the caller's own clinic).
      select 'clinic_photos_new', p.id, null::uuid, coalesce(max(c.display_name), max(a.business_name)), p.reference,
             null::public.shop_change_kind, max(ph.created_at)
      from public.clinic_photos ph
      join public.partners p on p.id = ph.partner_id and p.partner_type = 'clinic'
      join public.partner_applications a on a.id = p.application_id and a.status = 'approved'
      left join public.clinic_profiles c on c.partner_id = p.id
      where v_clinic and ph.reviewed_at is null and ph.removed_at is null and ph.hidden_at is null
        and p.owner_user_id <> v_uid
        and not exists (select 1 from public.partner_members m where m.partner_id = p.id and m.user_id = v_uid and m.status = 'active')
      group by p.id, p.reference
    )
    select i.k, i.pid, i.rid, i.display_name, i.reference, i.ck, i.at,
           i.at > coalesce(v_seen, '-infinity'::timestamptz)
    from items i
    order by i.at desc, i.pid, i.rid nulls first
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$function$;
comment on function public.my_staff_alerts(integer) is 'P2 §4.5 (E6), C11 §6.6: open work the caller can act on: shop change requests and profiles in review (partner.shop.decide; escalated ones for senior reviewers only), and clinics with unreviewed photos (partner.clinic.decide). Excludes the caller''s own records and suspended shops. Never returns reasons or values.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.start_clinic_photo(uuid, integer, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.finalize_clinic_photo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.add_clinic_photo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.discard_clinic_photo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.remove_clinic_photo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.move_clinic_photo(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_photos(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_photo_file(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_open_clinic_photo(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_mark_clinic_photos_reviewed(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.admin_hide_clinic_photo(uuid, text, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.admin_unhide_clinic_photo(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_remove_clinic_custom_tag(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.directory_clinic_photo(text, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.claim_clinic_photo_purge(integer) from public, anon, authenticated, service_role;
revoke execute on function public.complete_clinic_photo_purge(uuid) from public, anon, authenticated, service_role;
grant execute on function public.start_clinic_photo(uuid, integer, boolean) to authenticated;
grant execute on function public.finalize_clinic_photo(uuid, uuid) to authenticated;
grant execute on function public.add_clinic_photo(uuid, uuid) to authenticated;
grant execute on function public.discard_clinic_photo(uuid, uuid) to authenticated;
grant execute on function public.remove_clinic_photo(uuid, uuid) to authenticated;
grant execute on function public.move_clinic_photo(uuid, uuid, text) to authenticated;
grant execute on function public.my_clinic_photos(uuid) to authenticated;
grant execute on function public.my_clinic_photo_file(uuid, uuid) to authenticated;
grant execute on function public.admin_open_clinic_photo(uuid) to authenticated;
grant execute on function public.admin_mark_clinic_photos_reviewed(uuid, uuid[]) to authenticated;
grant execute on function public.admin_hide_clinic_photo(uuid, text, boolean) to authenticated;
grant execute on function public.admin_unhide_clinic_photo(uuid) to authenticated;
grant execute on function public.admin_remove_clinic_custom_tag(uuid, text, text, text) to authenticated;
grant execute on function public.directory_clinic_photo(text, uuid) to service_role;
grant execute on function public.claim_clinic_photo_purge(integer) to service_role;
grant execute on function public.complete_clinic_photo_purge(uuid) to service_role;
