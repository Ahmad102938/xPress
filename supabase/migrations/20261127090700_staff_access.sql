-- A1 M2: staff access helpers, has_permission, my_staff_state, the send gate, staff session
-- registration and invitation acceptance (docs/specs/admin-foundation.md §8.1-8.2).
-- Every function: SECURITY DEFINER, search_path '', explicit revoke then exact grants (§8.7).

-- ---------------------------------------------------------------------------------------------
-- Internal helpers (no API grants)
-- ---------------------------------------------------------------------------------------------
create function public.staff_setting(p_key text, p_default integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select a.int_value from public.app_settings a where a.key = p_key), p_default);
$$;
comment on function public.staff_setting(text, integer) is 'Internal: app_settings.int_value for a staff setting, or the given default.';
revoke execute on function public.staff_setting(text, integer) from public, anon, authenticated, service_role;

create function public.partner_permission_key(p_type public.partner_type, p_action text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when p_action not in ('read', 'decide') or p_action is null then null
    when p_type = 'shop' then 'partner.shop.' || p_action
    when p_type = 'clinic' then 'partner.clinic.' || p_action
    when p_type = 'independent_doctor' then 'partner.doctor.' || p_action
    else null
  end;
$$;
comment on function public.partner_permission_key(public.partner_type, text) is 'Internal: explicit partner_type -> staff permission map (TD1). independent_doctor maps to partner.doctor.*. Unknown input returns null (deny).';
revoke execute on function public.partner_permission_key(public.partner_type, text) from public, anon, authenticated, service_role;

create function public.verified_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null and u.email is not null;
$$;
comment on function public.verified_email() is 'Internal: the caller''s confirmed email, lower case, read from auth.users (never from the JWT). Null when unconfirmed.';
revoke execute on function public.verified_email() from public, anon, authenticated, service_role;

create function public.current_staff_session_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.session_id
  from public.staff_sessions s
  join auth.sessions a on a.id = s.session_id and a.user_id = s.user_id
  where s.session_id = public.current_session_id()
    and s.user_id = (select auth.uid())
    and s.revoked_at is null
    and s.chain_started_at > now() - make_interval(hours => public.staff_setting('staff_session_max_hours', 8));
$$;
comment on function public.current_staff_session_id() is 'Internal: the current session id when it has a valid staff session record (registered, not revoked, chain within staff_session_max_hours, auth session still exists). Returns a scalar so "is not null" is safe.';
revoke execute on function public.current_staff_session_id() from public, anon, authenticated, service_role;

create function public.staff_record_usable(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_members m
    join auth.users u on u.id = m.user_id
    where m.user_id = p_user
      and m.status = 'active'
      and u.email_confirmed_at is not null
      and lower(u.email) = m.login_email
      and exists (
        select 1 from public.staff_role_assignments r
        where r.user_id = m.user_id and r.revoked_at is null
      )
  );
$$;
comment on function public.staff_record_usable(uuid) is 'Internal: active staff member, login_email equals the current confirmed email (P5), at least one active role (S3).';
revoke execute on function public.staff_record_usable(uuid) from public, anon, authenticated, service_role;

create function public.staff_authorised()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.staff_record_usable((select auth.uid()))
    and public.current_staff_session_id() is not null
    and (
      public.staff_setting('staff_mfa_required', 0) <> 1
      or coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    );
$$;
comment on function public.staff_authorised() is 'Internal: usable staff record + valid staff session + MFA switch (S1: when staff_mfa_required = 1 the session must be aal2).';
revoke execute on function public.staff_authorised() from public, anon, authenticated, service_role;

create function public.staff_lock()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('staff_admin', 0));
$$;
comment on function public.staff_lock() is 'Internal: one transaction-scoped advisory lock that serialises every staff change (TD2).';
revoke execute on function public.staff_lock() from public, anon, authenticated, service_role;

create function public.staff_actions_last_hour(p_actor uuid, p_actions text[])
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.audit_log l
  where l.actor_id = p_actor and l.action = any (p_actions) and l.created_at > now() - interval '1 hour';
