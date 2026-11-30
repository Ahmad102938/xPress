# A1: Admin foundation (staff sign-in, roles, staff management, audit viewer)

- **Author:** Ahmad102938
- **Date:** 2026-11-27

## Overview

A1 builds the base of the HCQ staff console (`apps/admin`, port 3002). It covers invite-only sign-in by email code, staff roles and permissions stored as table rows, staff management, a read-only audit viewer and the app shell. Every access rule is enforced in Postgres, through one check, `has_permission()`, and through SECURITY DEFINER functions that do all writes. The app only renders. Decisions S1–S8 in the project owner's brief stand and are not reopened here.

Project owner clarifications (2026-11-27):

1. xPress is the development database. Every migration goes there, each push approved first.
2. A staff member's email may also be a patient or partner account.
3. Recent sign-in uses the existing database session-age check until MFA is on.

## Analysis

All seven Goldfish lenses completed. The shape of the plan holds: roles as data, one database check, and writes only through definer functions. But six things in the brief fail against the real code. Each needs a fix before the spec is written.

### Blockers

**B1. The doctor permission key never matches.**
The enum `partner_type` is `shop | clinic | independent_doctor`. So `'partner.' || partner_type || '.decide'` gives `partner.independent_doctor.decide`, a key that is not seeded. Nobody, not even super_admin, could decide a doctor application. The dashboard counts would break the same way.
Fix: one internal helper, `partner_permission_key(type, action)`, with an explicit mapping (`independent_doctor → doctor`; anything unknown returns null, which means deny). A pgTAP test checks that every enum value maps to a seeded key.

**B2. Revoking another person's sessions does not work as briefed.**
The T2 revoke (`packages/db/src/session.ts`) logs out a session using that session's own token. It cannot sign out someone else. The alternatives each have a cost:

- Deleting `auth.sessions` rows needs writes into the `auth` schema, which is unverified on hosted Supabase.
- The service-role admin API breaks the service-role limit.
- Both would also sign the person out of the patient and partner sites, because the auth user is shared.

Recommendation: drop the "best-effort revoke". The cut-off lives in our own tables and is checked by `has_permission()` (see B3).

**B3. Staff rights travel with any session of the shared account.**
A staff member who is also a patient can sign in on the patient site by phone or Google. That session's token passes `has_permission()`, and it can call `invite_staff` or `grant_staff_role` directly through the API. That skips:

- email-only sign-in (S2);
- the admin captcha;
- the admin idle and session limits.

The token cannot tell an email code from a phone code: both appear as `otp`. Three options:

- **(a) Registered staff sessions (recommended).** Add a `staff_sessions` table, written only by the admin server after an email code is verified, through one more service-role call. `has_permission()` requires the current session to be in that table and not revoked. This one mechanism also gives:
  - an immediate cut-off on deactivation, with no writes to `auth`;
  - a maximum session length enforced in the database;
  - exactly one `staff.login` audit row per sign-in.
- **(b) Lighter.** Add `staff_members.sessions_valid_after`, plus a maximum session age taken from `auth.sessions`. This fixes cut-off and age, but not the cross-site path.
- **(c) Accept the gap** as a written risk until MFA is on.

**B4. The login flow leaks which emails are staff.**

- **Captcha.** Supabase itself verifies the Turnstile token, inside the code send. On the "not allowed" path no send happens, so the captcha is never checked.
- **Limits.** The limiters also run only inside the send. After several tries an allowed email gets "rate limited" and a refused one never does.
- **Timing.** The two paths differ in timing.

Fix:

- Run the IP and per-email limiters in the admin action for every email, before the staff check.
- Make every outcome that depends on the email identical: allowed, refused, rate limited for that email, send failed.
- Remove the timing difference, by sending after the response or by padding to a fixed time.
- Remove the "Turnstile server secret" env var. No app holds one; Supabase does the check.
- State plainly that `staff_login_allowed` only stops code sending. The access control is `has_permission()`.

