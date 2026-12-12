-- C5a doctor timings (docs/specs/clinic-c5a-doctor-timings.md §7 is the build contract). Weekly timings per place
-- (online, or a clinic link), with effective dates; the clinic proposes, the doctor accepts; the doctor sets
-- online timings and leave. D7: one doctor is never in two places at once (checked at every activation).
-- Replaced: admin_audit_page (latest body 20261212110000_c4_links.sql; adds doctor_schedule.%).
-- Rollback: drop the two tables and the new functions; no existing data changes.

insert into public.app_settings (key, int_value, is_public) values
  ('doctor_slot_minutes_default', 15, false),
  ('doctor_slot_buffer_minutes', 0, false),
  ('doctor_schedule_writes_per_hour', 60, false),
  ('doctor_max_intervals_per_day', 4, false),
  ('doctor_schedule_lead_days', 60, false)
on conflict (key) do nothing;

create table public.doctor_schedule_versions (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.partners (id) on delete restrict,
  link_id uuid references public.clinic_doctor_links (id) on delete restrict,
  week jsonb not null,
  slot_minutes integer not null check (slot_minutes between 10 and 60 and slot_minutes % 5 = 0),
  effective_from date not null,
  state text not null check (state in ('proposed', 'active', 'declined', 'withdrawn', 'superseded')),
  proposed_side text not null check (proposed_side in ('clinic', 'doctor')),
  proposed_by uuid not null references auth.users (id) on delete restrict,
  proposed_at timestamptz not null default clock_timestamp(),
  decided_by uuid references auth.users (id) on delete restrict,
  decided_at timestamptz,
  decline_reason text check (decline_reason is null or char_length(decline_reason) <= 500),
  check ((link_id is null) <= (proposed_side = 'doctor'))
);
comment on table public.doctor_schedule_versions is 'C5a: a doctor''s weekly timings for one place (a clinic link, or online when link_id is null), IST, shop week format. An active version applies from effective_from until the next active version of the same place. Identity and proposal columns frozen; no deletes.';
create unique index doctor_schedule_active_idx on public.doctor_schedule_versions
  (doctor_id, coalesce(link_id, '00000000-0000-0000-0000-000000000000'::uuid), effective_from) where state = 'active';
create unique index doctor_schedule_proposed_idx on public.doctor_schedule_versions
  (doctor_id, coalesce(link_id, '00000000-0000-0000-0000-000000000000'::uuid)) where state = 'proposed';
create index doctor_schedule_link_idx on public.doctor_schedule_versions (link_id) where link_id is not null;
alter table public.doctor_schedule_versions enable row level security;
revoke all on public.doctor_schedule_versions from public, anon, authenticated, service_role;

create function public.doctor_schedule_versions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.doctor_id, new.link_id, new.week, new.slot_minutes, new.effective_from, new.proposed_side, new.proposed_by, new.proposed_at)
     is distinct from (old.id, old.doctor_id, old.link_id, old.week, old.slot_minutes, old.effective_from, old.proposed_side, old.proposed_by, old.proposed_at)
     or not ((old.state = 'proposed' and new.state in ('active', 'declined', 'withdrawn'))
             or (old.state = 'active' and new.state = 'superseded')) then
    raise exception 'invalid_field:state' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.doctor_schedule_versions_guard() from public, anon, authenticated, service_role;
create trigger doctor_schedule_versions_guard before update on public.doctor_schedule_versions
  for each row execute function public.doctor_schedule_versions_guard();
create trigger doctor_schedule_versions_no_delete before delete on public.doctor_schedule_versions
  for each row execute function public.reject_mutation();

create table public.doctor_leave (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.partners (id) on delete restrict,
  starts_on date not null,
  ends_on date not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  removed_by uuid references auth.users (id) on delete restrict,
  removed_at timestamptz,
  check (ends_on >= starts_on and ends_on - starts_on < 90)
);
comment on table public.doctor_leave is 'C5a: a doctor''s leave days (IST dates, inclusive); they block every place. Only removal is an update; no deletes.';
create index doctor_leave_doctor_idx on public.doctor_leave (doctor_id, starts_on) where removed_at is null;
alter table public.doctor_leave enable row level security;
revoke all on public.doctor_leave from public, anon, authenticated, service_role;

