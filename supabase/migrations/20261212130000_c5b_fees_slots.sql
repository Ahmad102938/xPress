-- C5b fees, the clinic's visit switch and appointment slots (docs/specs/clinic-c5b-fees-modes-slots.md §6 is the
-- build contract). Fees within HCQ limits (placeholders, D3/G10); a clinic switches visits off per link (PC §21);
-- doctor_slots computes free slots from timings, clinic hours, special days, closures and leave (G5, D7).
-- Replaced (latest bodies from 20261212120000_c5a_doctor_timings.sql): dsched_link_json, my_doctor_schedules,
-- admin_doctor_schedules. Rollback: drop the two tables and the new functions, restore the C5a bodies.

insert into public.app_settings (key, int_value, is_public) values
  ('doctor_fee_min_paise', 10000, false),
  ('doctor_fee_max_paise', 500000, false),
  ('doctor_slot_min_notice_minutes', 60, false),
  ('doctor_slot_max_days', 14, false)
on conflict (key) do nothing;

create table public.doctor_fees (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.partners (id) on delete restrict,
  link_id uuid references public.clinic_doctor_links (id) on delete restrict,
  amount_paise integer not null check (amount_paise > 0 and amount_paise % 100 = 0),
  set_by uuid not null references auth.users (id) on delete restrict,
  set_at timestamptz not null default clock_timestamp()
);
comment on table public.doctor_fees is 'C5b: a doctor''s consultation fee per place (a clinic link, or online when link_id is null), in paise, whole rupees. Append-only; the current fee is the latest row. Limits are settings (placeholders).';
create index doctor_fees_current_idx on public.doctor_fees
  (doctor_id, coalesce(link_id, '00000000-0000-0000-0000-000000000000'::uuid), set_at desc, id desc);
alter table public.doctor_fees enable row level security;
revoke all on public.doctor_fees from public, anon, authenticated, service_role;
create trigger doctor_fees_no_update before update or delete on public.doctor_fees
  for each row execute function public.reject_mutation();

