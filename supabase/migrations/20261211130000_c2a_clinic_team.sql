-- C2a clinic record and clinic team (docs/specs/clinic-c2a-record-and-team.md §6).
-- New: clinic_profiles, partner_members, clinic record creation (inside the existing approval trigger
-- function), backfill, team and profile functions. Changed (latest bodies, member-aware for clinics only):
-- my_listing_status, partner_location_owner, my_location_requests, admin_audit_page (two prefixes).
-- Shops are unchanged: they have no partner_members rows and is_partner_member keeps its body.

insert into public.app_settings (key, int_value, is_public) values
  ('clinic_team_max', 10, false),
  ('clinic_team_writes_per_hour', 20, false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.clinic_profiles (
  partner_id uuid primary key references public.partners (id) on delete restrict,
  description text,
  email text,
  facilities text[] not null default '{}',
  accessibility text[] not null default '{}',
  appointment_instructions text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete restrict,
  constraint clinic_profiles_description_ck check (description is null or char_length(btrim(description)) between 1 and 1000),
  constraint clinic_profiles_email_ck check (email is null or (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254 and email = lower(email))),
  constraint clinic_profiles_facilities_ck check (facilities <@ array['parking', 'pharmacy', 'laboratory', 'xray', 'ultrasound', 'ecg',
    'wheelchair_access', 'waiting_area', 'drinking_water', 'toilet', 'card_payment', 'upi_payment']),
  constraint clinic_profiles_accessibility_ck check (accessibility <@ array['step_free_entry', 'ramp', 'lift', 'accessible_toilet',
    'ground_floor', 'sign_language', 'hindi_speaking_staff']),
  constraint clinic_profiles_instructions_ck check (appointment_instructions is null or char_length(btrim(appointment_instructions)) between 1 and 1000)
);
comment on table public.clinic_profiles is 'C2a §6.1: the clinic''s own profile fields that need no HCQ review. Written only by definer functions; no API role has any privilege.';
alter table public.clinic_profiles enable row level security;
revoke all on public.clinic_profiles from public, anon, authenticated, service_role;

create table public.partner_members (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  user_id uuid references auth.users (id) on delete restrict,
  invited_email text,
  role text not null,
  status text not null,
  invited_by uuid references auth.users (id) on delete restrict,
  invited_at timestamptz,
  responded_at timestamptz,
  ended_by uuid references auth.users (id) on delete restrict,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.partner_members is 'C2a §6.1: clinic team (owner and clinic admins) and invitations. One login per person. Written only by definer functions; no API role has any privilege.';
create unique index partner_members_active_user_uq on public.partner_members (partner_id, user_id) where status = 'active';
create unique index partner_members_open_email_uq on public.partner_members (partner_id, invited_email)
  where status in ('invited', 'active') and invited_email is not null;
create unique index partner_members_owner_uq on public.partner_members (partner_id) where role = 'owner';
create index partner_members_user_idx on public.partner_members (user_id) where status = 'active';
create index partner_members_invite_idx on public.partner_members (invited_email) where status = 'invited';
alter table public.partner_members enable row level security;
revoke all on public.partner_members from public, anon, authenticated, service_role;

create function public.partner_members_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role not in ('owner', 'clinic_admin') then raise exception 'invalid_field:role' using errcode = '22023'; end if;
  if new.status not in ('invited', 'active', 'declined', 'cancelled', 'removed', 'left') then
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  if new.invited_email is not null and (new.invited_email <> lower(new.invited_email)
     or new.invited_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(new.invited_email) > 254) then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if new.role = 'owner' and (new.status <> 'active' or new.user_id is null) then
    raise exception 'invalid_field:status' using errcode = '22023';  -- the owner row is always active
  end if;
  if new.role = 'clinic_admin' and new.invited_email is null then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if (new.status = 'invited' and new.user_id is not null) or (new.status = 'active' and new.user_id is null) then
    raise exception 'invalid_field:user_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.role <> old.role
     or new.invited_email is distinct from old.invited_email
     or (old.user_id is not null and new.user_id is distinct from old.user_id)
     or old.status in ('declined', 'cancelled', 'removed', 'left')) then
    raise exception 'invalid_field:partner_id' using errcode = '22023';  -- identity fixed; ended rows are final
  end if;
  return new;
end;
$$;
revoke execute on function public.partner_members_validate() from public, anon, authenticated, service_role;
create trigger partner_members_validate before insert or update on public.partner_members
  for each row execute function public.partner_members_validate();
create trigger partner_members_no_delete before delete on public.partner_members
  for each row execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Record creation (§6.2)
-- ---------------------------------------------------------------------------------------------
create function public.partner_create_clinic_record(p_application uuid)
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
  insert into public.clinic_profiles (partner_id, description)
  values (v_id, nullif(left(btrim(coalesce(v_app.description, '')), 1000), ''));
  insert into public.partner_members (partner_id, user_id, role, status, responded_at)
  values (v_id, v_app.owner_user_id, 'owner', 'active', now());
  return v_id;
end;
$$;
comment on function public.partner_create_clinic_record(uuid) is 'C2a §6.2: internal. Creates the clinic record (adopting the listing reference), its profile and the owner member. Idempotent. No audit rows.';
revoke execute on function public.partner_create_clinic_record(uuid) from public, anon, authenticated, service_role;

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
  if new.partner_type = 'clinic' then
    perform public.partner_create_clinic_record(new.id);  -- C2a: after the listing (adopts its reference)
  end if;
  return null;
end;
$$;
comment on function public.partner_applications_create_shop() is 'P1 §5, §8.1; L1 §4.3; C2a §6.2: when an application becomes approved: a shop gets its shop record, every type gets its listing row, and a clinic then gets its clinic record (listing reference), profile and owner member, in the same transaction. A failure rolls the approval back.';

-- Backfill: approved or suspended clinics that already have a listing row.
select public.partner_create_clinic_record(a.id)
from public.partner_applications a
join public.partner_listings l on l.application_id = a.id
where a.partner_type = 'clinic' and a.status in ('approved', 'suspended')
order by a.id;

-- ---------------------------------------------------------------------------------------------
-- Access (§6.3)
-- ---------------------------------------------------------------------------------------------
create function public.clinic_member_access(p_workspace uuid, p_roles text[])
returns public.partners
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select p.* into v_p from public.partners p
  join public.partner_applications a on a.id = p.application_id
  join public.partner_members m on m.partner_id = p.id
  where p.application_id = p_workspace and p.partner_type = 'clinic' and a.status = 'approved'
    and m.user_id = v_uid and m.status = 'active' and m.role = any (p_roles);
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_p;
end;
$$;
comment on function public.clinic_member_access(uuid, text[]) is 'C2a §6.3: internal. The caller''s clinic record for an approved clinic application id when the caller is an active member with one of the roles; else not_found.';
revoke execute on function public.clinic_member_access(uuid, text[]) from public, anon, authenticated, service_role;

create function public.clinic_member_role(p_workspace uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.partners p
  join public.partner_applications a on a.id = p.application_id
  join public.partner_members m on m.partner_id = p.id
  where p.application_id = p_workspace and p.partner_type = 'clinic' and a.status = 'approved'
    and m.user_id = (select auth.uid()) and m.status = 'active';
$$;
comment on function public.clinic_member_role(uuid) is 'C2a: internal. The caller''s active role in an approved clinic (by application id), or null.';
revoke execute on function public.clinic_member_role(uuid) from public, anon, authenticated, service_role;

create function public.clinic_team_rate(p_partner uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.partner_members m where m.partner_id = p_partner
      and (m.invited_at > now() - interval '1 hour' or (m.status = 'cancelled' and m.ended_at > now() - interval '1 hour')))
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_team_writes_per_hour'), 20) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.clinic_team_rate(uuid) from public, anon, authenticated, service_role;

-- The caller's confirmed account email (lower case), or null.
create function public.my_confirmed_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null and u.email is not null;
$$;
revoke execute on function public.my_confirmed_email() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Team (§6.4)
-- ---------------------------------------------------------------------------------------------
create function public.my_team_state()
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
  select coalesce(jsonb_agg(jsonb_build_object('workspace_id', a.id, 'reference', p.reference, 'name', a.business_name,
           'role', m.role) order by a.business_name, a.id), '[]'::jsonb)
  into v_members
  from public.partner_members m
  join public.partners p on p.id = m.partner_id
  join public.partner_applications a on a.id = p.application_id
  where m.user_id = v_uid and m.status = 'active' and p.partner_type = 'clinic' and a.status = 'approved';
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'reference', p.reference, 'name', a.business_name,
           'role', m.role, 'invited_at', m.invited_at) order by m.invited_at, m.id), '[]'::jsonb)
  into v_invites
  from public.partner_members m
  join public.partners p on p.id = m.partner_id
  join public.partner_applications a on a.id = p.application_id
  where not v_staff and v_email is not null and m.status = 'invited' and m.invited_email = v_email
    and p.partner_type = 'clinic' and a.status = 'approved'
    and not exists (select 1 from public.partner_members x where x.partner_id = m.partner_id and x.user_id = v_uid and x.status = 'active');
  return jsonb_build_object('has_team', jsonb_array_length(v_members) > 0 or jsonb_array_length(v_invites) > 0,
    'memberships', v_members, 'invitations', v_invites);