create function public.doctor_leave_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.doctor_id, new.starts_on, new.ends_on, new.created_by, new.created_at)
     is distinct from (old.id, old.doctor_id, old.starts_on, old.ends_on, old.created_by, old.created_at)
     or old.removed_at is not null then
    raise exception 'invalid_field:removed_at' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.doctor_leave_guard() from public, anon, authenticated, service_role;
create trigger doctor_leave_guard before update on public.doctor_leave
  for each row execute function public.doctor_leave_guard();
create trigger doctor_leave_no_delete before delete on public.doctor_leave
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Week helpers (pure)
-- ---------------------------------------------------------------------------------------------
create function public.dsched_min(p_time text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select split_part(p_time, ':', 1)::integer * 60 + split_part(p_time, ':', 2)::integer;
$$;

-- The week is valid for these slot minutes: shop week format, at most N intervals a day, each a whole number of slots.
create function public.dsched_week_ok(p_week jsonb, p_slot integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.shop_week_ok(p_week, public.shop_setting('doctor_max_intervals_per_day', 4))
     and not exists (select 1 from unnest(array['1','2','3','4','5','6','7']) d, jsonb_array_elements(p_week -> d) i
                     where (public.dsched_min(i ->> 1) - public.dsched_min(i ->> 0)) % p_slot <> 0);
$$;

-- The first weekday (1-7) with an interval not inside the outer week, else null.
create function public.dsched_outside(p_week jsonb, p_outer jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select min(d::integer) from unnest(array['1','2','3','4','5','6','7']) d, jsonb_array_elements(p_week -> d) i
  where not exists (select 1 from jsonb_array_elements(coalesce(p_outer -> d, '[]'::jsonb)) o
                    where public.dsched_min(o ->> 0) <= public.dsched_min(i ->> 0)
                      and public.dsched_min(i ->> 1) <= public.dsched_min(o ->> 1));
$$;

-- Two weeks share some time (touching intervals do not overlap).
create function public.dsched_overlaps(p_a jsonb, p_b jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (select 1 from unnest(array['1','2','3','4','5','6','7']) d,
                 jsonb_array_elements(coalesce(p_a -> d, '[]'::jsonb)) a, jsonb_array_elements(coalesce(p_b -> d, '[]'::jsonb)) b
                 where public.dsched_min(a ->> 0) < public.dsched_min(b ->> 1)
                   and public.dsched_min(b ->> 0) < public.dsched_min(a ->> 1));
$$;

-- The doctor's consultation mode offers this place (no recorded mode = both).
create function public.dsched_mode_ok(p_doctor uuid, p_online boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(a.type_details ->> 'consult_mode', 'both') in (case when p_online then 'online' else 'at_clinic' end, 'both')
  from public.partners p join public.partner_applications a on a.id = p.application_id where p.id = p_doctor;
$$;

-- The first other place whose timings overlap the candidate on or after its effective date: 'online' or the
-- clinic reference; null when none. Other places: online, and every link of the doctor in state active.
create function public.dsched_conflict(p_doctor uuid, p_link uuid, p_from date, p_week jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when v.link_id is null then 'online' else (select p.reference from public.clinic_doctor_links l
                                                          join public.partners p on p.id = l.clinic_id where l.id = v.link_id) end
  from public.doctor_schedule_versions v
  where v.doctor_id = p_doctor and v.state = 'active'
    and v.link_id is distinct from p_link
    and (v.link_id is null or exists (select 1 from public.clinic_doctor_links l where l.id = v.link_id and l.state = 'active'))
    and (v.effective_from > p_from
         or v.effective_from = (select max(x.effective_from) from public.doctor_schedule_versions x
                                where x.doctor_id = p_doctor and x.state = 'active' and x.link_id is not distinct from v.link_id
                                  and x.effective_from <= p_from))
    and public.dsched_overlaps(v.week, p_week)
  order by v.link_id nulls first
  limit 1;
$$;

-- Activates a version: later-or-same-date active versions of the place become superseded.
create function public.dsched_activate(p_version uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.doctor_schedule_versions%rowtype;
begin
  select * into v from public.doctor_schedule_versions where id = p_version;
  update public.doctor_schedule_versions set state = 'superseded'
  where doctor_id = v.doctor_id and link_id is not distinct from v.link_id and state = 'active'
    and effective_from >= v.effective_from and id <> v.id;
  if v.state = 'proposed' then
    update public.doctor_schedule_versions set state = 'active', decided_by = (select auth.uid()), decided_at = clock_timestamp()
    where id = p_version;
  end if;
end;
$$;

create function public.dsched_cap()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.audit_log l where l.actor_id = (select auth.uid()) and l.action like 'doctor\_schedule.%'
      and l.created_at > now() - interval '1 hour') >= public.shop_setting('doctor_schedule_writes_per_hour', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

create function public.dsched_check_input(p_week jsonb, p_slot integer, p_from date)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_slot is null or p_slot not between 10 and 60 or p_slot % 5 <> 0 then
    raise exception 'invalid_field:slot_minutes' using errcode = '22023';
  end if;
  if not coalesce(public.dsched_week_ok(p_week, p_slot), false) then
    raise exception 'invalid_field:week' using errcode = '22023';
  end if;
  if p_from is null or p_from < public.ist_today() or p_from > public.ist_today() + public.shop_setting('doctor_schedule_lead_days', 60) then
    raise exception 'invalid_field:effective_from' using errcode = '22023';
  end if;
end;
$$;

-- A version as returned to the apps.
create function public.dsched_json(p_id uuid, p_stale boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', v.id, 'week', v.week, 'slot_minutes', v.slot_minutes, 'effective_from', v.effective_from,
    'state', v.state, 'proposed_at', v.proposed_at, 'decided_at', v.decided_at, 'decline_reason', v.decline_reason,
    'stale', p_stale)
  from public.doctor_schedule_versions v where v.id = p_id;
$$;

-- The timings of one place: in effect today, upcoming, the pending proposal, the last decline.
create function public.dsched_place_json(p_doctor uuid, p_link uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'current', (select public.dsched_json(v.id) from public.doctor_schedule_versions v
                where v.doctor_id = p_doctor and v.link_id is not distinct from p_link and v.state = 'active'
                  and v.effective_from <= public.ist_today() order by v.effective_from desc limit 1),
    'upcoming', coalesce((select jsonb_agg(public.dsched_json(v.id) order by v.effective_from) from public.doctor_schedule_versions v
                where v.doctor_id = p_doctor and v.link_id is not distinct from p_link and v.state = 'active'
                  and v.effective_from > public.ist_today()), '[]'::jsonb),
    'proposed', (select public.dsched_json(v.id) from public.doctor_schedule_versions v
                 where v.doctor_id = p_doctor and v.link_id is not distinct from p_link and v.state = 'proposed'),
    'last_declined', (select public.dsched_json(v.id) from public.doctor_schedule_versions v
                      where v.doctor_id = p_doctor and v.link_id is not distinct from p_link and v.state = 'declined'
                      order by v.decided_at desc limit 1));
$$;

create function public.dsched_leave_json(p_doctor uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'starts_on', l.starts_on, 'ends_on', l.ends_on) order by l.starts_on), '[]'::jsonb)
  from public.doctor_leave l where l.doctor_id = p_doctor and l.removed_at is null and l.ends_on >= public.ist_today();
$$;

-- One clinic link's block for the doctor, clinic and staff reads.
create function public.dsched_link_json(p_link uuid)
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
      coalesce(public.shop_current_week(l.clinic_id), '{}'::jsonb)) is not null, false))
  from public.clinic_doctor_links l
  join public.partners cp on cp.id = l.clinic_id
  join public.partners dp on dp.id = l.doctor_id join public.partner_applications da on da.id = dp.application_id
  where l.id = p_link;
$$;

revoke execute on function public.dsched_min(text) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_week_ok(jsonb, integer) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_outside(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_overlaps(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_mode_ok(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_conflict(uuid, uuid, date, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_activate(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_cap() from public, anon, authenticated, service_role;
revoke execute on function public.dsched_check_input(jsonb, integer, date) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_json(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_place_json(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_leave_json(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.dsched_link_json(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Doctor
-- ---------------------------------------------------------------------------------------------
create function public.save_doctor_online_schedule(p_workspace uuid, p_week jsonb, p_slot_minutes integer, p_effective_from date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_from date := coalesce(p_effective_from, public.ist_today());
  v_conflict text;
  v_id uuid;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  perform public.dsched_check_input(p_week, p_slot_minutes, v_from);
  if not public.dsched_mode_ok(v_p.id, true) then
    raise exception 'mode_not_offered' using errcode = 'P0001';
  end if;
  v_conflict := public.dsched_conflict(v_p.id, null, v_from, p_week);
  if v_conflict is not null then
    raise exception 'schedule_overlap' using errcode = 'P0001', detail = v_conflict;
  end if;
  perform public.dsched_cap();
  update public.doctor_schedule_versions set state = 'superseded'
  where doctor_id = v_p.id and link_id is null and state = 'active' and effective_from >= v_from;
  insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side,
    proposed_by, decided_by, decided_at)
  values (v_p.id, null, p_week, p_slot_minutes, v_from, 'active', 'doctor', v_uid, v_uid, clock_timestamp())
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_schedule.online_saved', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
  return jsonb_build_object('id', v_id, 'state', 'active', 'effective_from', v_from);
end;
$$;
comment on function public.save_doctor_online_schedule(uuid, jsonb, integer, date) is 'C5a: the doctor sets their weekly online timings from a date (today to +60 days); refused when the mode has no online or it overlaps another place.';

create function public.respond_doctor_schedule(p_workspace uuid, p_version uuid, p_accept boolean, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v public.doctor_schedule_versions%rowtype;
  v_link public.clinic_doctor_links%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_day integer;
  v_conflict text;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_accept is null or (v_reason is not null and char_length(v_reason) > 500) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into v from public.doctor_schedule_versions where id = p_version and doctor_id = v_p.id and link_id is not null;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_link from public.clinic_doctor_links where id = v.link_id;
  perform public.clinic_doctor_pair_lock(v_link.clinic_id, v_link.doctor_id);
  v_p := public.doctor_owner_record(p_workspace);
  select * into v from public.doctor_schedule_versions where id = p_version for update;
  select * into v_link from public.clinic_doctor_links where id = v.link_id for update;
  if v.state <> 'proposed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v_link.state <> 'active' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  if not p_accept then
    update public.doctor_schedule_versions set state = 'declined', decided_by = v_uid, decided_at = clock_timestamp(),
      decline_reason = v_reason where id = p_version;
    perform public.write_audit(v_uid, 'doctor_schedule.declined', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
    return jsonb_build_object('id', v.id, 'state', 'declined', 'effective_from', v.effective_from);
  end if;
  if v.effective_from < public.ist_today() then
    raise exception 'invalid_field:effective_from' using errcode = '22023';  -- a proposal for a date already past
  end if;
  if not public.dsched_mode_ok(v_p.id, false) then
    raise exception 'mode_not_offered' using errcode = 'P0001';
  end if;
  v_day := public.dsched_outside(v.week, coalesce(public.shop_current_week(v_link.clinic_id), '{}'::jsonb));
  if v_day is not null then
    raise exception 'outside_clinic_hours' using errcode = 'P0001', detail = v_day::text;
  end if;
  v_conflict := public.dsched_conflict(v_p.id, v.link_id, v.effective_from, v.week);
  if v_conflict is not null then
    raise exception 'schedule_overlap' using errcode = 'P0001', detail = v_conflict;
  end if;
  perform public.dsched_activate(p_version);
  perform public.write_audit(v_uid, 'doctor_schedule.accepted', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
  return jsonb_build_object('id', v.id, 'state', 'active', 'effective_from', v.effective_from);
end;
$$;
comment on function public.respond_doctor_schedule(uuid, uuid, boolean, text) is 'C5a: the doctor accepts (mode, clinic hours and no overlap re-checked) or declines (optional reason) a clinic''s proposed timings.';

create function public.add_doctor_leave(p_workspace uuid, p_starts_on date, p_ends_on date)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_id uuid;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  if p_starts_on is null or p_starts_on < public.ist_today() or p_starts_on > public.ist_today() + 365 then
    raise exception 'invalid_field:starts_on' using errcode = '22023';
  end if;
  if p_ends_on is null or p_ends_on < p_starts_on or p_ends_on - p_starts_on >= 90 then
    raise exception 'invalid_field:ends_on' using errcode = '22023';
  end if;
  if exists (select 1 from public.doctor_leave l where l.doctor_id = v_p.id and l.removed_at is null
             and l.starts_on <= p_ends_on and p_starts_on <= l.ends_on) then
    raise exception 'leave_overlap' using errcode = 'P0001';
  end if;
  if (select count(*) from public.doctor_leave l where l.doctor_id = v_p.id and l.removed_at is null and l.ends_on >= public.ist_today()) >= 30 then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  insert into public.doctor_leave (doctor_id, starts_on, ends_on, created_by) values (v_p.id, p_starts_on, p_ends_on, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_schedule.leave_added', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
  return v_id;
end;
$$;

create function public.remove_doctor_leave(p_workspace uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  if not exists (select 1 from public.doctor_leave where id = p_id and doctor_id = v_p.id and removed_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  update public.doctor_leave set removed_by = v_uid, removed_at = clock_timestamp() where id = p_id;
  perform public.write_audit(v_uid, 'doctor_schedule.leave_removed', 'partner', v_p.id, jsonb_build_object('side', 'doctor'));
end;
$$;

create function public.my_doctor_schedules(p_workspace uuid)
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
    'online', public.dsched_place_json(v_p.id, null) || jsonb_build_object('mode_offered', public.dsched_mode_ok(v_p.id, true)),
    'clinics', coalesce((select jsonb_agg(public.dsched_link_json(l.id) order by l.decided_at) from public.clinic_doctor_links l
                         where l.doctor_id = v_p.id and l.state = 'active'), '[]'::jsonb),
    'leave', public.dsched_leave_json(v_p.id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Clinic
-- ---------------------------------------------------------------------------------------------
create function public.propose_doctor_schedule(p_workspace uuid, p_link uuid, p_week jsonb, p_slot_minutes integer, p_effective_from date default null)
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
  v_from date := coalesce(p_effective_from, public.ist_today());
  v_day integer;
  v_id uuid;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  perform public.dsched_check_input(p_week, p_slot_minutes, v_from);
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
  if not public.dsched_mode_ok(v_link.doctor_id, false) then
    raise exception 'mode_not_offered' using errcode = 'P0001';
  end if;
  v_day := public.dsched_outside(p_week, coalesce(public.shop_current_week(v_clinic.id), '{}'::jsonb));
  if v_day is not null then
    raise exception 'outside_clinic_hours' using errcode = 'P0001', detail = v_day::text;
  end if;
  if public.dsched_conflict(v_link.doctor_id, p_link, v_from, p_week) is not null then
    raise exception 'schedule_overlap' using errcode = 'P0001', detail = 'other_place';  -- privacy: never the other clinic
  end if;
  perform public.dsched_cap();
  update public.doctor_schedule_versions set state = 'withdrawn', decided_by = v_uid, decided_at = clock_timestamp()
  where link_id = p_link and state = 'proposed';
  insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
  values (v_link.doctor_id, p_link, p_week, p_slot_minutes, v_from, 'proposed', 'clinic', v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_schedule.proposed', 'partner', v_link.doctor_id, jsonb_build_object('side', 'clinic'));
  return jsonb_build_object('id', v_id, 'state', 'proposed', 'effective_from', v_from);
end;
$$;
comment on function public.propose_doctor_schedule(uuid, uuid, jsonb, integer, date) is 'C5a: a clinic owner or admin proposes a linked doctor''s weekly timings at the clinic (inside clinic hours, no overlap); replaces a pending proposal. The doctor accepts or declines.';

create function public.withdraw_doctor_schedule(p_workspace uuid, p_version uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
  v public.doctor_schedule_versions%rowtype;
  v_link public.clinic_doctor_links%rowtype;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select v2.* into v from public.doctor_schedule_versions v2 join public.clinic_doctor_links l on l.id = v2.link_id
  where v2.id = p_version and l.clinic_id = v_clinic.id;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_link from public.clinic_doctor_links where id = v.link_id;
  perform public.clinic_doctor_pair_lock(v_link.clinic_id, v_link.doctor_id);
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select * into v from public.doctor_schedule_versions where id = p_version for update;
  if v.state <> 'proposed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  perform public.dsched_cap();
  update public.doctor_schedule_versions set state = 'withdrawn', decided_by = v_uid, decided_at = clock_timestamp() where id = p_version;
  perform public.write_audit(v_uid, 'doctor_schedule.withdrawn', 'partner', v.doctor_id, jsonb_build_object('side', 'clinic'));
end;
$$;

create function public.my_clinic_doctor_schedules(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return jsonb_build_object(
    'clinic_week', coalesce(public.shop_current_week(v_clinic.id), '{}'::jsonb),
    'slot_minutes_default', public.shop_setting('doctor_slot_minutes_default', 15),
    'max_intervals_per_day', public.shop_setting('doctor_max_intervals_per_day', 4),
    'lead_days', public.shop_setting('doctor_schedule_lead_days', 60),
    'doctors', coalesce((select jsonb_agg(public.dsched_link_json(l.id)
                           || jsonb_build_object('leave', (select coalesce(jsonb_agg(jsonb_build_object('starts_on', d.starts_on, 'ends_on', d.ends_on)
                                                                          order by d.starts_on), '[]'::jsonb)
                                                           from public.doctor_leave d where d.doctor_id = l.doctor_id and d.removed_at is null
                                                             and d.ends_on >= public.ist_today()))
                           order by l.decided_at)
                         from public.clinic_doctor_links l where l.clinic_id = v_clinic.id and l.state = 'active'), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------------------------
create function public.admin_doctor_schedules(p_partner uuid)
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
    'online', public.dsched_place_json(p_partner, null),
    'clinics', coalesce((select jsonb_agg(public.dsched_link_json(l.id) order by l.decided_at) from public.clinic_doctor_links l
                         where l.doctor_id = p_partner and l.state = 'active'), '[]'::jsonb),
    'leave', public.dsched_leave_json(p_partner));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Audit viewer (replaced from the C4 body; adds doctor_schedule.%)
-- ---------------------------------------------------------------------------------------------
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
            or p_action like 'doctor\_schedule.%')  -- C5a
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
           or l.action like 'doctor\_profile.%'  -- C3a
           or l.action like 'clinic\_link.%'  -- C4
           or l.action like 'doctor\_schedule.%')  -- C5a
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.save_doctor_online_schedule(uuid, jsonb, integer, date) from public, anon, authenticated, service_role;
revoke execute on function public.respond_doctor_schedule(uuid, uuid, boolean, text) from public, anon, authenticated, service_role;
revoke execute on function public.add_doctor_leave(uuid, date, date) from public, anon, authenticated, service_role;
revoke execute on function public.remove_doctor_leave(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_doctor_schedules(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.propose_doctor_schedule(uuid, uuid, jsonb, integer, date) from public, anon, authenticated, service_role;
revoke execute on function public.withdraw_doctor_schedule(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_doctor_schedules(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_doctor_schedules(uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_doctor_online_schedule(uuid, jsonb, integer, date) to authenticated;
grant execute on function public.respond_doctor_schedule(uuid, uuid, boolean, text) to authenticated;
grant execute on function public.add_doctor_leave(uuid, date, date) to authenticated;
grant execute on function public.remove_doctor_leave(uuid, uuid) to authenticated;
grant execute on function public.my_doctor_schedules(uuid) to authenticated;
grant execute on function public.propose_doctor_schedule(uuid, uuid, jsonb, integer, date) to authenticated;
grant execute on function public.withdraw_doctor_schedule(uuid, uuid) to authenticated;
grant execute on function public.my_clinic_doctor_schedules(uuid) to authenticated;
grant execute on function public.admin_doctor_schedules(uuid) to authenticated;