create table public.clinic_link_switches (
  link_id uuid primary key references public.clinic_doctor_links (id) on delete restrict,
  visits_off boolean not null,
  changed_by uuid not null references auth.users (id) on delete restrict,
  changed_at timestamptz not null default clock_timestamp()
);
comment on table public.clinic_link_switches is 'C5b: a clinic''s switch for visits at the clinic, per link (PC §21: a clinic can switch a mode off). No row = visits on. History is in the audit log.';
alter table public.clinic_link_switches enable row level security;
revoke all on public.clinic_link_switches from public, anon, authenticated, service_role;
create trigger clinic_link_switches_no_delete before delete on public.clinic_link_switches
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------
create function public.doctor_fee_current(p_doctor uuid, p_link uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select f.amount_paise from public.doctor_fees f
  where f.doctor_id = p_doctor and coalesce(f.link_id, '00000000-0000-0000-0000-000000000000'::uuid)
                                   = coalesce(p_link, '00000000-0000-0000-0000-000000000000'::uuid)
  order by f.set_at desc, f.id desc limit 1;
$$;

create function public.doctor_fee_outside(p_amount integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_amount is not null and (p_amount < public.shop_setting('doctor_fee_min_paise', 10000)
                                   or p_amount > public.shop_setting('doctor_fee_max_paise', 500000));
$$;

create function public.clinic_visits_off(p_link uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.visits_off from public.clinic_link_switches s where s.link_id = p_link), false);
$$;

-- Why a place has no slots at all (null = it may have slots).
create function public.doctor_place_unavailable(p_doctor uuid, p_link uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_link is null and not public.dsched_mode_ok(p_doctor, true) then 'mode_not_offered'
    when p_link is not null and not public.dsched_mode_ok(p_doctor, false) then 'mode_not_offered'
    when p_link is not null and not exists (select 1 from public.clinic_doctor_links l where l.id = p_link and l.doctor_id = p_doctor
                                            and public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)) then 'link_not_live'
    when p_link is not null and public.clinic_visits_off(p_link) then 'visits_off'
    when not exists (select 1 from public.doctor_schedule_versions v where v.doctor_id = p_doctor
                     and v.link_id is not distinct from p_link and v.state = 'active') then 'no_timings'
  end;
$$;

-- Free slots of one place (online when p_link is null) for p_days IST dates from p_from. One set-based query.
create function public.doctor_slots(p_doctor uuid, p_link uuid, p_from date, p_days integer)
returns table (starts_at timestamptz, ends_at timestamptz, slot tstzrange)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select public.shop_setting('doctor_slot_buffer_minutes', 0) as buf,
           now() + make_interval(mins => public.shop_setting('doctor_slot_min_notice_minutes', 60)) as notice,
           (select l.clinic_id from public.clinic_doctor_links l where l.id = p_link and l.doctor_id = p_doctor) as clinic,
           public.doctor_place_unavailable(p_doctor, p_link) is null as ok
  ),
  days as (
    select (p_from + g)::date as d
    from params, generate_series(0, least(greatest(coalesce(p_days, 0), 0), public.shop_setting('doctor_slot_max_days', 14)) - 1) g
    where params.ok
  ),
  ver as (
    select days.d, v.week, v.slot_minutes
    from days
    cross join lateral (select x.week, x.slot_minutes from public.doctor_schedule_versions x
                        where x.doctor_id = p_doctor and x.link_id is not distinct from p_link and x.state = 'active'
                          and x.effective_from <= days.d
                        order by x.effective_from desc limit 1) v
    where not exists (select 1 from public.doctor_leave lv where lv.doctor_id = p_doctor and lv.removed_at is null
                      and lv.starts_on <= days.d and days.d <= lv.ends_on)
  ),
  doc as (
    select ver.d, ver.slot_minutes, public.dsched_min(i ->> 0) as a, public.dsched_min(i ->> 1) as b
    from ver, jsonb_array_elements(coalesce(ver.week -> extract(isodow from ver.d)::int::text, '[]'::jsonb)) i
  ),
  cut as (
    select doc.d, m as s, m + doc.slot_minutes as e
    from doc, params, generate_series(doc.a, doc.b - doc.slot_minutes, doc.slot_minutes + params.buf) m
  ),
  clinic_day as (
    select days.d, coalesce(
             (select case when sd.closed then '[]'::jsonb else sd.intervals end from public.shop_special_days sd
              where sd.partner_id = params.clinic and sd.on_date = days.d and sd.removed_at is null),
             public.shop_current_week(params.clinic) -> extract(isodow from days.d)::int::text,
             '[]'::jsonb) as intervals
    from days, params where params.clinic is not null
  ),
  timed as (
    select cut.d, cut.s, cut.e,
           (cut.d::timestamp + make_interval(mins => cut.s)) at time zone 'Asia/Kolkata' as st,
           (cut.d::timestamp + make_interval(mins => cut.e)) at time zone 'Asia/Kolkata' as en
    from cut
  )
  select t.st, t.en, tstzrange(t.st, t.en, '[)')
  from timed t, params
  where t.st >= params.notice
    and (p_link is null or (
      exists (select 1 from clinic_day c, jsonb_array_elements(c.intervals) ci
              where c.d = t.d and public.dsched_min(ci ->> 0) <= t.s and t.e <= public.dsched_min(ci ->> 1))
      and not exists (select 1 from public.shop_temporary_closures tc
                      where tc.partner_id = params.clinic and tc.starts_on <= t.d and (tc.ends_on is null or tc.ends_on >= t.d)
                        and (tc.ended_at is null or tc.ended_at > t.st))))
  order by t.st;
$$;
comment on function public.doctor_slots(uuid, uuid, date, integer) is 'C5b: free slots of a doctor at one place (online when p_link is null) for up to doctor_slot_max_days IST dates: the timings in effect each day, cut from the doctor''s interval start by slot + buffer, inside the clinic''s hours (special day first) and outside closures and leave, starting after the minimum notice. Bookings are subtracted in C7.';

create function public.doctor_slot_ok(p_doctor uuid, p_link uuid, p_starts_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.doctor_slots(p_doctor, p_link, (p_starts_at at time zone 'Asia/Kolkata')::date, 1) s
                 where s.starts_at = p_starts_at);
$$;
comment on function public.doctor_slot_ok(uuid, uuid, timestamptz) is 'C5b: internal point check for C7: this start is a free slot of the place now.';

-- The slot preview payload shared by the doctor and clinic reads.
create function public.doctor_slots_json(p_doctor uuid, p_link uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fee integer := public.doctor_fee_current(p_doctor, p_link);
begin
  if p_from is null or p_from < public.ist_today() or p_from > public.ist_today() + public.shop_setting('doctor_schedule_lead_days', 60) then
    raise exception 'invalid_field:from' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > public.shop_setting('doctor_slot_max_days', 14) then
    raise exception 'invalid_field:days' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'fee_paise', v_fee, 'fee_outside_limits', public.doctor_fee_outside(v_fee),
    'fee_limits', jsonb_build_object('min', public.shop_setting('doctor_fee_min_paise', 10000), 'max', public.shop_setting('doctor_fee_max_paise', 500000)),
    'visits_off', case when p_link is null then false else public.clinic_visits_off(p_link) end,
    'unavailable', public.doctor_place_unavailable(p_doctor, p_link),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at) order by s.starts_at)
                       from public.doctor_slots(p_doctor, p_link, p_from, p_days) s), '[]'::jsonb));
