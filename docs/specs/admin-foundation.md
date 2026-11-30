# A1: Admin foundation (staff sign-in, roles, staff management, audit viewer)

* **Author:** Ahmad102938
* **Date:** 2026-11-27
* **Status:** Approved by the project owner 2026-11-27 (rev 2, after one Goldfish review round). Q1–Q5 defaults confirmed.
* **Brainstorm brief:** `admin_concepts_brief.md` (repo root, working file, not for commit). This spec is self-contained and does not depend on it.

## Related documents

| Document | Why it matters here |
|---|---|
| `docs/ACureXpress_Product_Context.md` | Roles, admin sections, hard rules, decisions D0–D20 (§22) |
| `docs/SUPABASE.md` | RLS, grants and SECURITY DEFINER rules; §8 rule 9 (service-role exceptions) |
| `docs/AUTH.md` | Shared sign-in, limiter, recent sign-in, service-role use list |
| `docs/TESTING.md` | What to test per change type (pgTAP, Vitest, smoke and axe) |
| `docs/DEPLOYMENT.md` | Vercel projects, env, migrate-then-deploy order |
| `docs/rls-matrix.md` | Who can do what, per table and function |
| `docs/specs/auth.md` | Patient sign-in, proposed D21 |
| `docs/specs/signed-in-home.md` | Proposed D22 |
| `docs/specs/partner-t2-shared-auth.md` | `@acurexpress/db/auth`, the site send budget, recent sign-in, SEC-1 |
| `docs/specs/partner-t3-applications.md` | `review_partner_application`, `has_role`, `session_is_recent`, D23, §13 admin contracts (T3-C3) |
| `docs/specs/partner-t4-documents.md` | §5.9 staff file access contract, F7 virus scanner gate |
| `docs/specs/partner-t5-screens.md` | Partner screens and the journeys that call `review()` |

## 1. Problem

HCQ must review partner applications and manage the staff who do so. Today:

- **There is no staff console.** `apps/admin` is a placeholder.
- **There is no way to make someone a staff member.** The only reviewer path is `user_roles` rows `partner_reviewer` or `admin`, written by hand in SQL.
- **Review is all or nothing.** Anyone allowed to review can decide every partner type. HCQ wants separate reviewers for shops, clinics and doctors.
- **Staff rights would leak across apps.** Patient, partner and staff accounts share one Supabase Auth user table. Without a staff-specific session check, a staff member's patient-site session (phone or Google) would carry staff rights.
- **Changes are not traced.** Nobody can see who granted what.

A1 fixes this with:
- invite-only staff sign-in;
- per-type permissions stored as data;
- staff management with guard rails;
- an audit viewer;
- the app shell.

Every rule is enforced in Postgres.

## 2. Summary

- **Access check.** The single access check is `public.has_permission(key)`. It also requires a **valid staff session**: one that the admin server recorded right after an email code was verified on the admin site.
- **Writes and reads.** Every write goes through a SECURITY DEFINER function, and staff hold no direct table grants.
- **The app.** The app renders and passes through closed error keys.

Work is in two phases, with a stop between:
- **A1a:** this spec, migrations M1–M5, pgTAP tests, and the TypeScript constants with a drift test. Report, then stop.
- **A1b:** the admin app, its tests and docs. It needs no further migration.

## 3. Glossary

| Term | Meaning |
|---|---|
| **HCQ** | HCQ Care Private Limited, the company that runs A-CureXpress |
| **xPress** | The only remote Supabase project. It is the development database (C1). |
| **Project owner** | The person who approves specs and remote database pushes. Never written as "owner" alone. |
| **Application owner** | `partner_applications.owner_user_id`: the applicant who created an application |
| **Staff member** | An HCQ employee with a `staff_members` row |
| **Partner / Applicant** | A shop, clinic or independent doctor / a person with a partner application |
| **Staff role** | A row in `staff_roles`, for example `super_admin`. Not the Postgres enum `app_role`. |
| **Permission** | A row in `staff_permissions`, for example `staff.manage` |
| **Powerful role** | A role that grants any `staff.*`, `audit.*` or `settings.*` permission. In the seed this is only `super_admin`. |
| **Active staff member** | `staff_members.status = 'active'` |
| **Active assignment** | A `staff_role_assignments` row with `revoked_at is null` |
| **Usable staff record** | An active staff member whose `login_email` equals their verified email and who has at least one active assignment |
| **Active Super Admin** | A usable staff record with an active `super_admin` assignment |
| **Open invitation** | A `staff_invitations` row with `accepted_at` and `revoked_at` null and `expires_at > now()` |
| **Auth session** | A row in `auth.sessions`, owned by Supabase Auth (GoTrue). The JWT carries its id as `session_id`. |
| **Staff session record** | A row in `staff_sessions`, written only by `register_staff_session` |
| **Valid staff session** | The caller's current auth session has a staff session record that is not revoked and whose chain started within `staff_session_max_hours`, and the auth session row still exists |
| **Session chain** | The sign-in session plus every session created by a re-verify after it. The maximum session length counts from the chain's start. |
| **Verified email** | `lower(auth.users.email)` for `auth.uid()` where `email_confirmed_at is not null`, read from `auth.users`, never from the JWT |
| **Login email** | `staff_members.login_email`: the verified email at acceptance. It is fixed (P5). |
| **Recent sign-in (staff)** | The current staff session record was created within `staff_recent_auth_minutes`. Every email code creates a new auth session, so this is "an email code was verified on the admin site within N minutes". |
| **Send gate** | `staff_login_allowed`: decides only whether a code is sent. Not an access control. |
| **Service-role client** | The server-only Supabase client using `SUPABASE_SERVICE_ROLE_KEY` (`packages/db/src/admin.ts`) |
| **aal1 / aal2** | Supabase assurance level: aal2 means the session passed a second factor (TOTP) |
| **SEC-1** | Planned fix for a weakness: a direct Auth API phone change or Google link creates a fresh auth session, which satisfies `session_is_recent()` without a real recent sign-in (partner spec T2 §3) |
| **F7** | The partner spec's launch gate: the document virus scanner must exist before staff can open uploaded files |
| **A1a / A1b / A2** | This task's database phase / app phase / the next task (review queues) |
| **TODO_HCQ** | A value HCQ has not confirmed yet |
| **Partner spec T2 / T3 / T4** | `docs/specs/partner-t2-shared-auth.md`, `partner-t3-applications.md`, `partner-t4-documents.md` |

**Lessons from the partner review** (cited as L1–L8):
- **L1:** explicit EXECUTE grants on every helper a policy calls, with a grants test.
- **L2:** every cap lives inside the state-changing function and counts existing rows.
- **L3:** recent sign-in is verified inside the database function.
- **L4:** no CHECK constraints that could write sensitive values into errors.
- **L5:** runtime settings live in `app_settings`.
- **L6:** the spec is self-contained.
- **L7:** stale comments are fixed with new `comment on` statements, never by editing applied migrations.
- **L8:** product decisions are listed apart from technical ones.

**Naming rule:** staff role keys never reuse `app_role` values (`patient`, `partner`, `doctor`, `clinic_admin`, `admin`, `support`, `partner_reviewer`, and others). A1 grants no `app_role` value to staff.

## 4. User journeys (also the e2e list)

| # | Actor | Steps | Expected result |
|---|---|---|---|
| J1 | Project owner | Runs `docs/bootstrap-super-admin.sql` with their email, opens `/login`, enters the email code, and enters a display name on `/welcome` | Dashboard with every nav item. An audit row `staff.invitation_accepted` exists. |
| J2 | Super Admin, then a new reviewer | Invites `reviewer@…` as Medical Shop Admin. The reviewer signs in. | The reviewer sees Dashboard and the Shop queue placeholder. `/staff` shows the no-access content while they stay signed in. |
| J3 | Stranger, then a patient | A stranger enters a non-staff email on `/login`. A patient account that is not staff gets a code by a direct `signInWithOtp` call (test helper) and opens admin pages. | The stranger sees the same message as staff, and Mailpit gets no email. The patient's session is not registered: every route signs them out to `/login`. |
| J4 | Super Admin, then a member with two roles | The member holds Medical Shop Admin and Clinic Admin. The Super Admin revokes Clinic Admin with a reason. | The member first sees both queues. After the revoke, the clinic nav item is gone on their next request. |
| J5 | Super Admin | Waits past the recent sign-in window (time moved in the database), then tries to grant a role | Redirected to `/reverify`. After the email code, they return and the grant succeeds. |
| J6 | Super Admin | Opens their own `/staff/[id]`, and tries a 5-character reason on another member | Own page: actions hidden, with "You cannot change your own roles". Short reason: refused. The last-Super-Admin guard is covered in pgTAP only (§13.1). |
| J7 | Super Admin, then a reviewer | Deactivates the reviewer, then reactivates them | The reviewer's next request signs them out, and a sign-in attempt sends no code. After reactivation they sign in again and their old roles are back. |
| J8 | Super Admin | Revokes an invitation. Also: an expired invitation, a duplicate invitation, and the hourly cap. | Revoke works in e2e. Expiry, duplicate and cap are checked in pgTAP. |
| J9 | Reviewers | A Doctor Admin tries to decide a shop application; a Medical Shop Admin decides one | `not_reviewer` / success (pgTAP only) |
| J10 | Super Admin | Opens `/audit` and clicks "Load more" twice | No duplicate rows and no patient events |

## 5. Decisions

### 5.1 Already made in the project owner's brief (not reopened)

- **S1.** MFA is off for now. A switch is built, but no UI: `has_permission()` honours `app_settings.staff_mfa_required` (default 0); when it is 1, it also requires an aal2 session. There are no TOTP enrollment screens in A1. "MFA must be enabled before production use of the admin app" is a launch gate and a proposed Product Context decision (D24, §17). pgTAP tests both flag states.
- **S2.** Staff sign in by email code only. No Google, no phone, and no public sign-up page.
- **S3.** Access is invite-only. Only an active staff member with at least one active role can use the app. Everyone else sees a generic "no access" page.
- **S4.** One person can hold several roles; their permissions are the union.
- **S5.** Roles and permissions are data (tables), so a new role is new rows, not a code deploy. Role-editing UI is out of scope.
- **S6.** Staff are separate from patient data and partner private data. A staff-only user reads zero rows from patient tables, and gets partner data only through permitted functions built in later tasks.
- **S7.** Production launch of the admin app is gated on MFA (S1), the document virus scanner (F7) and HCQ naming its staff.
- **S8.** The admin app is in English only.