end;
$$;
comment on function public.my_team_state() is 'C2a §6.4: the caller''s active clinic memberships (approved clinics; workspace_id = application id) and open invitations matched on the confirmed account email (none for staff accounts).';

create function public.clinic_team(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
  v_uid uuid := (select auth.uid());
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return jsonb_build_object(
    'can_manage', public.clinic_member_role(p_workspace) = 'owner',
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', case when m.user_id is not null then pr.full_name end,
               'email', m.invited_email, 'role', m.role, 'status', m.status, 'invited_at', m.invited_at,
               'responded_at', m.responded_at, 'is_me', m.user_id = v_uid)
               order by (m.role = 'owner') desc, (m.status in ('active', 'invited')) desc, m.created_at, m.id), '[]'::jsonb)
             from public.partner_members m left join public.profiles pr on pr.id = m.user_id
             where m.partner_id = v_p.id
               and (m.status in ('active', 'invited') or m.ended_at > now() - interval '30 days')));
end;
$$;
comment on function public.clinic_team(uuid) is 'C2a §6.4: the clinic team for its active members: open rows and rows ended in the last 30 days; name only for accounts, email only for invitations and admins. can_manage for the owner.';

create function public.clinic_invite_member(p_workspace uuid, p_email text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if public.clinic_member_role(p_workspace) <> 'owner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_email = public.my_confirmed_email()
     or exists (select 1 from public.partner_members m where m.partner_id = v_p.id and m.status in ('invited', 'active')
                and (m.invited_email = v_email
                     or m.user_id in (select u.id from auth.users u where lower(u.email) = v_email))) then
    raise exception 'already_invited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.partner_members m where m.partner_id = v_p.id and m.status in ('invited', 'active'))
     >= coalesce((select s.int_value from public.app_settings s where s.key = 'clinic_team_max'), 10) then
    raise exception 'team_full' using errcode = 'P0001';
  end if;
  perform public.clinic_team_rate(v_p.id);
  insert into public.partner_members (partner_id, invited_email, role, status, invited_by, invited_at)
  values (v_p.id, v_email, 'clinic_admin', 'invited', v_uid, now())
  returning id into v_id;
  perform public.write_audit(v_uid, 'clinic_team.invited', 'partner', v_p.id, jsonb_build_object('role', 'clinic_admin'));
  return v_id;
end;
$$;
comment on function public.clinic_invite_member(uuid, text) is 'C2a §6.4: the clinic owner invites a clinic admin by email (cap clinic_team_max open rows, clinic_team_writes_per_hour). Audit clinic_team.invited without the email.';

create function public.clinic_cancel_invite(p_workspace uuid, p_member uuid)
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
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if public.clinic_member_role(p_workspace) <> 'owner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  update public.partner_members set status = 'cancelled', ended_by = v_uid, ended_at = now()
  where id = p_member and partner_id = v_p.id and status = 'invited';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.write_audit(v_uid, 'clinic_team.cancelled', 'partner', v_p.id, jsonb_build_object('role', 'clinic_admin'));
end;
$$;
comment on function public.clinic_cancel_invite(uuid, uuid) is 'C2a §6.4: the clinic owner cancels an open invitation of this clinic.';

create function public.clinic_remove_member(p_workspace uuid, p_member uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_m public.partner_members%rowtype;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if public.clinic_member_role(p_workspace) <> 'owner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  select * into v_m from public.partner_members where id = p_member and partner_id = v_p.id and status = 'active' for update;
  if v_m.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_m.role = 'owner' then
    raise exception 'cannot_remove_owner' using errcode = 'P0001';
  end if;
  update public.partner_members set status = 'removed', ended_by = v_uid, ended_at = now() where id = v_m.id;
  perform public.write_audit(v_uid, 'clinic_team.removed', 'partner', v_p.id, jsonb_build_object('role', v_m.role));
end;
$$;
comment on function public.clinic_remove_member(uuid, uuid) is 'C2a §6.4: the clinic owner removes an active clinic admin; access ends at once.';

create function public.respond_clinic_invite(p_member uuid, p_accept boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.partner_members%rowtype;
  v_app uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select m.* into v_m from public.partner_members m
  join public.partners p on p.id = m.partner_id
  join public.partner_applications a on a.id = p.application_id
  where m.id = p_member and m.status = 'invited' and a.status = 'approved'
    and m.invited_email = public.my_confirmed_email();
  if v_m.id is null or p_accept is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff_members s where s.user_id = v_uid) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_m.partner_id);
  select * into v_m from public.partner_members where id = p_member for update;
  if v_m.status <> 'invited' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_accept and exists (select 1 from public.partner_members x where x.partner_id = v_m.partner_id and x.user_id = v_uid and x.status = 'active') then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  if p_accept then
    update public.partner_members set status = 'active', user_id = v_uid, responded_at = now() where id = v_m.id;
    perform public.write_audit(v_uid, 'clinic_team.accepted', 'partner', v_m.partner_id, jsonb_build_object('role', v_m.role));
  else
    update public.partner_members set status = 'declined', responded_at = now(), ended_by = v_uid, ended_at = now() where id = v_m.id;
    perform public.write_audit(v_uid, 'clinic_team.declined', 'partner', v_m.partner_id, jsonb_build_object('role', v_m.role));
  end if;
  select p.application_id into v_app from public.partners p where p.id = v_m.partner_id;
  return case when p_accept then v_app::text end;
end;
$$;
comment on function public.respond_clinic_invite(uuid, boolean) is 'C2a §6.4: the invitee (confirmed account email equal to the invited email, not staff) accepts or declines an open invitation of an approved clinic. Returns the workspace id on accept. not_found for anything else.';

create function public.leave_clinic(p_workspace uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_m public.partner_members%rowtype;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  perform public.partner_lock(v_p.id);
  select * into v_m from public.partner_members where partner_id = v_p.id and user_id = v_uid and status = 'active' for update;
  if v_m.role = 'owner' then
    raise exception 'cannot_remove_owner' using errcode = 'P0001';
  end if;
  update public.partner_members set status = 'left', ended_by = v_uid, ended_at = now() where id = v_m.id;
  perform public.write_audit(v_uid, 'clinic_team.left', 'partner', v_p.id, jsonb_build_object('role', v_m.role));
end;
$$;
comment on function public.leave_clinic(uuid) is 'C2a §6.4: a clinic admin leaves the clinic team. The owner cannot leave.';

-- ---------------------------------------------------------------------------------------------
-- Profile (§6.4)
-- ---------------------------------------------------------------------------------------------
create function public.my_clinic_profile(p_workspace uuid)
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
    'name', v_a.business_name,
    'phone', v_a.business_mobile,
    'address', concat_ws(', ', nullif(btrim(v_a.address_line1), ''), nullif(btrim(v_a.address_line2), ''),
                         nullif(btrim(v_a.city), ''), nullif(btrim(v_a.pincode), '')),
    'description', v_c.description,
    'email', v_c.email,
    'facilities', to_jsonb(coalesce(v_c.facilities, '{}')),
    'accessibility', to_jsonb(coalesce(v_c.accessibility, '{}')),
    'appointment_instructions', v_c.appointment_instructions,
    'updated_at', v_c.updated_at);
end;
$$;
comment on function public.my_clinic_profile(uuid) is 'C2a §6.4: the clinic profile for its active members: application name, phone and address (read-only) and the editable profile fields.';

create function public.save_clinic_profile(p_workspace uuid, p_fields jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_c public.clinic_profiles%rowtype;
  v_keys text[];
  v_text text;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select array_agg(k order by k) into v_keys from jsonb_object_keys(p_fields) k;
  if v_keys is null or not (v_keys <@ array['accessibility', 'appointment_instructions', 'description', 'email', 'facilities']) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_p.id);
  select * into v_c from public.clinic_profiles where partner_id = v_p.id for update;
  begin
    foreach v_text in array array['description', 'appointment_instructions', 'email'] loop
      if p_fields ? v_text and jsonb_typeof(p_fields -> v_text) not in ('string', 'null') then
        raise exception 'invalid_input' using errcode = 'P0001';
      end if;
    end loop;
    foreach v_text in array array['facilities', 'accessibility'] loop
      if p_fields ? v_text and (jsonb_typeof(p_fields -> v_text) <> 'array'
         or exists (select 1 from jsonb_array_elements(p_fields -> v_text) e where jsonb_typeof(e) <> 'string')) then
        raise exception 'invalid_input' using errcode = 'P0001';
      end if;
    end loop;
    update public.clinic_profiles set
      description = case when p_fields ? 'description' then nullif(btrim(coalesce(p_fields ->> 'description', '')), '') else description end,
      appointment_instructions = case when p_fields ? 'appointment_instructions'
        then nullif(btrim(coalesce(p_fields ->> 'appointment_instructions', '')), '') else appointment_instructions end,
      email = case when p_fields ? 'email' then nullif(lower(btrim(coalesce(p_fields ->> 'email', ''))), '') else email end,
      facilities = case when p_fields ? 'facilities'
        then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(p_fields -> 'facilities') e), '{}') else facilities end,
      accessibility = case when p_fields ? 'accessibility'
        then coalesce((select array_agg(distinct e) from jsonb_array_elements_text(p_fields -> 'accessibility') e), '{}') else accessibility end,
      updated_at = now(),
      updated_by = v_uid
    where partner_id = v_p.id;
  exception when check_violation then
    raise exception 'invalid_input' using errcode = 'P0001';
  end;
  perform public.write_audit(v_uid, 'clinic_profile.saved', 'partner', v_p.id, jsonb_build_object('fields', to_jsonb(v_keys)));