**B5. The last-Super-Admin rule and the hourly caps can be raced.**
Two super admins who revoke each other at the same moment would each see two super admins, so both changes succeed and none remain. Fix: every staff-changing function first takes one global transaction lock (the repo already uses `pg_advisory_xact_lock` in partner create). Then it re-checks permission, locks the target row, and counts under the lock.

**B6. The recent sign-in helper reads the wrong setting.**
`session_is_recent()` takes no argument and is fixed to `recent_auth_minutes` (15). Changing it would change partner submit. Fix:

- Add an internal `session_created_within(minutes)` and a `staff_session_is_recent()` that reads `staff_recent_auth_minutes`.
- The admin UI decides when to ask for a re-verify from the database error `reauth_required`, not from the 15-minute app cookie.

### Major

**M1. The review_partner_application change has knock-on effects.**

- **MFA.** Today review requires an MFA (aal2) session through `has_role`. With `staff_mfa_required = 0`, review becomes possible without MFA. That follows from S1, but it must be listed as a product consequence.
- **Check order.** Coarse permission first, then load the row, then the per-type check. A missing row and a wrong type give the same error, so application ids cannot be probed. The "never review your own" rule stays.
- **Same-PR updates:**
  - pgTAP tests 07 and 09;
  - `docs/dev-approve-partner.sql`;
  - the partner journey helper `review()`, which would break every approval journey;
  - `docs/rls-matrix.md` and `docs/AUTH.md`;
  - comment-on for `app_role`, `has_role` and `review_partner_application`.
- **Old role rows.** Any existing `user_roles` rows for `admin` or `partner_reviewer` silently lose review rights. Run a count before the push.
- **Gap.** Between this migration and the A1b app, nobody can review on the dev database unless the dev script inserts staff rows directly.
- Ship it as the last A1a migration. Rollback is a forward migration that restores the T3 body.

**M2. The service-role rule contradicts T2.** T2's rule is that apps never import the service-role client; service-role calls live in `packages/db/src/auth`. Keep that model: add `staffLoginAllowed` (and `registerStaffSession` if B3a is chosen) as permitted uses in `admin.ts`, wrapped in `packages/db/src/auth`. Then extend the three enforcement tests, and ban the import in `apps/admin` with ESLint.

**M3. The send budget is code, not a setting.** The per-site budget is `SITE_SEND_BUDGET` in `packages/core/src/auth-limits.ts`, and anon visitors on /login cannot read `app_settings`. Add `admin: 100/hour` there and drop the `admin_send_budget_per_hour` setting, as a written exception to lesson 5.

**M4. Nothing writes staff.login or last_sign_in_at.** B3a's registration writes both. Without B3a, add a `record_staff_sign_in()` that runs once per session, or cut the column and show the auth user's last sign-in, labelled "any app".

**M5. Rate limits need rows to count.** Deactivate and reactivate only update one row, so there is nothing to count. Count the actor's `staff.*` rows in `audit_log` over the last hour (it is append-only), under the B5 lock. Add an index on `(actor_id, action, created_at)`.

**M6. Fixes to the invitation model:**

- Store roles in a child table, `staff_invitation_roles`, with a foreign key to `staff_roles`. A `text[]` cannot reference it.
- Allow one open invitation per email, checked in the function under the lock. A unique index would print the email in an error.
- Set expiry from `staff_invitation_ttl_days` at insert.
- No CHECK constraint on the email column.

**M7. The staff lifecycle needs one defined model.** Re-inviting a deactivated person would collide on the `staff_members` key. Choose one:

- **(a)** Deactivation keeps role assignments; reactivation restores them. Inviting an existing staff member is refused ("use reactivate").
- **(b)** Defer reactivation.

`accept_staff_invitation` returns `accepted | already_staff | no_invitation` and runs on every sign-in, because the app cannot know which sign-in is the first.

