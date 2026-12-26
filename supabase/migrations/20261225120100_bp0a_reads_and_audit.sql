-- BP0a T1 (docs/specs/booking-bp0a.md §6 B1, B2, B4, B10): booking reads and the staff audit viewer.
-- Replaced (same signatures, return types, search_path and grants): admin_audit_page (20261212180000),
-- directory_free_slots (20261212150000), directory_places (20261212140000), directory_row (20261215120000),
-- my_clinic_doctor_links (20261212110000). Additive JSON keys only. New: booking_open(), admin_doctor_booking_state(uuid).
-- Rollback: a new migration restoring those bodies and dropping the two new functions.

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
            or p_action like 'doctor\_profile.%'  -- C3a
            or p_action like 'clinic\_link.%'  -- C4
            or p_action like 'doctor\_schedule.%'  -- C5a
            or p_action like 'settlement.%'  -- C8a
            or p_action like 'appointment.%' or p_action like 'clinic\_lifecycle.%')  -- BP0a
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    -- BP0a (OD-12): a patient's own booking actions show no actor, and cannot be found by actor.
    select l.id, l.created_at,
           case when l.action like 'appointment.%' and coalesce(l.metadata ->> 'side', 'patient') = 'patient' then null
                else l.actor_id end,
           l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%'
           or l.action like 'listing.%'  -- L1
           or l.action like 'clinic\_team.%' or l.action like 'clinic\_profile.%'  -- C2a
           or l.action like 'doctor\_profile.%'  -- C3a
           or l.action like 'clinic\_link.%'  -- C4
           or l.action like 'doctor\_schedule.%'  -- C5a
           or l.action like 'settlement.%'  -- C8a
           or l.action like 'appointment.%' or l.action like 'clinic\_lifecycle.%')  -- BP0a
      and (p_action is null or l.action = p_action)
      and (p_actor is null or (l.actor_id = p_actor
           and not (l.action like 'appointment.%' and coalesce(l.metadata ->> 'side', 'patient') = 'patient')))
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;
comment on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) is 'Keyset page of audit rows for audit.read: staff, partner and (BP0a) booking events (appointment.*, clinic_lifecycle.*); never patient sign-up events (role, consent). A patient''s own booking actions are returned with actor_id null and are never matched by p_actor. Metadata values only for allow-listed keys. Limit 1..100; both cursor arguments or neither.';
update public.staff_permissions set description = 'See the audit log: staff, partner and booking events (patient identities are not shown).'
where key = 'audit.read';

create function public.booking_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.shop_setting('clinic_booking_open', 0) = 1;
$$;
comment on function public.booking_open() is 'BP0a B1: whether the database switch for clinic booking is open. Apps show booking only when their own flag is on AND this is true. No data beyond one boolean.';
revoke execute on function public.booking_open() from public, anon, authenticated, service_role;
grant execute on function public.booking_open() to authenticated, service_role;

create or replace function public.directory_free_slots(p_clinic_reference text, p_doctor_reference text, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.clinic_doctor_links;
  v_fee integer;
begin
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'closed');  -- BP0a B10.3: reasons
  end if;
  v_link := public.appointment_link(p_clinic_reference, p_doctor_reference);
  if v_link.id is null or not public.appointment_bookable(v_link.id) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'not_bookable');
  end if;
  v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
  if v_fee is null then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'no_fee');
  end if;
  if p_from is null or p_from < public.ist_today()
     or p_days is null or p_days < 1 or p_days > least(14, public.shop_setting('booking_horizon_days', 14)) then
    return jsonb_build_object('bookable', false, 'slots', '[]'::jsonb, 'reason', 'bad_range');
  end if;
  return jsonb_build_object('bookable', true, 'fee_paise', v_fee,
    'cancel_notice_minutes', public.shop_setting('patient_cancel_notice_minutes', 120),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                       from public.doctor_free_slots(v_link.doctor_id, v_link.id, p_from, p_days) s
                       where s.starts_at <= now() + make_interval(days => public.shop_setting('booking_horizon_days', 14))), '[]'::jsonb));