end;
$$;
comment on function public.save_clinic_profile(uuid, jsonb) is 'C2a §6.4: an active owner or clinic admin saves the clinic profile fields present in p_fields (absent kept; null or empty clears). Audit clinic_profile.saved with field names only.';

-- ---------------------------------------------------------------------------------------------
-- Changed functions (§6.5)
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_listing_status(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
  v_reasons text[];
  v_owner boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where l.application_id = p_workspace
    and a.status = 'approved'
    and a.partner_type in ('clinic', 'independent_doctor')
    and (a.owner_user_id = v_uid or (a.partner_type = 'clinic' and public.clinic_member_role(p_workspace) is not null));  -- C2a
  if v_l.application_id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_owner := exists (select 1 from public.partner_applications a where a.id = p_workspace and a.owner_user_id = v_uid);
  v_reasons := public.partner_listing_reasons(v_l.application_id);
  if not v_owner then
    -- C2a: the owner's private choices read as "owner_action" for clinic admins.
    v_reasons := array(select distinct case when r in ('no_consent', 'deletion_requested') then 'owner_action' else r end
                       from unnest(v_reasons) r);
  end if;
  return jsonb_build_object(
    'reference', v_l.reference,
    'type', v_l.partner_type,
    'listed', cardinality(v_reasons) = 0,
    'reasons', to_jsonb(v_reasons),
    'on_map', v_l.partner_type <> 'independent_doctor' and public.partner_listing_pin_current(v_l.application_id));
end;
$$;
comment on function public.my_listing_status(uuid) is 'C1 §4, C2a §6.5: for the owner of an approved clinic or independent-doctor application, or an active clinic admin (by application id): reference, type, listed, reasons (admins see owner_action for no_consent/deletion_requested), on_map. not_found for anything else.';

create or replace function public.partner_location_owner(p_application uuid)
returns public.partner_listings
language plpgsql
volatile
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
  -- L2: the caller's workspace id is the application id (clinics) or the shop record id (shops).
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where (l.application_id = p_application or l.partner_id = p_application) and a.owner_user_id = v_uid;
  -- C2a: an active clinic owner or admin, by the clinic's application id only.
  if v_l.application_id is null and exists (
       select 1 from public.partners p join public.partner_members m on m.partner_id = p.id
       where p.application_id = p_application and p.partner_type = 'clinic' and m.user_id = v_uid and m.status = 'active') then
    select l.* into v_l from public.partner_listings l where l.application_id = p_application;
  end if;
  if v_l.application_id is null or v_l.partner_type not in ('shop', 'clinic') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select a.status from public.partner_applications a where a.id = v_l.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  return v_l;
end;
$$;

create or replace function public.my_location_requests(p_application uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
  v_addr record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where (l.application_id = p_application or l.partner_id = p_application) and a.owner_user_id = v_uid and a.status = 'approved';
  -- C2a: an active clinic owner or admin of an approved clinic, by its application id only.
  if v_l.application_id is null and public.clinic_member_role(p_application) is not null then
    select l.* into v_l from public.partner_listings l where l.application_id = p_application;
  end if;
  if v_l.application_id is null or v_l.partner_type not in ('shop', 'clinic') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_addr from public.partner_listing_address(v_l.application_id);
  return jsonb_build_object(
    'address', v_addr.line, 'address_key', v_addr.key,
    'application_id', v_l.application_id,
    'pin', case when public.partner_listing_pin_current(v_l.application_id)
                then jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng) end,
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'lat', r.lat, 'lng', r.lng, 'reason', r.reason,
        'status', r.status, 'decision_reason', r.decision_reason, 'created_at', r.created_at, 'decided_at', r.decided_at)
        order by r.created_at desc)
      from (select * from public.partner_location_requests r where r.application_id = v_l.application_id
            order by r.created_at desc limit 5) r), '[]'::jsonb));