**M8. Escalation by proxy.** A future role holding `staff.manage` could grant Super Admin to a second account it controls. The rule: you may grant or invite a role only if you hold every permission that role has. The simpler alternative: only Super Admin may grant roles that include any `staff.*` permission.

**M9. The email used for matching is the verified one.**

- It is `auth.users.email` with `email_confirmed_at` set, never the token claim.
- Staff-only users have no `profiles` row, so the staff list reads email from `auth.users`.
- Email change after acceptance is a product choice: use the current email live, or pin the email at acceptance.

**M10. Foreign keys and account deletion.** ON DELETE RESTRICT on `staff_members.user_id` blocks deleting anyone who was ever staff. Keep it deliberately, and give the deletion flow a closed error key. Store the "by" columns as plain uuids with no foreign key, as `audit_log` does. Add a trigger that refuses deletes on assignments.

**M11. The MFA switch can lock everyone out.** Setting `staff_mfa_required = 1` before enrollment screens exist locks out all staff, and recovery is SQL only. `my_staff_state()` returns a distinct `mfa_required` state. The spec says the flag goes to 1 only after enrollment ships. `settings.manage` has no write path in A1: it is reserved.

**M12. The audit log holds patient activity.** It records consent, profile and step-up events with patient ids. The viewer must allow-list action prefixes (`staff.`, `partner_application.`, `partner_document.`) inside the function. "Keys only" makes rows unreadable, so return values only for a closed list of non-PII keys (`role`, `from`, `to`, `via`, `field`, `round`, `request_id`). Add the keyset and action indexes.

**M13. Labels and the drift test.**

- Labels live in `staff_roles.label`, not also in a config file.
- Permissions get a strict two-way test between the TS constants and the seed.
- Roles get a one-way test: every role key the code uses exists in the seed.

**M14. Naming.**

- The staff role key `admin` is the same string as the existing `app_role 'admin'`. A future `support` role would collide too.
- "Medical Admin" sounds clinical; "Medical Shop Admin" is clearer.
- "Admin client" should read "service-role client" throughout.

**M15. Error keys.** "Generic errors" means no values in errors, not no keys. Proposed closed list:

- `not_authorised`
- `reauth_required`
- `mfa_required`
- `rate_limited`
- `invalid_input`
- `invalid_role`
- `reason_required`
- `self_change_forbidden`
- `last_super_admin`
- `already_staff`
- `invitation_open`
- `not_found`
- `not_reviewer`

Only login, accept and review use one generic error, because there a specific key would reveal whether something exists.

**M16. App plumbing for A1b.**

- The CSP builder needs options to leave out the Turnstile and Google hosts.
- The admin app needs a `proxy.ts` and a csp-report route.
- Use `NEXT_PUBLIC_APP_ENV` for the Staging tag.
- Copy the partner journey helpers into `apps/admin/e2e-journeys` (port 3400). No "fixture auth provider" exists.
- Remove `apps/admin` `hi.json` (S8).

**M17. Session length.** Enforce `staff_session_max_hours` in `has_permission()` (B3a makes this simple). Defer the idle timeout to the launch gate, or check it in the app only.

**M18. Bootstrap script.** It runs as the database owner, so there is no signed-in user. It inserts directly, writes the audit row with a null actor and `via=bootstrap`, and refuses if an active Super Admin or an open Super Admin invitation already exists. Your email will stay in the SQL editor history; the doc says so.

**M19. Unowned T3 contracts.** T3 assigned six items to "the admin task". The spec needs a table that says where each goes:

- the reviewer-role grant is replaced by `grant_staff_role`;
- TOTP is deferred;
- the queue-age signal is a scope choice;
- reviewer read policies, internal notes and the PAN reader go to A2.

### Nits

