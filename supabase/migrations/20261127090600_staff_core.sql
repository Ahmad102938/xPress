-- A1 M1: staff tables, seed and settings (docs/specs/admin-foundation.md §7).
-- RLS on every table, no policies and no grants: all access goes through SECURITY DEFINER
-- functions (M2-M4). No CHECK constraint touches an email or a reason (L4).

create type public.staff_status as enum ('active', 'deactivated');
comment on type public.staff_status is 'Staff member status. deactivated blocks admin access at once; role assignments are kept for reactivation (docs/specs/admin-foundation.md P4).';

-- ---------------------------------------------------------------------------------------------
-- Catalogue: permissions, roles, role -> permissions
-- ---------------------------------------------------------------------------------------------
create table public.staff_permissions (
  key text primary key,
  description text not null,
  sort_order integer not null,
  created_at timestamptz not null default now()
);
alter table public.staff_permissions enable row level security;
comment on table public.staff_permissions is 'Staff permission keys checked by has_permission(). Data, not code (S5). Written by migrations only.';

create table public.staff_roles (
  key text primary key,
  label text not null,
  description text not null,
  is_system boolean not null default true,
  sort_order integer not null,
  created_at timestamptz not null default now()
);
alter table public.staff_roles enable row level security;
comment on table public.staff_roles is 'Staff roles (separate from public.app_role). Keys never reuse app_role values. Written by migrations only.';
comment on column public.staff_roles.label is 'Display label; the single source (the admin app renders it from here).';
comment on column public.staff_roles.is_system is 'Seeded by migration. Blocks nothing in A1; reserved for a later role editor, which must refuse to change or remove system roles.';

create table public.staff_role_permissions (
  role_key text not null references public.staff_roles (key) on delete restrict,
  permission_key text not null references public.staff_permissions (key) on delete restrict,
  primary key (role_key, permission_key)
);
alter table public.staff_role_permissions enable row level security;
create index staff_role_permissions_permission_key_idx on public.staff_role_permissions (permission_key);
comment on table public.staff_role_permissions is 'Which permissions each staff role grants. A person''s permissions are the union over their active roles (S4).';

-- ---------------------------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------------------------
create table public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  invited_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_user_id uuid,
  revoked_at timestamptz,
  revoked_by uuid
);
alter table public.staff_invitations enable row level security;
create index staff_invitations_email_idx on public.staff_invitations (email);
create index staff_invitations_invited_by_idx on public.staff_invitations (invited_by, created_at);
comment on table public.staff_invitations is 'Staff invitations. Open = not accepted, not revoked, not expired. At most one open invitation per email, enforced in the functions under the staff lock.';
comment on column public.staff_invitations.email is 'Normalised (trimmed, lower case) by the functions. No CHECK constraint (L4).';
comment on column public.staff_invitations.invited_by is 'Opaque actor id, no foreign key. Null means the bootstrap script.';
comment on column public.staff_invitations.expires_at is 'Set by the function from app_settings.staff_invitation_ttl_days; no column default.';
comment on column public.staff_invitations.accepted_user_id is 'Opaque user id of the person who accepted.';
comment on column public.staff_invitations.revoked_by is 'Opaque actor id.';

create table public.staff_invitation_roles (
  invitation_id uuid not null references public.staff_invitations (id) on delete restrict,
  role_key text not null references public.staff_roles (key) on delete restrict,
  primary key (invitation_id, role_key)
);
alter table public.staff_invitation_roles enable row level security;
create index staff_invitation_roles_role_key_idx on public.staff_invitation_roles (role_key);
comment on table public.staff_invitation_roles is 'Roles an invitation grants on acceptance.';

-- ---------------------------------------------------------------------------------------------
-- Members and role assignments
-- ---------------------------------------------------------------------------------------------
create table public.staff_members (
  user_id uuid primary key references auth.users (id) on delete restrict,
  login_email text not null,
  display_name text not null,
  status public.staff_status not null default 'active',
  invitation_id uuid references public.staff_invitations (id) on delete restrict,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz,
  deactivated_by uuid,
  deactivation_reason text,
  reactivated_at timestamptz,
  reactivated_by uuid,
  reactivation_reason text,
  last_sign_in_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.staff_members enable row level security;
create unique index staff_members_login_email_key on public.staff_members (login_email);
create index staff_members_status_idx on public.staff_members (status);
create index staff_members_invitation_id_idx on public.staff_members (invitation_id);
create trigger staff_members_set_updated_at
  before update on public.staff_members
  for each row execute function public.set_updated_at();
comment on table public.staff_members is 'HCQ staff members. user_id restricts deletion on purpose: an account that was ever staff cannot be hard-deleted until staff off-boarding is defined.';
comment on column public.staff_members.login_email is 'Verified email at acceptance (P5). If the account email later changes, access stops until a Super Admin fixes this row by SQL.';
comment on column public.staff_members.display_name is '2-80 characters, checked in accept_staff_invitation.';
comment on column public.staff_members.invitation_id is 'The invitation this member came from; the inviter is read through it.';
comment on column public.staff_members.deactivation_reason is 'Free text from a Super Admin. The UI tells staff never to enter patient data.';
comment on column public.staff_members.deactivated_by is 'Opaque actor id.';
comment on column public.staff_members.reactivated_by is 'Opaque actor id.';

create table public.staff_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.staff_members (user_id) on delete restrict,
  role_key text not null references public.staff_roles (key) on delete restrict,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text
);
alter table public.staff_role_assignments enable row level security;
create unique index staff_role_assignments_active_key on public.staff_role_assignments (user_id, role_key) where revoked_at is null;
create index staff_role_assignments_role_key_idx on public.staff_role_assignments (role_key);
comment on table public.staff_role_assignments is 'Role grants. Never deleted: revoking sets revoked_at. Active = revoked_at is null.';
comment on column public.staff_role_assignments.granted_by is 'Opaque actor id. Null means the bootstrap script.';
comment on column public.staff_role_assignments.revoked_by is 'Opaque actor id.';