end;
$$;
comment on function public.my_location_requests(uuid) is 'L2 §3.1, C2a §6.5: for the owner of an approved shop or clinic (by application id or shop record id), or an active clinic owner/admin (by the clinic application id): the current address line and key, the confirmed public pin (if any) and the latest 5 location requests with decisions. Never staff names.';

-- admin_audit_page: latest body from 20261210120100_l1_functions.sql, C2a edits marked "-- C2a".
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
            or p_action like 'clinic\_team.%' or p_action like 'clinic\_profile.%')  -- C2a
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
           or l.action like 'clinic\_team.%' or l.action like 'clinic\_profile.%')  -- C2a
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
revoke execute on function public.my_team_state() from public, anon, authenticated, service_role;
revoke execute on function public.clinic_team(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_invite_member(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_cancel_invite(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_remove_member(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.respond_clinic_invite(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.leave_clinic(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_profile(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.save_clinic_profile(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.my_team_state() to authenticated;
grant execute on function public.clinic_team(uuid) to authenticated;
grant execute on function public.clinic_invite_member(uuid, text) to authenticated;
grant execute on function public.clinic_cancel_invite(uuid, uuid) to authenticated;
grant execute on function public.clinic_remove_member(uuid, uuid) to authenticated;
grant execute on function public.respond_clinic_invite(uuid, boolean) to authenticated;
grant execute on function public.leave_clinic(uuid) to authenticated;
grant execute on function public.my_clinic_profile(uuid) to authenticated;
grant execute on function public.save_clinic_profile(uuid, jsonb) to authenticated;
