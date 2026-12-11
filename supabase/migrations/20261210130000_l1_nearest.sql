-- L1.1 M3 (docs/specs/listing-l1-public-directory.md §16): nearest listed shops/clinics by distance from a
-- geocoded PIN, online doctors from anywhere, directory_search without the "online-only everywhere" rank,
-- and verifying documents of approved clinic/doctor applications. New functions are service_role only.
-- Rollback: a new migration re-creating the earlier bodies; the new functions can stay unused.

create function public.directory_nearest(p_type public.partner_type, p_lat double precision, p_lng double precision,
  p_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := coalesce(p_limit, 10);
begin
  if p_type is null or p_type = 'independent_doctor' or p_lat is null or p_lng is null
     or p_lat not between 6.0 and 37.6 or p_lng not between 68.0 and 97.5 or v_limit not between 1 and 10 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (
    with pinned as (
      select l.application_id, l.reference, l.lat, l.lng
      from public.partner_listings l
      join public.partner_applications a on a.id = l.application_id
      where l.partner_type = p_type and a.status = 'approved' and l.hidden_at is null and l.pin_state = 'confirmed'
        and public.partner_listing_pin_current(l.application_id)
    ),
    measured as (
      select p.*, 6371.0088 * 2 * asin(least(1, sqrt(
               power(sin(radians(p.lat - p_lat) / 2), 2)
               + cos(radians(p_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - p_lng) / 2), 2)))) as km,
             lower(public.partner_listing_name(p.application_id)) as lname
      from pinned p
    ),
    near as (
      select m.* from measured m
      where m.km <= 300 and cardinality(public.partner_listing_reasons(m.application_id)) = 0
      order by m.km, m.lname, m.reference
      limit v_limit
    )
    select coalesce(jsonb_agg(public.directory_row(n.application_id, false)
             || jsonb_build_object('distance_km', round(n.km::numeric, 1)) order by n.km, n.lname, n.reference), '[]'::jsonb)
    from near n);
end;
$$;
comment on function public.directory_nearest(public.partner_type, double precision, double precision, integer) is 'L1.1 §16.1: up to 10 listed shops or clinics with a confirmed current pin, within 300 km of the origin (a geocoded PIN, never the device), nearest first, with distance_km. service_role only (the web server). invalid_input for doctors, a missing or out-of-India origin, or a bad limit.';
revoke execute on function public.directory_nearest(public.partner_type, double precision, double precision, integer) from public, anon, authenticated, service_role;
grant execute on function public.directory_nearest(public.partner_type, double precision, double precision, integer) to service_role;

create function public.directory_online_doctors(p_query text default null, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(lower(btrim(coalesce(p_query, ''))), '');
  v_limit integer := coalesce(p_limit, 20);
begin
  if (v_q is not null and char_length(v_q) not between 2 and 60) or v_limit not between 1 and 20 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (
    with docs as (
      select l.application_id, l.reference, lower(public.partner_listing_name(l.application_id)) as lname
      from public.partner_listings l
      join public.partner_applications a on a.id = l.application_id
      where l.partner_type = 'independent_doctor' and a.status = 'approved' and l.hidden_at is null
        and (a.type_details ->> 'consult_mode') in ('online', 'both')
    ),
    picked as (
      select d.* from docs d
      where (v_q is null or d.lname like replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
        and cardinality(public.partner_listing_reasons(d.application_id)) = 0
      order by d.lname, d.reference
      limit v_limit
    )
    select coalesce(jsonb_agg(public.directory_row(p.application_id, false) order by p.lname, p.reference), '[]'::jsonb)
    from picked p);
end;
$$;
comment on function public.directory_online_doctors(text, integer) is 'L1.1 §16.2: listed doctors who consult online (consult mode online or both), from anywhere, optional name prefix (2-60), by name, 1-20 rows. service_role only.';
revoke execute on function public.directory_online_doctors(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.directory_online_doctors(text, integer) to service_role;


-- directory_search: L1 body; L1.1 drops rank 2 (online-only doctors come from directory_online_doctors).
create or replace function public.directory_search(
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
      when c.online_only then null  -- L1.1: online-only doctors are listed by directory_online_doctors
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

-- admin_verify_partner_document: P3 body; L1.1 also accepts approved clinic/doctor applications (verify only).
create or replace function public.admin_verify_partner_document(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_application uuid;
  v_app public.partner_applications%rowtype;
  v_doc public.partner_documents%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select d.application_id into v_application from public.partner_documents d where d.id = p_id;
  if v_application is null then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  perform public.partner_document_reviewable(v_application, 'decide');
  select * into v_app from public.partner_applications where id = v_application for update;
  -- L1.1 §16.3: approved clinic and doctor applications may have documents verified (shops keep the P3 licence flow).
  if not (v_app.status in ('submitted', 'under_review')
          or (v_app.status = 'approved' and v_app.partner_type in ('clinic', 'independent_doctor'))) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  select * into v_doc from public.partner_documents where id = p_id for update;
  if v_doc.deleted_at is not null or v_doc.review_state <> 'uploaded' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if v_doc.verified_at is not null then
    return;  -- already verified: no-op
  end if;
  update public.partner_documents set verified_at = now() where id = p_id;
  perform public.write_audit(v_uid, 'partner_document.verified', 'partner_document', p_id,
    jsonb_build_object('doc_type', v_doc.doc_type)
      || case when v_app.status = 'approved' then jsonb_build_object('after_approval', true) else '{}'::jsonb end);
end;
$$;
comment on function public.admin_verify_partner_document(uuid) is 'P3 §3.2, L1.1 §16.3: staff with partner.<type>.decide mark one live uploaded document verified: while the application is submitted or under_review, or (clinic and independent doctor only) after approval. Not your own application. Repeat calls change nothing.';
comment on function public.directory_search(public.partner_type, text, text, text, boolean, jsonb, integer) is 'L1 §4.4, L1.1 §16.2: listed partners of one type for a PIN (rank 0 same PIN, 1 same first three digits) or city (normalised key with aliases). Online-only doctors are not matched here (directory_online_doctors). Optional name prefix (2-60), open-now (shops), keyset cursor {rank,name,ref}, 1-20 rows. service_role only (the web server). invalid_input on bad input.';