create function public.staff_role_assignments_reject_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'not_allowed' using errcode = 'P0001';
end;
$$;
comment on function public.staff_role_assignments_reject_delete() is 'Trigger: staff role assignments are never deleted.';
revoke execute on function public.staff_role_assignments_reject_delete() from public, anon, authenticated, service_role;
create trigger staff_role_assignments_no_delete
  before delete on public.staff_role_assignments
  for each row execute function public.staff_role_assignments_reject_delete();

-- ---------------------------------------------------------------------------------------------
-- Staff sessions (P3)
-- ---------------------------------------------------------------------------------------------
create table public.staff_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  chain_started_at timestamptz not null,
  previous_session_id uuid,
  revoked_at timestamptz
);
alter table public.staff_sessions enable row level security;
create index staff_sessions_user_active_idx on public.staff_sessions (user_id) where revoked_at is null;
comment on table public.staff_sessions is 'Auth sessions registered by the admin server right after an email code on the admin site. Only these carry staff rights. Written only by register_staff_session and deactivate_staff.';
comment on column public.staff_sessions.session_id is 'auth.sessions id (JWT session_id). No foreign key: Supabase Auth owns that table. A record counts only while the auth session row exists.';
comment on column public.staff_sessions.user_id is 'Opaque user id; an invitee has no staff_members row yet.';
comment on column public.staff_sessions.created_at is 'When the email code was verified. The recent sign-in check counts from here.';
comment on column public.staff_sessions.chain_started_at is 'First sign-in of the chain (re-verify carries it over). staff_session_max_hours counts from here.';
comment on column public.staff_sessions.previous_session_id is 'The session this one replaced through a re-verify.';

-- ---------------------------------------------------------------------------------------------
-- Seed
-- ---------------------------------------------------------------------------------------------
insert into public.staff_permissions (key, description, sort_order) values
  ('dashboard.view', 'See the admin dashboard and queue counts.', 1),
  ('partner.shop.read', 'See medical shop applications.', 2),
  ('partner.shop.decide', 'Decide medical shop applications.', 3),
  ('partner.clinic.read', 'See clinic applications.', 4),
  ('partner.clinic.decide', 'Decide clinic applications.', 5),
  ('partner.doctor.read', 'See independent doctor applications.', 6),
  ('partner.doctor.decide', 'Decide independent doctor applications.', 7),
  ('staff.read', 'See staff members, invitations and roles.', 8),
  ('staff.manage', 'Invite staff, change roles, deactivate and reactivate staff.', 9),
  ('audit.read', 'See the audit log (no patient events).', 10),
  ('settings.manage', 'Reserved. Not used in A1.', 11);

insert into public.staff_roles (key, label, description, sort_order) values
  ('super_admin', 'Super Admin', 'Full access, including staff management and the audit log.', 1),
  ('ops_admin', 'Admin', 'Reviews all partner types. No staff or audit access. No patient data.', 2),
  ('shop_reviewer', 'Medical Shop Admin', 'Reviews medical shop applications. No patient data.', 3),
  ('clinic_reviewer', 'Clinic Admin', 'Reviews clinic applications. No patient data.', 4),
  ('doctor_reviewer', 'Doctor Admin', 'Reviews independent doctor applications. No patient data.', 5);

insert into public.staff_role_permissions (role_key, permission_key)
select 'super_admin', key from public.staff_permissions;
insert into public.staff_role_permissions (role_key, permission_key) values
  ('ops_admin', 'dashboard.view'),
  ('ops_admin', 'partner.shop.read'), ('ops_admin', 'partner.shop.decide'),
  ('ops_admin', 'partner.clinic.read'), ('ops_admin', 'partner.clinic.decide'),
  ('ops_admin', 'partner.doctor.read'), ('ops_admin', 'partner.doctor.decide'),
  ('shop_reviewer', 'dashboard.view'), ('shop_reviewer', 'partner.shop.read'), ('shop_reviewer', 'partner.shop.decide'),
  ('clinic_reviewer', 'dashboard.view'), ('clinic_reviewer', 'partner.clinic.read'), ('clinic_reviewer', 'partner.clinic.decide'),
  ('doctor_reviewer', 'dashboard.view'), ('doctor_reviewer', 'partner.doctor.read'), ('doctor_reviewer', 'partner.doctor.decide');

insert into public.app_settings (key, int_value, is_public) values
  ('staff_mfa_required', 0, false),
  ('staff_invitation_ttl_days', 7, false),
  ('staff_session_max_hours', 8, false),
  ('staff_idle_timeout_minutes', 20, false),
  ('staff_recent_auth_minutes', 10, false),
  ('staff_invites_per_hour', 20, false),
  ('staff_changes_per_hour', 30, false),
  ('staff_reason_min_chars', 10, false)
on conflict (key) do nothing;

-- Belt and braces: no API role gets anything on the new tables.
revoke all on public.staff_permissions, public.staff_roles, public.staff_role_permissions,
  public.staff_invitations, public.staff_invitation_roles, public.staff_members,
  public.staff_role_assignments, public.staff_sessions
  from public, anon, authenticated, service_role;
