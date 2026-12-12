-- C2b-1 clinic hours and public clinic profile (docs/specs/clinic-c2b1-hours-and-public-profile.md).
-- Clinic hours reuse the P1 hours tables, keyed by the clinic record id (the tables have no type rule);
-- new clinic write functions mirror the shop ones with clinic team access. directory_row adds clinic hours
-- and the clinic's own profile. Shop functions are not changed.

insert into public.app_settings (key, int_value, is_public) values ('clinic_writes_per_hour', 60, false)
on conflict (key) do nothing;

create function public.clinic_write_cap(p_partner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.audit_log l
      where l.subject_id = p_partner and l.actor_id = (select auth.uid())
        and l.action like 'clinic\_profile.%'
        and l.created_at > now() - interval '1 hour')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_writes_per_hour'), 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.clinic_write_cap(uuid) is 'C2b-1: internal. rate_limited at clinic_writes_per_hour audited clinic profile writes by the caller for this clinic in the last hour. Call under the partner lock.';
revoke execute on function public.clinic_write_cap(uuid) from public, anon, authenticated, service_role;

-- The caller's clinic record (owner or clinic admin), locked (P1 order: the partners row first).
create function public.clinic_member_lock(p_workspace uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  perform public.partner_lock(v_p.id);
  -- Check again under the lock: a member removed meanwhile cannot write (P1 shop_owner_lock pattern).
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return v_p.id;
end;
$$;
revoke execute on function public.clinic_member_lock(uuid) from public, anon, authenticated, service_role;

create function public.my_clinic_hours(p_workspace uuid)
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
  return public.shop_hours_json(v_p.id);
end;
$$;
comment on function public.my_clinic_hours(uuid) is 'C2b-1: the clinic''s hours for its active members (same shape as my_shop_hours).';

create function public.save_clinic_hours(p_workspace uuid, p_week jsonb, p_closure jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_fields text[] := '{}'::text[];
  v_current public.shop_temporary_closures%rowtype;
  v_on boolean;
  v_start date;
  v_end date;
  v_note text;
  v_ref uuid;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if p_week is not null then
    if not public.shop_week_ok(p_week, public.shop_setting('shop_max_intervals_per_day', 3)) then
      raise exception 'invalid_field:week' using errcode = '22023';
    end if;
    if public.shop_current_week(v_partner) is distinct from p_week then
      v_fields := array_append(v_fields, 'week');
    end if;
  end if;
  v_current := public.shop_current_closure(v_partner);
  if p_closure is not null then
    if jsonb_typeof(p_closure) <> 'object' or jsonb_typeof(p_closure -> 'on') <> 'boolean' then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    v_on := (p_closure ->> 'on')::boolean;
    if v_on then
      v_start := public.shop_parse_date(p_closure -> 'starts_on', 'starts_on');
      v_end := public.shop_parse_date(p_closure -> 'ends_on', 'ends_on');
      v_note := nullif(btrim(coalesce(p_closure ->> 'note', '')), '');
      if v_current.id is null or (v_current.starts_on, v_current.ends_on, v_current.note) is distinct from (v_start, v_end, v_note) then
        v_fields := array_append(v_fields, 'closure');
      end if;
    elsif v_current.id is not null then
      v_fields := array_append(v_fields, 'closure');
    end if;
  end if;
  if cardinality(v_fields) = 0 then
    return;
  end if;
  perform public.clinic_write_cap(v_partner);
  if 'week' = any (v_fields) then
    insert into public.shop_hours_versions (partner_id, week, created_by) values (v_partner, p_week, (select auth.uid()));
  end if;
  if 'closure' = any (v_fields) then
    if v_on then
      v_ref := public.shop_closure_set_internal(v_partner, v_start, v_end, v_note);
    else
      update public.shop_temporary_closures set ended_at = now(), ended_by = (select auth.uid()) where id = v_current.id;
      v_ref := v_current.id;
    end if;
  end if;
  perform public.write_audit((select auth.uid()), 'clinic_profile.hours_saved', 'partner', v_partner,
    jsonb_build_object('fields', to_jsonb(v_fields)) || case when v_ref is not null then jsonb_build_object('ref', v_ref) else '{}'::jsonb end);
end;
$$;
comment on function public.save_clinic_hours(uuid, jsonb, jsonb) is 'C2b-1: an active clinic owner or admin saves the weekly hours and/or the temporary closure (same rules as save_shop_hours). Audit clinic_profile.hours_saved.';

create function public.save_clinic_special_day(p_workspace uuid, p_id uuid, p_date date, p_label text, p_closed boolean, p_intervals jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_old public.shop_special_days%rowtype;
  v_label text := btrim(coalesce(p_label, ''));
  v_intervals jsonb := case when coalesce(p_closed, false) then '[]'::jsonb else coalesce(p_intervals, '[]'::jsonb) end;
  v_id uuid;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if p_id is not null then
    select * into v_old from public.shop_special_days
      where id = p_id and partner_id = v_partner and removed_at is null for update;
    if v_old.id is null then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
  end if;
  if p_closed is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_date is null or p_date < public.ist_today()
     or p_date > public.ist_today() + public.shop_setting('shop_special_day_horizon_days', 365) then
    raise exception 'invalid_field:on_date' using errcode = '22023';
  end if;
  if char_length(v_label) not between 1 and 60 then
    raise exception 'invalid_field:label' using errcode = '22023';
  end if;
  if p_closed and p_intervals is not null and p_intervals <> '[]'::jsonb then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  if not p_closed and (jsonb_typeof(v_intervals) <> 'array' or jsonb_array_length(v_intervals) < 1
     or not public.shop_intervals_ok(v_intervals, public.shop_setting('shop_max_intervals_per_day', 3))) then
    raise exception 'invalid_field:intervals' using errcode = '22023';
  end if;
  if v_old.id is not null and (v_old.on_date, v_old.label, v_old.closed, v_old.intervals) = (p_date, v_label, p_closed, v_intervals) then
    return v_old.id;
  end if;
  if exists (select 1 from public.shop_special_days s where s.partner_id = v_partner and s.on_date = p_date
             and s.removed_at is null and s.id is distinct from p_id) then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  if v_old.id is null and (select count(*) from public.shop_special_days s where s.partner_id = v_partner
      and s.removed_at is null and s.on_date >= public.ist_today()) >= public.shop_setting('shop_max_special_days', 60) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  if v_old.id is not null then
    update public.shop_special_days set removed_at = now(), removed_by = (select auth.uid()) where id = v_old.id;
  end if;
  insert into public.shop_special_days (partner_id, on_date, label, closed, intervals, created_by)
  values (v_partner, p_date, v_label, p_closed, v_intervals, (select auth.uid()))
  returning id into v_id;
  perform public.write_audit((select auth.uid()), 'clinic_profile.special_day_saved', 'partner', v_partner, jsonb_build_object('ref', v_id));
  return v_id;
end;
$$;
comment on function public.save_clinic_special_day(uuid, uuid, date, text, boolean, jsonb) is 'C2b-1: adds or replaces a clinic special day (same rules as save_shop_special_day).';

create function public.remove_clinic_special_day(p_workspace uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  if not exists (select 1 from public.shop_special_days where id = p_id and partner_id = v_partner and removed_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_write_cap(v_partner);
  update public.shop_special_days set removed_at = now(), removed_by = (select auth.uid()) where id = p_id;
  perform public.write_audit((select auth.uid()), 'clinic_profile.special_day_removed', 'partner', v_partner, jsonb_build_object('ref', p_id));
end;
$$;
comment on function public.remove_clinic_special_day(uuid, uuid) is 'C2b-1: removes a live clinic special day.';

-- directory_row: latest body from 20261210120100_l1_functions.sql, C2b-1 edits in the clinic branch.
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
      'reference', v_l.reference, 'type', 'clinic', 'name', v_a.business_name,
      'area', coalesce(nullif(btrim(v_a.address_line2), ''), nullif(btrim(v_a.landmark), '')),
      'city', v_a.city, 'pincode', v_a.pincode, 'phone', v_a.business_mobile,
      'specialities', v_a.type_details -> 'specialities',
      'open_now', coalesce(v_open.is_open, false),
      'has_hours', coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(v_week)), false));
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

comment on function public.directory_row(uuid, boolean) is 'Internal (L1 §3, C2b-1): the public payload of one listing (list row, or details when p_detail). Clinics add open_now/has_hours and, in details, hours, special days, closure, description, facilities, accessibility and appointment instructions from the clinic record. Never owner, PAN, GSTIN, email, registration number, documents or staff data; doctors never get address, phone or coordinates; coordinates only for a confirmed current pin; nulls omitted.';

revoke execute on function public.my_clinic_hours(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.save_clinic_hours(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.save_clinic_special_day(uuid, uuid, date, text, boolean, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.remove_clinic_special_day(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_clinic_hours(uuid) to authenticated;
grant execute on function public.save_clinic_hours(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.save_clinic_special_day(uuid, uuid, date, text, boolean, jsonb) to authenticated;
grant execute on function public.remove_clinic_special_day(uuid, uuid) to authenticated;
