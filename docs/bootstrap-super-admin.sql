-- bootstrap-super-admin.sql: create the FIRST Super Admin invitation (docs/specs/admin-foundation.md §10).
-- ONE-OFF script for the Supabase SQL editor. NEVER put it in supabase/migrations/.
--
-- What you do:
--   1. Replace you@example.com on the marked line below with your own email.
--   2. Run the whole file.
--      "bootstrap done"     -> open <admin URL>/login and sign in with that email (email code).
--      "bootstrap_refused"  -> a Super Admin or an open invitation already exists: sign in with the
--                              existing account, or ask a Super Admin to invite you.
--   3. Before launch, invite a SECOND Super Admin from the admin app (at least two must exist).
--
-- Notes:
--   - There is no environment guard on purpose: this is also how production gets its first Super Admin.
--   - The email you type stays in the SQL editor history.
--   - The invitation expires after app_settings.staff_invitation_ttl_days (7 days).
--   - Undo (before it is accepted):
--       update public.staff_invitations set revoked_at = now() where email = 'you@example.com' and accepted_at is null;
--   - Recovery 1 (MFA switched on before enrollment exists, everyone locked out):
--       update public.app_settings set int_value = 0 where key = 'staff_mfa_required';
--   - Recovery 2 (a staff member's account email changed after acceptance, P5; check their identity first):
--       update public.staff_members set login_email = lower('new@example.com') where user_id = '<user id>';

begin;

create temporary table bootstrap_settings (email text) on commit drop;
insert into bootstrap_settings values (
  'you@example.com'   -- <-- replace with your email
);

do $$
declare
  v_email text := (select lower(btrim(email)) from bootstrap_settings);
  v_id uuid;
begin
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' or v_email = 'you@example.com' then
    raise exception 'bootstrap_refused: replace you@example.com with your email';
  end if;

  perform public.staff_lock();

  if exists (
       select 1 from public.staff_members m where public.is_active_super_admin(m.user_id)
     )
     or exists (
       select 1 from public.staff_invitations i
       join public.staff_invitation_roles ir on ir.invitation_id = i.id and ir.role_key = 'super_admin'
       where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
     )
     or exists (
       select 1 from public.staff_invitations i
       where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
     )
     or exists (select 1 from public.staff_members m where m.login_email = v_email) then
    raise exception 'bootstrap_refused';
  end if;

  insert into public.staff_invitations (email, invited_by, expires_at)
  values (v_email, null, now() + make_interval(days => public.staff_setting('staff_invitation_ttl_days', 7)))
  returning id into v_id;
  insert into public.staff_invitation_roles (invitation_id, role_key) values (v_id, 'super_admin');
  perform public.write_audit(null, 'staff.invited', 'staff_invitation', v_id,
    jsonb_build_object('roles', 1, 'via', 'bootstrap'));

  raise notice 'bootstrap done';
end;
$$;

commit;