### 5.2 Confirmed by the project owner on 2026-11-27

- **C1.** xPress is the development database. Everything goes there directly, after the project owner approves each push. The admin app shows the "Staging" tag.
- **C2.** A staff member's email may also be a patient or partner account. S6 means the staff role itself grants no patient reads.
- **C3.** The project owner accepted the existing database check (`session_is_recent()`, "how long ago this session started") as the recent sign-in source until MFA is on. This spec uses a stricter source of the same kind (TD4, needs sign-off at approval).
- **P1. Review works without MFA for now.** While MFA is off, a reviewer can decide partner applications without a second factor. Today review requires one. The S7 launch gate turns MFA on before production.
- **P2. Deactivation only blocks the admin app.** A deactivated staff member is blocked from the admin app at once, but stays signed in to the patient or partner site if they use it.
- **P3. Only admin-site sign-ins carry staff rights.** Signing in on the patient or partner site never gives staff rights, even for the same account.
- **P4. Reactivation restores roles.** Reactivating a person gives back the roles they had. Re-inviting a former staff member is refused; reactivate them instead.
- **P5. The admin email is fixed at acceptance.** If the account's email later changes, the person loses admin access until a Super Admin fixes it (documented SQL step; no screen in A1).
- **P7. Role names.** The general role is called "Admin" (key `ops_admin`, because `admin` is already used on the partner side). The shop reviewer is "Medical Shop Admin".
- **P8. Only a Super Admin manages Super Admins.** Only a Super Admin can give, take away, deactivate or reactivate anyone holding a role that can manage staff, read the audit log or change settings.

### 5.3 Defaults for the project owner to confirm or change at approval

- **Q1 (audit viewer content).**
  - Default: it shows staff actions and partner application and document actions, and never patient actions. Values appear only for safe fields (see §8.4); other fields show their name only.
  - Alternative: also show `role.granted` and `role.revoked` rows for the partner role only.
- **Q2 (idle timeout).**
  - Default: the app signs out after 20 idle minutes (client-side), and the database enforces the 8-hour maximum.
  - Alternative: the database also enforces idle time, which costs a write on every request.
- **Q3 (no reviewer between push and first sign-in).**
  - Default: from the M5 push until you bootstrap and sign in to the admin app, nobody can review partner applications on xPress.
  - Old `admin` and `partner_reviewer` rows are counted before the push and left in place; they stop granting review.
  - `docs/dev-approve-partner.sql` becomes local-only.
- **Q4 (values, TODO_HCQ).**
  - invitation lifetime: 7 days;
  - maximum session: 8 hours;
  - idle: 20 minutes;
  - recent sign-in: 10 minutes;
  - invitations: 20 per staff member per hour;
  - other staff changes: 30 per staff member per hour;
  - reason: at least 10 characters;
  - admin email codes: 100 per hour for the whole admin site.
- **Q5 (send budget lives in code).**
  - Default: your brief asked for an `admin_send_budget_per_hour` setting, but the hourly code budget stays in code, next to the patient and partner budgets. The sign-in page cannot read settings before sign-in.
  - Changing it needs a deploy, not a migration.

### 5.4 Technical decisions

- **TD1.** An explicit partner-type-to-permission map, `partner_permission_key`. It maps `independent_doctor` to `partner.doctor.*`. No string joining.
- **TD2.** One transaction-scoped advisory lock (`staff_admin`) serialises every staff change. It is taken only after a cheap permission pre-check.
- **TD3.** Hourly caps count the actor's rows in `audit_log`, under the lock.
- **TD4.** Staff recent sign-in reads `staff_sessions.created_at`. Only the admin server writes that row, right after an email code. This is stronger than `session_is_recent()`, which a patient-site phone change can satisfy. `session_is_recent()` is unchanged.
- **TD5.** Service-role calls stay in `packages/db/src/auth` (the partner spec T2 model). `apps/admin` never imports `@acurexpress/db/admin`.
- **TD6.** Error keys are closed and raised as `raise exception '<key>' using errcode = 'P0001'`, without values. A generic key is used where a specific one would reveal whether something exists.
- **TD7.** `has_role` is unchanged and its comment marks it deprecated for staff use. A catalog check asserts that no current function body references `has_role('admin')` or `has_role('partner_reviewer')`.
- **TD8.** The login flow counts admin-specific limits once for every email. Everything after the send gate is masked to one response.
- **TD9.** Re-verify is a page (`/reverify`), not a dialog, so Turnstile loads only on `/login` and `/reverify`.

## 6. Goals and non-goals

**Goals:**
- Data-driven staff roles.
- One database access check that requires a valid staff session.
- Staff management with guard rails enforced in the database.
- Login that never reveals whether an email is staff.
- An audit viewer with no patient actions.
- Per-type partner review.
- Navigation that follows the caller's permissions.

**Non-goals:**
- Partner review queues and decision screens; document viewing; the virus scanner.
- Verification levels, badges, agreements and expiry.
- Partner notifications, bookings, support tickets, finance and settlements, content/SEO, reports and CSV export.
- TOTP enrollment.
- Google or phone sign-in for staff.
- Impersonation, IP allowlisting, role-editing UI, assisted onboarding, invitation emails.
- A `settings.manage` write path (the permission is reserved).
- Deleting another user's auth sessions.
- A Hindi bundle for admin.
- A cleanup job for old `staff_sessions` rows. That is a launch gate; the table grows by about one row per sign-in.

## 7. Data model (migration M1)

Every table is in `public` and has RLS enabled in the same migration. None has policies or grants to `anon`, `authenticated` or `service_role`; all access goes through functions. No CHECK constraint touches an email or a reason (L4); validation is inside the functions. Every table and non-obvious column gets a `comment on`. Tables are created in this order: permissions, roles, role_permissions, invitations, invitation_roles, members, assignments, sessions.

### 7.1 `staff_permissions`

`key text primary key`, `description text not null`, `sort_order int not null`, `created_at timestamptz not null default now()`.

Seed, in sort order:
1. `dashboard.view`
2. `partner.shop.read`
3. `partner.shop.decide`
4. `partner.clinic.read`
5. `partner.clinic.decide`
6. `partner.doctor.read`
7. `partner.doctor.decide`
8. `staff.read`
9. `staff.manage`
10. `audit.read`
11. `settings.manage` (description: "Reserved. Not used in A1.")

### 7.2 `staff_roles`

`key text primary key`, `label text not null`, `description text not null`, `is_system boolean not null default true`, `sort_order int not null`, `created_at timestamptz not null default now()`.

`is_system` blocks nothing in A1. It is reserved for a later role editor, which must refuse to change or remove system roles.

| sort | key | label | description (summary) | permissions |
|---|---|---|---|---|
| 1 | `super_admin` | Super Admin | Full access, including staff and audit | all 11 |
| 2 | `ops_admin` | Admin | Reviews all partner types. No staff or audit access. No patient data. | `dashboard.view`, `partner.{shop,clinic,doctor}.{read,decide}` |
| 3 | `shop_reviewer` | Medical Shop Admin | Reviews medical shop applications. No patient data. | `dashboard.view`, `partner.shop.read`, `partner.shop.decide` |
| 4 | `clinic_reviewer` | Clinic Admin | Reviews clinic applications. No patient data. | `dashboard.view`, `partner.clinic.read`, `partner.clinic.decide` |
| 5 | `doctor_reviewer` | Doctor Admin | Reviews independent doctor applications. No patient data. | `dashboard.view`, `partner.doctor.read`, `partner.doctor.decide` |

### 7.3 `staff_role_permissions`

| Column | Type |
|---|---|
| `role_key` | text not null references `staff_roles(key)` on delete restrict |
| `permission_key` | text not null references `staff_permissions(key)` on delete restrict |

Primary key `(role_key, permission_key)`; index on `permission_key`.

### 7.4 `staff_invitations` and `staff_invitation_roles`

`staff_invitations`:

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK default gen_random_uuid() | |
| `email` | text not null | trimmed, lower case |
| `invited_by` | uuid null | opaque, no FK; null means bootstrap |
| `created_at` | timestamptz not null default now() | |
| `expires_at` | timestamptz not null | set by the function from `staff_invitation_ttl_days`; no column default |
| `accepted_at` | timestamptz null | |
| `accepted_user_id` | uuid null | opaque |
| `revoked_at` | timestamptz null | |
| `revoked_by` | uuid null | opaque |

There is at most one open invitation per email. The functions enforce this under the lock; a unique index cannot, because "open" depends on `now()`. Indexes: `(email)` and `(invited_by, created_at)`.

`staff_invitation_roles`:

| Column | Type |
|---|---|
| `invitation_id` | uuid not null references `staff_invitations(id)` on delete restrict |
| `role_key` | text not null references `staff_roles(key)` on delete restrict |

Primary key `(invitation_id, role_key)`; index on `role_key`.

### 7.5 `staff_members`

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid PK references `auth.users(id)` on delete restrict | Deliberate: an account that was ever staff cannot be hard-deleted until a later task defines staff off-boarding. Today only the cron for unconfirmed users deletes auth users, and staff are always confirmed. |
| `login_email` | text not null | P5 |
| `display_name` | text not null | 2–80 characters, checked in the function |
| `status` | `public.staff_status` not null default `'active'` | new enum: `active`, `deactivated` |
| `invitation_id` | uuid null references `staff_invitations(id)` | the invitation it came from |
| `created_at` | timestamptz not null default now() | |
| `deactivated_at` | timestamptz null | |
| `deactivated_by` | uuid null | opaque |
| `deactivation_reason` | text null | |
| `reactivated_at` | timestamptz null | |
| `reactivated_by` | uuid null | opaque |
| `reactivation_reason` | text null | |
| `last_sign_in_at` | timestamptz null | |
| `updated_at` | timestamptz not null default now() | existing `set_updated_at` trigger |

The inviter is read through `invitation_id`, so there is no separate `invited_by` column. A unique index on `login_email` guards against a missed check; the functions check for the email first, under the lock, so its error (which would print the email) is never reached. There is also an index on `status`.