$$;
comment on function public.staff_actions_last_hour(uuid, text[]) is 'Internal: the actor''s audit rows with these actions in the last hour (hourly caps, TD3).';
revoke execute on function public.staff_actions_last_hour(uuid, text[]) from public, anon, authenticated, service_role;

create function public.staff_role_is_powerful(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_role_permissions rp
    where rp.role_key = p_role
      and (rp.permission_key like 'staff.%' or rp.permission_key like 'audit.%' or rp.permission_key like 'settings.%')
  );
$$;
comment on function public.staff_role_is_powerful(text) is 'Internal: the role grants any staff.*, audit.* or settings.* permission (P8).';
revoke execute on function public.staff_role_is_powerful(text) from public, anon, authenticated, service_role;

create function public.staff_holds_powerful_role(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_role_assignments r
    where r.user_id = p_user and r.revoked_at is null and public.staff_role_is_powerful(r.role_key)
  );
$$;
comment on function public.staff_holds_powerful_role(uuid) is 'Internal: the user has an active assignment of a powerful role.';
revoke execute on function public.staff_holds_powerful_role(uuid) from public, anon, authenticated, service_role;

create function public.is_active_super_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.staff_record_usable(p_user)
    and exists (
      select 1 from public.staff_role_assignments r
      where r.user_id = p_user and r.role_key = 'super_admin' and r.revoked_at is null
    );
$$;
comment on function public.is_active_super_admin(uuid) is 'Internal: usable staff record with an active super_admin assignment.';
revoke execute on function public.is_active_super_admin(uuid) from public, anon, authenticated, service_role;

create function public.staff_would_remove_last_super_admin(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_active_super_admin(p_target)
    and not exists (
      select 1 from public.staff_members m
      where m.user_id <> p_target and public.is_active_super_admin(m.user_id)
    );
$$;
comment on function public.staff_would_remove_last_super_admin(uuid) is 'Internal: the target is the only active Super Admin. Called under the staff lock.';
revoke execute on function public.staff_would_remove_last_super_admin(uuid) from public, anon, authenticated, service_role;

create function public.staff_reason_ok(p_reason text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    char_length(btrim(p_reason)) between public.staff_setting('staff_reason_min_chars', 10) and 500,
    false);
$$;
comment on function public.staff_reason_ok(text) is 'Internal: trimmed reason length between staff_reason_min_chars and 500.';
revoke execute on function public.staff_reason_ok(text) from public, anon, authenticated, service_role;

create function public.audit_metadata_visible(p_metadata jsonb)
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
      'request_id'
    ]) then e.value else 'null'::jsonb end
  ), '{}'::jsonb)
  from jsonb_each(coalesce(p_metadata, '{}'::jsonb)) e;
$$;
comment on function public.audit_metadata_visible(jsonb) is 'Internal: audit viewer allow-list (Q1). Allowed keys keep their values; any other key is returned with a null value.';
revoke execute on function public.audit_metadata_visible(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- has_permission: the single staff access check
-- ---------------------------------------------------------------------------------------------
create function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.staff_authorised(), false)
    and exists (
      select 1
      from public.staff_role_assignments r
      join public.staff_role_permissions rp on rp.role_key = r.role_key
      where r.user_id = (select auth.uid())
        and r.revoked_at is null
        and rp.permission_key = p_permission
    );
