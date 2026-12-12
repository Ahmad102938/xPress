-- C2b-2 HCQ-reviewed clinic changes, clinic licence and the admin Clinics area
-- (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md). Name and main phone become approved overrides on
-- clinic_profiles; licence details are tracked and verified by staff. Changed (latest bodies): my_clinic_profile,
-- my_team_state, partner_listing_name, directory_row (effective clinic name and phone). Shops unchanged.

insert into public.app_settings (key, int_value, is_public) values ('staff_clinic_decisions_per_hour', 120, false)
on conflict (key) do nothing;

alter table public.clinic_profiles
  add column display_name text,
  add column main_phone text,
  add column licence_number text,
  add column licence_authority text,
  add column licence_expires_on date,
  add column licence_verified_at timestamptz,
  add column licence_verified_by uuid references public.staff_members (user_id) on delete restrict,
  add constraint clinic_profiles_display_name_ck check (display_name is null or char_length(btrim(display_name)) between 2 and 120),
  add constraint clinic_profiles_main_phone_ck check (main_phone is null or main_phone ~ '^\+91[6-9][0-9]{9}$'),
  add constraint clinic_profiles_licence_number_ck check (licence_number is null or char_length(btrim(licence_number)) between 2 and 60),
  add constraint clinic_profiles_licence_authority_ck check (licence_authority is null or char_length(btrim(licence_authority)) between 2 and 120),
  add constraint clinic_profiles_licence_verified_ck check ((licence_verified_at is null) = (licence_verified_by is null));

update public.clinic_profiles c
set licence_number = btrim(a.type_details ->> 'clinic_registration_number')
from public.partners p join public.partner_applications a on a.id = p.application_id
where p.id = c.partner_id and c.licence_number is null
  and char_length(btrim(coalesce(a.type_details ->> 'clinic_registration_number', ''))) between 2 and 60;

-- partner_create_clinic_record: latest body from 20261211130000_c2a_clinic_team.sql; C2b-2 adds the licence number.
create or replace function public.partner_create_clinic_record(p_application uuid)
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
begin
  select id into v_id from public.partners where application_id = p_application;
  if v_id is not null then
    return v_id;
  end if;
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.id is null or v_app.partner_type <> 'clinic' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select reference into v_ref from public.partner_listings where application_id = p_application;
  if v_ref is null then
    raise exception 'reference_unavailable' using errcode = 'P0001';
  end if;
  insert into public.partners (partner_type, application_id, owner_user_id, reference, profile_state)
  values ('clinic', p_application, v_app.owner_user_id, v_ref, 'draft')
  returning id into v_id;
  insert into public.clinic_profiles (partner_id, description, licence_number)
  values (v_id, nullif(left(btrim(coalesce(v_app.description, '')), 1000), ''),
          case when char_length(btrim(coalesce(v_app.type_details ->> 'clinic_registration_number', ''))) between 2 and 60
               then btrim(v_app.type_details ->> 'clinic_registration_number') end);  -- C2b-2
  insert into public.partner_members (partner_id, user_id, role, status, responded_at)
  values (v_id, v_app.owner_user_id, 'owner', 'active', now());
  return v_id;
end;
$$;

create table public.clinic_change_requests (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind text not null check (kind in ('name', 'phone', 'licence')),
  proposed jsonb not null check (jsonb_typeof(proposed) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by uuid not null references auth.users (id) on delete restrict,
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete restrict,
  decided_at timestamptz,
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  check ((status = 'pending') = (decided_at is null))
);
comment on table public.clinic_change_requests is 'C2b-2: a clinic''s requests to change its reviewed fields (name, main phone, licence). Written only by definer functions; no API role has any privilege.';
create unique index clinic_change_requests_pending_uq on public.clinic_change_requests (partner_id, kind) where status = 'pending';
create index clinic_change_requests_partner_idx on public.clinic_change_requests (partner_id, requested_at desc);
alter table public.clinic_change_requests enable row level security;
revoke all on public.clinic_change_requests from public, anon, authenticated, service_role;

create function public.clinic_change_requests_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (old.status <> 'pending' or new.partner_id <> old.partner_id or new.kind <> old.kind
     or new.proposed <> old.proposed or new.requested_by <> old.requested_by or new.requested_at <> old.requested_at) then
    raise exception 'invalid_field:status' using errcode = '22023';  -- only a pending row is decided, once
  end if;
  return new;
end;
$$;
revoke execute on function public.clinic_change_requests_validate() from public, anon, authenticated, service_role;
create trigger clinic_change_requests_validate before update on public.clinic_change_requests
  for each row execute function public.clinic_change_requests_validate();
create trigger clinic_change_requests_no_delete before delete on public.clinic_change_requests
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------
-- The normalised proposed value for a kind, or raises invalid_field:<field>.
create function public.clinic_change_value(p_kind text, p_proposed jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text;
  v_auth text;
  v_exp text;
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
  end if;
  raise exception 'invalid_input' using errcode = 'P0001';
end;
$$;
revoke execute on function public.clinic_change_value(text, jsonb) from public, anon, authenticated, service_role;

-- The current value of a kind, in the same shape.
create function public.clinic_current_value(p_partner uuid, p_kind text)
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
                                           'expires_on', to_char(c.licence_expires_on, 'YYYY-MM-DD')) end
  from public.partners p join public.partner_applications a on a.id = p.application_id
  join public.clinic_profiles c on c.partner_id = p.id
  where p.id = p_partner;
$$;
revoke execute on function public.clinic_current_value(uuid, text) from public, anon, authenticated, service_role;

create function public.clinic_licence_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'number', c.licence_number, 'authority', c.licence_authority, 'expires_on', c.licence_expires_on,
    'verified_on', case when c.licence_verified_at is not null then public.shop_date_ist(c.licence_verified_at) end,
    'status', case when c.licence_number is null then 'unknown' when c.licence_expires_on is null then 'no_expiry'
                   else public.shop_licence_status(c.licence_expires_on) end)
  from public.clinic_profiles c where c.partner_id = p_partner;
