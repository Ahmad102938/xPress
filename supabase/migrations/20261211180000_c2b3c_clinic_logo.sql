-- C2b-3c clinic logo (docs/specs/clinic-c2b3c-logo.md §5). Logo files reuse shop_files (keyed by the clinic
-- record) in the private bucket; HCQ approves through clinic change requests; only the approved, intact logo
-- of a listed clinic is ever served (directory_logo, service_role only). Replaced (latest bodies):
-- clinic_change_value, clinic_current_value, request_clinic_change, admin_decide_clinic_change,
-- my_clinic_profile, admin_clinic_get, directory_row.

alter table public.clinic_profiles add column logo_file_id uuid references public.shop_files (id) on delete restrict;
alter table public.clinic_change_requests drop constraint clinic_change_requests_kind_check;
alter table public.clinic_change_requests add constraint clinic_change_requests_kind_check
  check (kind in ('name', 'phone', 'licence', 'address', 'logo'));

-- ---------------------------------------------------------------------------------------------
-- Upload (members)
-- ---------------------------------------------------------------------------------------------
create function public.start_clinic_logo(p_workspace uuid, p_mime text, p_size integer)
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
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png') or p_size is null or p_size < 1 or p_size > 2097152 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '1 hour')
     >= public.shop_setting('partner_max_uploads_per_hour', 20)
     or (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.shop_setting('partner_max_uploads_per_day', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where partner_id = v_partner and purpose = 'logo'
      and state = 'pending_check' and deleted_at is null and pending_expires_at > now()) >= 3 then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_path := v_uid::text || '/' || v_id::text || '.' || case p_mime when 'image/jpeg' then 'jpg' else 'png' end;
  v_expires := now() + make_interval(hours => public.shop_setting('partner_pending_upload_hours', 3));
  insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, v_partner, v_uid, 'logo', v_path, p_mime, p_size, v_expires);
  perform public.write_audit(v_uid, 'shop_file.upload_started', 'shop_file', v_id, jsonb_build_object('doc_type', 'logo'));
  return jsonb_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$$;
comment on function public.start_clinic_logo(uuid, text, integer) is 'C2b-3c: an active clinic owner or admin starts a logo upload (JPEG/PNG, up to 2 MB) into the private bucket; same upload caps as shop files.';

create function public.finalize_clinic_logo(p_workspace uuid, p_file uuid)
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
  where id = p_file and partner_id = v_partner and owner_user_id = v_uid and purpose = 'logo' for update;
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
  if v_mime is distinct from v_file.declared_mime or v_size is null or v_size < 1 or v_size > 2097152 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  update public.shop_files set state = 'uploaded', size_bytes = v_size, object_version = v_version, uploaded_at = now()
  where id = p_file;
  perform public.write_audit(v_uid, 'shop_file.uploaded', 'shop_file', p_file, jsonb_build_object('doc_type', 'logo'));
end;
$$;
comment on function public.finalize_clinic_logo(uuid, uuid) is 'C2b-3c: the uploader confirms a clinic logo upload: the object exists with the declared MIME and 1 B to 2 MB. Idempotent once uploaded.';

create function public.discard_clinic_logo(p_workspace uuid, p_file uuid)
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
  select * into v_file from public.shop_files where id = p_file and partner_id = v_partner and purpose = 'logo' for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.deleted_at is not null then
    return;
  end if;
  if exists (select 1 from public.clinic_profiles where logo_file_id = p_file)
     or exists (select 1 from public.clinic_change_requests where kind = 'logo' and status in ('pending', 'approved')
                and proposed ->> 'file_id' = p_file::text) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.shop_files set deleted_at = now() where id = p_file;
  perform public.write_audit((select auth.uid()), 'shop_file.discarded', 'shop_file', p_file, jsonb_build_object('doc_type', 'logo'));
end;
$$;
comment on function public.discard_clinic_logo(uuid, uuid) is 'C2b-3c: an active member discards an unused clinic logo upload (never the current logo or one on a pending/approved request).';

create function public.my_clinic_logo_files(p_workspace uuid)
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
  return jsonb_build_object(
    'current', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path) from public.clinic_profiles c
                join public.shop_files f on f.id = c.logo_file_id
                where c.partner_id = v_p.id and public.shop_file_intact(f.id)),
    'pending', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path) from public.clinic_change_requests r
                join public.shop_files f on f.id = (r.proposed ->> 'file_id')::uuid
                where r.partner_id = v_p.id and r.kind = 'logo' and r.status = 'pending' and public.shop_file_intact(f.id)));