- Audit action and subject naming already fits the existing patterns.
- The grants test pins the `partner_%` helper list, so name the new helpers outside that prefix.
- Reuse the pgTAP fixtures in test 07.
- The S6 zero-rows test lists exact tables: `patient_profiles`, `profile_access`, `consents`, `profiles` and the partner tables.
- D24 is "next after the proposed D21–D23".
- Say what `is_system` blocks, and what HTTP status `/no-access` returns.
- Use a closed log vocabulary, for example `admin.login_send` with outcomes `sent | suppressed | rate_limited | unavailable`.

## Goals vs. Non-Goals

**In-Scope Goals (A1a: database, pgTAP, spec):**

- The staff tables, with RLS on, no direct grants, the seed, and the invitation-roles child table (plus `staff_sessions` if B3a).
- `has_permission()` checking active status, an active assignment, the MFA switch, the maximum session age and, with B3a, a registered staff session.
- `my_staff_state()` and `staff_login_allowed()` (service role only).
- The write functions, sharing:
  - the lock;
  - the staff recent sign-in check;
  - caps counted over `audit_log`;
  - the anti-escalation rule;
  - the last-Super-Admin rule;
  - closed error keys.
- Read functions: staff list and detail, queue counts, and the audit page.
- Per-type partner review, plus the same-PR updates.
- The bootstrap script and TS constants with the drift test.
- The spec sections: glossary, M1..M5, deploy order, rollback per migration, journeys J1–J9, identifier appendix, D24, related documents, and product decisions listed apart from technical ones.

**In-Scope Goals (A1b: app):**

- Login that does not reveal who is staff.
- Email-only `AUTH_METHODS`.
- Service-role wrappers in `packages/db/src/auth`, with the extended enforcement tests.
- CSP options, the proxy and the csp-report route.
- Navigation driven by permissions, and the pages.
- Journey tests.

**Out-of-Scope Non-Goals:**

- Everything on the brief's out-of-scope list.
- Also:
  - deleting other users' `auth.sessions` rows;
  - an `admin_send_budget_per_hour` setting;
  - a Hindi bundle for admin;
  - a settings write path.

**Candidate cuts (project owner decides):**

- `staff_members.last_sign_in_at`;
- the `/staff/roles` matrix page;
- "oldest waiting" and the `/queues/<type>` placeholders;
- `reactivate_staff`;
- the idle timeout;
- the audit filters and detail drawer.

## Alternatives Weighed

| Topic                      | Rejected                                             | Chosen (proposed)                                                      | Why                                                                                                                   |
| -------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Doctor key                 | Build the key from `partner_type` by joining strings | Explicit mapping helper                                                | The enum value `independent_doctor` does not match `partner.doctor.*`                                                 |
| Cutting off another user   | Delete `auth.sessions` rows; service-role admin API  | Cut-off in our own tables (`staff_sessions` or `sessions_valid_after`) | Writes into `auth` are unverified, both break the service-role limit, and both sign the person out of the other sites |
| Login gate                 | Supabase Auth hooks with `shouldCreateUser:false`    | Service-role gate in the admin server action                           | Hooks miss existing users, and an email hook would affect the whole project                                           |
| Timing parity              | Send a decoy code                                    | Send after the response, or pad to a fixed time                        | A decoy spends the email budget                                                                                       |
| Last-Super-Admin race      | Deferred constraint trigger; row lock only           | One global advisory transaction lock                                   | A trigger does not fix races between snapshots; status and roles live in different tables                             |
| Cap source                 | Count each table                                     | Count `audit_log`                                                      | Deactivate and reactivate leave no new rows elsewhere                                                                 |
| Invitation roles           | A `text[]` column                                    | Child table with a foreign key                                         | Keeps the roles valid                                                                                                 |
| Invitations                | A `staff_members` row with status `invited`          | Separate table                                                         | Invitees have no auth user yet                                                                                        |
| Recent sign-in             | Edit or overload `session_is_recent()`               | New internal helper                                                    | An edit would change partner submit, and an overload makes calls ambiguous                                            |
| `has_role`                 | Make it call `has_permission`                        | Keep it separate, mark it deprecated by comment, add a catalog check   | It keeps existing patient and partner paths stable                                                                    |
| Audit payload              | Keys only; full metadata                             | Values allow-listed by key                                             | Keys alone are useless for triage, and full metadata risks PII                                                        |
| Service role in apps/admin | App files import the client (as briefed)             | T2 model: wrappers in `packages/db/src/auth`                           | One enforcement model for all apps                                                                                    |
| Send budget                | An `app_settings` key                                | Entry in `SITE_SEND_BUDGET`                                            | Anon users cannot read settings, and the existing mechanism lives in code                                             |

