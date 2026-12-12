-- C4 doctor-clinic links (docs/specs/clinic-c4-doctor-links.md §8 is the build contract). D6: either side
-- requests; the other side and HCQ approve; ending stops the link and keeps history. A link is "live" only while
-- active, both applications are approved and the doctor's registration certificate is verified.
-- Replaced: audit_metadata_visible (20261127090700_staff_access.sql, adds 'side'), admin_audit_page
-- (20261211190000_c3a_doctor_record.sql, adds clinic_link.%).
-- Rollback: drop the table and the new functions; no existing data changes.

insert into public.app_settings (key, int_value, is_public) values
  ('clinic_max_doctor_links', 100, false),
  ('doctor_max_clinic_links', 10, false),
  ('partner_link_writes_per_hour', 30, false),
  ('staff_link_decisions_per_hour', 120, false),
  ('clinic_link_failed_lookups_per_day', 10, false),
  ('partner_link_request_days', 30, false)
on conflict (key) do nothing;

create table public.clinic_doctor_links (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.partners (id) on delete restrict,
  doctor_id uuid not null references public.partners (id) on delete restrict,
  state text not null default 'pending_party'
    check (state in ('pending_party', 'pending_hcq', 'active', 'declined', 'withdrawn', 'rejected', 'ended', 'expired')),
  requested_side text not null check (requested_side in ('clinic', 'doctor')),
  requested_by uuid not null references auth.users (id) on delete restrict,
  requested_at timestamptz not null default clock_timestamp(),
  responded_by uuid references auth.users (id) on delete restrict,
  responded_at timestamptz,
  decided_by uuid references public.staff_members (user_id) on delete restrict,
  decided_at timestamptz,
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  ended_by uuid references auth.users (id) on delete restrict,
  ended_at timestamptz,
  ended_side text check (ended_side is null or ended_side in ('clinic', 'doctor', 'hcq')),
  end_reason text check (end_reason is null or char_length(end_reason) <= 500),
  check (clinic_id <> doctor_id),
  check ((state = 'ended') <= (ended_at is not null))
);
comment on table public.clinic_doctor_links is 'C4: a doctor-clinic link (D6). Identity and request columns are frozen; each transition writes only its own columns; no deletes. History is kept: a re-link is a new row. No API role has any privilege.';
create unique index clinic_doctor_links_open_idx on public.clinic_doctor_links (clinic_id, doctor_id)
  where state in ('pending_party', 'pending_hcq', 'active');
create index clinic_doctor_links_clinic_idx on public.clinic_doctor_links (clinic_id, requested_at desc);
create index clinic_doctor_links_doctor_idx on public.clinic_doctor_links (doctor_id, requested_at desc);
create index clinic_doctor_links_state_idx on public.clinic_doctor_links (state, requested_at);
alter table public.clinic_doctor_links enable row level security;
revoke all on public.clinic_doctor_links from public, anon, authenticated, service_role;

create function public.clinic_doctor_links_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.clinic_id, new.doctor_id, new.requested_side, new.requested_by, new.requested_at)
     is distinct from (old.id, old.clinic_id, old.doctor_id, old.requested_side, old.requested_by, old.requested_at) then
    raise exception 'invalid_field:clinic_id' using errcode = '22023';
  end if;
  if not ((old.state = 'pending_party' and new.state in ('pending_hcq', 'declined', 'withdrawn', 'expired'))
          or (old.state = 'pending_hcq' and new.state in ('active', 'rejected', 'withdrawn'))
          or (old.state = 'active' and new.state = 'ended')) then
    raise exception 'invalid_field:state' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.clinic_doctor_links_guard() from public, anon, authenticated, service_role;
create trigger clinic_doctor_links_guard before update on public.clinic_doctor_links
  for each row execute function public.clinic_doctor_links_guard();
create trigger clinic_doctor_links_no_delete before delete on public.clinic_doctor_links
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------
-- Live: active, both applications approved, the doctor's registration certificate verified. Inlinable.
create function public.clinic_doctor_link_live(p_clinic uuid, p_doctor uuid, p_state text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_state = 'active'
    and exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                where p.id = p_clinic and a.status = 'approved')
    and exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                where p.id = p_doctor and a.status = 'approved'
                  and public.doctor_document_verified(a.id, 'medical_registration_certificate'));
$$;
comment on function public.clinic_doctor_link_live(uuid, uuid, text) is 'C4: internal. A link counts for schedules and bookings (C5-C7) only while active, both applications approved and the doctor''s registration certificate verified. Never stored.';

