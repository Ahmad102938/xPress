-- L1 M2: directory functions (docs/specs/listing-l1-public-directory.md §2-§5, §7).
-- directory_* (public reads) are granted to service_role only: the web server calls them, browsers never
-- do (L-8). admin_listing* are staff functions (authenticated). Re-created from their latest bodies:
-- partner_applications_create_shop() + its trigger (same name, create or replace), admin_audit_page
-- (listing.* added), my_shop_dashboard (listing key). Ends with the backfill.
-- Rollback: a new migration re-creating the earlier bodies; the trigger WHEN can be narrowed back.

-- ---------------------------------------------------------------------------------------------
-- Rows, addresses, visibility (§2, §4.3)
-- ---------------------------------------------------------------------------------------------
create function public.partner_listing_ensure(p_application uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_partner public.partners%rowtype;
  v_constraint text;
begin
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.id is null or exists (select 1 from public.partner_listings where application_id = p_application) then
    return;
  end if;
  if v_app.partner_type = 'shop' then
    select * into v_partner from public.partners where application_id = p_application;
    if v_partner.id is null then
      return;  -- the shop record comes first (partner_create_shop_record); ensure runs after it
    end if;
    insert into public.partner_listings (application_id, partner_type, partner_id, reference)
    values (p_application, 'shop', v_partner.id, v_partner.reference)
    on conflict (application_id) do nothing;
    return;
  end if;
  for v_attempt in 1..5 loop
    begin
      insert into public.partner_listings (application_id, partner_type, reference)
      values (p_application, v_app.partner_type, public.partner_new_reference(v_app.partner_type))
      on conflict (application_id) do nothing;
      return;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'partner_listings_reference_key' then
        raise;
      end if;
    end;
  end loop;
  raise exception 'reference_unavailable' using errcode = 'P0001';
end;
$$;
comment on function public.partner_listing_ensure(uuid) is 'Internal (L1 §4.3): idempotently creates the listing row of an application (shops reuse the P1 partners reference; clinics and doctors get CLN-/DOC-, retrying on partner_listings_reference_key). Writes no audit row.';
revoke execute on function public.partner_listing_ensure(uuid) from public, anon, authenticated, service_role;

create function public.partner_listing_address(p_application uuid)
returns table (line text, city text, pincode text, key text)
language sql
stable
security definer
set search_path = ''
as $$
  with src as (
    select s.address_line1 as l1, s.address_line2 as l2, s.landmark as lm, s.city as c, s.state_code as st, s.pincode as pc
    from public.partner_listings l join public.shop_profiles s on s.partner_id = l.partner_id
    where l.application_id = p_application and l.partner_type = 'shop'
    union all
    select a.address_line1, a.address_line2, a.landmark, a.city, a.state_code, a.pincode
    from public.partner_applications a
    where a.id = p_application and a.partner_type = 'clinic'
  )
  select concat_ws(', ', nullif(btrim(l1), ''), nullif(btrim(l2), ''), nullif(btrim(lm), ''), nullif(btrim(c), ''),
           nullif(btrim(pc), ''), 'India'),
         c, pc,
         md5(lower(regexp_replace(concat_ws('|', btrim(coalesce(l1, '')), btrim(coalesce(l2, '')), btrim(coalesce(lm, '')),
           btrim(coalesce(c, '')), btrim(coalesce(st, '')), btrim(coalesce(pc, ''))), '\s+', ' ', 'g')))
  from src;
$$;
comment on function public.partner_listing_address(uuid) is 'Internal (L1 §4.3): the current address of a shop (P1 profile) or clinic (application), a one-line geocoding string and its key (md5 of the normalised parts). Doctors have none.';
revoke execute on function public.partner_listing_address(uuid) from public, anon, authenticated, service_role;

create function public.partner_listing_pin_current(p_application uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select l.pin_state = 'confirmed' and l.pin_address_key = (select a.key from public.partner_listing_address(p_application) a)
                   from public.partner_listings l where l.application_id = p_application), false);
$$;
comment on function public.partner_listing_pin_current(uuid) is 'Internal (L1 §2): the listing has a staff-confirmed pin for its current address.';
revoke execute on function public.partner_listing_pin_current(uuid) from public, anon, authenticated, service_role;