end;
$$;
comment on function public.my_clinic_logo_files(uuid) is 'C2b-3c: for active clinic members: storage paths of the current logo and of a pending logo request, so the partner server can sign 60 s preview links.';

-- Storage read for clinic members: an active owner or clinic admin may read their own clinic's logo files
-- (previews of a logo uploaded by another member). Additive policy: shop files are unchanged.
create function public.clinic_logo_readable(p_name text)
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
    where f.storage_path = p_name and f.purpose = 'logo' and f.deleted_at is null and f.state = 'uploaded'
      and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;
comment on function public.clinic_logo_readable(text) is 'C2b-3c storage policy helper: the object is an uploaded logo file of a clinic the caller is an active member of.';
revoke execute on function public.clinic_logo_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.clinic_logo_readable(text) to authenticated;

create policy clinic_logo_read_member
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.clinic_logo_readable(name));

-- ---------------------------------------------------------------------------------------------
-- Staff and public
-- ---------------------------------------------------------------------------------------------
create function public.admin_open_clinic_logo(p_request uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req public.clinic_change_requests%rowtype;
  v_file public.shop_files%rowtype;
begin
  select * into v_req from public.clinic_change_requests where id = p_request and kind = 'logo';
  if v_req.id is null then
    perform public.staff_require('partner.clinic.read');
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v_req.partner_id, 'read');
  select * into v_file from public.shop_files where id = (v_req.proposed ->> 'file_id')::uuid and partner_id = v_req.partner_id;
  if v_file.id is null or not public.shop_file_intact(v_file.id) then
    raise exception 'file_unavailable' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened', 'shop_file.opened'], 'staff_document_opens_per_hour', 120);
  perform public.write_audit(v_uid, 'shop_file.opened', 'shop_file', v_file.id, jsonb_build_object('doc_type', 'logo'));
  return v_file.storage_path;
end;
$$;
comment on function public.admin_open_clinic_logo(uuid) is 'C2b-3c: partner.clinic.read opens the logo of a clinic logo request (audited shop_file.opened, which the staff storage read requires); returns the storage path for a 60 s signed link.';

create function public.directory_logo(p_reference text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime)
  from public.partner_listings l
  join public.partners p on p.application_id = l.application_id and p.partner_type = 'clinic'
  join public.clinic_profiles c on c.partner_id = p.id
  join public.shop_files f on f.id = c.logo_file_id
  where l.reference = p_reference and l.partner_type = 'clinic'
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
    and public.shop_file_intact(f.id);
$$;
comment on function public.directory_logo(text) is 'C2b-3c: public read for the web server (service_role only): the storage path and declared MIME of the approved, intact logo of a listed clinic, else null.';