$$;
comment on function public.has_permission(text) is 'True when the caller is an authorised staff member (usable record, valid staff session, MFA switch) holding the permission through an active role. Never raises. Takes no user id.';
revoke execute on function public.has_permission(text) from public, anon, authenticated, service_role;
grant execute on function public.has_permission(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- my_staff_state: the admin gate state for the caller (ordered, first match wins)
-- ---------------------------------------------------------------------------------------------
create function public.my_staff_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_member public.staff_members%rowtype;
  v_open boolean;
begin
  if v_uid is null then
    return jsonb_build_object('state', 'signed_out');
  end if;
  v_email := public.verified_email();
  select * into v_member from public.staff_members where user_id = v_uid;
  v_open := v_email is not null and exists (
    select 1 from public.staff_invitations i
    where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  ) and not exists (select 1 from public.staff_members m where m.login_email = v_email);

  if (v_member.user_id is not null and not public.staff_record_usable(v_uid))
     or (v_member.user_id is null and not v_open) then
    return jsonb_build_object('state', 'no_access');
  end if;
  if public.current_staff_session_id() is null then
    return jsonb_build_object('state', 'session_invalid');
  end if;
  if v_member.user_id is null then
    return jsonb_build_object('state', 'invited');
  end if;
  if public.staff_setting('staff_mfa_required', 0) = 1
     and coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2' then
    return jsonb_build_object('state', 'mfa_required', 'display_name', v_member.display_name);
  end if;

  return jsonb_build_object(
    'state', 'active',
    'display_name', v_member.display_name,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('key', ro.key, 'label', ro.label) order by ro.sort_order)
      from public.staff_role_assignments r
      join public.staff_roles ro on ro.key = r.role_key
      where r.user_id = v_uid and r.revoked_at is null
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(p.key order by p.sort_order)
      from public.staff_permissions p
      where exists (
        select 1 from public.staff_role_assignments r
        join public.staff_role_permissions rp on rp.role_key = r.role_key
        where r.user_id = v_uid and r.revoked_at is null and rp.permission_key = p.key
      )
    ), '[]'::jsonb),
    'idle_timeout_minutes', public.staff_setting('staff_idle_timeout_minutes', 20),
    'reason_min_chars', public.staff_setting('staff_reason_min_chars', 10)
  );
end;
$$;
comment on function public.my_staff_state() is 'Admin gate state for the caller only: signed_out, no_access, session_invalid, invited, mfa_required or active (with display_name, roles [{key,label}], permissions, idle_timeout_minutes, reason_min_chars). Ordered, first match wins (docs/specs/admin-foundation.md §8.2).';
revoke execute on function public.my_staff_state() from public, anon, authenticated, service_role;
grant execute on function public.my_staff_state() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- staff_login_allowed: the send gate (service role only)
-- ---------------------------------------------------------------------------------------------
create function public.staff_login_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with e as (select lower(btrim(coalesce(p_email, ''))) as v)
  select exists (
      select 1 from public.staff_members m, e
      where m.login_email = e.v and public.staff_record_usable(m.user_id)
    )
    or (
      exists (
        select 1 from public.staff_invitations i, e
        where i.email = e.v and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
      )
      and not exists (select 1 from public.staff_members m, e where m.login_email = e.v)
    );
$$;
comment on function public.staff_login_allowed(text) is 'Send gate for the admin sign-in code: a usable staff record or an open invitation exists for the email. Service role only. Not an access control: has_permission is.';
revoke execute on function public.staff_login_allowed(text) from public, anon, authenticated, service_role;
grant execute on function public.staff_login_allowed(text) to service_role;

