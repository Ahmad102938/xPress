-- DP1d public reads for the doctor page (docs/specs/doctor-dp1-profile-details.md §7, §13).
-- Registration number, council and year become public on a listed doctor's details (owner decision DP-2, replaces L-3).
-- Replaced (latest live bodies): directory_row, directory_places. Additive keys only.
-- Rollback: a new migration restoring those bodies and dropping the new functions.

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
  v_doctor uuid;  -- DP1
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
    select p.id into v_doctor from public.partners p where p.application_id = p_application and p.partner_type = 'independent_doctor';
    v_out := v_out || jsonb_build_object('photo', public.doctor_photo_key(v_doctor));  -- DP1
    if p_detail then  -- DP1: details only, never on list rows
      v_out := v_out || jsonb_build_object(
        'registration', jsonb_build_object('number', v_a.type_details ->> 'medical_registration_number',
          'council', v_a.type_details ->> 'state_medical_council', 'year', v_d.registration_year),
        'conditions', (select jsonb_agg(jsonb_build_object('slug', c.slug, 'en', c.name_en, 'hi', c.name_hi) order by dc.position)
                       from public.doctor_conditions dc join public.conditions c on c.slug = dc.condition_slug
                       where dc.partner_id = v_doctor and c.active),
        'education', nullif(public.doctor_education_json(v_doctor), '[]'::jsonb),
        'experience', nullif(public.doctor_experience_json(v_doctor), '[]'::jsonb));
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
comment on function public.directory_row(uuid, boolean) is 'Internal (L1 §3, C2b-1, C11, DP1): the public payload of one listing (list row, or details when p_detail). Clinic details add the clinic''s own profile, custom tags and visible photo ids. Doctor details add registration (DP-2), conditions, education and experience. Never owner, PAN, GSTIN, email, documents or staff data; doctors never get address, phone or coordinates; coordinates only for a confirmed current pin; nulls omitted.';
CREATE OR REPLACE FUNCTION public.directory_places(p_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_app uuid;
  v_p public.partners%rowtype;
  v_max integer := public.shop_setting('clinic_max_doctor_links', 100);
begin
  if p_reference is null or p_reference !~ '^(CLN|DOC)-[A-Z2-9]{6}$' then
    return null;
  end if;
  select l.application_id into v_app from public.partner_listings l where l.reference = p_reference;
  if v_app is null or cardinality(public.partner_listing_reasons(v_app)) > 0 then
    return null;
  end if;
  select * into v_p from public.partners where application_id = v_app;
  if v_p.partner_type = 'clinic' then
    return (
      with kept as (
        select l.doctor_id, l.id as link_id, public.partner_listing_name(dp.application_id) as name, dp.reference
        from public.clinic_doctor_links l
        join public.partners dp on dp.id = l.doctor_id
        where l.clinic_id = v_p.id and l.state = 'active'
          and not public.clinic_visits_off(l.id)
          and public.dsched_mode_ok(l.doctor_id, false)
          and cardinality(public.partner_listing_reasons(dp.application_id)) = 0
          and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)
      ), page as (
        select * from kept order by lower(name), reference limit v_max
      )
      select jsonb_build_object('type', 'clinic', 'total', (select count(*) from kept),
        'doctors', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'reference', pg.reference, 'name', pg.name,
            'speciality', (select a.type_details ->> 'speciality' from public.partners p join public.partner_applications a
                           on a.id = p.application_id where p.id = pg.doctor_id),
            'verified', (public.doctor_verification_current(pg.doctor_id)).id is not null,
            'fee_paise', public.directory_public_fee(pg.doctor_id, pg.link_id),
            -- BP0a B1: the booking itself would be accepted here (except the global switch, read apart).
            'bookable', public.appointment_bookable(pg.link_id) and public.directory_public_fee(pg.doctor_id, pg.link_id) is not null,
            'week', public.dsched_clip(public.dsched_week_today(pg.doctor_id, pg.link_id),
                                       coalesce(public.shop_current_week(v_p.id), '{}'::jsonb))))
          order by lower(pg.name), pg.reference) from page pg), '[]'::jsonb)));
  elsif v_p.partner_type = 'independent_doctor' then
    return jsonb_build_object('type', 'doctor',
      'clinics', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'reference', k.reference, 'name', k.name, 'city', k.city,
            'fee_paise', public.directory_public_fee(v_p.id, k.link_id),
            'bookable', public.appointment_bookable(k.link_id) and public.directory_public_fee(v_p.id, k.link_id) is not null,  -- BP0a
            'week', public.dsched_clip(public.dsched_week_today(v_p.id, k.link_id),
                                       coalesce(public.shop_current_week(k.clinic_id), '{}'::jsonb)),
            'closure', (select jsonb_strip_nulls(jsonb_build_object('starts_on', c.starts_on, 'ends_on', c.ends_on))
                        from public.shop_current_closure(k.clinic_id) c where c.id is not null))
            -- DP1: the clinic's own public details, from the one place that decides them.
            || (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(public.directory_row(k.application_id, true)) e
                where e.key in ('address', 'lat', 'lng', 'open_now', 'has_hours', 'hours', 'special_days', 'logo')))
          order by lower(k.name), k.reference)
        from (select l.id as link_id, l.clinic_id, cp.application_id, cp.reference, public.partner_listing_name(cp.application_id) as name, ca.city
              from public.clinic_doctor_links l
              join public.partners cp on cp.id = l.clinic_id join public.partner_applications ca on ca.id = cp.application_id
              where l.doctor_id = v_p.id and l.state = 'active'
                and not public.clinic_visits_off(l.id)
                and public.dsched_mode_ok(v_p.id, false)
                and cardinality(public.partner_listing_reasons(cp.application_id)) = 0
                and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)
              order by lower(public.partner_listing_name(cp.application_id)), cp.reference
              limit 20) k), '[]'::jsonb),
      'online', (select case when public.dsched_mode_ok(v_p.id, true)
                              and (o.fee is not null or o.week is not null)
                             then jsonb_strip_nulls(jsonb_build_object('fee_paise', o.fee, 'week', o.week)) end
                 from (select public.directory_public_fee(v_p.id, null) as fee, public.dsched_week_today(v_p.id, null) as week) o));
  end if;
  return null;