end;
$$;
create or replace function public.directory_places(p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
                        from public.shop_current_closure(k.clinic_id) c where c.id is not null)))
          order by lower(k.name), k.reference)
        from (select l.id as link_id, l.clinic_id, cp.reference, public.partner_listing_name(cp.application_id) as name, ca.city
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
$$;
create or replace function public.my_clinic_doctor_links(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_party record;
  v_days integer := coalesce((select s.int_value from public.app_settings s where s.key = 'partner_link_request_days'), 30);
begin
  select * into v_party from public.link_party(p_workspace);
  return jsonb_build_object('side', v_party.side, 'links', (
    select coalesce(jsonb_agg(x.j order by x.rank, x.at desc), '[]'::jsonb) from (
      select jsonb_build_object(
        'id', l.id, 'state', l.eff_state, 'requested_side', l.requested_side,
        'sent_by_us', l.requested_side = v_party.side,
        'other', case v_party.side
          when 'clinic' then jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                                'speciality', da.type_details ->> 'speciality')
          else jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id), 'city', ca.city) end,
        'requested_at', l.requested_at, 'responded_at', l.responded_at, 'decided_at', l.decided_at,
        'ended_at', l.ended_at, 'ended_side', l.ended_side, 'end_reason', l.end_reason,
        'decision_reason', case when l.state = 'rejected' then l.decision_reason end,
        'bookable', public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state),
        -- BP0a B1: patients could book this link now (if the global switch is open): same rule as booking.
        'can_take_bookings', l.eff_state = 'active' and public.appointment_bookable(l.id)
                             and public.directory_public_fee(l.doctor_id, l.id) is not null) as j,
        case when l.eff_state = 'pending_party' and l.requested_side <> v_party.side then 1
             when l.eff_state = 'pending_party' then 2 when l.eff_state = 'pending_hcq' then 3
             when l.eff_state = 'active' then 4 else 5 end as rank,
        coalesce(l.ended_at, l.decided_at, l.responded_at, l.requested_at) as at,
        row_number() over (partition by (l.eff_state in ('pending_party', 'pending_hcq', 'active'))
                           order by coalesce(l.ended_at, l.decided_at, l.responded_at, l.requested_at) desc) as n,
        l.eff_state in ('pending_party', 'pending_hcq', 'active') as open
      from (select y.*, case when y.state = 'pending_party' and y.requested_at < now() - make_interval(days => v_days)
                             then 'expired' else y.state end as eff_state
            from public.clinic_doctor_links y
            where (case v_party.side when 'clinic' then y.clinic_id else y.doctor_id end) = v_party.partner_id) l
      join public.partners cp on cp.id = l.clinic_id join public.partner_applications ca on ca.id = cp.application_id
      join public.partners dp on dp.id = l.doctor_id join public.partner_applications da on da.id = dp.application_id
    ) x where x.open or x.n <= 20));
end;
$$;
-- BP0a B10.2: why patients can or cannot book a doctor, per clinic, from the same facts the booking checks.
-- Reads switches and listing state only, never patient data, so it is not audited.
create function public.admin_doctor_booking_state(p_doctor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners%rowtype;
  v_open boolean := public.shop_setting('clinic_booking_open', 0) = 1;
  v_enabled boolean;
  v_reasons text[];
  v_mode text;
begin
  perform public.staff_require('partner.doctor.read');
  select * into v_p from public.partners where id = p_doctor and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_enabled := coalesce((select d.booking_enabled from public.doctor_profiles d where d.partner_id = p_doctor), false);
  v_reasons := public.partner_listing_reasons(v_p.application_id);
  v_mode := coalesce((select a.type_details ->> 'consult_mode' from public.partner_applications a where a.id = v_p.application_id), 'both');
  return jsonb_build_object(
    'global_open', v_open, 'booking_enabled', v_enabled, 'doctor_reasons', to_jsonb(v_reasons),
    'mode', case when v_mode in ('online', 'at_clinic') then v_mode else 'both' end,
    'places', coalesce((select jsonb_agg(x.j order by x.name, x.reference) from (
      select cp.reference, public.partner_listing_name(cp.application_id) as name, jsonb_build_object(
        'clinic_reference', cp.reference, 'clinic_name', public.partner_listing_name(cp.application_id),
        'link_state', l.state, 'clinic_reasons', to_jsonb(public.partner_listing_reasons(cp.application_id)),
        'visits_off', public.clinic_visits_off(l.id),
        'has_week', public.dsched_week_today(p_doctor, l.id) is not null,
        'fee_paise', public.directory_public_fee(p_doctor, l.id),
        'bookable', public.appointment_bookable(l.id) and public.directory_public_fee(p_doctor, l.id) is not null,
        'first_block', case
          when not v_open then 'global_closed'
          when not v_enabled then 'doctor_switch_off'
          when cardinality(v_reasons) > 0 then 'doctor_hidden'
          when cardinality(public.partner_listing_reasons(cp.application_id)) > 0 then 'clinic_hidden'
          when not public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state) then 'link_not_live'
          when public.clinic_visits_off(l.id) then 'visits_off'
          when not public.dsched_mode_ok(p_doctor, false) then 'mode'
          when public.directory_public_fee(p_doctor, l.id) is null then 'no_fee'
          when public.dsched_week_today(p_doctor, l.id) is null then 'no_week'
          when not public.appointment_bookable(l.id) then 'link_not_live'
          end) as j
      from public.clinic_doctor_links l join public.partners cp on cp.id = l.clinic_id
      where l.doctor_id = p_doctor and l.state = 'active') x), '[]'::jsonb));
end;
$$;
comment on function public.admin_doctor_booking_state(uuid) is 'BP0a B10.2: for partner.doctor.read staff: the global switch, the doctor''s booking switch, listing reasons and, per active clinic link, whether patients can book and the first thing blocking it. No patient data; not audited.';
revoke execute on function public.admin_doctor_booking_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_doctor_booking_state(uuid) to authenticated;
