-- C6 the clinic's doctors and a doctor's places on the patient site (docs/specs/clinic-c6-public-roster.md §5 is
-- the build contract). One service_role read; no existing body changes. Only real, current data: live links,
-- listed parties, in-limit fees, timings clipped to the clinic's hours, a current closure.
-- Rollback: drop the three new functions.

-- HH:MM for minutes 0..1440 (1440 = 24:00).
create function public.dsched_hhmm(p_minutes integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select lpad((p_minutes / 60)::text, 2, '0') || ':' || lpad((p_minutes % 60)::text, 2, '0');
$$;

-- The week's intervals clipped to the outer week; empty days are dropped (null when nothing is left).
create function public.dsched_clip(p_week jsonb, p_outer jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select nullif(coalesce(jsonb_object_agg(x.d, x.intervals), '{}'::jsonb), '{}'::jsonb)
  from (
    select d, jsonb_agg(jsonb_build_array(public.dsched_hhmm(s), public.dsched_hhmm(e)) order by s) as intervals
    from (
      select d,
             greatest(public.dsched_min(i ->> 0), public.dsched_min(o ->> 0)) as s,
             least(public.dsched_min(i ->> 1), public.dsched_min(o ->> 1)) as e
      from unnest(array['1','2','3','4','5','6','7']) d,
           jsonb_array_elements(coalesce(p_week -> d, '[]'::jsonb)) i,
           jsonb_array_elements(coalesce(p_outer -> d, '[]'::jsonb)) o
    ) y
    where s < e
    group by d
  ) x;
$$;

-- The non-empty days of the week in effect today at a place (online when p_link is null), else null.
create function public.dsched_week_today(p_doctor uuid, p_link uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select nullif((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(w.week) e(k, v)
                 where jsonb_array_length(v) > 0), '{}'::jsonb)
  from (select x.week from public.doctor_schedule_versions x
        where x.doctor_id = p_doctor and x.link_id is not distinct from p_link and x.state = 'active'
          and x.effective_from <= public.ist_today()
        order by x.effective_from desc limit 1) w;
$$;

create function public.directory_public_fee(p_doctor uuid, p_link uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select f from (select public.doctor_fee_current(p_doctor, p_link) as f) z
  where f is not null and not public.doctor_fee_outside(f);
$$;

revoke execute on function public.dsched_hhmm(integer) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_clip(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_week_today(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.directory_public_fee(uuid, uuid) from public, anon, authenticated, service_role;

create function public.directory_places(p_reference text)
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
            'week', public.dsched_clip(public.dsched_week_today(pg.doctor_id, pg.link_id),
                                       coalesce(public.shop_current_week(v_p.id), '{}'::jsonb))))
          order by lower(pg.name), pg.reference) from page pg), '[]'::jsonb)));
  elsif v_p.partner_type = 'independent_doctor' then
    return jsonb_build_object('type', 'doctor',
      'clinics', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'reference', k.reference, 'name', k.name, 'city', k.city,
            'fee_paise', public.directory_public_fee(v_p.id, k.link_id),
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
comment on function public.directory_places(text) is 'C6: public places of a listed clinic (its live, listed doctors with badge, in-limit fee and timings clipped to clinic hours) or of a listed doctor (live clinics with fee, timings and a current closure; online fee and timings). service_role only.';
revoke execute on function public.directory_places(text) from public, anon, authenticated, service_role;
grant execute on function public.directory_places(text) to service_role;