end;
$function$;

create function public.directory_doctor_photo(p_reference text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('path', f.storage_path, 'mime', f.declared_mime)
  from public.partner_listings l
  join public.partners p on p.application_id = l.application_id and p.partner_type = 'independent_doctor'
  join public.doctor_profiles d on d.partner_id = p.id
  join public.shop_files f on f.id = d.photo_file_id
  where l.reference = p_reference and l.partner_type = 'independent_doctor'
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
    and public.shop_file_intact(f.id);
$$;
comment on function public.directory_doctor_photo(text) is 'DP1: public read for the web server (service_role only): the storage path and MIME of a listed doctor''s approved photo, else null.';

-- Where patients see a doctor: city keys of live, listed clinics, else the registration city; none when online only.
create function public.directory_doctor_city_keys(p_doctor uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when a.type_details ->> 'consult_mode' = 'online' then '{}'::text[]
    else coalesce((select array_agg(distinct public.directory_city_key(ca.city)) from public.clinic_doctor_links l
                   join public.partners cp on cp.id = l.clinic_id join public.partner_applications ca on ca.id = cp.application_id
                   where l.doctor_id = p.id and l.state = 'active' and not public.clinic_visits_off(l.id)
                     and cardinality(public.partner_listing_reasons(cp.application_id)) = 0
                     and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)),
                  array[public.directory_city_key(a.city)]) end
  from public.partners p join public.partner_applications a on a.id = p.application_id where p.id = p_doctor;
$$;

create function public.directory_similar_doctors(p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app uuid;
  v_id uuid;
  v_spec text;
  v_cities text[];
  v_open boolean := public.booking_open();
begin
  if p_reference is null or p_reference !~ '^DOC-[A-Z2-9]{6}$' then
    return null;
  end if;
  select l.application_id into v_app from public.partner_listings l where l.reference = p_reference and l.partner_type = 'independent_doctor';
  if v_app is null or cardinality(public.partner_listing_reasons(v_app)) > 0 then
    return null;
  end if;
  select p.id, lower(btrim(a.type_details ->> 'speciality')) into v_id, v_spec
  from public.partners p join public.partner_applications a on a.id = p.application_id where p.application_id = v_app;
  v_cities := public.directory_doctor_city_keys(v_id);
  return jsonb_build_object('doctors', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'reference', t.r ->> 'reference', 'name', t.r ->> 'name', 'photo', t.r ->> 'photo', 'speciality', t.r ->> 'speciality',
        'verified', t.r ? 'verification', 'fee_paise', f.fee, 'next_slot', f.slot)) order by t.same desc, t.turn)
    from (
      select p.id, public.directory_row(p.application_id, false) as r,
             coalesce(lower(btrim(a.type_details ->> 'speciality')) = v_spec, false) as same,
             md5(p.reference || public.ist_today()::text) as turn  -- a fair daily rotation: no paid placement (G11)
      from public.partners p join public.partner_applications a on a.id = p.application_id
      where p.partner_type = 'independent_doctor' and p.id <> v_id and a.status = 'approved'
        and a.type_details ->> 'consult_mode' is distinct from 'online'
        and public.directory_doctor_city_keys(p.id) && v_cities
        and cardinality(public.partner_listing_reasons(p.application_id)) = 0
      order by 3 desc, 4 limit 3
    ) t
    cross join lateral (
      select min(k.fee) as fee, min(k.slot) as slot from (
        select public.directory_public_fee(t.id, l.id) as fee,
               case when v_open and public.appointment_bookable(l.id) and public.directory_public_fee(t.id, l.id) is not null then
                 (select min(s.starts_at) from public.doctor_free_slots(t.id, l.id, public.ist_today(), public.shop_setting('booking_horizon_days', 14)) s
                  where s.starts_at <= now() + make_interval(days => public.shop_setting('booking_horizon_days', 14))) end as slot
        from public.clinic_doctor_links l join public.partners cp on cp.id = l.clinic_id
        where l.doctor_id = t.id and l.state = 'active' and not public.clinic_visits_off(l.id)
          and cardinality(public.partner_listing_reasons(cp.application_id)) = 0
          and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)) k
    ) f), '[]'::jsonb));
end;
$$;
comment on function public.directory_similar_doctors(text) is 'DP1: for a listed doctor, up to 3 other listed doctors patients can see in the same city: same speciality first, then a daily rotation. Lowest clinic fee and, while booking is open, the next free time. service_role only.';

revoke execute on function public.directory_doctor_photo(text) from public, anon, authenticated, service_role;
revoke execute on function public.directory_doctor_city_keys(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.directory_similar_doctors(text) from public, anon, authenticated, service_role;
grant execute on function public.directory_doctor_photo(text) to service_role;
grant execute on function public.directory_similar_doctors(text) to service_role;