create or replace function public.clinic_change_value(p_kind text, p_proposed jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text;
  v_auth text;
  v_exp text;
  v_lat numeric;
  v_lng numeric;
begin
  if p_proposed is null or jsonb_typeof(p_proposed) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_kind = 'name' then
    v_text := regexp_replace(btrim(coalesce(p_proposed ->> 'name', '')), '\s+', ' ', 'g');
    if char_length(v_text) not between 2 and 120 then raise exception 'invalid_field:name' using errcode = '22023'; end if;
    return jsonb_build_object('name', v_text);
  elsif p_kind = 'phone' then
    v_text := regexp_replace(coalesce(p_proposed ->> 'phone', ''), '[\s-]', '', 'g');
    if v_text ~ '^[6-9][0-9]{9}$' then v_text := '+91' || v_text; end if;
    if v_text !~ '^\+91[6-9][0-9]{9}$' then raise exception 'invalid_field:phone' using errcode = '22023'; end if;
    return jsonb_build_object('phone', v_text);
  elsif p_kind = 'licence' then
    v_text := btrim(coalesce(p_proposed ->> 'number', ''));
    v_auth := btrim(coalesce(p_proposed ->> 'authority', ''));
    v_exp := nullif(btrim(coalesce(p_proposed ->> 'expires_on', '')), '');
    if char_length(v_text) not between 2 and 60 then raise exception 'invalid_field:number' using errcode = '22023'; end if;
    if char_length(v_auth) not between 2 and 120 then raise exception 'invalid_field:authority' using errcode = '22023'; end if;
    if v_exp is not null then
      if v_exp !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid_field:expires_on' using errcode = '22023'; end if;
      begin
        if v_exp::date <= public.ist_today() then raise exception 'invalid_field:expires_on' using errcode = '22023'; end if;
      exception when datetime_field_overflow or invalid_datetime_format then
        raise exception 'invalid_field:expires_on' using errcode = '22023';
      end;
    end if;
    return jsonb_build_object('number', v_text, 'authority', v_auth, 'expires_on', v_exp);
  elsif p_kind = 'address' then  -- C2b-3a: the application's address rules, plus a pin inside India
    v_text := btrim(coalesce(p_proposed ->> 'line1', ''));
    if char_length(v_text) not between 3 and 120 then raise exception 'invalid_field:line1' using errcode = '22023'; end if;
    if char_length(coalesce(p_proposed ->> 'line2', '')) > 120 then raise exception 'invalid_field:line2' using errcode = '22023'; end if;
    if char_length(coalesce(p_proposed ->> 'landmark', '')) > 120 then raise exception 'invalid_field:landmark' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(p_proposed ->> 'city', ''))) not between 2 and 60 then raise exception 'invalid_field:city' using errcode = '22023'; end if;
    if not (coalesce(p_proposed ->> 'state_code', '') = any (array[
         'AN','AP','AR','AS','BR','CH','CT','DN','DL','GA','GJ','HR','HP','JK','JH','KA','KL','LA',
         'LD','MP','MH','MN','ML','MZ','NL','OR','PY','PB','RJ','SK','TN','TG','TR','UP','UT','WB'])) then
      raise exception 'invalid_field:state_code' using errcode = '22023';
    end if;
    if coalesce(p_proposed ->> 'pincode', '') !~ '^[1-9][0-9]{5}$' then raise exception 'invalid_field:pincode' using errcode = '22023'; end if;
    if coalesce(jsonb_typeof(p_proposed -> 'lat'), '') <> 'number' or coalesce(jsonb_typeof(p_proposed -> 'lng'), '') <> 'number' then
      raise exception 'invalid_field:lat' using errcode = '22023';
    end if;
    v_lat := round((p_proposed ->> 'lat')::numeric, 6);
    v_lng := round((p_proposed ->> 'lng')::numeric, 6);
    if v_lat not between 6.0 and 37.6 or v_lng not between 68.0 and 97.5 then
      raise exception 'invalid_field:lat' using errcode = '22023';
    end if;
    return jsonb_build_object('line1', v_text,
      'line2', nullif(btrim(coalesce(p_proposed ->> 'line2', '')), ''),
      'landmark', nullif(btrim(coalesce(p_proposed ->> 'landmark', '')), ''),
      'city', btrim(p_proposed ->> 'city'), 'state_code', p_proposed ->> 'state_code', 'pincode', p_proposed ->> 'pincode',
      'lat', v_lat, 'lng', v_lng);
  elsif p_kind = 'logo' then  -- C2b-3c: an uploaded logo file (checked by the caller)
    v_text := lower(btrim(coalesce(p_proposed ->> 'file_id', '')));
    if v_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'invalid_field:file_id' using errcode = '22023';
    end if;
    return jsonb_build_object('file_id', v_text);
  end if;
  raise exception 'invalid_input' using errcode = 'P0001';
end;
$$;