$$;
revoke execute on function public.clinic_licence_json(uuid) from public, anon, authenticated, service_role;

-- A staff member who owns or is on the team of this clinic may not decide for it.
create function public.clinic_staff_record(p_partner uuid, p_action text)
returns public.partners
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners%rowtype;
  v_uid uuid := (select auth.uid());
begin
  perform public.staff_require(case when p_action = 'decide' then 'partner.clinic.decide' else 'partner.clinic.read' end);
  select * into v_p from public.partners where id = p_partner and partner_type = 'clinic';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_action = 'decide' and (v_p.owner_user_id = v_uid or exists (
       select 1 from public.partner_members m where m.partner_id = p_partner and m.user_id = v_uid and m.status = 'active')) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  return v_p;
end;
$$;
revoke execute on function public.clinic_staff_record(uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Partner functions
-- ---------------------------------------------------------------------------------------------
create function public.request_clinic_change(p_workspace uuid, p_kind text, p_proposed jsonb)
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
  if coalesce(p_kind, '') not in ('name', 'phone', 'licence') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_value := public.clinic_change_value(p_kind, p_proposed);
  if v_value = public.clinic_current_value(v_partner, p_kind) then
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
comment on function public.request_clinic_change(uuid, text, jsonb) is 'C2b-2: an active clinic owner or admin asks HCQ to change the name, main phone or licence details. One pending request per kind.';

create function public.withdraw_clinic_change(p_workspace uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_kind text;
begin
  v_partner := public.clinic_member_lock(p_workspace);
  update public.clinic_change_requests set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
  where id = p_id and partner_id = v_partner and status = 'pending'
  returning kind into v_kind;
  if v_kind is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.write_audit((select auth.uid()), 'clinic_profile.change_withdrawn', 'partner', v_partner, jsonb_build_object('fields', jsonb_build_array(v_kind)));
end;
$$;
comment on function public.withdraw_clinic_change(uuid, uuid) is 'C2b-2: withdraws a pending clinic change request.';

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
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at,
                  'decision_reason', case when r.status = 'rejected' then r.decision_reason end)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from (select * from public.clinic_change_requests x where x.partner_id = v_p.id
                      and (x.status = 'pending' or x.id in (select y.id from public.clinic_change_requests y
                        where y.partner_id = v_p.id and y.status <> 'pending' order by y.decided_at desc limit 5))) r));
end;
$$;
comment on function public.my_clinic_profile(uuid) is 'C2a §6.4, C2b-2: the clinic profile for its active members: effective name and phone, address (read-only), editable fields, licence and change requests (pending and the last 5 decided; reasons for rejections only).';

create or replace function public.my_team_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_staff boolean;
  v_members jsonb;
  v_invites jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  v_email := public.my_confirmed_email();
  v_staff := exists (select 1 from public.staff_members s where s.user_id = v_uid);
  select coalesce(jsonb_agg(jsonb_build_object('workspace_id', a.id, 'reference', p.reference, 'name', coalesce(c.display_name, a.business_name),
           'role', m.role) order by a.business_name, a.id), '[]'::jsonb)
  into v_members
  from public.partner_members m
  join public.partners p on p.id = m.partner_id
  join public.partner_applications a on a.id = p.application_id
  left join public.clinic_profiles c on c.partner_id = p.id  -- C2b-2
  where m.user_id = v_uid and m.status = 'active' and p.partner_type = 'clinic' and a.status = 'approved';
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'reference', p.reference, 'name', coalesce(c.display_name, a.business_name),
           'role', m.role, 'invited_at', m.invited_at) order by m.invited_at, m.id), '[]'::jsonb)
  into v_invites
  from public.partner_members m
  join public.partners p on p.id = m.partner_id
  join public.partner_applications a on a.id = p.application_id
  left join public.clinic_profiles c on c.partner_id = p.id  -- C2b-2
  where not v_staff and v_email is not null and m.status = 'invited' and m.invited_email = v_email
    and p.partner_type = 'clinic' and a.status = 'approved'
    and not exists (select 1 from public.partner_members x where x.partner_id = m.partner_id and x.user_id = v_uid and x.status = 'active');
  return jsonb_build_object('has_team', jsonb_array_length(v_members) > 0 or jsonb_array_length(v_invites) > 0,
    'memberships', v_members, 'invitations', v_invites);
