-- S-UI1c: shop logo everywhere (docs/specs/shop-logo-everywhere.md §3.1).
-- 1. directory_logo: adds listed shops (D-1: the current, HCQ-approved shop logo is public, like clinics).
-- 2. directory_row: the shop row carries the logo cache key (body from 20261212090000_c3b1_doctor_verification.sql,
--    one key added to the shop branch; nothing else changes).
-- 3. admin_shop_logo: staff with partner.shop.read get the current logo's path (no audit; D-3).
-- 4. Storage read for staff, the current intact logo only (shop_logo_staff_readable + shop_logo_read_staff);
--    pending logos and every other shop file stay behind the audited open (shop_files_read_staff).
-- Rollback: drop policy shop_logo_read_staff, functions shop_logo_staff_readable and admin_shop_logo; restore
-- directory_logo from 20261211180000_c2b3c_clinic_logo.sql and directory_row from 20261212090000_c3b1_doctor_verification.sql.

create or replace function public.directory_logo(p_reference text)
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
    and public.shop_file_intact(f.id)
  union all
  select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime)
  from public.partner_listings l
  join public.shop_profiles s on s.partner_id = l.partner_id
  join public.shop_files f on f.id = s.logo_file_id
  where l.reference = p_reference and l.partner_type = 'shop'
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
    and public.shop_file_intact(f.id);
$$;
comment on function public.directory_logo(text) is 'C2b-3c, S-UI1c: public read for the web server (service_role only): the storage path and declared MIME of the approved, intact logo of a listed clinic or shop, else null.';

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



create function public.admin_shop_logo(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.shop_staff_record(p_partner, 'read');
  return (select jsonb_build_object('file_id', f.id, 'path', f.storage_path, 'mime', f.declared_mime)
          from public.shop_profiles s join public.shop_files f on f.id = s.logo_file_id
          where s.partner_id = p_partner and public.shop_file_intact(f.id));
end;
$$;
comment on function public.admin_shop_logo(uuid) is 'S-UI1c: for staff with partner.shop.read: the current, intact, HCQ-approved logo of a shop (file id, path, declared MIME), else null. Not audited: it is public listing material (D-3, an exception to D25 for this file only).';
revoke execute on function public.admin_shop_logo(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_shop_logo(uuid) to authenticated;

create function public.shop_logo_staff_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_profiles s
    join public.shop_files f on f.id = s.logo_file_id
    join public.partners p on p.id = f.partner_id and p.partner_type = 'shop'
    where f.storage_path = p_name and f.deleted_at is null and f.state = 'uploaded'
      and public.shop_file_intact(f.id)
      and public.has_permission('partner.shop.read')
  );
$$;
comment on function public.shop_logo_staff_readable(text) is 'S-UI1c storage policy helper: the object is the current, intact logo of a shop and the caller is staff with partner.shop.read (staff session and MFA rules through has_permission).';
revoke execute on function public.shop_logo_staff_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.shop_logo_staff_readable(text) to authenticated;

create policy shop_logo_read_staff
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.shop_logo_staff_readable(name));