### 7.6 `staff_role_assignments`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK default gen_random_uuid() | |
| `user_id` | uuid not null references `staff_members(user_id)` on delete restrict | |
| `role_key` | text not null references `staff_roles(key)` on delete restrict | |
| `granted_by` | uuid null | opaque; null means bootstrap |
| `granted_at` | timestamptz not null default now() | |
| `revoked_at` | timestamptz null | |
| `revoked_by` | uuid null | opaque |
| `revoke_reason` | text null | |

Indexes:
- a unique partial index on `(user_id, role_key) where revoked_at is null`;
- an index on `role_key`.

The trigger `staff_role_assignments_no_delete` (before delete) raises `not_allowed`.

### 7.7 `staff_sessions`

| Column | Type | Notes |
|---|---|---|
| `session_id` | uuid PK | the auth session id. No FK, because Supabase Auth owns `auth.sessions`. |
| `user_id` | uuid not null | opaque; an invitee has no `staff_members` row yet |
| `created_at` | timestamptz not null default now() | when the email code was verified; used for recent sign-in |
| `chain_started_at` | timestamptz not null | the first sign-in of the session chain; used for the maximum session |
| `previous_session_id` | uuid null | the session this one replaced, through a re-verify |
| `revoked_at` | timestamptz null | set by deactivation and when a re-verify replaces the session |

Index: `(user_id) where revoked_at is null`.

A record counts only while its auth session row still exists. Signing out of the admin site deletes that row (`endLocalSession`, scope `local`), which ends the record. Cookies are per host, so signing out of the patient site does not affect it.

### 7.8 `app_settings` rows (M1, all `is_public = false`)

| key | value | Use |
|---|---|---|
| `staff_mfa_required` | 0 | S1 switch |
| `staff_invitation_ttl_days` | 7 | invitation lifetime |
| `staff_session_max_hours` | 8 | maximum session-chain length, in the database |
| `staff_idle_timeout_minutes` | 20 | app idle timeout (Q2); returned by `my_staff_state` |
| `staff_recent_auth_minutes` | 10 | recent sign-in window |
| `staff_invites_per_hour` | 20 | invitation cap per actor |
| `staff_changes_per_hour` | 30 | cap per actor for other staff changes |
| `staff_reason_min_chars` | 10 | minimum reason length; returned by `my_staff_state` |

If a row is missing, the functions fall back to these values. A missing `staff_mfa_required` means 0.

## 8. Functions

All functions are `security definer` with `set search_path = ''`, and every name is schema-qualified. Each one starts with `revoke execute ... from public, anon, authenticated, service_role`, then grants exactly what §8.7 lists.

### 8.1 Internal helpers (M2, no grants)

| Function | Returns | Purpose |
|---|---|---|
| `staff_setting(p_key text, p_default int)` | int | Reads `app_settings.int_value`, or `p_default` |
| `partner_permission_key(p_type public.partner_type, p_action text)` | text | Immutable CASE: `shop`→`partner.shop.`, `clinic`→`partner.clinic.`, `independent_doctor`→`partner.doctor.`, then `p_action` if it is `read` or `decide`. Anything else returns null, which denies. |
| `verified_email()` | text | Glossary "verified email", or null |
| `current_staff_session_id()` | uuid | `current_session_id()` when that session has a valid staff session record for `auth.uid()`; otherwise null. Returns a scalar, never a row, so `is not null` is safe. |
| `staff_record_usable(p_user uuid)` | boolean | Glossary "usable staff record" for `p_user`, using `p_user`'s own verified email from `auth.users` |
| `staff_authorised()` | boolean | `staff_record_usable(auth.uid())`, and `current_staff_session_id()` is not null, and the MFA check passes: `staff_mfa_required <> 1`, or `auth.jwt() ->> 'aal' = 'aal2'` |
| `staff_lock()` | void | `pg_advisory_xact_lock(hashtextextended('staff_admin', 0))` |
| `staff_actions_last_hour(p_actor uuid, p_actions text[])` | int | Counts `audit_log` rows for that actor with those actions where `created_at > now() - interval '1 hour'` |
| `staff_role_is_powerful(p_role text)` | boolean | The role grants any `staff.%`, `audit.%` or `settings.%` permission |
| `staff_holds_powerful_role(p_user uuid)` | boolean | The user has an active assignment of a powerful role |
| `is_active_super_admin(p_user uuid)` | boolean | `staff_record_usable(p_user)` plus an active `super_admin` assignment |
| `staff_reason_ok(p_reason text)` | boolean | The trimmed length is at least `staff_reason_min_chars` and at most 500 |
| `staff_would_remove_last_super_admin(p_target uuid)` | boolean | `is_active_super_admin(p_target)` and no other user is an active Super Admin |
| `audit_metadata_visible(p_metadata jsonb)` | jsonb | Applies the §8.4 key allow-list: allowed keys keep their values, other keys become null |

### 8.2 Access functions (M2)

**`has_permission(p_permission text) returns boolean`**
- Stable. Grant: authenticated.
- Returns `staff_authorised()` and the existence of an active assignment for `auth.uid()` whose role grants `p_permission`.
- Never raises. Returns false for anon, for non-staff and for unknown keys.
- It is a policy helper, so L1 applies; the grant is tested in `10_staff`.

**`my_staff_state() returns jsonb`**
- Stable. Grant: authenticated. Reads only the caller.
- The first matching state wins:

| # | Condition | `state` | Other keys |
|---|---|---|---|
| 1 | `auth.uid()` is null | `signed_out` | none |
| 2 | A `staff_members` row exists but is not usable (deactivated, email mismatch, no active roles), or there is no `staff_members` row and no open invitation for `verified_email()` | `no_access` | none |
| 3 | `current_staff_session_id()` is null | `session_invalid` | none |
| 4 | No `staff_members` row (so an open invitation exists) | `invited` | none |
| 5 | `staff_mfa_required = 1` and the session is not aal2 | `mfa_required` | `display_name` |
| 6 | otherwise | `active` | `display_name`, `roles: [{key, label}]`, `permissions: [key]`, `idle_timeout_minutes`, `reason_min_chars` |

**`staff_login_allowed(p_email text) returns boolean`**
- Stable. Grant: service_role only, so anon and authenticated get 42501.
- Normalises the email. True when either holds:
  - there is a usable staff record whose `login_email` equals it, judged against that user's current verified email;
  - there is an open invitation for it, and no `staff_members` row has that `login_email`.
- No audit.

**`register_staff_session(p_user_id uuid, p_session_id uuid, p_previous_session_id uuid default null) returns text`**
- Grant: service_role only, following the precedent of `complete_step_up_server`.
- The admin server calls it right after verifying an **email** code on the admin site.