-- ---------------------------------------------------------------------------------------------
-- register_staff_session: server attestation after an admin-site email code (service role only)
-- ---------------------------------------------------------------------------------------------
create function public.register_staff_session(
  p_user_id uuid,
  p_session_id uuid,
  p_previous_session_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_is_member boolean;
  v_chain timestamptz := now();
  v_prev public.staff_sessions%rowtype;
begin
  if p_user_id is null or p_session_id is null then
    return 'stale';
  end if;
  if not exists (
    select 1 from auth.sessions s
    where s.id = p_session_id and s.user_id = p_user_id and s.created_at > now() - interval '300 seconds'
  ) or exists (
    select 1 from auth.mfa_amr_claims c
    where c.session_id = p_session_id and c.authentication_method in ('oauth', 'password')
  ) then
    return 'stale';
  end if;

  perform public.staff_lock();

  select lower(u.email) into v_email from auth.users u
  where u.id = p_user_id and u.email_confirmed_at is not null;
  v_is_member := exists (select 1 from public.staff_members m where m.user_id = p_user_id);
  if v_is_member then
    if not public.staff_record_usable(p_user_id) then
      return 'not_staff';
    end if;
  elsif v_email is null
     or not exists (
       select 1 from public.staff_invitations i
       where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
     )
     or exists (select 1 from public.staff_members m where m.login_email = v_email) then
    return 'not_staff';
  end if;

  if exists (select 1 from public.staff_sessions s where s.session_id = p_session_id) then
    return case when exists (
      select 1 from public.staff_sessions s
      where s.session_id = p_session_id and s.user_id = p_user_id and s.revoked_at is null
    ) then 'registered' else 'stale' end;
  end if;

  if p_previous_session_id is not null then
    select * into v_prev from public.staff_sessions s
    where s.session_id = p_previous_session_id and s.user_id = p_user_id and s.revoked_at is null
    for update;
    if v_prev.session_id is null then
      return 'stale';
    end if;
    v_chain := v_prev.chain_started_at;
    update public.staff_sessions set revoked_at = now() where session_id = p_previous_session_id;
  end if;

  insert into public.staff_sessions (session_id, user_id, chain_started_at, previous_session_id)
  values (p_session_id, p_user_id, v_chain, p_previous_session_id);

  if v_is_member then
    update public.staff_members set last_sign_in_at = now() where user_id = p_user_id;
    perform public.write_audit(p_user_id,
      case when p_previous_session_id is null then 'staff.login' else 'staff.reauth' end,
      'staff_member', p_user_id, jsonb_build_object('via', 'email'));
  end if;
  return 'registered';
end;
$$;
comment on function public.register_staff_session(uuid, uuid, uuid) is 'Service role only: called by the admin server right after it verified an EMAIL code on the admin site. Records the auth session as a staff session (P3). With a previous session (re-verify) the chain start carries over and the previous record is revoked. Returns registered, stale or not_staff.';
revoke execute on function public.register_staff_session(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.register_staff_session(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- accept_staff_invitation: first admin sign-in of an invitee
-- ---------------------------------------------------------------------------------------------
create function public.accept_staff_invitation(p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_name text := btrim(coalesce(p_display_name, ''));
  v_inv public.staff_invitations%rowtype;
  v_roles integer;
begin
  if v_uid is null or public.current_staff_session_id() is null then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
  perform public.staff_lock();

  if exists (select 1 from public.staff_members m where m.user_id = v_uid) then
    return 'already_staff';
  end if;
  v_email := public.verified_email();
  if v_email is null or exists (select 1 from public.staff_members m where m.login_email = v_email) then
    return 'no_invitation';
  end if;
  select * into v_inv from public.staff_invitations i
  where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  order by i.created_at desc
  limit 1
  for update;
  if v_inv.id is null then
    return 'no_invitation';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  insert into public.staff_members (user_id, login_email, display_name, invitation_id, last_sign_in_at)
  values (v_uid, v_email, v_name, v_inv.id, now());
  insert into public.staff_role_assignments (user_id, role_key, granted_by)
  select v_uid, ir.role_key, v_inv.invited_by
  from public.staff_invitation_roles ir where ir.invitation_id = v_inv.id;
  get diagnostics v_roles = row_count;
  update public.staff_invitations set accepted_at = now(), accepted_user_id = v_uid where id = v_inv.id;

  perform public.write_audit(v_uid, 'staff.invitation_accepted', 'staff_invitation', v_inv.id,
    jsonb_build_object('roles', v_roles));
  return 'accepted';
end;
$$;
comment on function public.accept_staff_invitation(text) is 'Accepts the open invitation for the caller''s verified email on a registered staff session: creates staff_members (login_email fixed, P5) and the role assignments. Returns accepted, already_staff or no_invitation; raises not_authorised or invalid_input.';
revoke execute on function public.accept_staff_invitation(text) from public, anon, authenticated, service_role;
grant execute on function public.accept_staff_invitation(text) to authenticated;
