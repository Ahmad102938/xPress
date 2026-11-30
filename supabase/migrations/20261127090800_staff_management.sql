-- A1 M3: staff management functions (docs/specs/admin-foundation.md §8.3) and audit_log indexes.
-- Prelude in every function: permission pre-check, staff lock, binding permission check, recent
-- sign-in from the staff session (L3), hourly cap counted over audit_log (L2), target row lock.

create index audit_log_actor_action_created_idx on public.audit_log (actor_id, action, created_at);
create index audit_log_created_id_idx on public.audit_log (created_at desc, id desc);
create index audit_log_subject_created_idx on public.audit_log (subject_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Shared prelude (internal)
-- ---------------------------------------------------------------------------------------------
create function public.staff_change_prelude(p_cap_key text, p_cap_default integer, p_actions text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not public.has_permission('staff.manage') then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  perform public.staff_lock();
  if not public.has_permission('staff.manage') then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.staff_sessions s
    where s.session_id = public.current_staff_session_id()
      and s.created_at > now() - make_interval(mins => public.staff_setting('staff_recent_auth_minutes', 10))
  ) then
    raise exception 'reauth_required' using errcode = 'P0001';
  end if;
  if public.staff_actions_last_hour(v_uid, p_actions) >= public.staff_setting(p_cap_key, p_cap_default) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  return v_uid;
end;
$$;
comment on function public.staff_change_prelude(text, integer, text[]) is 'Internal: the §8.3 prelude. Returns the caller id or raises not_authorised, reauth_required or rate_limited. Takes the staff lock (public.staff_lock()) between the two permission checks.';
revoke execute on function public.staff_change_prelude(text, integer, text[]) from public, anon, authenticated, service_role;

create function public.staff_change_actions()
returns text[]
language sql
immutable
security definer
set search_path = ''
as $$
  select array['staff.invitation_revoked', 'staff.role_granted', 'staff.role_revoked', 'staff.deactivated', 'staff.reactivated'];
$$;
comment on function public.staff_change_actions() is 'Internal: audit actions counted by the staff_changes_per_hour cap.';
revoke execute on function public.staff_change_actions() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- invite_staff
-- ---------------------------------------------------------------------------------------------
create function public.invite_staff(p_email text, p_role_keys text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_roles text[];
  v_id uuid;
begin
  v_uid := public.staff_change_prelude('staff_invites_per_hour', 20, array['staff.invited']);

  if char_length(v_email) not between 3 and 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select array_agg(distinct k) into v_roles from unnest(coalesce(p_role_keys, '{}'::text[])) k;
  if v_roles is null or cardinality(v_roles) not between 1 and 10
     or cardinality(v_roles) <> cardinality(p_role_keys)
     or exists (select 1 from unnest(v_roles) k where not exists (select 1 from public.staff_roles r where r.key = k)) then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_roles) k where public.staff_role_is_powerful(k))
     and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff_members m where m.login_email = v_email) then
    raise exception 'already_staff' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.staff_invitations i
    where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  ) then
    raise exception 'invitation_open' using errcode = 'P0001';
  end if;

  insert into public.staff_invitations (email, invited_by, expires_at)
  values (v_email, v_uid, now() + make_interval(days => public.staff_setting('staff_invitation_ttl_days', 7)))
  returning id into v_id;
  insert into public.staff_invitation_roles (invitation_id, role_key) select v_id, k from unnest(v_roles) k;

  perform public.write_audit(v_uid, 'staff.invited', 'staff_invitation', v_id,
    jsonb_build_object('roles', cardinality(v_roles)));
  return v_id;