## Key Decisions & Staging for Next Steps

**Product decisions for the project owner:**

- P1. Partner review works without MFA while `staff_mfa_required = 0`. This follows from S1 and is covered by the S7 gate.
- P2. Deactivation cuts admin access in the database only. It does not sign the person out of the patient or partner sites.
- P3. Registered staff sessions (B3a, one more service-role call), or accept the cross-site risk until MFA is on.
- P4. Reactivation model: keep assignments and restore them, or defer reactivation.
- P5. Email change after acceptance: use the current email live, or pin it at acceptance.
- P6. Audit viewer: which action prefixes appear, and whether allow-listed values are shown.
- P7. Rename the role key `admin` (for example `ops_admin`)? Relabel "Medical Admin" as "Medical Shop Admin"?
- P8. Who may grant powerful roles: anyone who holds every permission of the role, or Super Admin only.
- P9. Which candidate cuts to take.
- P10. The dev-database gap with no reviewer between A1a and A1b, and what happens to old `admin` and `partner_reviewer` rows.
- P11. Values: caps, invitation TTL, reason minimum, session and recent sign-in windows. TODO_HCQ where unknown.
- P12. Launch gates, together:
  - MFA on;
  - virus scanner (F7);
  - HCQ names its staff;
  - at least two Super Admins;
  - SEC-1;
  - custom SMTP for the auth email cap.

  A1 does not clear the "admin review app" gate.

- P13. Proposed D24: MFA required before production use of the admin app.

**Technical decisions (carried into the spec):** B1–B6, M2, M3, M5, M6, M10, M11, M13, M15, the lock, the indexes and the helper names.

**Migrations (after 20261127090500):**

- **M1 staff_core.** Tables, RLS, indexes, the delete guard, the seed and the settings.
- **M2 staff_access.** The mapping helper, the recent sign-in helpers, `has_permission`, `my_staff_state`, `staff_login_allowed`, and the session registration.
- **M3 staff_management.** The write functions and the `audit_log` indexes.
- **M4 staff_reads.** Staff list and detail, queue counts, the audit page and the role catalogue.
- **M5 review_partner_permissions.** The per-type review change.

Rollback is always a forward migration. M5 is rolled back first, by restoring the T3 body. M2's rollback makes `has_permission` return false.

**Deploy order:**

1. Local: `db:reset`, `db:test`, `db:types`, lint, typecheck, test and the partner journeys.
2. Count old role rows.
3. Dry run, then the project owner approves the push.
4. Run the bootstrap script.
5. Deploy A1b.
6. First sign-in.
7. Invite the second Super Admin.
8. Run the count-only check queries.

**Journeys J1–J9:**

- J1. Bootstrap and the first Super Admin.
- J2. Invite and the first sign-in of a role-limited reviewer.
- J3. A non-staff user gets the same login response and `/no-access` everywhere.
- J4. Several roles give the union of permissions; a revoked role is gone on the next request.
- J5. Recent sign-in step-up.
- J6. Guard rails: self-change, last Super Admin, reason length.
- J7. Deactivate and reactivate.
- J8. Invitation lifecycle: revoke, expired, duplicate, cap.
- J9. Per-type review (pgTAP) and the audit page with "Load more".

**Settle before drafting the spec:** P1–P5, with B1–B6 accepted as above.
