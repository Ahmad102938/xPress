-- C3a doctor record and profile (docs/specs/doctor-c3a-record-and-profile.md §5). Every approved independent
-- doctor gets a partners record (adopting the listing DOC- reference) and a doctor profile (biography,
-- languages, experience). Consultation modes and credentials stay on the application (C3b). Replaced (latest
-- bodies): partner_applications_create_shop, admin_audit_page, directory_row.

insert into public.app_settings (key, int_value, is_public) values ('doctor_writes_per_hour', 60, false)
on conflict (key) do nothing;

create table public.doctor_profiles (
  partner_id uuid primary key references public.partners (id) on delete restrict,
  biography text,
  languages text[],
  years_experience integer,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete restrict,
  constraint doctor_profiles_biography_ck check (biography is null or (char_length(btrim(biography)) between 1 and 1500
    and lower(biography) !~ '(verified|a-curexpress)')),
  -- Entry lengths (2-40) are checked by save_doctor_profile and the creation copy.
  constraint doctor_profiles_languages_ck check (languages is null or cardinality(languages) between 1 and 10),
  constraint doctor_profiles_experience_ck check (years_experience is null or years_experience between 0 and 70)
);
comment on table public.doctor_profiles is 'C3a: the independent doctor''s own profile fields (no HCQ review; never verification wording). Written only by definer functions; no API role has any privilege.';
alter table public.doctor_profiles enable row level security;
revoke all on public.doctor_profiles from public, anon, authenticated, service_role;

create function public.partner_create_doctor_record(p_application uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_ref text;
  v_id uuid;
  v_langs text[];
  v_exp integer;
begin
  select id into v_id from public.partners where application_id = p_application;
  if v_id is not null then
    return v_id;
  end if;
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.id is null or v_app.partner_type <> 'independent_doctor' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select reference into v_ref from public.partner_listings where application_id = p_application;
  if v_ref is null then
    raise exception 'reference_unavailable' using errcode = 'P0001';
  end if;
  insert into public.partners (partner_type, application_id, owner_user_id, reference, profile_state)
  values ('independent_doctor', p_application, v_app.owner_user_id, v_ref, 'approved')
  returning id into v_id;
  -- Copies never fail the approval: only valid values are carried over.
  if jsonb_typeof(v_app.type_details -> 'languages') = 'array' then
    select array_agg(distinct btrim(x)) into v_langs from jsonb_array_elements_text(v_app.type_details -> 'languages') x
    where char_length(btrim(x)) between 2 and 40;
    if cardinality(v_langs) > 10 then v_langs := v_langs[1:10]; end if;
  end if;
  if jsonb_typeof(v_app.type_details -> 'years_experience') = 'number'
     and (v_app.type_details ->> 'years_experience')::numeric between 0 and 70 then
    v_exp := (v_app.type_details ->> 'years_experience')::numeric::integer;
  end if;
  insert into public.doctor_profiles (partner_id, languages, years_experience)
  values (v_id, nullif(v_langs, '{}'), v_exp);
  return v_id;
end;
$$;
comment on function public.partner_create_doctor_record(uuid) is 'C3a: internal. Creates the doctor record (adopting the listing reference) and profile (valid application languages and experience). Idempotent. No audit rows.';
revoke execute on function public.partner_create_doctor_record(uuid) from public, anon, authenticated, service_role;

create or replace function public.partner_applications_create_shop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.partner_type = 'shop' then
    perform public.partner_create_shop_record(new.id, 'approval');
  end if;
  perform public.partner_listing_ensure(new.id);  -- L1: every approved partner gets a listing row
  if new.partner_type = 'clinic' then
    perform public.partner_create_clinic_record(new.id);  -- C2a: after the listing (adopts its reference)
  end if;
  if new.partner_type = 'independent_doctor' then
    perform public.partner_create_doctor_record(new.id);  -- C3a: after the listing (adopts its reference)
  end if;
  return null;
end;
$$;

-- Backfill: approved or suspended doctors that already have a listing row.
select public.partner_create_doctor_record(a.id)
from public.partner_applications a
join public.partner_listings l on l.application_id = a.id
where a.partner_type = 'independent_doctor' and a.status in ('approved', 'suspended')
order by a.id;

create function public.doctor_owner_record(p_workspace uuid)
returns public.partners
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select p.* into v_p from public.partners p join public.partner_applications a on a.id = p.application_id
  where p.application_id = p_workspace and p.partner_type = 'independent_doctor' and a.status = 'approved'
    and a.owner_user_id = (select auth.uid());
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_p;
end;
$$;
comment on function public.doctor_owner_record(uuid) is 'C3a: internal. The caller''s own approved doctor record by its application id (the workspace id), else not_found.';
revoke execute on function public.doctor_owner_record(uuid) from public, anon, authenticated, service_role;

create function public.my_doctor_profile(p_workspace uuid)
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
    'updated_at', v_d.updated_at);
end;
$$;
comment on function public.my_doctor_profile(uuid) is 'C3a: the doctor''s own profile: credentials from the application (read-only), registration certificate verified, editable fields.';