| Step | Rule | Result if it fails |
|---|---|---|
| 1 | No argument except `p_previous_session_id` is null | `stale` |
| 2 | `auth.sessions` has `p_session_id` for `p_user_id`, created within 300 seconds, and no `auth.mfa_amr_claims` row for it has method `oauth` or `password` (defence in depth) | `stale` |
| 3 | `staff_lock()`, then: `staff_record_usable(p_user_id)`, or (no `staff_members` row for `p_user_id` and an open invitation for that user's verified email, with no other `staff_members` row using that email) | `not_staff`, nothing written |
| 4 | If `p_previous_session_id` is given: it must be a non-revoked record of the same user, otherwise `stale`. That record gets `revoked_at = now()`, and the new record gets its `chain_started_at`. Otherwise `chain_started_at = now()`. | |
| 5 | Insert the record with `on conflict (session_id) do nothing`. When it already existed, return `registered` without auditing. | |
| 6 | If the user has a staff record: set `last_sign_in_at = now()`, and audit `staff.reauth` when a previous session was given, otherwise `staff.login` | |
| 7 | Return `registered` | |

**`accept_staff_invitation(p_display_name text) returns text`**
- Grant: authenticated.

| Step | Rule | Result |
|---|---|---|
| 1 | `current_staff_session_id()` is not null | else raise `not_authorised` |
| 2 | `staff_lock()`. If a `staff_members` row exists for the caller | return `already_staff` (no writes) |
| 3 | Open invitation for `verified_email()`, and no `staff_members` row has that email | else return `no_invitation` |
| 4 | Display name trimmed to 2–80 characters | else raise `invalid_input` |
| 5 | Insert `staff_members` (`login_email = verified_email()`, `last_sign_in_at = now()`), plus one assignment per invitation role (`granted_by` = the inviter). Mark the invitation accepted. P8 is not checked again; it was checked when the invitation was made. | |
| 6 | Audit `staff.invitation_accepted` and return `accepted` | |

### 8.3 Management functions (M3)

Every management function runs this prelude, in order:

| Step | Check | Raise |
|---|---|---|
| a | `has_permission('staff.manage')` (cheap pre-check, so callers without the permission never take the lock) | `not_authorised` |
| b | `staff_lock()` | |
| c | `has_permission('staff.manage')` again (this is the binding check) | `not_authorised` |
| d | The current staff session record was created within `staff_recent_auth_minutes` (L3, TD4) | `reauth_required` |
| e | If `staff_actions_last_hour(auth.uid(), <cap actions>)` is at or over the cap (L2, TD3) | `rate_limited` |
| f | Lock the target rows with `select ... for update` | |

For each function, the checks after the prelude run in the order listed. The first failure raises.

| Function | Checks after the prelude | Writes | Audit |
|---|---|---|---|
| `invite_staff(p_email text, p_role_keys text[]) returns uuid` | Cap `staff_invites_per_hour` on `staff.invited`. Email 3–254 characters with one `@`, else `invalid_input`. 1–10 distinct existing roles, else `invalid_role`. Any powerful role: the caller must be an active Super Admin, else `not_authorised`. Email has a `staff_members` row: `already_staff`. Open invitation: `invitation_open`. | Invitation and role rows; `expires_at = now() + ttl days` | `staff.invited` |
| `revoke_staff_invitation(p_id uuid) returns void` | Cap `staff_changes_per_hour`. Must be open, else `not_found`. If it carries a powerful role, the caller must be an active Super Admin. | `revoked_at`, `revoked_by` | `staff.invitation_revoked` |
| `grant_staff_role(p_user_id uuid, p_role_key text) returns void` | Cap. Target is the caller: `self_change_forbidden`. No `staff_members` row: `not_found`. Unknown role: `invalid_role`. Powerful role: active Super Admin. Already active: return with no write and no audit. | Assignment | `staff.role_granted` |
| `revoke_staff_role(p_user_id uuid, p_role_key text, p_reason text) returns void` | Cap. Self: `self_change_forbidden`. `staff_reason_ok` fails: `reason_required`. No active assignment: `not_found`. Powerful role: active Super Admin. Role is `super_admin` and the target is the only active Super Admin: `last_super_admin`. | `revoked_at`, `revoked_by`, `revoke_reason` | `staff.role_revoked` |
| `deactivate_staff(p_user_id uuid, p_reason text) returns void` | Cap. Self. Reason. Not active: `not_found`. Target holds a powerful role: active Super Admin. Target is the only active Super Admin: `last_super_admin`. | Status, `deactivated_*`; `revoked_at` on all the target's staff session records; assignments kept (P4) | `staff.deactivated` |
| `reactivate_staff(p_user_id uuid, p_reason text) returns void` | Cap. Self. Reason. Not deactivated: `not_found`. Target holds a powerful role: active Super Admin. | Status `active`, `reactivated_*` | `staff.reactivated` |

The cap actions for `staff_changes_per_hour` are `staff.invitation_revoked`, `staff.role_granted`, `staff.role_revoked`, `staff.deactivated` and `staff.reactivated`.

**Last Super Admin.** In the seed, only `super_admin` holds `staff.manage`. P8 requires the caller to be an active Super Admin, and the self rule forbids targeting yourself. So whenever a seeded role calls these functions, a second Super Admin, the caller, still exists, and `last_super_admin` cannot be reached. The guard is defence in depth for future roles that hold `staff.manage`. pgTAP reaches it with a test-only role (§13.1).

Reasons are stored only in the staff tables, never in audit metadata.

### 8.4 Audit rows written by A1

| Action | Actor | subject_type | subject_id | metadata |
|---|---|---|---|---|
| `staff.invited` | caller (null for bootstrap) | `staff_invitation` | invitation id | `{"roles": <count>}` (+ `"via":"bootstrap"`) |
| `staff.invitation_revoked` | caller | `staff_invitation` | invitation id | `{}` |
| `staff.invitation_accepted` | the new staff member | `staff_invitation` | invitation id | `{"roles": <count>}` |
| `staff.role_granted` / `staff.role_revoked` | caller | `staff_member` | target user id | `{"role": <role key>}` |
| `staff.deactivated` / `staff.reactivated` | caller | `staff_member` | target user id | `{}` |
| `staff.login` / `staff.reauth` | the staff member | `staff_member` | own user id | `{"via": "email"}` |

`write_audit` also adds `request_id` when the request carries one.

**Audit viewer allow-list (Q1).** Actions are returned when they start with `staff.`, `partner_application.` or `partner_document.`. Values are returned for these metadata keys only:

| Key | Source |
|---|---|
| `roles`, `role`, `via` | A1 |
| `from`, `to`, `round`, `items`, `withdrawn`, `fields` | partner applications |
| `doc_type`, `replaced` | partner documents |
| `request_id` | `write_audit` |

Any other key, for example `reason` on `partner_document.deleted`, comes back as `"<key>": null`, so the name shows and the value does not. A pgTAP test lists every metadata key that the allowed actions write in the migrations and checks that each one is classified.

### 8.5 Read functions (M4)

All are stable, grant authenticated, and raise `not_authorised` without their permission.

**`admin_staff_list(p_search text default null, p_status public.staff_status default null)`** (`staff.read`)
- Returns `table(user_id uuid, display_name text, login_email text, status staff_status, roles jsonb, last_sign_in_at timestamptz, created_at timestamptz, truncated boolean)`.
- Up to 500 rows, ordered by `display_name`.
- `roles` is `[{key,label}]` of active assignments.
- The search is trimmed, at most 100 characters, and matches the name or email case-insensitively.
- `truncated` is true on every row when more than 500 matched.

**`admin_staff_get(p_user_id uuid)`** (`staff.read`)
- Returns `table(user_id, display_name, login_email, status, last_sign_in_at, created_at, deactivated_at, deactivation_reason, reactivated_at, is_self boolean, is_last_super_admin boolean, holds_powerful_role boolean, assignments jsonb, recent_events jsonb)`.
- `assignments` lists every assignment, active and revoked, with `role_key`, `label`, `granted_at`, `granted_by`, `revoked_at`, `revoked_by` and `revoke_reason`.
- `recent_events` holds the last 20 `staff.%` audit rows whose subject is this user, with the §8.4 columns.
- An unknown id raises `not_found`.

**`admin_staff_invitations()`** (`staff.read`)
- Returns `table(id uuid, email text, roles jsonb, invited_by uuid, created_at timestamptz, expires_at timestamptz)` for open invitations.

**`admin_role_catalog()`** (`staff.read`)
- Returns `jsonb {roles: [{key, label, description, is_powerful, permissions: [key]}], permissions: [{key, description}]}`, in `sort_order`.

**`admin_queue_counts()`** (`dashboard.view`)
- Returns `table(partner_type partner_type, status partner_application_status, count bigint, oldest_submitted_at timestamptz)`.
- Covers the statuses `submitted`, `under_review` and `needs_changes`.
- Includes only types where `has_permission(partner_permission_key(type, 'read'))`.
- Counts only.

**`admin_audit_page(p_before_at timestamptz default null, p_before_id uuid default null, p_limit int default 50, p_action text default null, p_actor uuid default null, p_from timestamptz default null, p_to timestamptz default null)`** (`audit.read`)
- Returns `table(id uuid, created_at timestamptz, actor_id uuid, action text, subject_type text, subject_id uuid, metadata jsonb)`.
- Rows are restricted to the Q1 prefixes, with metadata masked per §8.4.
- The cursor arguments go together: both or neither, otherwise `invalid_input`. The keyset is `(created_at, id) < (p_before_at, p_before_id)`, ordered descending.
- `p_limit` is clamped to 1..100.
- `p_action` must be an exact action under an allowed prefix, otherwise `invalid_input`.
- The date range includes `p_from` and excludes `p_to`.

### 8.6 Review change (M5)

T3 is already applied on xPress, so this is a new migration: `create or replace function public.review_partner_application(...)`, with the same signature. Only the authorisation part changes:

1. If `v_uid` is null, raise `not_authenticated` (unchanged).
2. Coarse gate: unless the caller has `has_permission` for one of `partner.shop.decide`, `partner.clinic.decide` or `partner.doctor.decide`, raise `not_reviewer`.
3. If `p_internal_note` is not null, raise `not_supported` (unchanged).
4. Read `partner_type` without a lock: `select partner_type from partner_applications where id = p_id`. If there is no row, or `has_permission(partner_permission_key(type, 'decide'))` is false, raise `not_reviewer`. A missing id and a wrong type give the same key, so ids cannot be probed. Checking before locking means no reviewer can lock another type's rows.
5. `select * ... for update`. If the row vanished, raise `not_reviewer`. If `partner_type` changed (it cannot today), re-check step 4.
6. If `owner_user_id = v_uid`, raise `own_application` (unchanged).
7. The rest of the T3 body, verbatim.

"Decide" covers every transition the function allows: under_review, needs_changes, approved, rejected, suspended and restore.

**Existing uses of the old roles.** Only this function uses `has_role('partner_reviewer') or has_role('admin')` (`20261127090300_partner_applications.sql:992`). No RLS or storage policy uses them. After M5 nothing does. `has_role` is unchanged and still serves patient and partner checks.

**New comments (L7):**
- `app_role`: `partner_reviewer` and `admin` are deprecated for staff use, and staff access uses `has_permission`.
- `has_role`: the same note.
- `review_partner_application`: names the per-type permissions and notes that review works at aal1 while `staff_mfa_required = 0` (P1).

### 8.7 Grants

| Function | anon | authenticated | service_role |
|---|---|---|---|
| `has_permission`, `my_staff_state`, `accept_staff_invitation`, all §8.3 and §8.5 functions | – | ✓ | – |
| `staff_login_allowed`, `register_staff_session` | – | – | ✓ |
| §8.1 helpers | – | – | – |

`review_partner_application` keeps its grant.

### 8.8 Error keys

| Key | Raised by | Meaning |
|---|---|---|
| `not_authenticated` | review (existing) | no user |
| `not_authorised` | staff functions | missing permission or no valid staff session |
| `reauth_required` | §8.3 | staff session older than the recent window |
| `rate_limited` | §8.3 | hourly cap reached |
| `invalid_input` | invite, accept, audit page | bad email, name or filter |
| `invalid_role` | invite, grant | unknown role or bad list |
| `reason_required` | revoke role, deactivate, reactivate | reason too short or too long |
| `self_change_forbidden` | grant, revoke, deactivate, reactivate | the target is the caller |
| `last_super_admin` | revoke role, deactivate | would leave no active Super Admin |
| `already_staff` | invite | the email already has a staff record |
| `invitation_open` | invite | an open invitation exists |
| `not_found` | staff functions | target missing or in the wrong state |
| `not_reviewer` | review | no matching decide permission, or the application is missing |
| `own_application`, `not_supported` | review (existing) | |
| `not_allowed` | assignment delete trigger | |
| `bootstrap_refused` | bootstrap script | a Super Admin or an open invitation already exists |
| `staff_account` | reserved | for a future account-deletion flow that hits the `staff_members` FK |

Closed return statuses:
- `accept_staff_invitation`: `accepted`, `already_staff`, `no_invitation`.
- `register_staff_session`: `registered`, `stale`, `not_staff`.

## 9. Admin app (A1b)

### 9.1 Sign-in (`/login`)

**The page.** One email field, the shared `TurnstileWidget` and `EmailStep`/`OtpStep` from `@acurexpress/ui/auth`, and "Send code". There is no sign-up page. `AUTH_METHODS` for admin must be exactly `email`; the server rejects any other method, even if it is called directly.

**Sending the code** (`sendStaffCode` server action):

1. **Validate.** Parse and normalise the email (`packages/core/src/email.ts`). If it is invalid, return `{ status: "invalid_email" }`. That result does not depend on staff status.
2. **Limit, once, for every email (TD8).** Use the admin-only limiter kinds through `within`:
   - `adminLoginPerIp`: kind `admin-ip`, 8 per hour;
   - `adminLoginPerEmail`: kind `admin-email`, 3 per hour.

   Both sit below the shared `sendPerIp` (10) and `sendPerDestination` (5). If the IP limit is hit, return `{ status: "rate_limited" }`, which depends only on the IP. If the per-email limit is hit, go to step 5 without sending.
3. **Gate.** Call `staffLoginAllowed(email)` from `packages/db/src/auth/staff-login.ts`, which uses the service-role client.
4. **Send, or not.**
   - If allowed: in Next `after()`, call the shared `sendSignInCode({ site: "admin", method: "email", destination: email, captchaToken, shouldCreateUser: true })`. Its result is logged only. A shared-limit hit, a captcha failure or a provider error is never shown to the user.
   - If not allowed: send nothing.
5. **Respond.** Return `{ status: "sent" }` with the copy "If this email is authorised, we have sent a code." The response is padded to at least 600 ms from the start of the action.

**Logging.** One line, `admin.login_send`, with outcome `sent | suppressed | email_limited | ip_limited | send_failed`. Never the email.

**Verifying the code** (`verifyStaffCode` server action):
1. Call the shared `verifySignInCode`. If `sessionId` is null, sign out and return the generic error.
2. Call `registerStaffSession(userId, sessionId)`. If the result is not `registered`, sign out (`endLocalSession`) and return the same generic "This code did not work" error. Not-staff and stale are not told apart.
3. Call `my_staff_state()`. If the state is `invited`, go to `/welcome` (a display-name form that calls `accept_staff_invitation`). If it is `active`, go to `/`. For anything else, sign out and show `/login` with the generic error.

**Accepted effect (C2).** For a staff member who is also a patient, the shared verify step also clears the patient 90-day step-up, through `attestEmailStepUp`. That is correct: an email code is a valid factor for that account.

**Known limits** are listed in §14 (Risks).

### 9.2 Re-verify (`/reverify?next=<path>`) (TD9)

- **When.** A management action returns `reauth_required`. The page redirects to `/reverify?next=` with a safe same-site path. The form's state is lost, and the user resubmits.
- **The page.** It shows Turnstile and sends a code to the caller's own login email, through the shared `sendReverifyCode({ site: "admin" })`.
- **On verify:**
  1. Call `verifyReverifyCode`. It is changed additively to return `{ ok: true, sessionId }` for the new session.
  2. Call `registerStaffSession(userId, newSessionId, previousSessionId)`, where `previousSessionId` comes from the JWT of the request that started the re-verify.
  3. If the result is `registered`, redirect to `next`. Otherwise sign out and go to `/login`.
- **Chain rule.** A re-verify does not extend the 8-hour maximum, because `chain_started_at` carries over.
- **Old session.** `verifyReverifyCode` already revokes the old session token, as best effort. `register_staff_session` also revokes the old staff session record. So even if the token revoke fails, the old session carries no staff rights.

### 9.3 Gate and routing

**Proxy.** `apps/admin/src/proxy.ts`:
- refreshes the session with `updateSessionWithClaims`;
- sets the request id, the CSP nonce and the security headers;
- applies `applyPrivateHeaders` (`no-store` plus `noindex`) to **every** response.

It does not call `my_staff_state`. There are no locales. Route classes:
- `public`: `/login`, `/robots.txt`, `/api/csp-report`;
- `private`: everything else, including `/reverify` and `/welcome`.

**Pages.** Every private page calls `requireStaff(permission?)` (`features/gate/require-staff.ts`) inside its own `<Suspense>`. That function calls `getUser()`, then `my_staff_state()`, then `resolveAdminDestination(state, path, permission)`, a pure function that is unit-tested:

| State / situation | Result |
|---|---|
| `signed_out` | redirect `/login` |
| `session_invalid` | sign out, redirect `/login` |
| `no_access` | render the no-access content (generic text, Sign out button) in place on every route |
| `invited` | redirect `/welcome` (only `/welcome` renders) |
| `mfa_required` | render "Two-step sign-in is now required. Contact a Super Admin." with Sign out |
| `active`, page permission missing | `forbidden()` (`experimental.authInterrupts`, `app/forbidden.tsx`): the no-access content, user stays signed in. Build note (A1b): with Cache Components the shell streams first, so the HTTP status is 200 (Next 16 docs, loading.md "Status codes"); the page carries `noindex` and only the no-access content, and every database function refuses the data. A real 403 would need the check in the proxy; deferred. |
| `active`, permission held | render |

**Actions.** Server actions check `has_permission` first and map database error keys to UI copy. `not_authorised` from an action makes the page reload and run the gate again. Only `session_invalid` signs the user out.

**Idle timeout.** An admin-local idle timer, `apps/admin/src/features/session/idle-guard.tsx`, adapted from web. Apps cannot import from each other, and the code is small. It uses `idle_timeout_minutes` from `my_staff_state` and calls sign-out on expiry.

**Sign-out.** `endLocalSession`. This deletes the auth session row, which ends the staff session record.

### 9.4 Service role in admin (TD5)

**New service-role functions.** `packages/db/src/admin.ts` gains two permitted uses, and its header comment states the reason:
- `staffLoginAllowed(email): Promise<boolean>`
- `registerStaffSession(userId, sessionId, previousSessionId?): Promise<"registered" | "stale" | "not_staff">`

`packages/db/src/auth/staff-login.ts` wraps them. `packages/db/src/auth/index.ts` exports:
- `checkStaffLogin(email)`, which applies the limit and the gate together;
- `registerStaffSession`.

`apps/admin` never imports `@acurexpress/db/admin`.

**Enforcement tests extended:**
- `packages/db/src/auth/admin-imports.test.ts`: allowed files become exactly `["limiter.ts", "staff-login.ts", "step-up.ts"]`.
- `packages/db/src/auth/exports.test.ts`: the pinned list gains the new exports.
- `apps/admin/eslint.config.mjs`: bans `@acurexpress/db/admin`. A case in `packages/config/boundaries.test.mjs` proves it.

**Docs updated in A1b, each with its reason:** `docs/SUPABASE.md` §8 rule 9, `docs/AUTH.md`, the `admin.ts` header, and the "permitted uses" text in `packages/db/src/index.ts`.

### 9.5 Limits and send budget

`packages/core/src/auth-limits.ts` gains:
- `LIMITS.adminLoginPerIp` (`admin-ip`, 3600 s, 8);
- `LIMITS.adminLoginPerEmail` (`admin-email`, 3600 s, 3);
- `SITE_SEND_BUDGET.admin` (`site-send`, 3600 s, 100, TODO_HCQ).

`AuthSite` derives from the budget keys, so it picks up `admin` automatically. `auth-limits.test.ts` checks that every kind is unique and that the admin limits stay below the shared send limits.

### 9.6 Pages

**Design.**
- Same tokens as the other apps (blue `#155DFC`, deep blue `#0A2E9E`, teal `#0EA5A4`, ink `#0F1B33`, page `#F1F5F9`). No purple.
- 14–16 px text, visible focus rings, WCAG AA.
- Status is always shown as icon plus text, never colour alone.
- **Top bar:** deep blue, "A-CureXpress Admin", with an environment tag. The amber "Staging" tag shows unless `NEXT_PUBLIC_APP_ENV` is exactly `production`; this is the only amber in the app. `VERCEL_ENV` is not used, because a Vercel "production" deployment can point at xPress (C1).
- **Sidebar:** shows only the items from `navFor(permissions)`, a pure function. It collapses on mobile.
- The header shows "Signed in as <name>" and Sign out.

| Route | Permission | Content |
|---|---|---|
| `/login`, `/reverify`, `/welcome` | §9.1–9.2 | |
| `/` | `dashboard.view` | Greeting and role chips. For each readable type, a card with Submitted, Under review, Needs changes and "oldest waiting" (from `oldest_submitted_at`), linking to `/queues/<slug>`. |
| `/queues/[type]` (`shop`, `clinic`, `doctor`) | `partner.<type>.read` | "Coming in the next release". An unknown slug gives 404. |
| `/staff` | `staff.read` | Table of name, email, role chips, status (icon and text) and last sign-in, with search and status filter. "Invite staff" appears only with `staff.manage`. Shows a "showing first 500" notice when `truncated` is true. |
| `/staff/invite` | `staff.manage` | Email field and role checkboxes, each with its description and permissions. Powerful roles are disabled for non-Super Admins, with the reason. Then a confirm step. Success: "Tell them to sign in at <NEXT_PUBLIC_SITE_URL>/login". Below the form: open invitations, each with Revoke and a confirm. |
| `/staff/[id]` | `staff.read` (actions need `staff.manage`) | Active and past roles. Grant (pick a role, confirm) and Revoke (reason textarea, live count against `reason_min_chars`, confirm naming the effect). Deactivate / Reactivate (reason, confirm). Recent events from `recent_events`. On your own page the actions are hidden, with "You cannot change your own roles". Blocked actions are disabled with the reason, for example "This is the last Super Admin" or "Only a Super Admin can change this person". |
| `/staff/roles` | `staff.read` | Read-only roles × permissions matrix from `admin_role_catalog` |
| `/audit` | `audit.read` | Filters for date range, action (from the allowed list) and actor (staff picker). "Load more" uses the keyset. A detail drawer shows metadata keys, with values only where the server returned them. No export. |

Every page has loading, empty and error states.

### 9.7 Security headers and plumbing

- **Every response:** `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`, `robots.txt` disallowing everything, a nonce CSP with `frame-ancestors 'none'`, and `X-Frame-Options: DENY`.
- **Scripts:** no analytics or third-party scripts, except Turnstile on `/login` and `/reverify`. Its CSP hosts are `https://challenges.cloudflare.com` in `script-src` and `frame-src`, and `connect-src` as in `packages/db/src/security/csp.ts`.
- **Cookies and URLs:** host-only cookies, opaque UUIDs in URLs, and no PII in URLs or logs.
- **CSP builder.** `packages/db/src/security/csp.ts` gains options `{ turnstile?: boolean; google?: boolean }`, defaulting to the current output. Admin passes `turnstile` only for `/login` and `/reverify`, and `google: false` everywhere. A test checks that web and partner output is unchanged.
- **New routes:** `apps/admin/src/app/api/csp-report/route.ts`, copied from partner.
- **Hindi removed:** `apps/admin/src/i18n/messages/hi.json` is removed (S8), and the messages test is updated.
- **Sign-in guard:** sign-in inherits the existing production block that applies while legal versions are placeholders.
- **Logs:** go through `createLogger`, with closed outcomes for `admin.login_send`, `admin.gate` and `admin.action`.

### 9.8 Env vars (`apps/admin/.env.example`, no values)

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | |
| `NEXT_PUBLIC_SITE_URL` | |
| `NEXT_PUBLIC_APP_ENV` | `production` hides the Staging tag |
| `AUTH_METHODS` | `email` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | |
| `RATE_LIMIT_HMAC_SECRET` | same value as the other apps |
| `RECENT_AUTH_SECRET` | its own value; falls back as in partner spec T2 |
| `SUPABASE_SERVICE_ROLE_KEY` | server only, used only through §9.4 |

There is no Turnstile server secret: Supabase checks the token inside `signInWithOtp`. `NEXT_PUBLIC_APP_ENV` is the only variable `turbo.json` needs added.

## 10. Bootstrap (`docs/bootstrap-super-admin.sql`, one-off, not a migration)

**What you do:**
1. Open the Supabase SQL editor for the project.
2. Paste the script.
3. Replace `you@example.com` on the marked line with your email.
4. Run it.
   - `bootstrap done` means it worked: open `<admin URL>/login` and sign in with that email.
   - `bootstrap_refused` means a Super Admin or an open invitation already exists: sign in with the existing account, or ask a Super Admin.

**What the script does:**
- Runs in one transaction, as postgres, so `auth.uid()` is null.
- Normalises the email and calls `staff_lock()`.
- Refuses when any of these exists:
  - an active Super Admin;
  - an open invitation that includes `super_admin`;
  - an open invitation for this email;
  - a `staff_members` row with this login email.
- Inserts the invitation (`invited_by` null) and its `super_admin` role row.
- Writes `write_audit(null, 'staff.invited', 'staff_invitation', id, '{"roles":1,"via":"bootstrap"}')`.

**Header notes:**
- There is no environment guard, because this is meant for production too.
- The email stays in the SQL editor history.
- Invite a second Super Admin before launch.
- **Recovery 1:** if `staff_mfa_required` is 1 before enrollment exists, set it back to 0 with the documented one-line update.
- **Recovery 2 (P5):** after an identity check outside the system, update `staff_members.login_email` with the documented line.

**Undo:** revoke the invitation with the documented update. It is audited as a manual change in the SQL history.

## 11. Migrations

| # | File | Contents |
|---|---|---|
| M1 | `20261127090600_staff_core.sql` | `staff_status` enum; 8 tables in §7 order; RLS; revokes; indexes; delete trigger; seed; `app_settings` rows; comments |
| M2 | `20261127090700_staff_access.sql` | §8.1 helpers, `has_permission`, `my_staff_state`, `staff_login_allowed`, `register_staff_session`, `accept_staff_invitation` |
| M3 | `20261127090800_staff_management.sql` | §8.3 functions. New `audit_log` indexes: `(actor_id, action, created_at)`, `(created_at desc, id desc)`, `(subject_id, created_at desc)`. The old `audit_log_actor_id_idx` stays, because it is cheap and dropping it is a change to an existing object for no gain. |
| M4 | `20261127090900_staff_reads.sql` | §8.5 functions |
| M5 | `20261127091000_review_partner_permissions.sql` | §8.6 and the comment updates |

Each migration is a plain create; nothing edits an applied migration. Timestamps are fixed; if the clock has moved past them at build time, create the files with `supabase migration new` in the same order.

### 11.1 Rollback (always a forward migration, run in this order: M5, M4, M3, M2, M1)

| Migration | Rollback |
|---|---|
| M5 | Restore the T3 function body verbatim (`20261127090300_partner_applications.sql:963-1088`) and the old comments |
| M4 | Revoke execute on the §8.5 functions |
| M3 | Revoke execute on the §8.3 functions. The three indexes are harmless and stay, or `drop index` them, which is non-destructive to data. |
| M2 | Replace `has_permission` with `select false`, so it fails closed, and revoke execute on the rest |
| M1 | Nothing is needed: the tables have no grants, so leaving them is harmless. Dropping them deletes data and needs project owner approval. |

Bootstrap undo is in §10.

### 11.2 Deploy order

1. **Local.** `pnpm db:reset`, `pnpm db:test`, `pnpm db:types`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the partner journeys. The journeys use the new staff-based `review()` helper.
2. **Count old roles.** With project owner approval, run this read-only query on xPress: `select role, count(*) from public.user_roles where role in ('admin','partner_reviewer') group by role`.
3. **Dry run.** `supabase db push --remote --dry-run` must list exactly M1–M5. Show it to the project owner.
4. **Push.** After approval, `supabase db push --remote --yes`.
5. **Check.** `supabase db push --remote --dry-run` reports "Remote database is up to date".
6. **Stop.** A1a report.
7. **A1b.** Build and test the app locally. Configure the admin Vercel project, its env vars and Deployment Protection.
8. **Bootstrap.** The project owner runs the bootstrap script (§10) and signs in (J1).
9. **Second Super Admin.** The project owner invites one.
10. **Final check** (counts only, project owner approval):
    - active Super Admins ≥ 1;
    - deactivated staff with non-revoked staff session records = 0;
    - accepted invitations with no staff row = 0.

The bootstrap runs after A1b, because the invitation is useless until the admin app can accept it.

## 12. Launch gates (the admin app in production)

1. Staff MFA is required, enrollment ships, and every staff member has a factor (S1, D24).
2. The document virus scanner (F7).
3. HCQ names its staff, and at least two Super Admins exist.
4. SEC-1 lands. Staff sessions avoid it, but partner submit still depends on it.
5. Custom SMTP or a known Auth email quota. The Supabase email cap is shared by the whole project.
6. A cleanup job for `staff_sessions`, and a decision on idle time enforced in the database (Q2).
7. `CLAUDE.md` says "every admin page needs ... TOTP MFA (AAL2) before it ships". A1b proposes rewording it to "before production use (D24)". The project owner approves that edit.

A1 does not clear the D23 / T3-26 gate "admin review app exists"; A2 does.

## 13. Tests

### 13.1 pgTAP: `supabase/tests/10_staff.test.sql`

**Fixture recipe**, used by every staff fixture here and in tests 07 and 09:
1. Insert `auth.users`, with `email_confirmed_at` set.
2. Insert `auth.sessions` (id S, user U, `created_at` controllable).
3. Insert `staff_members` and the assignments.
4. Insert `staff_sessions` (S, U, `created_at`, `chain_started_at`).
5. `pg_temp.as_user(U, S, aal)` sets `request.jwt.claims` with `sub`, `session_id`, `role` and `aal`.

**Structure and grants:**
- RLS is on for all 8 tables.
- `anon` and `authenticated` have no privileges on them.
- No staff-reachable grant on `audit_log`.
- `has_function_privilege` matches §8.7 for every new function and role, including `has_permission` for authenticated (L1).
- `staff_login_allowed` and `register_staff_session` raise 42501 for anon and authenticated.
- Deleting from `staff_role_assignments` raises `not_allowed`.

**`has_permission`:**
- Every role × all 11 permissions matches the seed matrix (55 checks).
- Two roles give the union of their permissions.
- A revoked role is gone at once.
- False in each of these cases:
  - deactivated;
  - email mismatch;
  - no roles;
  - non-staff;
  - anon;
  - an unknown key;
  - no staff session record;
  - a revoked record;
  - a chain older than `staff_session_max_hours`;
  - the auth session row deleted.
- MFA flag 1: aal1 false and aal2 true. Flag 0: aal1 true.
- A valid session passes. This is the regression test for "`is not null` on a row".

**`my_staff_state`:** each of the 6 states, including the overlaps "deactivated and unregistered" (gives `no_access`) and "invited and unregistered" (gives `session_invalid`).

**`register_staff_session`:**

| Case | Expected |
|---|---|
| A null argument | `stale` |
| Another user's session | `stale` |
| A session older than 300 s | `stale` |
| An OAuth amr claim | `stale` |
| Not staff and not invited | `not_staff`, and no row is written |
| A deactivated member | `not_staff` |
| A repeated call | `registered`, with no second audit row |
| A previous session from another user | `stale` |
| A valid previous session | it is revoked, `chain_started_at` carries over, and `staff.reauth` is written |
| A new sign-in | writes `staff.login` and `last_sign_in_at` |

**Invitations:**

| Case | Expected |
|---|---|
| Accept with an unconfirmed email | `no_invitation` |
| Expired, revoked or already accepted | `no_invitation` |
| Second accept | `already_staff`, with no new rows or audit |
| Accepted roles | copied from the invitation |
| A second open invitation for the email | `invitation_open` |
| An existing member, active or deactivated | `already_staff` |
| `expires_at` | follows the setting |
| `staff_login_allowed` | true for open invitations and usable members; false for deactivated, expired and revoked |

**Guard rails:**
- Self grant, revoke, deactivate and reactivate each give `self_change_forbidden`.
- A short or long reason gives `reason_required`.
- An unknown role gives `invalid_role`.
- With a test-only role `test_staff_manager` (only `staff.manage`), inserted in the test transaction:
  - inviting or granting `super_admin` gives `not_authorised`;
  - deactivating or reactivating a Super Admin gives `not_authorised`;
  - revoking an invitation that carries `super_admin` gives `not_authorised`.
- `last_super_admin`: with the seeded roles the guard cannot be reached through the public functions (§8.3). The test calls the internal helper `staff_would_remove_last_super_admin(target)` directly: true for the only active Super Admin, false when a second one exists, false for a non-Super Admin. A catalog check (below) asserts that `revoke_staff_role` and `deactivate_staff` call it.
- Each §8.3 function raises `not_authorised` without `staff.manage`.

**Recent sign-in:** backdate `staff_sessions.created_at` past the window, and every §8.3 function gives `reauth_required`. An auth session that is fresh, with an old staff session record, is still refused.

**Caps:** seed audit rows up to the cap for the actor, and the next call gives `rate_limited`. Another actor's rows do not count.

**Catalog checks (concurrency is covered by design and review, not by automated tests):**
- In `pg_get_functiondef` of each §8.3 function and of `accept_staff_invitation` and `register_staff_session`, the text `public.staff_lock()` appears before the binding permission check.
- `revoke_staff_role` and `deactivate_staff` call `staff_would_remove_last_super_admin`.
- No current function body matches `has_role\(\s*'(admin|partner_reviewer)'`, with or without `::public.app_role` (TD7).

**Reads:**
- Each read function gives `not_authorised` without its permission.
- `admin_queue_counts` for a Doctor Admin returns only `independent_doctor`.
- `admin_audit_page`:
  - a patient `role.granted {"role":"patient"}` row and `consent.recorded` rows are never returned;
  - non-allow-listed keys come back null;
  - the limit is clamped at 100;
  - one cursor argument alone gives `invalid_input`;
  - two pages share no ids.
- Metadata coverage: every key written by `staff.*`, `partner_application.*` and `partner_document.*` actions in the migrations is classified in the allow-list function.

**S6 (zero rows):** a staff-only active Super Admin with a valid session reads zero rows from `profiles`, `consents`, `patient_profiles`, `profile_access`, `patient_addresses`, `account_deletion_requests`, `rate_limits`, `partner_applications`, `partner_documents`, `partner_decisions`, `partner_review_items` and `user_roles`, while those tables hold other users' rows.

**Review (M5):**

| Case | Expected |
|---|---|
| A Doctor Admin on a shop application | `not_reviewer` |
| A Medical Shop Admin on a shop application | succeeds |
| An Admin (`ops_admin`) on each of the three types | succeeds |
| A Super Admin | succeeds |
| A reviewer on their own application | `own_application` |
| A missing id | `not_reviewer` |
| A user with only the old `user_roles` `partner_reviewer` row | `not_reviewer` |
| A valid reviewer with an unregistered session | `not_reviewer` |

Every `partner_type` value maps to a seeded `.read` and `.decide` key.

**Audit content:** every A1 audit row carries only the §8.4 metadata keys, and never an email, a name or a reason.

**Changes to existing tests:**

| File | Change |
|---|---|
| `07_partner_applications.test.sql` | The fixtures for reviewer R and admin M become staff: R is a `shop_reviewer` plus a `clinic_reviewer` plus a `doctor_reviewer` (or `ops_admin`), M is a `super_admin`, both with sessions per the recipe. Line 278, "a reviewer without MFA cannot review", becomes "a reviewer at aal1 can review while `staff_mfa_required = 0`, and cannot when it is 1". The `plan()` count is updated. |
| `09_partner_documents.test.sql` | Line 23 reviewer fixture: as in 07 |
| `02_identity.test.sql` | No change (its `has_role` checks still hold) |
| `08_function_grants.test.sql` | No change. It covers only policy, CHECK and default helpers, and A1 adds none of those. The new grants are tested in 10. |

### 13.2 Other files changed for testing

- `apps/partner/e2e-journeys/helpers.ts`:
  - `review()` builds a local staff reviewer with the fixture recipe (auth user, auth session, staff member, `ops_admin`, staff session) and calls the function with `session_id` in the claims.
  - `purgeJourneyUsers` deletes rows in this order: `staff_sessions`; `staff_role_assignments`, with `staff_role_assignments_no_delete` disabled in that transaction; `staff_invitation_roles`; `staff_invitations`; `staff_members`; then the auth user.
- `apps/web/e2e-auth/local-db.ts`: the same purge order.
- `docs/dev-approve-partner.sql`: rewritten as **local only** (it refuses unless `app_environment = 'local'`), building the staff reviewer the same way. On xPress, review needs a bootstrapped staff member and A2's screens (Q3).

### 13.3 Vitest

**Admin app:**
- `navFor` for each role.
- `resolveAdminDestination`, for every state × an allowed path and a blocked path.
- The login action:
  - deep-equal responses for allowed, not allowed, per-email limited and send failed;
  - the send mock is never called when not allowed;
  - a mixed run of allowed and refused emails reaches `rate_limited` at the same count;
  - the 600 ms floor (fake timers);
  - only the email method is accepted.
- Reason length validation against `reason_min_chars`.
- The `/reverify` `next` path validation.
- Component and form tests: login, welcome, invite form (powerful roles disabled), and revoke and deactivate dialogs (reason count, confirm text).

**Packages:**
- `packages/core/src/staff.ts`:
  - permission keys match the M1 seed literals exactly, both ways;
  - every role key the code references exists in the seed (parsed from the migration file).
- `packages/core/src/auth-limits.test.ts`: kinds are unique, and the admin limits are below the shared ones.
- `packages/db`:
  - the three service-role enforcement tests (§9.4);
  - `verifyReverifyCode` returns the new `sessionId`;
  - the CSP builder options leave the web and partner output unchanged.

### 13.4 Playwright

**Smoke** (`apps/admin/e2e`, port 3102, no database). At 360 and 1280 px, with axe reporting zero serious or critical issues:
- `/login` and `/reverify` (signed-out redirect);
- `/robots.txt`;
- `no-store` and `noindex` on every route;
- no `/hi` route.

**Journeys** (`apps/admin/e2e-journeys`, local stack, port 3400, build folder `.next-admin-e2e`, script `test:e2e:journeys`, env script `apps/admin/scripts/journeys-env.sh`):
- Each journey runs J1–J8 and J10 from §4. Before each, a reset truncates the staff tables locally (trigger disabled), resets the limits and runs the bootstrap SQL through `localSql`. J1 runs it as postgres.
- Signed-in pages (`/`, `/welcome`, the no-access content, `/queues/shop`, `/staff`, `/staff/invite`, `/staff/[id]`, `/staff/roles`, `/audit`) also get axe checks at 360 and 1280 px.
- Helpers are copied from partner: Mailpit, `localSql` (local only) and `resetLimits`.

## 14. Risks and mitigations

| Risk | Mitigation | Gate |
|---|---|---|
| A direct anon `signInWithOtp` skips the send gate | The session is not registered, so it has no staff rights; only an email is spent | – |
| Captcha is not checked when the gate refuses (no send) | The admin IP limit (8/h) bounds it | – |
| A stolen service-role key could call `register_staff_session` for any user | The key is server-only and used through two pinned wrappers; rotation is a DEPLOYMENT.md step | 1 (MFA also requires a factor) |
| The login email changes, and the person is locked out (P5) | Documented SQL fix | – |
| `staff_mfa_required` set to 1 before enrollment locks out all staff | Spec rule, and bootstrap recovery 1 | 1 |
| The idle timeout lives only in the client | The database enforces the maximum chain of 8 h | 6 |
| `revokeSessionByToken` fails on re-verify | The old staff session record is revoked in the database anyway | – |
| No reviewer on xPress between M5 and the first sign-in (Q3) | Accepted for development | – |
| The project-wide Auth email cap is shared with patients | The admin budget is 100 per hour | 5 |
| `staff_sessions` grows | Small table; cleanup job | 6 |
| Lock contention on `staff_admin` | Taken only after the permission pre-check; low staff volume | – |
| `audit_log` index build on a large production table | Build the production indexes with `create index concurrently` in a separate migration | – |
| Partner submit still relies on the weak `session_is_recent()` | Unchanged by A1 | 4 |

## 15. T3 §13 contracts (T3-C3): where each one goes

| Contract | Disposition |
|---|---|
| A function to grant the `partner_reviewer` role | Replaced by `grant_staff_role` (A1) |
| TOTP enabled in `supabase/config.toml` | Deferred to gate 1 |
| Reviewer read policies on partner tables | A2, through functions gated by `partner.<type>.read` |
| Internal notes table and `p_internal_note` | A2 |
| Audited PAN reader | A2 |
| Queue-age signal | A1 (`oldest_submitted_at`) |
| T4 §5.9: file verifier, malware scan, Content-Disposition | A2 / F7 |

## 16. Alternatives considered

| Topic | Rejected | Chosen | Why |
|---|---|---|---|
| Doctor permission key | `'partner.' \|\| partner_type` | Map helper (TD1) | `independent_doctor` would never match |
| Cutting off a deactivated person | Delete their `auth.sessions` rows; service-role admin API | `staff_sessions.revoked_at` | Writes to `auth` are unverified on hosted Supabase; both widen service-role use and sign the person out of other sites (P2) |
| Cross-site staff rights (P3) | Trust any auth session | Registered staff sessions | A patient-site phone or Google session could call staff functions |
| Re-verify | A dialog on every page | A `/reverify` page (TD9) | Keeps Turnstile off the staff pages |
| Re-verify session | Update `verified_at` on the same record | A new record, linked by chain | Every email code creates a new auth session |
| Login gate | Supabase Auth hooks with `shouldCreateUser: false` | Service-role gate | Hooks miss existing users, and an email hook is project-wide |
| Login limits | Reuse the shared send limits | Admin limits below them, counted once (TD8) | The shared limits count twice for allowed emails, which would reveal who is staff |
| Timing parity | Send a decoy code | `after()` plus a 600 ms floor | A decoy spends the budget |
| Last Super Admin race | Deferred trigger; row locks | Global advisory lock (TD2) | Neither alternative fixes races between snapshots |
| Caps | Count each table | Count `audit_log` (TD3) | Deactivate and reactivate leave no rows elsewhere |
| Invitation roles | `text[]` | Child table | Gives FK integrity |
| Invitee record | A `staff_members` row with status `invited` | A separate invitations table | Invitees have no auth user yet |
| Recent sign-in | Change or overload `session_is_recent()` | Staff session `created_at` (TD4) | A change would alter partner submit; an overload is ambiguous |
| `has_role` | Make it call `has_permission` | Leave it unchanged (TD7) | Patient and partner paths stay stable |
| Audit payload | Keys only; full metadata | Values allow-listed per key (Q1) | Keys alone are useless; full metadata risks PII |
| Service role | apps/admin imports the client | Wrappers in `packages/db/src/auth` (TD5) | One enforcement model |
| Reactivation (P4) | Clear roles on deactivate; defer reactivation | Keep and restore roles | Owner choice |
| Email change (P5) | Follow the live email | Pin at acceptance | Owner choice: admin access must not move to an uncontrolled address |
| Powerful grants (P8) | Grant if you hold every permission of the role | Super Admin only | Owner choice; simpler |
| Role key `admin` (P7) | Reuse `admin` | `ops_admin` | Collides with `app_role 'admin'` |

## 17. Proposed Product Context decision D24 (for the project lead to apply in §22; not applied by this spec)

D21 to D23 are proposed in `auth.md`, `signed-in-home.md` and partner spec T3. D24 is the next free number.

> **D24: Staff console access.** HCQ staff use the admin app only by invitation, sign in by email code, and get access through data-driven staff roles checked in the database (`has_permission`). Staff rights apply only to sessions started on the admin site. The admin app is not used in production until staff two-step sign-in (TOTP, aal2) is required (`staff_mfa_required = 1`), enrollment exists, and every staff member has a verified factor. At least two Super Admins exist before launch. Partner review is per partner type (shop, clinic, independent doctor).

## 18. Appendix A: identifiers

**Tables:** `staff_permissions`, `staff_roles`, `staff_role_permissions`, `staff_invitations`, `staff_invitation_roles`, `staff_members`, `staff_role_assignments`, `staff_sessions`.

**Enum:** `staff_status` (`active`, `deactivated`).

**Trigger:** `staff_role_assignments_no_delete`.

**Lock key:** `hashtextextended('staff_admin', 0)`.

**Role keys:** `super_admin`, `ops_admin`, `shop_reviewer`, `clinic_reviewer`, `doctor_reviewer`.

**Permission keys:** `dashboard.view`, `partner.shop.read`, `partner.shop.decide`, `partner.clinic.read`, `partner.clinic.decide`, `partner.doctor.read`, `partner.doctor.decide`, `staff.read`, `staff.manage`, `audit.read`, `settings.manage` (reserved).

**SQL functions:**

| Migration | Grant | Functions |
|---|---|---|
| M2 | none (internal helpers) | `staff_setting`, `partner_permission_key`, `verified_email`, `current_staff_session_id`, `staff_record_usable`, `staff_authorised`, `staff_lock`, `staff_actions_last_hour`, `staff_role_is_powerful`, `staff_holds_powerful_role`, `is_active_super_admin`, `staff_reason_ok`, `staff_would_remove_last_super_admin`, `audit_metadata_visible` (the allow-list masker) |
| M2 | authenticated | `has_permission`, `my_staff_state`, `accept_staff_invitation` |
| M2 | service_role | `staff_login_allowed`, `register_staff_session` |
| M3 | authenticated | `invite_staff`, `revoke_staff_invitation`, `grant_staff_role`, `revoke_staff_role`, `deactivate_staff`, `reactivate_staff` |
| M4 | authenticated | `admin_staff_list`, `admin_staff_get`, `admin_staff_invitations`, `admin_role_catalog`, `admin_queue_counts`, `admin_audit_page` |
| M5 | existing grant | `review_partner_application` |

**Audit actions:** `staff.invited`, `staff.invitation_revoked`, `staff.invitation_accepted`, `staff.role_granted`, `staff.role_revoked`, `staff.deactivated`, `staff.reactivated`, `staff.login`, `staff.reauth`.

**Subject types:** `staff_invitation`, `staff_member`.

**Error keys and return statuses:** `not_authenticated`, `not_authorised`, `reauth_required`, `rate_limited`, `invalid_input`, `invalid_role`, `reason_required`, `self_change_forbidden`, `last_super_admin`, `already_staff`, `invitation_open`, `not_found`, `not_reviewer`, `own_application`, `not_supported`, `not_allowed`, `bootstrap_refused`, `staff_account` (reserved). Return statuses: `accepted`, `already_staff`, `no_invitation`, `registered`, `stale`, `not_staff`.

**`my_staff_state` states:** `signed_out`, `no_access`, `session_invalid`, `invited`, `mfa_required`, `active`.

**Settings keys:** `staff_mfa_required` (0), `staff_invitation_ttl_days` (7), `staff_session_max_hours` (8), `staff_idle_timeout_minutes` (20), `staff_recent_auth_minutes` (10), `staff_invites_per_hour` (20), `staff_changes_per_hour` (30), `staff_reason_min_chars` (10).

**Limits (code):** `LIMITS.adminLoginPerIp` (`admin-ip`, 8/h), `LIMITS.adminLoginPerEmail` (`admin-email`, 3/h), `SITE_SEND_BUDGET.admin` (100/h).

**TS exports:**
- `@acurexpress/core`: `STAFF_PERMISSIONS`, `STAFF_ROLE_KEYS`, `partnerTypeSlug`.
- `@acurexpress/db/auth`: `checkStaffLogin`, `registerStaffSession`, plus the changed `verifyReverifyCode` return.
- `@acurexpress/db/admin`: `staffLoginAllowed`, `registerStaffSession`.
- App-local: `navFor`, `resolveAdminDestination`, `requireStaff`.

**Routes:** `/login`, `/reverify`, `/welcome`, `/`, `/queues/[type]`, `/staff`, `/staff/invite`, `/staff/[id]`, `/staff/roles`, `/audit`, `/api/csp-report`, `/robots.txt`.

**Env vars:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_ENV`, `AUTH_METHODS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `RATE_LIMIT_HMAC_SECRET`, `RECENT_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`.

**Log events:**
- `admin.login_send` (`sent | suppressed | email_limited | ip_limited | send_failed`);
- `admin.gate` (the six states, plus `forbidden`);
- `admin.action` (`ok` or an error key).

**Decision number:** D24 (proposed).

## 19. Appendix B: files (single source)

**A1a (database phase):**
- **Migrations:** `supabase/migrations/20261127090600_staff_core.sql`, `…090700_staff_access.sql`, `…090800_staff_management.sql`, `…090900_staff_reads.sql`, `…091000_review_partner_permissions.sql`.
- **Tests:** `supabase/tests/10_staff.test.sql`; changes to tests 07 and 09.
- **Core and db packages:** `packages/core/src/staff.ts`, `staff.test.ts` and `index.ts`; `packages/db/src/database.types.ts` (generated).
- **Scripts:** `docs/bootstrap-super-admin.sql`; `docs/dev-approve-partner.sql` (local only).
- **Test helpers:** `apps/partner/e2e-journeys/helpers.ts`; `apps/web/e2e-auth/local-db.ts`.
- **Docs:** `docs/rls-matrix.md`; `CLAUDE.md` (the `apps/admin` row and commands).

**A1b (app phase):**
- **Admin app:** `apps/admin/src/proxy.ts`; `app/` routes per §18; `app/forbidden.tsx`; `app/api/csp-report/route.ts`; `features/gate/*`, `features/auth/*`, `features/staff/*`, `features/audit/*`, `features/session/*`; `config/nav.ts`; `components/*`; `i18n/messages/en.json` (`hi.json` removed); `next.config.ts` (`experimental.authInterrupts`); `eslint.config.mjs`; `e2e/*`; `e2e-journeys/*`; `playwright.journeys.config.ts`; `scripts/journeys-env.sh`; `package.json`; `.env.example`.
- **db package:** `packages/db/src/admin.ts`; `src/index.ts`; `src/auth/staff-login.ts` and its test; `src/auth/index.ts`, `exports.test.ts` and `admin-imports.test.ts`; `src/auth/reverify.ts` and its test; `src/security/csp.ts` and its test.
- **core and config:** `packages/core/src/auth-limits.ts` and its test; `packages/config/boundaries.test.mjs`.
- **Repo files:** `turbo.json` (`NEXT_PUBLIC_APP_ENV`); `docs/SUPABASE.md` §8 rule 9; `docs/AUTH.md`; `docs/DEPLOYMENT.md` (admin project); `.gitignore` (`.next-admin-e2e`).

## 20. Review log

**Brainstorm (7 lenses).** Six blockers found in the original brief: the doctor key, cross-user session revoke, cross-site staff rights, the login oracle, last-Super-Admin races, and the recent sign-in window. All are resolved in this spec.

**Spec review round 1 (6 lenses).** 5 blockers, 18 majors, 16 nits. What changed in rev 2:

| Finding | Change |
|---|---|
| B1: re-verify creates a new session | Session chain, previous-session revoke, new `sessionId` return (§7.7, §8.2, §9.2) |
| B2: double-counted limits | Admin-only limits counted once, plus send masking (TD8, §9.1) |
| B3: Turnstile blocked on staff pages | The `/reverify` page (TD9) |
| B4: row `is not null` | `current_staff_session_id()` returns a uuid (§8.1) |
| B5: patient rows via `role.` | Prefix dropped; the patient-row fixture is tested (§8.4) |
| Majors | P8 extended to deactivate, reactivate and invitation revoke; strict registration predicate under the lock; pre-check before the lock; catalog checks replace the lock hook; the last-Super-Admin reachability stated; fixture recipe and purge order; existing test changes listed; idle timer and re-verify made admin-local; `sign_out_staff_session` removed; ordered states and one routing table; typed returns; allow-list rebuilt from real keys; C2 step-up effect accepted; proxy route classes and `forbidden()`; smoke and axe for every page; exact migration names; Problem, Risks and Open questions sections; the identifier appendix completed; D24 section; rollback and deploy order fixed; product and technical decisions separated |
| Nits | TD prefix, L1–L8, glossary extended, `staff_account` reserved, `destination` added, `invited_by` column removed (via invitation), catalog functions merged, review-function lock order, bootstrap refusals, Turnstile hosts named, the CLAUDE.md TOTP wording raised as gate 7 |

## 21. Build notes (A1a pushed to xPress 2026-11-27; A1b built 2026-11-28)

- **Status of a missing page permission.** It is 200, not 403, because the Cache Components shell streams first (§9.3). The content and `noindex` are as specified.
- **Re-verify.** `verifyReverifyCode` now also returns `sessionId` and `previousSessionId`. The other sites ignore them.
- **Login send path.** `checkStaffLogin` (in `@acurexpress/db/auth`) counts `adminLoginPerIp` and then `adminLoginPerEmail` for every email before the gate. The send itself runs in `after()`, with a 600 ms floor (`apps/admin/src/features/auth/timing.ts`).
- **Staff management prelude.** The §8.3 prelude lives in one internal function, `staff_change_prelude`. Reads use `staff_require` and `staff_roles_json`, both internal.
- **Idle timeout.** A small admin-local timer that signs out after `staff_idle_timeout_minutes` with no activity. It shows no warning dialog first.
- **e2e and the Auth email limit.** Supabase sends at most one email per address every 30 s (`max_frequency`), so the journey helper waits out that window. Run `pnpm db:reset` before `pnpm db:test` after e2e runs: `02_identity` counts all consent rows whose user was deleted, so rows left by earlier e2e runs make it fail.