end;
$$;
comment on function public.invite_staff(text, text[]) is 'Invites a staff member (staff.manage, recent staff sign-in, staff_invites_per_hour). Powerful roles need an active Super Admin (P8). Raises invalid_input, invalid_role, not_authorised, already_staff or invitation_open.';
revoke execute on function public.invite_staff(text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.invite_staff(text, text[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- revoke_staff_invitation
-- ---------------------------------------------------------------------------------------------
create function public.revoke_staff_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_inv public.staff_invitations%rowtype;
begin
  v_uid := public.staff_change_prelude('staff_changes_per_hour', 30, public.staff_change_actions());
  select * into v_inv from public.staff_invitations i
  where i.id = p_id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  for update;
  if v_inv.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.staff_invitation_roles ir
    where ir.invitation_id = p_id and public.staff_role_is_powerful(ir.role_key)
  ) and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  update public.staff_invitations set revoked_at = now(), revoked_by = v_uid where id = p_id;
  perform public.write_audit(v_uid, 'staff.invitation_revoked', 'staff_invitation', p_id, '{}'::jsonb);
end;
$$;
comment on function public.revoke_staff_invitation(uuid) is 'Revokes an open invitation (staff.manage, recent staff sign-in, staff_changes_per_hour; powerful roles need an active Super Admin).';
revoke execute on function public.revoke_staff_invitation(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revoke_staff_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- grant_staff_role / revoke_staff_role
-- ---------------------------------------------------------------------------------------------
create function public.grant_staff_role(p_user_id uuid, p_role_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := public.staff_change_prelude('staff_changes_per_hour', 30, public.staff_change_actions());
  if p_user_id = v_uid then
    raise exception 'self_change_forbidden' using errcode = 'P0001';
  end if;
  perform 1 from public.staff_members m where m.user_id = p_user_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff_roles r where r.key = p_role_key) then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;
  if public.staff_role_is_powerful(p_role_key) and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.staff_role_assignments a
    where a.user_id = p_user_id and a.role_key = p_role_key and a.revoked_at is null
  ) then
    return;
  end if;
  insert into public.staff_role_assignments (user_id, role_key, granted_by) values (p_user_id, p_role_key, v_uid);
  perform public.write_audit(v_uid, 'staff.role_granted', 'staff_member', p_user_id,
    jsonb_build_object('role', p_role_key));
end;
$$;
comment on function public.grant_staff_role(uuid, text) is 'Grants a staff role (staff.manage, recent staff sign-in, cap). Never to yourself; powerful roles need an active Super Admin (P8). Already active is a no-op.';
revoke execute on function public.grant_staff_role(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.grant_staff_role(uuid, text) to authenticated;

create function public.revoke_staff_role(p_user_id uuid, p_role_key text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_id uuid;
begin
  v_uid := public.staff_change_prelude('staff_changes_per_hour', 30, public.staff_change_actions());
  if p_user_id = v_uid then
    raise exception 'self_change_forbidden' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select a.id into v_id from public.staff_role_assignments a
  where a.user_id = p_user_id and a.role_key = p_role_key and a.revoked_at is null
  for update;
  if v_id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if public.staff_role_is_powerful(p_role_key) and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  if p_role_key = 'super_admin' and public.staff_would_remove_last_super_admin(p_user_id) then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  update public.staff_role_assignments
    set revoked_at = now(), revoked_by = v_uid, revoke_reason = btrim(p_reason)
    where id = v_id;
  perform public.write_audit(v_uid, 'staff.role_revoked', 'staff_member', p_user_id,
    jsonb_build_object('role', p_role_key));
end;
$$;
comment on function public.revoke_staff_role(uuid, text, text) is 'Revokes an active staff role with a reason (staff.manage, recent staff sign-in, cap). Never your own; powerful roles need an active Super Admin; the last active Super Admin is protected.';
revoke execute on function public.revoke_staff_role(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.revoke_staff_role(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- deactivate_staff / reactivate_staff
-- ---------------------------------------------------------------------------------------------
create function public.deactivate_staff(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := public.staff_change_prelude('staff_changes_per_hour', 30, public.staff_change_actions());
  if p_user_id = v_uid then
    raise exception 'self_change_forbidden' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform 1 from public.staff_members m where m.user_id = p_user_id and m.status = 'active' for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if public.staff_holds_powerful_role(p_user_id) and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  if public.staff_would_remove_last_super_admin(p_user_id) then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  update public.staff_members
    set status = 'deactivated', deactivated_at = now(), deactivated_by = v_uid, deactivation_reason = btrim(p_reason)
    where user_id = p_user_id;
  update public.staff_sessions set revoked_at = now() where user_id = p_user_id and revoked_at is null;
  perform public.write_audit(v_uid, 'staff.deactivated', 'staff_member', p_user_id, '{}'::jsonb);
end;
$$;
comment on function public.deactivate_staff(uuid, text) is 'Deactivates a staff member with a reason: access stops at once and every staff session record is revoked. Role assignments are kept (P4). Never yourself; powerful targets need an active Super Admin; the last active Super Admin is protected.';
revoke execute on function public.deactivate_staff(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.deactivate_staff(uuid, text) to authenticated;

create function public.reactivate_staff(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := public.staff_change_prelude('staff_changes_per_hour', 30, public.staff_change_actions());
  if p_user_id = v_uid then
    raise exception 'self_change_forbidden' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform 1 from public.staff_members m where m.user_id = p_user_id and m.status = 'deactivated' for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if public.staff_holds_powerful_role(p_user_id) and not public.is_active_super_admin(v_uid) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  update public.staff_members
    set status = 'active', reactivated_at = now(), reactivated_by = v_uid, reactivation_reason = btrim(p_reason)
    where user_id = p_user_id;
  perform public.write_audit(v_uid, 'staff.reactivated', 'staff_member', p_user_id, '{}'::jsonb);
end;
$$;
comment on function public.reactivate_staff(uuid, text) is 'Reactivates a deactivated staff member with a reason; their kept roles apply again (P4). Old staff sessions stay revoked. Never yourself; powerful targets need an active Super Admin.';
revoke execute on function public.reactivate_staff(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.reactivate_staff(uuid, text) to authenticated;
