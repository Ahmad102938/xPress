-- C2b-3a clinic address change reviewed with its map pin (docs/specs/clinic-c2b3a-address-change.md).
-- Adds the 'address' kind to clinic change requests. Approval updates the application's address and pin
-- (the clinic's address source) and confirms the listing pin in the same transaction. Replaced (latest
-- C2b-2 bodies): clinic_change_value, clinic_current_value, request_clinic_change, admin_decide_clinic_change.

alter table public.clinic_change_requests drop constraint clinic_change_requests_kind_check;
alter table public.clinic_change_requests add constraint clinic_change_requests_kind_check
  check (kind in ('name', 'phone', 'licence', 'address'));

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
      'lat', round(l.lat::numeric, 6), 'lng', round(l.lng::numeric, 6)) end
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
  if coalesce(p_kind, '') not in ('name', 'phone', 'licence', 'address') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_value := public.clinic_change_value(p_kind, p_proposed);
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

-- partner_applications_section_audit: body from 20261127090300_partner_applications.sql with the C2b-3a skip.
create or replace function public.partner_applications_section_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed text[] := '{}';
  v_minutes integer;
begin
  -- C2b-3a: a staff-approved clinic address change is audited by its decision, not as an applicant edit.
  if coalesce(current_setting('app.clinic_staff_change', true), '') = '1' then
    return new;
  end if;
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

-- my_clinic_profile: latest body from 20261211150000_c2b2_clinic_changes.sql, C2b-3a adds address parts and pin.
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
