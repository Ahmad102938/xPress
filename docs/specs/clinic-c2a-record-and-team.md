# C2a: clinic record and clinic team

Status: built and tested locally; migration pushed to xPress (2026-12-11, owner approved). §6 is the build contract and wins over §2-§4. Phase C2a of `docs/specs/clinic-discovery.md` (approved rev 5).
Owner decisions applied: Q-C2.5 (appointment instructions now, unreviewed), Q-C2.7 (profile review comes in
C2b; listings stay as they are), Q-C2.8 (adopt the existing `CLN-` reference), clinic team = one login per
person (discovery §6 "Owner decisions").

## 1. Goal

An approved clinic gets a real record, a profile it can edit (fields that need no HCQ review), and a team:
the owner invites clinic administrators by email; each person signs in with their own login, at the same
time, on their own device, and sees the clinic workspace. Every action names the person who did it.

## 2. Scope

| # | What |
|---|---|
| D1 | `partners` row for each approved clinic, created on approval and backfilled (approved and suspended clinics), **adopting the listing's `CLN-` reference** (no new reference). Idempotent. |
| D2 | `clinic_profiles` (one per clinic record): `description`, `email`, `facilities` (keys), `accessibility` (keys), `appointment_instructions`, `updated_at`, `updated_by`. Starts with the application's description. Live on save (no review). |
| D3 | `partner_members`: clinic team rows: `partner_id`, `user_id` (set on accept), `invited_email` (lower case), `role` (`owner` or `clinic_admin`), `status` (`invited`, `active`, `declined`, `revoked`, `removed`, `left`), who/when for each step. The owner gets an `active` owner row with the record. At most one open (invited or active) row per clinic and email, and per clinic and user. Cap: 10 open rows per clinic (setting `clinic_team_max`). |
| D4 | Functions (definer, `search_path = ''`, `authenticated` only): `my_team_state()`, `clinic_team(p_workspace)`, `clinic_invite_member(p_workspace, p_email)`, `clinic_cancel_invite(p_workspace, p_member)`, `clinic_remove_member(p_workspace, p_member)`, `respond_clinic_invite(p_member, p_accept)`, `leave_clinic(p_workspace)`, `my_clinic_profile(p_workspace)`, `save_clinic_profile(p_workspace, p_fields jsonb)`. |
| D5 | Member access: `my_listing_status` (C1) and the L2 location functions (`partner_location_owner`, `my_location_requests`) also accept an **active owner or clinic admin** of the clinic. Shops are unchanged (no shop rows in `partner_members`). |
| D6 | Audit: `clinic_team.invited`, `.cancelled`, `.accepted`, `.declined`, `.removed`, `.left`; `clinic_profile.saved` (field names only, never values). The audit viewer accepts the `clinic_team.` and `clinic_profile.` prefixes. |
| G1 | Gate: a signed-in partner user with an active clinic membership or an open invitation may reach `/dashboard` even with no application of their own. `my_partner_state` (pinned) is untouched; the partner app reads `my_team_state()` alongside it. Core: `PartnerGateInput.teamMember` (default false) in `allowedGroupsFor` and `resolvePartnerDestination`. |
| P1 | Partner app: workspaces from memberships (the URL id stays the clinic's **application id**, as today); landing and chooser include memberships; the chooser shows open invitations with Accept and Decline. |
| P2 | Clinic **Team** page (`/w/[id]/clinic/team`, nav item "Team"): everyone sees the team (name or email, role, status); the owner invites (email) and cancels or removes; a clinic admin can leave. |
| P3 | Clinic **Profile** page: map card (C1) + editable profile form (D2) for owner and clinic admin; name, phone and address shown read-only with "Changes to these come with HCQ review (coming soon)". |
| P4 | Dashboard: identity header shows the caller's role (Owner / Clinic admin). |

## 3. Not in scope
Reviewed fields (name, phone, logo, address, licence), hours, profile review, admin Clinics area, the
directory reading the clinic profile, switching the workspace URL to the record id and filling
`partner_listings.partner_id` (all C2b). Front desk role (C7). Doctors (C3/C4). Ownership transfer (C10).
Email delivery of invitations: invitations are shown in the app after the invitee signs in with that email
(no message is sent; the owner tells them). Shops: no change.

## 4. Rules

- **Who may do what.** Owner: invite, cancel, remove, edit profile, location. Clinic admin: edit profile,
  location, see team, leave. Removed/left/declined people lose access at once (every read checks the row).
- **Invitations.** Only to a syntactically valid email, not the owner's own, not already open for this
  clinic. Accept only by a signed-in user whose **confirmed** account email equals the invited email
  (case-insensitive); phone-only accounts cannot accept until they add and confirm that email. An
  invitation never expires in C2a; the owner can cancel it.
- **Suspended or rejected clinic:** memberships stay but grant nothing; `my_team_state` lists only clinics
  whose application is approved. Owner access stays as today (partner role).
- **One user, several clinics:** allowed (a person may be admin at two clinics); the chooser lists each.
- **No partner role for admins.** The account-wide `partner` role stays owner-only (pinned review function);
  admin access comes only from `partner_members`.
- **Privacy.** Team lists show the member's account display name when active, else the invited email, to
  members of that clinic only. No phone numbers. Nothing about other clinics.
- **Errors** (`P0001`): `not_authenticated`, `not_found` (unknown, foreign or no access: one answer),
  `not_allowed` (member without the right role), `invalid_input`, `already_invited`, `team_full`,
  `cannot_remove_owner`, `email_mismatch`, `invite_closed`.

## 5. Tests
- pgTAP `23_c2a_clinic_team.test.sql`: record on approval with the listing reference; backfill idempotent;
  owner row; profile defaults; invite/accept/decline/cancel/remove/leave; email mismatch and unconfirmed
  email refused; cap; duplicate; owner cannot be removed; admin cannot invite; removed member loses access to
  profile, team, listing status and location reads; another clinic's ids `not_found`; suspended clinic not
  listed in `my_team_state`; shop paths unchanged; grants (08).
- Core unit: gate input with `teamMember`.
- Partner unit: guard membership path, resolver with memberships, profile form validation, team page roles.
- Journey: owner invites an admin; admin signs up with that email, accepts, opens the clinic, edits the
  description; owner removes the admin; admin loses access (not found).

## 6. Build contract (rev 2)

### 6.1 Tables (RLS on, no policies, no grants to any API role, same migration)
`clinic_profiles`
| Column | Type | Rule |
|---|---|---|
| `partner_id` | uuid pk → `partners(id)` on delete restrict | clinic records only |
| `description` | text null | 1-1000 chars after trim, else null |
| `email` | text null | `^[^@\s]+@[^@\s]+\.[^@\s]+$`, ≤ 254, stored lower case |
| `facilities` | text[] not null default '{}' | subset of `parking, pharmacy, laboratory, xray, ultrasound, ecg, wheelchair_access, waiting_area, drinking_water, toilet, card_payment, upi_payment` |
| `accessibility` | text[] not null default '{}' | subset of `step_free_entry, ramp, lift, accessible_toilet, ground_floor, sign_language, hindi_speaking_staff` |
| `appointment_instructions` | text null | 1-1000 chars after trim, else null |
| `updated_at` | timestamptz not null default now() | |
| `updated_by` | uuid null → `auth.users(id)` on delete restrict | |

`partner_members`
| Column | Type | Rule |
|---|---|---|
| `id` | uuid pk default gen_random_uuid() | |
| `partner_id` | uuid not null → `partners(id)` on delete restrict | |
| `user_id` | uuid null → `auth.users(id)` on delete restrict | set when active; owner row set at creation |
| `invited_email` | text null | lower case; null only for the owner row |
| `role` | text not null | `owner` or `clinic_admin` |
| `status` | text not null | `invited, active, declined, cancelled, removed, left` |
| `invited_by`, `invited_at`, `responded_at`, `ended_by`, `ended_at` | uuid/timestamptz null | who and when |
| `created_at` | timestamptz not null default now() | |
Indexes: unique `(partner_id, user_id) where status = 'active'`; unique `(partner_id, invited_email) where
status in ('invited','active') and invited_email is not null`; unique `(partner_id) where role = 'owner'`;
index `(user_id) where status = 'active'`; index `(invited_email) where status = 'invited'`. Validate
trigger: role/status values, owner row is active with user_id and never ends, `invited` rows have no
user_id, `active` rows have user_id.

### 6.2 Record creation (D1)
- Inside the existing `partner_applications_create_shop()` body (no new trigger; 13_p1_legacy trigger list
  unchanged): shop branch unchanged; `partner_listing_ensure(new.id)`; then for clinics
  `partner_create_clinic_record(new.id)`.
- `partner_create_clinic_record(app)`: returns the record id; no-op if one exists. Inserts `partners`
  (`partner_type = clinic`, owner = applicant, **reference = the listing's reference**, `profile_state =
  'draft'`) directly (not `partner_insert_with_reference`), then `clinic_profiles` (description from the
  application), then the owner `partner_members` row. **No audit rows** (13_p1_legacy effects unchanged).
  No listing row (L1 failure) → raises `reference_unavailable` (approval rolls back, as L1 does).
- Backfill in the migration: for every clinic application with status approved or suspended that has a
  listing row. `partner_listings.partner_id` stays null for clinics (C2b).
- Test 14 line "a clinic approval creates no record" changes to "creates one clinic record with the
  listing reference and an owner member".

### 6.3 Access helper
`clinic_member_access(p_workspace uuid, p_roles text[]) returns public.partners`: caller's record for the
**application id** `p_workspace` where the application is a clinic with status `approved`, and the caller
has an `active` row with a role in `p_roles`. Else `not_found`. Locks nothing (reads); writers call
`partner_lock` after it (P1 order: partners row first). `is_partner_member` is **unchanged** in C2a.

### 6.4 Functions (all `security definer`, `search_path = ''`, execute to `authenticated` only)
| Function | Who | Returns / does | Errors |
|---|---|---|---|
| `my_team_state()` | any signed-in | `{has_team, memberships:[{workspace_id, reference, name, role}], invitations:[{id, reference, name, role, invited_at}]}`; only approved clinics; invitations matched on `auth.users.email` with `email_confirmed_at` not null; `has_team` = any membership or invitation; staff accounts get no invitations | `not_authenticated` |
| `clinic_team(p_workspace)` | owner, admin | `{can_manage, rows:[{id, name, email, role, status, invited_at, responded_at, is_me}]}`: open rows plus ended rows from the last 30 days; `name` = `profiles.full_name` of the member (null for invitations); `email` = invited email (owner row: null) | `not_found` |
| `clinic_invite_member(p_workspace, p_email)` | owner | new `invited` row (role clinic_admin); audit `clinic_team.invited` | `not_found`, `not_allowed`, `invalid_input`, `already_invited` (open row for that email, or it is the owner's own confirmed email), `team_full` (≥ `clinic_team_max` open rows, default 10), `rate_limited` (> 20 invites or cancels per clinic per hour) |
| `clinic_cancel_invite(p_workspace, p_member)` | owner | `invited` → `cancelled`; audit | `not_found` (not this clinic's open invitation), `not_allowed` |
| `clinic_remove_member(p_workspace, p_member)` | owner | `active` admin → `removed`; audit | `not_found`, `not_allowed`, `cannot_remove_owner` |
| `respond_clinic_invite(p_member, p_accept)` | invitee | `invited` → `active` (sets user_id) or `declined`; audit | `not_found` unless the row is `invited`, the clinic is approved and the caller's confirmed email matches (one answer: no probing); `already_member` (caller already has an active row there, e.g. the owner); `not_allowed` (caller is staff) |
| `leave_clinic(p_workspace)` | admin | own row → `left`; audit | `not_found`, `cannot_remove_owner` (owner) |
| `my_clinic_profile(p_workspace)` | owner, admin | `{reference, role, name, phone, address, description, email, facilities, accessibility, appointment_instructions, updated_at}` (name/phone/address from the application, read-only) | `not_found` |
| `save_clinic_profile(p_workspace, p_fields)` | owner, admin | sets every field present in `p_fields` (absent keys are kept; `null` or empty string clears); validates §6.1; audit `clinic_profile.saved` with `fields` (names only) | `not_found`, `invalid_input` |
Every team write: `clinic_member_access` → `partner_lock(record)` → checks → write. Audit: actor = caller,
`subject_type = 'partner'`, `subject_id = record id`, metadata only `role` and `fields`; never emails.
`admin_audit_page` accepts `clinic_team.` and `clinic_profile.`.

### 6.5 Changed existing functions (latest bodies, member-aware for clinics only)
- `my_listing_status(p)`: access = owner of the application (as C1) **or** an active clinic admin of that
  clinic. For admins, `no_consent` and `deletion_requested` become `owner_action` (owner's private choices).
- `partner_location_owner(p)` and `my_location_requests(p)`: unchanged for shops; for a clinic, the caller
  may also be an active owner/admin member when `p` is the **application id**. `not_editable` for a
  suspended clinic stays. `request_location_change` / `withdraw_location_request` inherit this.
- **Staff conflict of interest:** staff accounts can neither be invited (invite: `invalid_input` is not
  used; instead `respond_clinic_invite` returns `not_allowed` and `my_team_state` lists no invitations for
  staff), so a staff member never becomes a clinic member and the owner-only staff checks stay correct.

### 6.6 Gate (G1)
- `my_team_state` is read by `partnerGate` (after `my_partner_state`; failure → `unavailable`) and lazily by
  the proxy (only when `my_partner_state` alone would redirect away from a grouped path).
- `PartnerGateInput.teamMember` (= `has_team`). `allowedGroupsFor`: no profile/terms → `signup_finish` when
  `onboardingOpen || teamMember`; otherwise the existing groups **plus `dashboard` when `teamMember`**.
  `resolvePartnerDestination`: no profile/terms → `/signup/finish` when `onboardingOpen || teamMember`; then,
  when `teamMember` and the user is not an approved owner, `/dashboard` (team first; the user's own
  application pages stay reachable by URL).
- Landing (`resolveLanding`): workspaces = owner workspaces + memberships (deduplicated by id; the owner's
  own clinic appears once, role owner); none but invitations → chooser; none at all → unavailable (as now).
- Guard: a clinic workspace id is allowed when it is in `my_team_state().memberships` (role from there);
  the owner path stays as today. `Workspace.role` = `"owner" | "clinic_admin"`. Workspace name and
  reference for members come from `my_team_state`.

### 6.7 Partner app
- Nav: "Team" is a clinic nav item after "Profile" (in the More sheet on mobile). en + hi keys.
- Chooser: "Invitations" section above businesses: clinic name, reference, role, Accept / Decline.
- Team page: list; owner sees an invite form (email) and Cancel/Remove; admin sees Leave. Every action
  confirms; errors as toasts (error kit).
- Profile page: map card, read-only name/phone/address with the note, then the form (§6.1 fields).

## 7. Build notes
- A removed or departed admin with no business of their own is sent to registration (`/onboarding/start`)
  when opening the clinic: access ends at once.
- Test purges (partner, admin, web) now remove `clinic_profiles` and `partner_members` rows.
- The audit viewer offers the seven new actions.
- Results: pgTAP 23 files / 1,403 tests; core 298, partner 272 unit tests; partner journeys 32 (1 new),
  admin journeys 33; smoke e2e partner 13, web 121; lint and typecheck clean.
