-- A1 M4: read functions for the admin app (docs/specs/admin-foundation.md §8.5).
-- Each checks has_permission first; staff never get direct table grants (audit_log included).

create function public.staff_require(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission(p_permission) then
    raise exception 'not_authorised' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.staff_require(text) is 'Internal: raises not_authorised unless has_permission(p_permission).';
revoke execute on function public.staff_require(text) from public, anon, authenticated, service_role;

create function public.staff_roles_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', ro.key, 'label', ro.label) order by ro.sort_order), '[]'::jsonb)
  from public.staff_role_assignments a
  join public.staff_roles ro on ro.key = a.role_key
  where a.user_id = p_user and a.revoked_at is null;
$$;
comment on function public.staff_roles_json(uuid) is 'Internal: active roles of a staff member as [{key,label}].';
revoke execute on function public.staff_roles_json(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
create function public.admin_staff_list(p_search text default null, p_status public.staff_status default null)
returns table (
  user_id uuid, display_name text, login_email text, status public.staff_status, roles jsonb,
  last_sign_in_at timestamptz, created_at timestamptz, truncated boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(left(btrim(coalesce(p_search, '')), 100), '');
  v_total integer;
begin
  perform public.staff_require('staff.read');
  select count(*) into v_total from public.staff_members m
  where (p_status is null or m.status = p_status)
    and (v_q is null or m.display_name ilike '%' || v_q || '%' or m.login_email ilike '%' || v_q || '%');
  return query
    select m.user_id, m.display_name, m.login_email, m.status, public.staff_roles_json(m.user_id),
           m.last_sign_in_at, m.created_at, v_total > 500
    from public.staff_members m
    where (p_status is null or m.status = p_status)
      and (v_q is null or m.display_name ilike '%' || v_q || '%' or m.login_email ilike '%' || v_q || '%')
    order by m.display_name, m.user_id
    limit 500;
end;
$$;
comment on function public.admin_staff_list(text, public.staff_status) is 'Staff list for staff.read: up to 500 rows by name; truncated is true when more matched.';
revoke execute on function public.admin_staff_list(text, public.staff_status) from public, anon, authenticated, service_role;
grant execute on function public.admin_staff_list(text, public.staff_status) to authenticated;

-- ---------------------------------------------------------------------------------------------
create function public.admin_staff_get(p_user_id uuid)
returns table (
  user_id uuid, display_name text, login_email text, status public.staff_status,
  last_sign_in_at timestamptz, created_at timestamptz, deactivated_at timestamptz,
  deactivation_reason text, reactivated_at timestamptz, is_self boolean, is_last_super_admin boolean,
  holds_powerful_role boolean, assignments jsonb, recent_events jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('staff.read');
  if not exists (select 1 from public.staff_members m where m.user_id = p_user_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return query
    select m.user_id, m.display_name, m.login_email, m.status, m.last_sign_in_at, m.created_at,
           m.deactivated_at, m.deactivation_reason, m.reactivated_at,
           m.user_id = (select auth.uid()),
           public.staff_would_remove_last_super_admin(m.user_id),
           public.staff_holds_powerful_role(m.user_id),
           coalesce((
             select jsonb_agg(jsonb_build_object(
               'id', a.id, 'role_key', a.role_key, 'label', ro.label, 'granted_at', a.granted_at,
               'granted_by', a.granted_by, 'revoked_at', a.revoked_at, 'revoked_by', a.revoked_by,
               'revoke_reason', a.revoke_reason) order by a.granted_at desc)
             from public.staff_role_assignments a join public.staff_roles ro on ro.key = a.role_key
             where a.user_id = m.user_id
           ), '[]'::jsonb),
           coalesce((
             select jsonb_agg(ev order by ev ->> 'created_at' desc)
             from (
               select jsonb_build_object('id', l.id, 'created_at', l.created_at, 'actor_id', l.actor_id,
                 'action', l.action, 'subject_type', l.subject_type, 'subject_id', l.subject_id,
                 'metadata', public.audit_metadata_visible(l.metadata)) as ev
               from public.audit_log l
               where l.subject_id = m.user_id and l.action like 'staff.%'
               order by l.created_at desc, l.id desc
               limit 20
             ) x
           ), '[]'::jsonb)
    from public.staff_members m
    where m.user_id = p_user_id;
end;
$$;
comment on function public.admin_staff_get(uuid) is 'One staff member for staff.read: profile, flags for the UI guard rails, all assignments and the last 20 staff.* events about them.';
revoke execute on function public.admin_staff_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_staff_get(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
create function public.admin_staff_invitations()
returns table (id uuid, email text, roles jsonb, invited_by uuid, created_at timestamptz, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('staff.read');
  return query
    select i.id, i.email,
           coalesce((
             select jsonb_agg(jsonb_build_object('key', ro.key, 'label', ro.label) order by ro.sort_order)
             from public.staff_invitation_roles ir join public.staff_roles ro on ro.key = ir.role_key
             where ir.invitation_id = i.id
           ), '[]'::jsonb),
           i.invited_by, i.created_at, i.expires_at
    from public.staff_invitations i
    where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    order by i.created_at desc;
end;
$$;
comment on function public.admin_staff_invitations() is 'Open staff invitations for staff.read.';
revoke execute on function public.admin_staff_invitations() from public, anon, authenticated, service_role;
grant execute on function public.admin_staff_invitations() to authenticated;

-- ---------------------------------------------------------------------------------------------
create function public.admin_role_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('staff.read');
  return jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', r.key, 'label', r.label, 'description', r.description,
        'is_powerful', public.staff_role_is_powerful(r.key),
        'permissions', coalesce((
          select jsonb_agg(p.key order by p.sort_order)
          from public.staff_role_permissions rp join public.staff_permissions p on p.key = rp.permission_key
          where rp.role_key = r.key
        ), '[]'::jsonb)) order by r.sort_order)
      from public.staff_roles r
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(jsonb_build_object('key', p.key, 'description', p.description) order by p.sort_order)
      from public.staff_permissions p
    ), '[]'::jsonb)
  );
end;
$$;
comment on function public.admin_role_catalog() is 'Roles (with permissions and is_powerful) and permissions in sort order, for staff.read.';
revoke execute on function public.admin_role_catalog() from public, anon, authenticated, service_role;
grant execute on function public.admin_role_catalog() to authenticated;

-- ---------------------------------------------------------------------------------------------
create function public.admin_queue_counts()
returns table (
  partner_type public.partner_type, status public.partner_application_status,
  count bigint, oldest_submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.staff_require('dashboard.view');
  return query
    select a.partner_type, a.status, count(*)::bigint, min(a.submitted_at)
    from public.partner_applications a
    where a.status in ('submitted', 'under_review', 'needs_changes')
      and public.has_permission(public.partner_permission_key(a.partner_type, 'read'))
    group by a.partner_type, a.status;
end;
$$;
comment on function public.admin_queue_counts() is 'Counts of open partner applications by type and status, only for types the caller may read (partner.<type>.read). Counts only, no rows.';
revoke execute on function public.admin_queue_counts() from public, anon, authenticated, service_role;
grant execute on function public.admin_queue_counts() to authenticated;

-- ---------------------------------------------------------------------------------------------
create function public.admin_audit_page(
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
    or not (p_action like 'staff.%' or p_action like 'partner\_application.%' or p_action like 'partner\_document.%')
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%')
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;
comment on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) is 'Keyset page of audit rows for audit.read: staff.*, partner_application.* and partner_document.* only (never patient actions); metadata values only for allow-listed keys (Q1). Limit 1..100; both cursor arguments or neither.';
revoke execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) to authenticated;