create function public.save_doctor_profile(p_workspace uuid, p_fields jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_keys text[];
  v_langs text[];
  v_bio text;
  v_exp integer;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select array_agg(k order by k) into v_keys from jsonb_object_keys(p_fields) k;
  if v_keys is null or not (v_keys <@ array['biography', 'languages', 'years_experience']) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  v_p := public.doctor_owner_record(p_workspace);  -- again under the lock
  if (select count(*) from public.audit_log l where l.subject_id = v_p.id and l.actor_id = v_uid
      and l.action like 'doctor\_profile.%' and l.created_at > now() - interval '1 hour')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'doctor_writes_per_hour'), 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if p_fields ? 'biography' then
    if jsonb_typeof(p_fields -> 'biography') not in ('string', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    v_bio := nullif(btrim(coalesce(p_fields ->> 'biography', '')), '');
    if v_bio is not null and (char_length(v_bio) > 1500 or lower(v_bio) ~ '(verified|a-curexpress)') then
      raise exception 'invalid_field:biography' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'languages' then
    if jsonb_typeof(p_fields -> 'languages') not in ('array', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    if jsonb_typeof(p_fields -> 'languages') = 'array' then
      select array_agg(distinct btrim(x)) into v_langs from jsonb_array_elements_text(p_fields -> 'languages') x where btrim(x) <> '';
      if v_langs is not null and (cardinality(v_langs) > 10
         or exists (select 1 from unnest(v_langs) x where char_length(x) not between 2 and 40)) then
        raise exception 'invalid_field:languages' using errcode = '22023';
      end if;
    end if;
  end if;
  if p_fields ? 'years_experience' then
    if jsonb_typeof(p_fields -> 'years_experience') not in ('number', 'null') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
    if jsonb_typeof(p_fields -> 'years_experience') = 'number' then
      if (p_fields ->> 'years_experience')::numeric not between 0 and 70 or (p_fields ->> 'years_experience')::numeric % 1 <> 0 then
        raise exception 'invalid_field:years_experience' using errcode = '22023';
      end if;
      v_exp := (p_fields ->> 'years_experience')::integer;
    end if;
  end if;
  update public.doctor_profiles set
    biography = case when p_fields ? 'biography' then v_bio else biography end,
    languages = case when p_fields ? 'languages' then v_langs else languages end,
    years_experience = case when p_fields ? 'years_experience' then v_exp else years_experience end,
    updated_at = now(), updated_by = v_uid
  where partner_id = v_p.id;
  perform public.write_audit(v_uid, 'doctor_profile.saved', 'partner', v_p.id, jsonb_build_object('fields', to_jsonb(v_keys)));
end;
$$;
comment on function public.save_doctor_profile(uuid, jsonb) is 'C3a: the doctor saves biography, languages and years of experience (present keys only; null clears). Biography never mentions verification (Addendum B).';

create function public.admin_doctor_list(p_q text default null)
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
             and d.verified_at is not null) as registration_verified
    from public.partners p join public.partner_applications a on a.id = p.application_id
    where p.partner_type = 'independent_doctor' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name)) like '%' || v_q || '%'
           or lower(p.reference) like '%' || v_q || '%')
    limit 200) z);
end;
$$;
comment on function public.admin_doctor_list(text) is 'C3a: approved and suspended independent doctors for partner.doctor.read, up to 200, name/reference search.';

create function public.admin_doctor_get(p_partner uuid)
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
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests r
      where r.account_id = v_p.owner_user_id and r.status = 'requested' and r.cancelled_at is null));
end;
$$;
comment on function public.admin_doctor_get(uuid) is 'C3a: one independent doctor for partner.doctor.read: credentials, registration certificate verified, profile, deletion flag.';

create or replace function public.admin_audit_page(
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50,
  p_action text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  id uuid, created_at timestamptz, actor_id uuid, action text, subject_type text,
  subject_id uuid, metadata jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform public.staff_require('audit.read');
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_action is not null and (
       p_action !~ '^[a-z_]+\.[a-z_]+$'
    or not (p_action like 'staff.%' or p_action like 'partner\_application.%' or p_action like 'partner\_document.%'
            or p_action like 'shop.%' or p_action like 'shop\_change.%' or p_action like 'shop\_file.%'
            or p_action like 'listing.%'  -- L1
            or p_action like 'clinic\_team.%' or p_action like 'clinic\_profile.%'  -- C2a
            or p_action like 'doctor\_profile.%')  -- C3a
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%'
           or l.action like 'listing.%'  -- L1
           or l.action like 'clinic\_team.%' or l.action like 'clinic\_profile.%'  -- C2a
           or l.action like 'doctor\_profile.%')  -- C3a
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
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

revoke execute on function public.my_doctor_profile(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.save_doctor_profile(uuid, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.admin_doctor_list(text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_doctor_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_doctor_profile(uuid) to authenticated;
grant execute on function public.save_doctor_profile(uuid, jsonb) to authenticated;
grant execute on function public.admin_doctor_list(text) to authenticated;
grant execute on function public.admin_doctor_get(uuid) to authenticated;