create or replace function public.clinic_current_value(p_partner uuid, p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'name' then jsonb_build_object('name', coalesce(c.display_name, a.business_name))
    when 'phone' then jsonb_build_object('phone', coalesce(c.main_phone, a.business_mobile))
    when 'licence' then jsonb_build_object('number', c.licence_number, 'authority', c.licence_authority,
                                           'expires_on', to_char(c.licence_expires_on, 'YYYY-MM-DD'))
    when 'address' then jsonb_build_object('line1', a.address_line1, 'line2', nullif(btrim(coalesce(a.address_line2, '')), ''),  -- C2b-3a
      'landmark', nullif(btrim(coalesce(a.landmark, '')), ''), 'city', a.city, 'state_code', a.state_code, 'pincode', a.pincode,
      'lat', round(l.lat::numeric, 6), 'lng', round(l.lng::numeric, 6))
    when 'logo' then jsonb_build_object('file_id', c.logo_file_id::text) end  -- C2b-3c
  from public.partners p join public.partner_applications a on a.id = p.application_id
  join public.clinic_profiles c on c.partner_id = p.id
  left join public.partner_listings l on l.application_id = p.application_id
  where p.id = p_partner;
$$;

create or replace function public.request_clinic_change(p_workspace uuid, p_kind text, p_proposed jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_value jsonb;
  v_id uuid;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if coalesce(p_kind, '') not in ('name', 'phone', 'licence', 'address', 'logo') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_value := public.clinic_change_value(p_kind, p_proposed);
  -- C2b-3c: a logo must be an uploaded, intact logo file of this clinic, not on another pending request.
  if p_kind = 'logo' then
    if not exists (select 1 from public.shop_files f where f.id = (v_value ->> 'file_id')::uuid and f.partner_id = v_partner
                   and f.purpose = 'logo' and f.state = 'uploaded' and f.deleted_at is null)
       or not public.shop_file_intact((v_value ->> 'file_id')::uuid) then
      raise exception 'invalid_file' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.clinic_change_requests r where r.kind = 'logo' and r.status = 'pending'
               and r.proposed ->> 'file_id' = v_value ->> 'file_id') then
      raise exception 'invalid_file' using errcode = 'P0001';
    end if;
  end if;
  -- C2b-3a: an address change compares the address parts only (a pin move alone is an L2 pin request).
  if (p_kind = 'address' and (v_value - 'lat' - 'lng') = (public.clinic_current_value(v_partner, p_kind) - 'lat' - 'lng'))
     or (p_kind <> 'address' and v_value = public.clinic_current_value(v_partner, p_kind)) then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.clinic_change_requests r where r.partner_id = v_partner and r.kind = p_kind and r.status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  insert into public.clinic_change_requests (partner_id, kind, proposed, requested_by)
  values (v_partner, p_kind, v_value, (select auth.uid()))
  returning id into v_id;
  perform public.write_audit((select auth.uid()), 'clinic_profile.change_requested', 'partner', v_partner, jsonb_build_object('fields', jsonb_build_array(p_kind)));
  return v_id;
end;
$$;

create or replace function public.admin_decide_clinic_change(p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req public.clinic_change_requests%rowtype;
  v_partner uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select r.partner_id into v_partner from public.clinic_change_requests r where r.id = p_id;
  if v_partner is null then
    perform public.staff_require('partner.clinic.decide');
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v_partner, 'decide');
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' and not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_profile.change_approved', 'clinic_profile.change_rejected', 'clinic_profile.licence_verified'],
    'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(v_partner);
  if (select a.status from public.partners p join public.partner_applications a on a.id = p.application_id where p.id = v_partner) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select * into v_req from public.clinic_change_requests where id = p_id for update;
  if v_req.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  update public.clinic_change_requests set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    decided_by = v_uid, decided_at = now(), decision_reason = v_reason
  where id = p_id;
  if p_decision = 'approve' then
    if v_req.kind = 'name' then
      update public.clinic_profiles set display_name = v_req.proposed ->> 'name' where partner_id = v_partner;
    elsif v_req.kind = 'phone' then
      update public.clinic_profiles set main_phone = v_req.proposed ->> 'phone' where partner_id = v_partner;
    elsif v_req.kind = 'address' then
      -- C2b-3a: address and pin together. The application stays the clinic's address source. The applicant
      -- section audit is skipped for this staff update (it would name the applicant as the actor); this
      -- decision writes its own audit row below.
      perform set_config('app.clinic_staff_change', '1', true);
      update public.partner_applications set
        address_line1 = v_req.proposed ->> 'line1', address_line2 = v_req.proposed ->> 'line2',
        landmark = v_req.proposed ->> 'landmark', city = v_req.proposed ->> 'city',
        state_code = v_req.proposed ->> 'state_code', pincode = v_req.proposed ->> 'pincode',
        location_lat = (v_req.proposed ->> 'lat')::double precision, location_lng = (v_req.proposed ->> 'lng')::double precision
      where id = (select p.application_id from public.partners p where p.id = v_partner);
      update public.partner_applications set location_confirmed_at = clock_timestamp(), location_confirmed_by = v_uid
      where id = (select p.application_id from public.partners p where p.id = v_partner);
      perform set_config('app.clinic_staff_change', '', true);
      update public.partner_listings l set lat = (v_req.proposed ->> 'lat')::double precision, lng = (v_req.proposed ->> 'lng')::double precision,
        pin_state = 'confirmed', pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k),
        pin_set_at = now(), pin_set_by = v_uid
      where l.application_id = (select p.application_id from public.partners p where p.id = v_partner);
      update public.partner_location_requests set status = 'rejected', decided_by = v_uid, decided_at = now(),
        decision_reason = 'Replaced by an approved address change'
      where application_id = (select p.application_id from public.partners p where p.id = v_partner) and status = 'pending';
    elsif v_req.kind = 'logo' then
      -- C2b-3c: the file must still be this clinic's intact logo upload.
      if not exists (select 1 from public.shop_files f where f.id = (v_req.proposed ->> 'file_id')::uuid
                     and f.partner_id = v_partner and f.purpose = 'logo')
         or not public.shop_file_intact((v_req.proposed ->> 'file_id')::uuid) then
        raise exception 'stale_request' using errcode = 'P0001';
      end if;
      update public.clinic_profiles set logo_file_id = (v_req.proposed ->> 'file_id')::uuid where partner_id = v_partner;
    elsif v_req.kind = 'licence' then
      if (v_req.proposed ->> 'expires_on') is not null and (v_req.proposed ->> 'expires_on')::date <= public.ist_today() then
        raise exception 'stale_request' using errcode = 'P0001';  -- the proposed expiry has passed since the request
      end if;
      update public.clinic_profiles set licence_number = v_req.proposed ->> 'number',
        licence_authority = v_req.proposed ->> 'authority',
        licence_expires_on = (v_req.proposed ->> 'expires_on')::date,
        licence_verified_at = null, licence_verified_by = null
      where partner_id = v_partner;
    else
      raise exception 'invalid_input' using errcode = 'P0001';  -- C2b-3c: never fall through to another kind
    end if;
  end if;
  perform public.write_audit(v_uid, case when p_decision = 'approve' then 'clinic_profile.change_approved' else 'clinic_profile.change_rejected' end,
    'partner', v_partner, jsonb_build_object('fields', jsonb_build_array(v_req.kind)));