end;
$$;

create or replace function public.partner_listing_name(p_application uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case a.partner_type
    when 'shop' then (select s.display_name from public.partners p join public.shop_profiles s on s.partner_id = p.id
                      where p.application_id = a.id)
    when 'clinic' then coalesce((select c.display_name from public.partners p join public.clinic_profiles c on c.partner_id = p.id
                                 where p.application_id = a.id), a.business_name)  -- C2b-2
    else coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name) end
  from public.partner_applications a where a.id = p_application;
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

-- ---------------------------------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------------------------------
create function public.admin_clinic_list(p_q text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(lower(btrim(coalesce(p_q, ''))), '');
begin
  perform public.staff_require('partner.clinic.read');
  if v_q is not null and char_length(v_q) > 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(row_to_json(z)::jsonb order by z.pending desc, z.name, z.reference), '[]'::jsonb) from (
    select p.id, a.id as workspace_id, p.reference, coalesce(c.display_name, a.business_name) as name, a.city,
           a.status::text as application_status,
           (select count(*) from public.partner_members m where m.partner_id = p.id and m.status = 'active') as team_size,
           (select count(*) from public.clinic_change_requests r where r.partner_id = p.id and r.status = 'pending') as pending,
           public.clinic_licence_json(p.id) ->> 'status' as licence_status,
           c.licence_verified_at is not null as licence_verified
    from public.partners p
    join public.partner_applications a on a.id = p.application_id
    join public.clinic_profiles c on c.partner_id = p.id
    where p.partner_type = 'clinic' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(c.display_name, a.business_name)) like '%' || v_q || '%' or lower(p.reference) like '%' || v_q || '%')
    limit 200) z);
end;
$$;
comment on function public.admin_clinic_list(text) is 'C2b-2: approved and suspended clinics for partner.clinic.read (pending changes first), up to 200, optional name/reference search.';

create function public.admin_clinic_get(p_partner uuid)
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
comment on function public.admin_clinic_get(uuid) is 'C2b-2: one clinic for partner.clinic.read: profile, licence, team (names and roles, no emails), change requests with current values, owner deletion flag, whether the caller may decide.';

create function public.admin_decide_clinic_change(p_id uuid, p_decision text, p_reason text)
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
    else
      if (v_req.proposed ->> 'expires_on') is not null and (v_req.proposed ->> 'expires_on')::date <= public.ist_today() then
        raise exception 'stale_request' using errcode = 'P0001';  -- the proposed expiry has passed since the request
      end if;
      update public.clinic_profiles set licence_number = v_req.proposed ->> 'number',
        licence_authority = v_req.proposed ->> 'authority',
        licence_expires_on = (v_req.proposed ->> 'expires_on')::date,
        licence_verified_at = null, licence_verified_by = null
      where partner_id = v_partner;
    end if;
  end if;
  perform public.write_audit(v_uid, case when p_decision = 'approve' then 'clinic_profile.change_approved' else 'clinic_profile.change_rejected' end,
    'partner', v_partner, jsonb_build_object('fields', jsonb_build_array(v_req.kind)));
end;
$$;
comment on function public.admin_decide_clinic_change(uuid, text, text) is 'C2b-2: partner.clinic.decide approves (value applied; a licence change clears verification) or rejects (reason required) a pending clinic change. Not for a clinic the caller owns or is on the team of.';

create function public.admin_verify_clinic_licence(p_partner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  perform public.staff_action_cap(array['clinic_profile.change_approved', 'clinic_profile.change_rejected', 'clinic_profile.licence_verified'],
    'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  if not exists (select 1 from public.clinic_profiles c where c.partner_id = p_partner and c.licence_number is not null) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.clinic_profiles set licence_verified_at = now(), licence_verified_by = v_uid where partner_id = p_partner;
  perform public.write_audit(v_uid, 'clinic_profile.licence_verified', 'partner', p_partner, '{}'::jsonb);
end;
$$;
comment on function public.admin_verify_clinic_licence(uuid) is 'C2b-2: partner.clinic.decide records that HCQ checked the clinic licence details against the certificate.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.request_clinic_change(uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.withdraw_clinic_change(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_clinic_list(text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_clinic_get(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_decide_clinic_change(uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_verify_clinic_licence(uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_clinic_change(uuid, text, jsonb) to authenticated;
grant execute on function public.withdraw_clinic_change(uuid, uuid) to authenticated;
grant execute on function public.admin_clinic_list(text) to authenticated;
grant execute on function public.admin_clinic_get(uuid) to authenticated;
grant execute on function public.admin_decide_clinic_change(uuid, text, text) to authenticated;
grant execute on function public.admin_verify_clinic_licence(uuid) to authenticated;