end;
$$;

revoke execute on function public.doctor_fee_current(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_fee_outside(integer) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_visits_off(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_place_unavailable(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_slots(uuid, uuid, date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_slot_ok(uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_slots_json(uuid, uuid, date, integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------------------------
create function public.set_doctor_fee(p_workspace uuid, p_link uuid, p_amount_paise integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_link public.clinic_doctor_links%rowtype;
  v_at timestamptz;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_amount_paise is null or p_amount_paise % 100 <> 0 or public.doctor_fee_outside(p_amount_paise) then
    raise exception 'invalid_field:amount' using errcode = '22023';
  end if;
  if p_link is null then
    v_p := public.doctor_owner_lock(p_workspace);
    if not public.dsched_mode_ok(v_p.id, true) then
      raise exception 'mode_not_offered' using errcode = 'P0001';
    end if;
  else
    select * into v_link from public.clinic_doctor_links where id = p_link and doctor_id = v_p.id;
    if v_link.id is null then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    perform public.clinic_doctor_pair_lock(v_link.clinic_id, v_link.doctor_id);
    v_p := public.doctor_owner_record(p_workspace);
    select * into v_link from public.clinic_doctor_links where id = p_link for update;
    if v_link.state <> 'active' then
      raise exception 'not_editable' using errcode = 'P0001';
    end if;
    if not public.dsched_mode_ok(v_p.id, false) then
      raise exception 'mode_not_offered' using errcode = 'P0001';
    end if;
  end if;
  if public.doctor_fee_current(v_p.id, p_link) is not distinct from p_amount_paise then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) values (v_p.id, p_link, p_amount_paise, v_uid)
  returning set_at into v_at;
  perform public.write_audit(v_uid, 'doctor_schedule.fee_set', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
  return jsonb_build_object('link_id', p_link, 'amount_paise', p_amount_paise, 'set_at', v_at);
end;
$$;
comment on function public.set_doctor_fee(uuid, uuid, integer) is 'C5b: the doctor sets their fee for online (p_link null) or an active clinic link, within HCQ limits, whole rupees. Takes effect at once.';

create function public.set_clinic_doctor_visits(p_workspace uuid, p_link uuid, p_off boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
  v_link public.clinic_doctor_links%rowtype;
  v_at timestamptz := clock_timestamp();
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if p_off is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into v_link from public.clinic_doctor_links where id = p_link and clinic_id = v_clinic.id;
  if v_link.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_doctor_pair_lock(v_link.clinic_id, v_link.doctor_id);
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select * into v_link from public.clinic_doctor_links where id = p_link for update;
  if v_link.state <> 'active' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if public.clinic_visits_off(p_link) = p_off then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  insert into public.clinic_link_switches (link_id, visits_off, changed_by, changed_at) values (p_link, p_off, v_uid, v_at)
  on conflict (link_id) do update set visits_off = excluded.visits_off, changed_by = excluded.changed_by, changed_at = excluded.changed_at;
  perform public.write_audit(v_uid, 'doctor_schedule.visits_switched', 'partner', v_link.doctor_id,
    jsonb_build_object('side', 'clinic', 'to', case when p_off then 'off' else 'on' end));
  return jsonb_build_object('link_id', p_link, 'visits_off', p_off, 'changed_at', v_at);
end;
$$;
comment on function public.set_clinic_doctor_visits(uuid, uuid, boolean) is 'C5b: a clinic owner or admin switches visits at the clinic off or on for an active link (it cannot add a mode the doctor does not offer).';

-- ---------------------------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------------------------
create function public.my_doctor_slots(p_workspace uuid, p_link uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_link is not null and not exists (select 1 from public.clinic_doctor_links where id = p_link and doctor_id = v_p.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return public.doctor_slots_json(v_p.id, p_link, p_from, p_days);
end;
$$;

create function public.my_clinic_doctor_slots(p_workspace uuid, p_link uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
  v_doctor uuid;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select doctor_id into v_doctor from public.clinic_doctor_links where id = p_link and clinic_id = v_clinic.id;
  if v_doctor is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return public.doctor_slots_json(v_doctor, p_link, p_from, p_days);
end;
$$;

-- dsched_link_json: C5a body plus fee_paise (this link only), fee_outside_limits and visits_off.
create or replace function public.dsched_link_json(p_link uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.dsched_place_json(l.doctor_id, l.id) || jsonb_build_object(
    'link_id', l.id,
    'live', public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state),
    'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
    'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                 'speciality', da.type_details ->> 'speciality'),
    'clinic_week', coalesce(public.shop_current_week(l.clinic_id), '{}'::jsonb),
    'mode_offered', public.dsched_mode_ok(l.doctor_id, false),
    'outside_clinic_hours', coalesce(public.dsched_outside(
      (select v.week from public.doctor_schedule_versions v where v.link_id = l.id and v.state = 'active'
         and v.effective_from <= public.ist_today() order by v.effective_from desc limit 1),
      coalesce(public.shop_current_week(l.clinic_id), '{}'::jsonb)) is not null, false),
    -- C5b
    'fee_paise', public.doctor_fee_current(l.doctor_id, l.id),
    'fee_outside_limits', public.doctor_fee_outside(public.doctor_fee_current(l.doctor_id, l.id)),
    'visits_off', public.clinic_visits_off(l.id))
  from public.clinic_doctor_links l
  join public.partners cp on cp.id = l.clinic_id
  join public.partners dp on dp.id = l.doctor_id join public.partner_applications da on da.id = dp.application_id
  where l.id = p_link;
$$;

-- my_doctor_schedules: C5a body; the online block adds fee_paise and fee_outside_limits; adds fee_limits.
create or replace function public.my_doctor_schedules(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  return jsonb_build_object(
    'consult_mode', (select coalesce(a.type_details ->> 'consult_mode', 'both') from public.partner_applications a where a.id = v_p.application_id),
    'slot_minutes_default', public.shop_setting('doctor_slot_minutes_default', 15),
    'max_intervals_per_day', public.shop_setting('doctor_max_intervals_per_day', 4),
    'lead_days', public.shop_setting('doctor_schedule_lead_days', 60),
    'fee_limits', jsonb_build_object('min', public.shop_setting('doctor_fee_min_paise', 10000), 'max', public.shop_setting('doctor_fee_max_paise', 500000)),
    'online', public.dsched_place_json(v_p.id, null) || jsonb_build_object('mode_offered', public.dsched_mode_ok(v_p.id, true),
      'fee_paise', public.doctor_fee_current(v_p.id, null),
      'fee_outside_limits', public.doctor_fee_outside(public.doctor_fee_current(v_p.id, null))),
    'clinics', coalesce((select jsonb_agg(public.dsched_link_json(l.id) order by l.decided_at) from public.clinic_doctor_links l
                         where l.doctor_id = v_p.id and l.state = 'active'), '[]'::jsonb),
    'leave', public.dsched_leave_json(v_p.id));
end;
$$;

-- admin_doctor_schedules: C5a body; the online block adds fee_paise.
create or replace function public.admin_doctor_schedules(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('partner.doctor.read') or public.has_permission('partner.clinic.read')) then
    perform public.staff_require('partner.doctor.read');
  end if;
  if not exists (select 1 from public.partners where id = p_partner and partner_type = 'independent_doctor') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'online', public.dsched_place_json(p_partner, null) || jsonb_build_object('fee_paise', public.doctor_fee_current(p_partner, null)),
    'clinics', coalesce((select jsonb_agg(public.dsched_link_json(l.id) order by l.decided_at) from public.clinic_doctor_links l
                         where l.doctor_id = p_partner and l.state = 'active'), '[]'::jsonb),
    'leave', public.dsched_leave_json(p_partner));
end;
$$;

revoke execute on function public.set_doctor_fee(uuid, uuid, integer) from public, anon, authenticated, service_role;
revoke execute on function public.set_clinic_doctor_visits(uuid, uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.my_doctor_slots(uuid, uuid, date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_doctor_slots(uuid, uuid, date, integer) from public, anon, authenticated, service_role;
grant execute on function public.set_doctor_fee(uuid, uuid, integer) to authenticated;
grant execute on function public.set_clinic_doctor_visits(uuid, uuid, boolean) to authenticated;
grant execute on function public.my_doctor_slots(uuid, uuid, date, integer) to authenticated;
grant execute on function public.my_clinic_doctor_slots(uuid, uuid, date, integer) to authenticated;