-- The caller's side of a workspace: the clinic record (owner/clinic admin) or the doctor's own record.
create function public.link_party(p_workspace uuid)
returns table (side text, partner_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type public.partner_type;
  v_p public.partners;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select p.partner_type into v_type from public.partners p where p.application_id = p_workspace;
  if v_type = 'clinic' then
    v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
    return query select 'clinic'::text, v_p.id;
  elsif v_type = 'independent_doctor' then
    v_p := public.doctor_owner_record(p_workspace);
    return query select 'doctor'::text, v_p.id;
  else
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- Locks the clinic record, then the doctor record (always this order).
create function public.clinic_doctor_pair_lock(p_clinic uuid, p_doctor uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.partner_lock(p_clinic);
  perform public.partner_lock(p_doctor);
end;
$$;

-- Pending requests of a pair older than partner_link_request_days become expired.
create function public.clinic_doctor_links_expire(p_clinic uuid, p_doctor uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.clinic_doctor_links set state = 'expired'
  where clinic_id = p_clinic and doctor_id = p_doctor and state = 'pending_party'
    and requested_at < now() - make_interval(days => coalesce((select s.int_value from public.app_settings s
                                                where s.key = 'partner_link_request_days'), 30));
$$;

-- Links counted against one party's cap: active, pending HCQ, and the requests that party sent.
create function public.link_count(p_partner uuid, p_side text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.clinic_doctor_links l
  where (case p_side when 'clinic' then l.clinic_id else l.doctor_id end) = p_partner
    and (l.state in ('active', 'pending_hcq') or (l.state = 'pending_party' and l.requested_side = p_side
         and l.requested_at >= now() - make_interval(days => coalesce((select s.int_value from public.app_settings s
                                                where s.key = 'partner_link_request_days'), 30))));
$$;

create function public.link_write_cap()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.audit_log l where l.actor_id = (select auth.uid()) and l.action like 'clinic\_link.%'
      and l.action <> 'clinic_link.request_failed' and l.created_at > now() - interval '1 hour')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'partner_link_writes_per_hour'), 30) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;

-- Shared request tail: under the pair lock, expire, duplicate, cool-down, caps, write cap, insert.
create function public.clinic_doctor_link_insert(p_clinic uuid, p_doctor uuid, p_side text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  perform public.clinic_doctor_links_expire(p_clinic, p_doctor);
  if exists (select 1 from public.clinic_doctor_links where clinic_id = p_clinic and doctor_id = p_doctor
             and state in ('pending_party', 'pending_hcq', 'active')) then
    raise exception 'already_linked' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.clinic_doctor_links where clinic_id = p_clinic and doctor_id = p_doctor
             and requested_side = p_side and state in ('declined', 'rejected')
             and coalesce(decided_at, responded_at) > now() - interval '30 days') then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if public.link_count(p_clinic, 'clinic') >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_max_doctor_links'), 100)
     or public.link_count(p_doctor, 'doctor') >= coalesce((select s.int_value from public.app_settings s where s.key = 'doctor_max_clinic_links'), 10) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.link_write_cap();
  begin
    insert into public.clinic_doctor_links (clinic_id, doctor_id, requested_side, requested_by)
    values (p_clinic, p_doctor, p_side, v_uid) returning id into v_id;
  exception when unique_violation then
    raise exception 'already_linked' using errcode = 'P0001';
  end;
  perform public.write_audit(v_uid, 'clinic_link.requested', 'clinic_doctor_link', v_id, jsonb_build_object('side', p_side));
  return v_id;
end;
$$;

-- The doctor counts for a link request: approved, registration certificate verified.
create function public.link_doctor_ready(p_doctor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                 where p.id = p_doctor and a.status = 'approved'
                   and public.doctor_document_verified(a.id, 'medical_registration_certificate'));
$$;

revoke execute on function public.clinic_doctor_link_live(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.link_party(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_doctor_pair_lock(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_doctor_links_expire(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.link_count(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.link_write_cap() from public, anon, authenticated, service_role;
revoke execute on function public.clinic_doctor_link_insert(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.link_doctor_ready(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Partner functions
-- ---------------------------------------------------------------------------------------------
create function public.request_clinic_doctor_link(p_workspace uuid, p_doctor_reference text, p_registration_number text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
  v_doctor uuid;
  v_ref text := upper(btrim(coalesce(p_doctor_reference, '')));
  v_reg text := upper(regexp_replace(coalesce(p_registration_number, ''), '\s', '', 'g'));
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if v_ref !~ '^DOC-[A-Z0-9]{4,12}$' or char_length(v_reg) not between 3 and 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if (select count(*) from public.audit_log l where l.subject_id = v_clinic.id and l.action = 'clinic_link.request_failed'
      and l.created_at > now() - interval '24 hours')
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_link_failed_lookups_per_day'), 10) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select p.id into v_doctor from public.partners p join public.partner_applications a on a.id = p.application_id
  where p.reference = v_ref and p.partner_type = 'independent_doctor'
    and upper(regexp_replace(coalesce(a.type_details ->> 'medical_registration_number', ''), '\s', '', 'g')) = v_reg;
  if v_doctor is null then
    -- Committed on purpose (no exception): failed lookups are capped per clinic (probing guard).
    perform public.write_audit(v_uid, 'clinic_link.request_failed', 'partner', v_clinic.id, '{}'::jsonb);
    return jsonb_build_object('error', 'not_found');
  end if;
  if not public.link_doctor_ready(v_doctor) then
    raise exception 'doctor_not_ready' using errcode = 'P0001';
  end if;
  perform public.clinic_doctor_pair_lock(v_clinic.id, v_doctor);
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return jsonb_build_object('id', public.clinic_doctor_link_insert(v_clinic.id, v_doctor, 'clinic'));
end;
$$;
comment on function public.request_clinic_doctor_link(uuid, text, text) is 'C4: a clinic owner or admin asks to link a Registered Doctor found by reference and registration number. A failed lookup returns {error: not_found} and is capped per clinic per day.';

create function public.request_doctor_clinic_link(p_workspace uuid, p_clinic_reference text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_doctor public.partners;
  v_clinic uuid;
  v_ref text := upper(btrim(coalesce(p_clinic_reference, '')));
begin
  v_doctor := public.doctor_owner_record(p_workspace);
  if v_ref !~ '^CLN-[A-Z0-9]{4,12}$' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select p.id into v_clinic from public.partners p join public.partner_applications a on a.id = p.application_id
  where p.reference = v_ref and p.partner_type = 'clinic' and a.status = 'approved';
  if v_clinic is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.link_doctor_ready(v_doctor.id) then
    raise exception 'doctor_not_ready' using errcode = 'P0001';
  end if;
  perform public.clinic_doctor_pair_lock(v_clinic, v_doctor.id);
  v_doctor := public.doctor_owner_record(p_workspace);
  return jsonb_build_object('id', public.clinic_doctor_link_insert(v_clinic, v_doctor.id, 'doctor'));
end;
$$;
comment on function public.request_doctor_clinic_link(uuid, text) is 'C4: a Registered Doctor asks to link an approved clinic by its reference.';

-- Shared: the caller's link (by side) locked, re-read for update.
create function public.link_for_party(p_workspace uuid, p_id uuid)
returns public.clinic_doctor_links
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_party record;
  v_l public.clinic_doctor_links%rowtype;
begin
  select * into v_party from public.link_party(p_workspace);
  select * into v_l from public.clinic_doctor_links where id = p_id
    and (case v_party.side when 'clinic' then clinic_id else doctor_id end) = v_party.partner_id;
  if v_l.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_doctor_pair_lock(v_l.clinic_id, v_l.doctor_id);
  perform public.link_party(p_workspace);  -- access again under the lock
  perform public.clinic_doctor_links_expire(v_l.clinic_id, v_l.doctor_id);
  select * into v_l from public.clinic_doctor_links where id = p_id for update;
  return v_l;
end;
$$;
revoke execute on function public.link_for_party(uuid, uuid) from public, anon, authenticated, service_role;

create function public.respond_clinic_doctor_link(p_workspace uuid, p_id uuid, p_accept boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_side text;
begin
  v_l := public.link_for_party(p_workspace, p_id);
  select side into v_side from public.link_party(p_workspace);
  if v_l.requested_side = v_side then
    raise exception 'not_found' using errcode = 'P0001';  -- only the other side responds
  end if;
  if v_l.state <> 'pending_party' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if p_accept is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.link_write_cap();
  update public.clinic_doctor_links set state = case when p_accept then 'pending_hcq' else 'declined' end,
    responded_by = v_uid, responded_at = clock_timestamp() where id = p_id;
  perform public.write_audit(v_uid, case when p_accept then 'clinic_link.accepted' else 'clinic_link.declined' end,
    'clinic_doctor_link', p_id, jsonb_build_object('side', v_side));
end;
$$;

create function public.withdraw_clinic_doctor_link(p_workspace uuid, p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_side text;
begin
  v_l := public.link_for_party(p_workspace, p_id);
  select side into v_side from public.link_party(p_workspace);
  if v_l.requested_side <> v_side then
    raise exception 'not_found' using errcode = 'P0001';  -- only the requesting side withdraws
  end if;
  if v_l.state not in ('pending_party', 'pending_hcq') then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  perform public.link_write_cap();
  update public.clinic_doctor_links set state = 'withdrawn', ended_by = v_uid, ended_at = clock_timestamp(),
    ended_side = v_side where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.withdrawn', 'clinic_doctor_link', p_id, jsonb_build_object('side', v_side));
end;
$$;

create function public.end_clinic_doctor_link(p_workspace uuid, p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_side text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_l := public.link_for_party(p_workspace, p_id);
  select side into v_side from public.link_party(p_workspace);
  if v_l.state <> 'active' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.link_write_cap();
  update public.clinic_doctor_links set state = 'ended', ended_by = v_uid, ended_at = clock_timestamp(),
    ended_side = v_side, end_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.ended', 'clinic_doctor_link', p_id, jsonb_build_object('side', v_side));
end;
$$;

create function public.my_clinic_doctor_links(p_workspace uuid)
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
        'bookable', public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state)) as j,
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
comment on function public.my_clinic_doctor_links(uuid) is 'C4: the caller''s links (clinic owner/admin or the doctor): open links and the 20 latest past ones, with the other party''s public name, reference and speciality or city; bookable yes/no only; no contact details or staff names.';

-- ---------------------------------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------------------------------
create function public.link_staff_lock(p_id uuid)
returns public.clinic_doctor_links
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links%rowtype;
begin
  perform public.staff_require('partner.clinic.decide');
  select * into v_l from public.clinic_doctor_links where id = p_id;
  if v_l.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.partner_members m where m.partner_id = v_l.clinic_id and m.user_id = v_uid
             and m.status in ('active', 'invited'))
     or (select p.owner_user_id from public.partners p where p.id = v_l.clinic_id) = v_uid
     or (select p.owner_user_id from public.partners p where p.id = v_l.doctor_id) = v_uid then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_link.approved', 'clinic_link.rejected', 'clinic_link.ended'],
    'staff_link_decisions_per_hour', 120);
  perform public.clinic_doctor_pair_lock(v_l.clinic_id, v_l.doctor_id);
  select * into v_l from public.clinic_doctor_links where id = p_id for update;
  return v_l;
end;
$$;
revoke execute on function public.link_staff_lock(uuid) from public, anon, authenticated, service_role;

create function public.admin_decide_clinic_doctor_link(p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_l := public.link_staff_lock(p_id);
  if v_l.state <> 'pending_hcq' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                 where p.id = v_l.clinic_id and a.status = 'approved')
     or not exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                    where p.id = v_l.doctor_id and a.status = 'approved') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') or (v_reason is not null and char_length(v_reason) > 500) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' then
    if not public.staff_reason_ok(v_reason) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    update public.clinic_doctor_links set state = 'rejected', decided_by = v_uid, decided_at = clock_timestamp(),
      decision_reason = v_reason where id = p_id;
    perform public.write_audit(v_uid, 'clinic_link.rejected', 'clinic_doctor_link', p_id, jsonb_build_object('side', 'hcq'));
    return;
  end if;
  if not public.link_doctor_ready(v_l.doctor_id) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  update public.clinic_doctor_links set state = 'active', decided_by = v_uid, decided_at = clock_timestamp(),
    decision_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.approved', 'clinic_doctor_link', p_id, jsonb_build_object('side', 'hcq'));
end;
$$;
comment on function public.admin_decide_clinic_doctor_link(uuid, text, text) is 'C4: partner.clinic.decide approves (both parties approved, the doctor''s registration certificate verified) or rejects (reason) a link both sides agreed to.';

create function public.admin_end_clinic_doctor_link(p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.clinic_doctor_links;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_l := public.link_staff_lock(p_id);
  if v_l.state <> 'active' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.clinic_doctor_links set state = 'ended', ended_by = v_uid, ended_at = clock_timestamp(),
    ended_side = 'hcq', end_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'clinic_link.ended', 'clinic_doctor_link', p_id, jsonb_build_object('side', 'hcq'));
end;
$$;
comment on function public.admin_end_clinic_doctor_link(uuid, text) is 'C4: partner.clinic.decide ends an active link with a reason, whatever the parties'' state (G17).';

create function public.admin_link_list(p_state text default null, p_partner uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := coalesce((select s.int_value from public.app_settings s where s.key = 'partner_link_request_days'), 30);
begin
  if not (public.has_permission('partner.clinic.read') or public.has_permission('partner.doctor.read')) then
    perform public.staff_require('partner.clinic.read');
  end if;
  if p_state is not null and p_state not in ('pending_party', 'pending_hcq', 'active', 'declined', 'withdrawn', 'rejected', 'ended', 'expired') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by z.first desc, z.at desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', l.id, 'state', l.eff_state,
      'clinic', jsonb_build_object('id', cp.id, 'reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
      'doctor', jsonb_build_object('id', dp.id, 'reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                   'speciality', da.type_details ->> 'speciality'),
      'requested_side', l.requested_side, 'requested_by', rp.full_name, 'requested_at', l.requested_at,
      'responded_at', l.responded_at, 'decided_by', ds.display_name, 'decided_at', l.decided_at,
      'decision_reason', l.decision_reason, 'ended_side', l.ended_side,
      'ended_by', coalesce(es.display_name, ep.full_name), 'ended_at', l.ended_at, 'end_reason', l.end_reason,
      'live', public.clinic_doctor_link_live(l.clinic_id, l.doctor_id, l.state),
      'can_decide', public.has_permission('partner.clinic.decide')) as j,
      l.eff_state = 'pending_hcq' as first, coalesce(l.ended_at, l.decided_at, l.responded_at, l.requested_at) as at
    from (select y.*, case when y.state = 'pending_party' and y.requested_at < now() - make_interval(days => v_days)
                           then 'expired' else y.state end as eff_state
          from public.clinic_doctor_links y
          where (p_partner is null or y.clinic_id = p_partner or y.doctor_id = p_partner)) l
    join public.partners cp on cp.id = l.clinic_id
    join public.partners dp on dp.id = l.doctor_id join public.partner_applications da on da.id = dp.application_id
    left join public.profiles rp on rp.id = l.requested_by
    left join public.staff_members ds on ds.user_id = l.decided_by
    left join public.staff_members es on es.user_id = l.ended_by
    left join public.profiles ep on ep.id = l.ended_by
    where p_state is null or l.eff_state = p_state
    order by (l.eff_state = 'pending_hcq') desc, coalesce(l.ended_at, l.decided_at, l.responded_at, l.requested_at) desc
    limit 200) z);
end;
$$;
comment on function public.admin_link_list(text, uuid) is 'C4: partner.clinic.read or partner.doctor.read: links (optionally one state, optionally one clinic or doctor), waiting for HCQ first, then newest; at most 200.';

-- ---------------------------------------------------------------------------------------------
-- Audit viewer (replaced)
-- ---------------------------------------------------------------------------------------------
create or replace function public.audit_metadata_visible(p_metadata jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(
    e.key,
    case when e.key = any (array[
      'roles', 'role', 'via',
      'from', 'to', 'round', 'items', 'withdrawn', 'fields',
      'doc_type', 'replaced',
      'request_id',
      'side'  -- C4
    ]) then e.value else 'null'::jsonb end
  ), '{}'::jsonb)
  from jsonb_each(coalesce(p_metadata, '{}'::jsonb)) e;
$$;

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
            or p_action like 'clinic\_link.%')  -- C4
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
           or l.action like 'clinic\_link.%')  -- C4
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
revoke execute on function public.request_clinic_doctor_link(uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.request_doctor_clinic_link(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.respond_clinic_doctor_link(uuid, uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.withdraw_clinic_doctor_link(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.end_clinic_doctor_link(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_doctor_links(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_decide_clinic_doctor_link(uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_end_clinic_doctor_link(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_link_list(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_clinic_doctor_link(uuid, text, text) to authenticated;
grant execute on function public.request_doctor_clinic_link(uuid, text) to authenticated;
grant execute on function public.respond_clinic_doctor_link(uuid, uuid, boolean) to authenticated;
grant execute on function public.withdraw_clinic_doctor_link(uuid, uuid) to authenticated;
grant execute on function public.end_clinic_doctor_link(uuid, uuid, text) to authenticated;
grant execute on function public.my_clinic_doctor_links(uuid) to authenticated;
grant execute on function public.admin_decide_clinic_doctor_link(uuid, text, text) to authenticated;
grant execute on function public.admin_end_clinic_doctor_link(uuid, text) to authenticated;
grant execute on function public.admin_link_list(text, uuid) to authenticated;