end;
$$;

create or replace function public.my_clinic_profile(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    'updated_at', v_c.updated_at,
    'licence', public.clinic_licence_json(v_p.id),  -- C2b-2
    'logo', case when v_c.logo_file_id is not null and public.shop_file_intact(v_c.logo_file_id)  -- C2b-3c
                 then jsonb_build_object('file_id', v_c.logo_file_id, 'version', left(v_c.logo_file_id::text, 8)) end,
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
$$;

create or replace function public.admin_clinic_get(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    'licence', public.clinic_licence_json(v_p.id),
    'logo', case when v_c.logo_file_id is not null then jsonb_build_object('file_id', v_c.logo_file_id) end,  -- C2b-3c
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
                where r.partner_id = v_p.id));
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
    v_out := jsonb_build_object(
      'reference', v_l.reference, 'type', 'doctor',
      'name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
      'speciality', v_a.type_details ->> 'speciality',
      'qualifications', v_a.type_details ->> 'qualifications',
      'years_experience', v_a.type_details -> 'years_experience',
      'languages', v_a.type_details -> 'languages',
      'consult_mode', v_a.type_details ->> 'consult_mode',
      'online_only', (v_a.type_details ->> 'consult_mode') = 'online',
      'city', case when (v_a.type_details ->> 'consult_mode') = 'online' then null else v_a.city end,
      'badge', 'registered');
  end if;
  if v_pin then
    v_out := v_out || jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng);
  end if;
  return jsonb_strip_nulls(v_out);
end;
$$;

revoke execute on function public.start_clinic_logo(uuid, text, integer) from public, anon, authenticated, service_role;
revoke execute on function public.finalize_clinic_logo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.discard_clinic_logo(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_logo_files(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_open_clinic_logo(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.directory_logo(text) from public, anon, authenticated, service_role;
grant execute on function public.start_clinic_logo(uuid, text, integer) to authenticated;
grant execute on function public.finalize_clinic_logo(uuid, uuid) to authenticated;
grant execute on function public.discard_clinic_logo(uuid, uuid) to authenticated;
grant execute on function public.my_clinic_logo_files(uuid) to authenticated;
grant execute on function public.admin_open_clinic_logo(uuid) to authenticated;
grant execute on function public.directory_logo(text) to service_role;