create function public.partner_listing_reasons(p_application uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_l public.partner_listings%rowtype;
  v_out text[] := '{}';
  v_doc text;
begin
  select * into v_app from public.partner_applications where id = p_application;
  select * into v_l from public.partner_listings where application_id = p_application;
  if v_app.id is null or v_l.application_id is null then
    return array['not_approved'];
  end if;
  if v_app.status <> 'approved' then
    v_out := v_out || 'not_approved'::text;
  end if;
  -- L-5: the latest listing consent row is granted, any version.
  if not coalesce((select c.granted from public.consents c
                   where c.user_id = v_app.owner_user_id and c.consent_type = 'partner_listing'
                   order by c.created_at desc, c.id desc limit 1), false) then
    v_out := v_out || 'no_consent'::text;
  end if;
  if exists (select 1 from public.account_deletion_requests d
             where d.account_id = v_app.owner_user_id and d.status = 'requested' and d.cancelled_at is null) then
    v_out := v_out || 'deletion_requested'::text;
  end if;
  if v_l.hidden_at is not null then
    v_out := v_out || 'hidden'::text;
  end if;
  if v_app.partner_type = 'shop' then
    if v_l.partner_id is null or public.partner_effective_state(v_l.partner_id) <> 'approved' then
      v_out := v_out || 'shop_state'::text;
    end if;
    if exists (select 1 from public.shop_licences x where x.partner_id = v_l.partner_id and x.kind = 'drug_licence'
               and public.shop_licence_status(x.expires_on) = 'expired') then
      v_out := v_out || 'licence_expired'::text;
    end if;
    if exists (select 1 from public.shop_licences x where x.partner_id = v_l.partner_id and x.rejected_at is not null) then
      v_out := v_out || 'licence_rejected'::text;
    end if;
  else
    v_doc := case v_app.partner_type when 'clinic' then 'clinic_registration_certificate'
                                     else 'medical_registration_certificate' end;
    if not exists (select 1 from public.partner_documents d
                   where d.application_id = p_application and d.doc_type = v_doc and d.deleted_at is null
                     and d.review_state = 'uploaded' and d.verified_at is not null) then
      v_out := v_out || 'registration_unverified'::text;
    end if;
  end if;
  return v_out;
end;
$$;
comment on function public.partner_listing_reasons(uuid) is 'Internal (L1 §2): why a partner is not in the public directory; empty means listed. not_approved, no_consent (latest partner_listing consent not granted, any version), deletion_requested, hidden, shop_state, licence_expired, licence_rejected, registration_unverified (clinic/doctor registration document not verified, P3).';
revoke execute on function public.partner_listing_reasons(uuid) from public, anon, authenticated, service_role;

create function public.partner_listing_name(p_application uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case a.partner_type
    when 'shop' then (select s.display_name from public.partners p join public.shop_profiles s on s.partner_id = p.id
                      where p.application_id = a.id)
    when 'clinic' then a.business_name
    else coalesce(nullif(btrim(a.type_details ->> 'full_name'), ''), a.business_name) end
  from public.partner_applications a where a.id = p_application;
$$;
comment on function public.partner_listing_name(uuid) is 'Internal (L1 §3): the public name: shop profile name, clinic business name, doctor full name.';
revoke execute on function public.partner_listing_name(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Public reads (§4.4): service_role only
-- ---------------------------------------------------------------------------------------------
create function public.directory_city_key(p_city text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case k
    when 'gurgaon' then 'gurugram' when 'bombay' then 'mumbai' when 'calcutta' then 'kolkata'
    when 'bangalore' then 'bengaluru' when 'madras' then 'chennai' when 'mysore' then 'mysuru'
    when 'poona' then 'pune' when 'baroda' then 'vadodara' when 'trivandrum' then 'thiruvananthapuram'
    else k end
  from (select regexp_replace(lower(coalesce(p_city, '')), '[^a-z]', '', 'g') as k) x;
$$;
comment on function public.directory_city_key(text) is 'Internal (L1 §4.4): city match key: lower-case letters only, with a small alias list (old/new names).';
revoke execute on function public.directory_city_key(text) from public, anon, authenticated, service_role;

create function public.directory_row(p_application uuid, p_detail boolean)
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
    v_out := jsonb_build_object(
      'reference', v_l.reference, 'type', 'clinic', 'name', v_a.business_name,
      'area', coalesce(nullif(btrim(v_a.address_line2), ''), nullif(btrim(v_a.landmark), '')),
      'city', v_a.city, 'pincode', v_a.pincode, 'phone', v_a.business_mobile,
      'specialities', v_a.type_details -> 'specialities');
    if p_detail then
      v_out := v_out || jsonb_build_object(
        'address', jsonb_build_object('line1', v_a.address_line1, 'line2', v_a.address_line2, 'landmark', v_a.landmark,
          'city', v_a.city, 'state_code', v_a.state_code, 'pincode', v_a.pincode));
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
comment on function public.directory_row(uuid, boolean) is 'Internal (L1 §3): the public payload of one listing (list row, or details when p_detail). Never owner, PAN, GSTIN, email, registration number, documents or staff data; doctors never get address, phone or coordinates; coordinates only for a confirmed current pin; nulls omitted.';
revoke execute on function public.directory_row(uuid, boolean) from public, anon, authenticated, service_role;

create function public.directory_search(
  p_type public.partner_type,
  p_pincode text default null,
  p_city text default null,
  p_query text default null,
  p_open_now boolean default false,
  p_after jsonb default null,
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pin text := nullif(btrim(coalesce(p_pincode, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_ckey text;
  v_q text := nullif(lower(btrim(coalesce(p_query, ''))), '');
  v_limit integer := coalesce(p_limit, 20);
  v_after_rank integer;
  v_after_name text;
  v_after_ref text;
  v_rows jsonb;
  v_count integer;
  v_last jsonb;
begin
  if p_type is null or (v_pin is null and v_city is null)
     or (v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$')
     or (v_city is not null and char_length(v_city) not between 2 and 60)
     or (v_q is not null and char_length(v_q) not between 2 and 60)
     or v_limit not between 1 and 20 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_ckey := case when v_city is not null then public.directory_city_key(v_city) end;
  if p_after is not null then
    if jsonb_typeof(p_after) <> 'object' or (select count(*) from jsonb_object_keys(p_after)) <> 3
       or jsonb_typeof(p_after -> 'rank') <> 'number' or jsonb_typeof(p_after -> 'name') <> 'string'
       or jsonb_typeof(p_after -> 'ref') <> 'string' then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    v_after_rank := (p_after ->> 'rank')::integer;
    v_after_name := p_after ->> 'name';
    v_after_ref := p_after ->> 'ref';
    if v_after_rank not between 0 and 2 or char_length(v_after_name) > 200 or v_after_ref !~ '^(SHP|CLN|DOC)-[A-Z2-9]{6}$' then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;

  with cand as (
    select l.application_id, l.reference, l.partner_id,
           case when l.partner_type = 'shop' then s.city else a.city end as city,
           case when l.partner_type = 'shop' then s.pincode else a.pincode end as pincode,
           lower(public.partner_listing_name(l.application_id)) as lname,
           l.partner_type = 'independent_doctor' and (a.type_details ->> 'consult_mode') = 'online' as online_only
    from public.partner_listings l
    join public.partner_applications a on a.id = l.application_id
    left join public.shop_profiles s on s.partner_id = l.partner_id
    where l.partner_type = p_type and a.status = 'approved' and l.hidden_at is null
  ),
  ranked as (
    select c.*, case
      when c.online_only then 2
      when v_pin is not null and c.pincode = v_pin then 0
      when v_pin is not null and left(c.pincode, 3) = left(v_pin, 3) then 1
      when v_ckey is not null and public.directory_city_key(c.city) = v_ckey then case when v_pin is null then 0 else 1 end
    end as rnk
    from cand c
  ),
  filtered as (
    select r.* from ranked r
    where r.rnk is not null
      and (v_q is null or r.lname like replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
      and cardinality(public.partner_listing_reasons(r.application_id)) = 0
      and (not coalesce(p_open_now, false) or p_type <> 'shop'
           or (select o.is_open from public.shop_open_state(r.partner_id, now()) o))
      and (p_after is null or (r.rnk, r.lname, r.reference) > (v_after_rank, v_after_name, v_after_ref))
    order by r.rnk, r.lname, r.reference
    limit v_limit + 1
  ),
  numbered as (
    select f.*, row_number() over (order by f.rnk, f.lname, f.reference) as rn from filtered f
  )
  select coalesce(jsonb_agg(public.directory_row(n.application_id, false)
           || jsonb_build_object('_cursor', jsonb_build_object('rank', n.rnk, 'name', n.lname, 'ref', n.reference))
           order by n.rn) filter (where n.rn <= v_limit), '[]'::jsonb),
         count(*)
  into v_rows, v_count
  from numbered n;

  v_last := case when v_count > v_limit then v_rows -> (v_limit - 1) -> '_cursor' end;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r - '_cursor'), '[]'::jsonb) from jsonb_array_elements(v_rows) r),
    'next', v_last);
end;
$$;
comment on function public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer) is 'L1 §4.4: listed partners of one type for a PIN (rank 0 same PIN, 1 same first three digits) or city (normalised key with aliases); online-only doctors everywhere (rank 2). Optional name prefix (2-60), open-now (shops), keyset cursor {rank,name,ref}, 1-20 rows. service_role only (the web server). invalid_input on bad input.';
revoke execute on function public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer) to service_role;

create function public.directory_entry(p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app uuid;
begin
  if p_reference is null or p_reference !~ '^(SHP|CLN|DOC)-[A-Z2-9]{6}$' then
    return null;
  end if;
  select l.application_id into v_app from public.partner_listings l where l.reference = p_reference;
  if v_app is null or cardinality(public.partner_listing_reasons(v_app)) > 0 then
    return null;
  end if;
  return public.directory_row(v_app, true);
end;
$$;
comment on function public.directory_entry(text) is 'L1 §4.4: details of one listed partner by public reference, or null (unknown, unlisted and hidden look the same). service_role only.';
revoke execute on function public.directory_entry(text) from public, anon, authenticated, service_role;
grant execute on function public.directory_entry(text) to service_role;

create function public.directory_cities(p_type public.partner_type)
returns table (city text, listings integer)
language sql
stable
security definer
set search_path = ''
as $$
  select min(x.city), count(*)::integer
  from (
    select case when l.partner_type = 'shop' then s.city else a.city end as city
    from public.partner_listings l
    join public.partner_applications a on a.id = l.application_id
    left join public.shop_profiles s on s.partner_id = l.partner_id
    where l.partner_type = p_type and a.status = 'approved' and l.hidden_at is null
      and not (l.partner_type = 'independent_doctor' and (a.type_details ->> 'consult_mode') = 'online')
      and cardinality(public.partner_listing_reasons(l.application_id)) = 0
  ) x
  where x.city is not null
  group by public.directory_city_key(x.city)
  order by count(*) desc, min(x.city)
  limit 8;
$$;
comment on function public.directory_cities(public.partner_type) is 'L1 §4.4: up to 8 cities with listed partners of a type (for the empty state). service_role only.';
revoke execute on function public.directory_cities(public.partner_type) from public, anon, authenticated, service_role;
grant execute on function public.directory_cities(public.partner_type) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff (§4.5)
-- ---------------------------------------------------------------------------------------------
create function public.partner_listing_staff(p_application uuid, p_action text)
returns public.partner_listings
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_l from public.partner_listings where application_id = p_application;
  if v_l.application_id is null or not public.has_permission(public.partner_permission_key(v_l.partner_type, p_action)) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_action = 'decide' and exists (select 1 from public.partner_applications a
                                     where a.id = p_application and a.owner_user_id = v_uid) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  return v_l;
end;
$$;
comment on function public.partner_listing_staff(uuid, text) is 'Internal (L1 §4.5): the listing after sign-in and partner.<type>.<read|decide> checks (not_found for missing or not permitted), and own_record for decide on your own partner.';
revoke execute on function public.partner_listing_staff(uuid, text) from public, anon, authenticated, service_role;

create function public.partner_listing_cap()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.staff_action_cap(
    array['listing.pin_suggest_requested', 'listing.pin_suggested', 'listing.pin_confirmed', 'listing.hidden', 'listing.shown'],
    'staff_listing_actions_per_hour', 120);
$$;
revoke execute on function public.partner_listing_cap() from public, anon, authenticated, service_role;

create function public.partner_listing_lock(p_application uuid)
returns public.partner_listings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_l public.partner_listings%rowtype;
begin
  select * into v_l from public.partner_listings where application_id = p_application;
  if v_l.partner_id is not null then
    perform public.partner_lock(v_l.partner_id);  -- P1 order: the partners row first
  end if;
  select * into v_l from public.partner_listings where application_id = p_application for update;
  return v_l;
end;
$$;
revoke execute on function public.partner_listing_lock(uuid) from public, anon, authenticated, service_role;

create function public.partner_listing_staff_row(p_application uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'application_id', l.application_id, 'reference', l.reference, 'type', l.partner_type,
    'name', public.partner_listing_name(l.application_id),
    'city', (select x.city from public.partner_listing_address(l.application_id) x),
    'pin_state', l.pin_state, 'pin_current', public.partner_listing_pin_current(l.application_id),
    'hidden', l.hidden_at is not null,
    'listed', cardinality(public.partner_listing_reasons(l.application_id)) = 0,
    'created_at', l.created_at)
  from public.partner_listings l where l.application_id = p_application;
$$;
revoke execute on function public.partner_listing_staff_row(uuid) from public, anon, authenticated, service_role;

create function public.admin_listings(
  p_view text default 'pins',
  p_search text default null,
  p_after jsonb default null,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view text := coalesce(p_view, 'pins');
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_after_at timestamptz;
  v_after_id uuid;
  v_rows jsonb;
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_view not in ('pins', 'hidden', 'all') or (v_q is not null and char_length(v_q) not between 2 and 60) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_after is not null then
    begin
      v_after_at := (p_after ->> 'at')::timestamptz;
      v_after_id := (p_after ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_after_at is null or v_after_id is null then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;
  with base as (
    select l.application_id, l.created_at
    from public.partner_listings l
    where public.has_permission(public.partner_permission_key(l.partner_type, 'read'))
      and (v_q is null or l.reference = upper(v_q)
           or lower(public.partner_listing_name(l.application_id)) like public.shop_like_prefix(v_q))
      and case v_view
        when 'all' then true
        when 'hidden' then l.hidden_at is not null
        else l.partner_type <> 'independent_doctor' and l.hidden_at is null
             and not public.partner_listing_pin_current(l.application_id)
             and cardinality(array_remove(public.partner_listing_reasons(l.application_id), 'hidden')) = 0
      end
      and (p_after is null or (l.created_at, l.application_id) > (v_after_at, v_after_id))
    order by l.created_at, l.application_id
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(public.partner_listing_staff_row(b.application_id) order by b.created_at, b.application_id), '[]'::jsonb),
         count(*)
  into v_rows, v_count from base b;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r), '[]'::jsonb) from (select r from jsonb_array_elements(v_rows) with ordinality t(r, o) where o <= v_limit) z),
    'next', case when v_count > v_limit then jsonb_build_object('at', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'application_id') end);
end;
$$;
comment on function public.admin_listings(text, text, jsonb, integer) is 'L1 §4.5: listings the caller may read (partner.<type>.read): pins (listed shops and clinics without a confirmed pin for the current address), hidden, all; search by reference or name prefix; keyset {at,id}; 1-100 rows.';
revoke execute on function public.admin_listings(text, text, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_listings(text, text, jsonb, integer) to authenticated;

create function public.admin_listing_get(p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app uuid;
  v_l public.partner_listings%rowtype;
  v_uid uuid := (select auth.uid());
  v_addr record;
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select l.application_id into v_app from public.partner_listings l where l.reference = upper(btrim(coalesce(p_reference, '')));
  if v_app is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_l := public.partner_listing_staff(v_app, 'read');
  select * into v_addr from public.partner_listing_address(v_app);
  select a.owner_user_id into v_owner from public.partner_applications a where a.id = v_app;
  return public.partner_listing_staff_row(v_app) || jsonb_build_object(
    'partner_id', v_l.partner_id,
    'address', v_addr.line, 'address_key', v_addr.key,
    'pin', case when v_l.pin_state <> 'none' then jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng, 'state', v_l.pin_state,
             'set_at', v_l.pin_set_at, 'set_by', public.shop_staff_name(v_l.pin_set_by, v_owner)) end,
    'hidden_info', case when v_l.hidden_at is not null then jsonb_build_object('at', v_l.hidden_at, 'reason', v_l.hidden_reason,
             'by', public.shop_staff_name(v_l.hidden_by, v_owner)) end,
    'reasons', to_jsonb(public.partner_listing_reasons(v_app)),
    'can_decide', public.has_permission(public.partner_permission_key(v_l.partner_type, 'decide')) and v_owner <> v_uid,
    'is_self', v_owner = v_uid);
end;
$$;
comment on function public.admin_listing_get(text) is 'L1 §4.5: one listing by reference for partner.<type>.read: name, address and its key, pin, hide info (staff-only reason), listed and the reasons it is not, can_decide, is_self.';
revoke execute on function public.admin_listing_get(text) from public, anon, authenticated, service_role;
grant execute on function public.admin_listing_get(text) to authenticated;

create function public.admin_listing_counts()
returns table (view_name text, item_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select l.* from public.partner_listings l
    where (select auth.uid()) is not null and public.has_permission(public.partner_permission_key(l.partner_type, 'read'))
  )
  select 'pins'::text, count(*)::bigint from mine l
  where l.partner_type <> 'independent_doctor' and l.hidden_at is null
    and not public.partner_listing_pin_current(l.application_id)
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
  union all
  select 'hidden', count(*)::bigint from mine l where l.hidden_at is not null;
$$;
comment on function public.admin_listing_counts() is 'L1 §5.1: dashboard counts over the listings the caller may read: pins to confirm, hidden.';
revoke execute on function public.admin_listing_counts() from public, anon, authenticated, service_role;
grant execute on function public.admin_listing_counts() to authenticated;

create function public.admin_listing_pin_request(p_application uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_l public.partner_listings%rowtype := public.partner_listing_staff(p_application, 'decide');
  v_addr record;
begin
  if v_l.partner_type = 'independent_doctor' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_listing_cap();
  select * into v_addr from public.partner_listing_address(p_application);
  -- Audited (and capped) before the app calls the Geocoding API, so the cap limits Google spend.
  perform public.write_audit((select auth.uid()), 'listing.pin_suggest_requested', 'partner_listing', p_application,
    jsonb_build_object('type', v_l.partner_type));
  return jsonb_build_object('address', v_addr.line, 'address_key', v_addr.key);
end;
$$;
comment on function public.admin_listing_pin_request(uuid) is 'L1 §4.5: before a geocoding call: decide permission, not your own, not a doctor, hourly cap; audits listing.pin_suggest_requested and returns the address line and key to geocode.';
revoke execute on function public.admin_listing_pin_request(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_listing_pin_request(uuid) to authenticated;

create function public.admin_set_listing_pin(p_application uuid, p_lat double precision, p_lng double precision,
  p_state text, p_address_key text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype := public.partner_listing_staff(p_application, 'decide');
begin
  if v_l.partner_type = 'independent_doctor' or p_state not in ('suggested', 'confirmed')
     or p_lat is null or p_lng is null or p_lat not between 6.0 and 37.6 or p_lng not between 68.0 and 97.5 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_listing_cap();
  v_l := public.partner_listing_lock(p_application);
  if p_address_key is distinct from (select a.key from public.partner_listing_address(p_application) a) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  update public.partner_listings
    set lat = p_lat, lng = p_lng, pin_state = p_state, pin_address_key = p_address_key, pin_set_at = now(), pin_set_by = v_uid
    where application_id = p_application;
  perform public.write_audit(v_uid, case p_state when 'confirmed' then 'listing.pin_confirmed' else 'listing.pin_suggested' end,
    'partner_listing', p_application, jsonb_build_object('type', v_l.partner_type));
end;
$$;
comment on function public.admin_set_listing_pin(uuid, double precision, double precision, text, text) is 'L1 §4.5: stores a suggested or confirmed pin for the address the caller saw (stale_request when the address changed). Decide permission, not your own, not doctors, India box, hourly cap. Coordinates are never written to the audit log.';
revoke execute on function public.admin_set_listing_pin(uuid, double precision, double precision, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_listing_pin(uuid, double precision, double precision, text, text) to authenticated;

create function public.admin_hide_listing(p_application uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype := public.partner_listing_staff(p_application, 'decide');
begin
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.partner_listing_cap();
  v_l := public.partner_listing_lock(p_application);
  if v_l.hidden_at is not null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partner_listings set hidden_at = now(), hidden_reason = btrim(p_reason), hidden_by = v_uid
    where application_id = p_application;
  perform public.write_audit(v_uid, 'listing.hidden', 'partner_listing', p_application, jsonb_build_object('type', v_l.partner_type));
end;
$$;
comment on function public.admin_hide_listing(uuid, text) is 'L1 §4.5: hides a listing from the public directory with a staff-only reason (staff reason rules). Decide permission, not your own, hourly cap; invalid_transition when already hidden.';
revoke execute on function public.admin_hide_listing(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_hide_listing(uuid, text) to authenticated;

create function public.admin_show_listing(p_application uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype := public.partner_listing_staff(p_application, 'decide');
begin
  perform public.partner_listing_cap();
  v_l := public.partner_listing_lock(p_application);
  if v_l.hidden_at is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partner_listings set hidden_at = null, hidden_reason = null, hidden_by = null
    where application_id = p_application;
  perform public.write_audit(v_uid, 'listing.shown', 'partner_listing', p_application, jsonb_build_object('type', v_l.partner_type));
end;
$$;
comment on function public.admin_show_listing(uuid) is 'L1 §4.5: shows a hidden listing again. Decide permission, not your own, hourly cap; invalid_transition when not hidden.';
revoke execute on function public.admin_show_listing(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_show_listing(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Creation on approval (§4.3): the existing trigger, same name, now for every type
-- ---------------------------------------------------------------------------------------------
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
  return null;
end;
$$;
comment on function public.partner_applications_create_shop() is 'P1 §5, §8.1; L1 §4.3: when an application becomes approved (first approval or restore): a shop gets its shop record, then every type gets its listing row (partner_listing_ensure), in the same transaction. A failure rolls the approval back.';

create or replace trigger partner_applications_create_shop
  after update of status on public.partner_applications
  for each row
  when (new.status = 'approved' and old.status is distinct from new.status)
  execute function public.partner_applications_create_shop();
comment on trigger partner_applications_create_shop on public.partner_applications is 'P1 §5, L1 §4.3: creates the shop record (shops) and the listing row (every type) on approval.';

-- admin_audit_page: latest body from 20261207120700_audit_viewer_shop_actions.sql, L1 edits marked "-- L1".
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
            or p_action like 'listing.%')  -- L1
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%'
           or l.action like 'listing.%')  -- L1
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;

-- my_shop_dashboard: latest body from 20261209120200_p2_functions.sql, L1 edits marked "-- L1".
create or replace function public.my_shop_dashboard(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.partners%rowtype := public.shop_owner_access(p_partner);
  v_state public.partner_effective_state := public.partner_effective_state(p_partner);
  v_open record;
  v_today jsonb;
  v_closure public.shop_temporary_closures%rowtype;
  v_due jsonb := public.shop_licence_due_item(p_partner);
  v_notes jsonb;
begin
  select * into v_open from public.shop_open_state(p_partner, now());
  select * into v_closure from public.shop_current_closure(p_partner);
  v_today := jsonb_build_object(
    'is_open', v_open.is_open,
    'source', v_open.source,
    'intervals', case when v_open.source = 'temporary_closure' then '[]'::jsonb
                      else (select d.intervals from public.shop_day_intervals(p_partner, public.ist_today()) d) end,
    'closure', case when v_closure.id is not null and v_closure.starts_on <= public.ist_today()
                    then jsonb_build_object('starts_on', v_closure.starts_on, 'ends_on', v_closure.ends_on) end);
  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_notes from (
    select v_due as x, 0 as ord where v_due is not null
    union all
    select jsonb_build_object('id', n.id, 'kind', n.kind, 'params', n.params, 'read_at', n.read_at, 'created_at', n.created_at),
           row_number() over (order by n.created_at desc, n.id desc)
    from public.partner_notifications n
    where n.partner_id = p_partner and n.user_id = (select auth.uid())
  ) t where ord <= 3;
  return jsonb_build_object(
    'effective_state', v_state,
    'state_reason', v_row.state_reason,
    'verified_on', public.partner_verified_on(p_partner),
    'submitted_at', v_row.submitted_at,
    'checklist', public.shop_checklist(p_partner),
    'escalated', v_row.escalated_at is not null,  -- P2
    -- L1: whether the shop is in the patient directory, and on the map
    'listing', (select jsonb_build_object('listed', cardinality(public.partner_listing_reasons(l.application_id)) = 0,
                  'on_map', public.partner_listing_pin_current(l.application_id))
                from public.partner_listings l where l.partner_id = p_partner),
    'can_submit', v_state in ('draft', 'changes_requested') and cardinality(public.shop_checklist_missing(p_partner)) = 0,
    'today', v_today,
    'licences', public.shop_licences_json(p_partner),
    'notifications', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(v_notes) e limit 3) z));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Backfill (§4.3): every approved or suspended application, and every application with a partners row,
-- so a partner suspended today is listed again when restored. No audit rows.
-- ---------------------------------------------------------------------------------------------
select public.partner_listing_ensure(a.id)
from public.partner_applications a
where a.status in ('approved', 'suspended')
   or exists (select 1 from public.partners p where p.application_id = a.id)
order by a.created_at, a.id;
