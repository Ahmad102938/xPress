# Goldfish Review Report

**Target:** `docs/specs/shop-partner-p2-staff-alerts-escalation.md` (lines 1-128, draft 2026-12-08)
**Status:** complete. All five reviewers finished. The synthesizer also checked the key claims against the code.

## Verdict: NOT READY

The scope is right and the escalation model is about the right size. But these must be fixed before a builder starts:

- Two claims in the spec are wrong when checked against the code: alert fan-out cannot use `has_permission()`, and "no running client parses the new keys" is false.
- The pause/resume rules contradict each other, and the planned trigger would send false "Profile submitted" alerts on resume.
- An escalated item can become impossible to decide (no eligible senior, and no recovery path).
- Several P1 helpers must be replaced, but the spec does not say so.
- The spec lacks the signatures, return shapes, file list, copy (en/hi) and test cases that a builder needs.

Decisions the owner needs to make before the rework:

- **E6:** alerts stored per staff member (fan-out) or derived from open items (Major 1)?
- **E7:** the recovery path for stuck escalations (Blocker 6)?
- Pause/resume semantics (Blocker 3).
- Whether escalations count against the decision cap (Major 3).

## Reviewer Status

| Reviewer                       | Status                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `egm-implementation-readiness` | completed (second run; the first hit a rate limit)                                                            |
| `egm-codebase-details`         | completed (second run; the first was cut off)                                                                 |
| `egm-zoom-out`                 | completed (second run; the first was cut off)                                                                 |
| `egm-comprehension`            | completed (third run; earlier runs failed on a rate limit and machine sleep)                                  |
| `egm-design`                   | completed (fourth run; earlier runs failed on a rate limit, a timeout and a network drop)                     |
| synthesizer spot checks        | done (has_permission, decide functions, submit, triggers, cap, partner notification text, suspended withdraw) |

Partial output from failed runs was not used. Every finding comes from a completed hand-back or a synthesizer check against the code.

**Severity breakdown:** 6 Blockers, 20 Majors, 18 Minors.

---

## Blockers

### B1. Alert fan-out cannot use `has_permission()`, and "active staff" is undefined

- **Lenses:** implementation-readiness, codebase-details, comprehension, synthesizer
- **Scope:** §2.1 step 2, §3 M2 `staff_notify`
- **Problem:**
  - `has_permission(p_permission)` takes no user id. It checks `auth.uid()`, a valid staff session and MFA (`supabase/migrations/20261127090700_staff_access.sql:236-253`).
  - Inside the triggers, `auth.uid()` is the partner, or the staff member who acted. It is not the people being alerted.
  - "One row per active staff member who holds the permission" therefore has no defined implementation.
- **Fix:** define the recipient set in SQL in the spec:
  ```sql
  select m.user_id from public.staff_members m
  where public.staff_record_usable(m.user_id)            -- status active, login email matches, has a role (staff_access.sql:69-90)
    and exists (select 1 from public.staff_role_assignments r
                join public.staff_role_permissions rp on rp.role_key = r.role_key
                where r.user_id = m.user_id and r.revoked_at is null and rp.permission_key = p_permission)
    and m.user_id <> v_owner_user_id                     -- never alert about your own shop (own_record)
    and m.user_id is distinct from auth.uid()            -- never alert the actor about their own action
  ```
  State that session and MFA state are ignored for fan-out, and that `staff_notify` is security definer with execute revoked from every role. Define "active staff member" in words in §2.1 as well.

### B2. "Additive keys; the deployed admin build has no shop pages yet" is false

- **Lenses:** implementation-readiness, codebase-details
- **Scope:** §3 M2 (owner reads), §3 M3 (`admin_shop_get`, `admin_change_requests`, `admin_shop_counts`)
- **Problem:**
  - The admin app already has shop pages: `apps/admin/src/app/(staff)/shops/page.tsx`, `shops/changes/page.tsx` and `shops/[id]/page.tsx`.
  - They call these functions (`apps/admin/src/features/shops/data.ts:60, :87`) and parse the results with strict zod schemas. `apps/admin/src/features/shops/schema.ts:3-7` says on purpose that an unknown key fails the page (see also :78-87, :125-154, :168).
  - `admin_shop_get` builds its output from `shop_profile_json` and `shop_changes_json` (`20261207120400_shop_owner_functions.sql:294-353`). So adding `changes[].open.escalated` for the partner also changes the admin payload.
  - `docs/DEPLOYMENT.md:3` does not record what is deployed, so "no running client" cannot be checked.
- **Fix:**
  - Delete the claim.
  - Add a "Release order" section:
    - (1) ship the admin and partner builds that accept the new keys and kinds, with the admin schemas relaxed or extended first;
    - (2) then push M1-M3;
    - follow the expand-then-contract rule in `docs/DEPLOYMENT.md:82`.
  - Name every replaced helper (`shop_changes_json`, `shop_profile_json`, `admin_shop_get`, `admin_change_requests`, `admin_shop_counts`, `my_shop_dashboard`, `my_shop_profile`) and list the admin zod schema change for each.

### B3. Pause/resume rules contradict each other

- **Lenses:** implementation-readiness, synthesizer
- **Scope:** §2.2 step 4, §3 M2 (`partners` columns)
- **Problem:**
  - The spec says both "any state change clears the escalation" and "pause and resume are not affected", and it says the columns are valid "only while `in_review`".
  - Pause is a state change from `in_review` to `paused` (`20261207120500_shop_staff_functions.sql:514`).
  - Resume restores `state_before_pause`, which can be `in_review` (`:515`).
- **Fix:** pick one rule and state the check exactly.
  - **Recommended (a):** pause clears the escalation, and resume returns an un-escalated `in_review` profile. Seniors are not alerted again.
  - **Or (b):** the escalation survives pause. Then the columns are valid while `profile_state = 'in_review'`, or while `profile_state = 'paused' and state_before_pause = 'in_review'`.
  - In either case, add a new BEFORE UPDATE trigger on `partners`, for example `partners_escalation_guard`:
    - it nulls all three columns whenever `profile_state` changes in a way the chosen rule does not keep;
    - it enforces "all three set or none".
  - A trigger is needed because submit, decide, pause and resume all write `profile_state`.

### B4. The `profile_submitted` trigger fires on resume (false alerts)

- **Lenses:** implementation-readiness, synthesizer
- **Scope:** §3 M2 triggers
- **Problem:** "AFTER UPDATE OF profile_state when it becomes `in_review`" also matches `resume` from `paused` back to `in_review` (`shop_staff_functions.sql:515`). Every reviewer would then get "Profile submitted for review" for a profile nobody submitted.
- **Fix:**
  - Use `WHEN (old.profile_state in ('draft','changes_requested') and new.profile_state = 'in_review')`. Alternatively, key the trigger on `submitted_at` changing; only `submit_shop_profile` sets it (`20261207120400_shop_owner_functions.sql:1238`).
  - Also guard with `new.partner_type = 'shop'`, because `partners` is generic.
  - Add the pgTAP case "pause then resume sends no alert".

### B5. The spec cannot be built without guessing: no signatures, shapes, errors, files or test list

- **Lens:** implementation-readiness
- **Scope:** §3-§6
- **Problem:** the spec does not give:
  - migration file names;
  - full signatures and return types of `my_staff_notifications(p_before, p_limit)` (jsonb `{rows,next}` like P1, or a table? the cursor format; defaults and bounds), `my_staff_unread_count()`, `mark_staff_notifications_read(p_ids)` (return type; how foreign, empty or null ids behave) and `staff_notify(...)` (parameter types);
  - the row shape;
  - the error order and codes for the escalate functions;
  - server action names and zod inputs;
  - the error-to-message map for `already_escalated`, `escalated_senior_only` and `no_senior_available` (B6);
  - the file-by-file change list;
  - named pgTAP and unit test cases.
- **Fix:** add:
  - a "Function contracts" table: signature, return JSON, errors in check order, permission, audit, notifications;
  - a "Files" list for `supabase/`, `apps/admin`, `apps/partner` and `packages/core`;
  - a numbered test list for `supabase/tests/18_shop_escalation.test.sql` (17 is the last existing file).
- The copy table is covered by M13.

### B6. Senior dead end: an escalated item can become impossible to decide

- **Lens:** design
- **Scope:** §2.1 steps 3-4, §2.2 step 4, §2.3, §3 M3
- **Problem:**
  - The decide functions refuse the shop owner (`own_record`, `shop_staff_functions.sql:497-499, :570-572`).
  - Only `super_admin` is protected against removal (`staff_would_remove_last_super_admin`, `staff_access.sql:182`). Nothing ensures an active senior who also holds `partner.shop.decide` exists and is not the owner.
  - Roles are data, so HCQ can remove the permission from every role.
  - There is no de-escalate path. An escalated item can therefore stay senior-only for good. For a profile, the partner cannot resubmit or edit, because it stays `in_review`.
- **Fix:**
  - (a) The escalate functions compute the eligible senior set in the same transaction: B1's query with `partner.escalations.decide`, plus a `partner.<type>.decide` holder, minus the owner and minus the caller. If the set is empty, raise `no_senior_available` and do not escalate.
  - (b) Add a recovery path as owner decision **E7**. Either:
    - `admin_unescalate_shop_change/profile` (reason required, gated by `partner.escalations.decide`; audit `shop_change.unescalated` / `shop.profile_unescalated`); or
    - a lapse rule: after N days with no eligible senior, any reviewer may decide, with an audit row.
  - (c) Staff management warns (does not block) when a change leaves zero eligible seniors while escalated items exist.
  - pgTAP: "the only senior owns the shop, so escalate raises `no_senior_available`".

---

## Majors

### M1. Fan-out alerts go stale and the recipient set freezes; consider a derived bell (owner decision E6)

- **Lenses:** zoom-out, implementation-readiness, design
- **Scope:** §2.1 steps 3 and 5, §3 M2/M3, §4 `/notifications`
- **Problem:**
  - After one reviewer decides, every other reviewer keeps an unread alert (the spec says so itself). The bell then counts finished work, staff learn to ignore it, and the root problem ("staff are never told") comes back.
  - Withdrawn and decided items stay as unread alerts too.
  - "Marked read for the person who acted" has no mechanism. Profile alerts have `ref_id = null`, so matching by `(partner_id, kind)` would also mark older submissions read.
  - The recipients are frozen at write time (design). A senior hired, re-activated or granted the permission later never sees existing escalations. If every alerted senior leaves, no unread alert remains anywhere.
- **Fix:** put the choice to the owner as decision E6.
  - **(a) Derived bell (simpler, recommended by zoom-out and design):**
    - count = pending changes + `in_review` profiles for holders of `partner.shop.read` (or `.decide`, see M15), plus escalated items for holders of `partner.escalations.decide`. This extends `admin_shop_counts`, which already returns `changes_pending` and `profiles_in_review` (`shop_staff_functions.sql:266`);
    - "new since last look" uses one nullable `staff_members.alerts_seen_at`;
    - the list is the existing change-requests and in-review views, sorted newest first;
    - this removes the table, the triggers, `staff_notify`, three RPCs and `/notifications`, and fixes both staleness and frozen recipients.
  - **(b) Keep the table:**
    - an alert counts as unread only while `read_at is null` and the referenced item is still open; or the decide, withdraw and escalate functions mark every row for that item read;
    - set `ref_id` for profile alerts to the submission's `partner_record_events.id`;
    - state which function marks which rows read;
    - state the frozen-recipient limitation, and make the senior bell include a live count of open escalated items.

### M2. Where the escalation reason lives is not defined

- **Lens:** implementation-readiness
- **Scope:** §2.1 step 3 ("alert … with the reason"), §3 M2
- **Problem:**
  - `staff_notifications` has no reason column.
  - The `partners.escalation_reason` value is wiped on the next state change, so the reason is lost from history.
  - `admin_shop_history` looks up reasons only for requested, approved and rejected (`shop_staff_functions.sql:386-390`).
  - Profile audit refs point at `partner_record_events` (`:538`), but `partner_record_events_validate` allows only `state_changed` and `reverified` (`20261207120100_partner_records.sql:111`).
- **Fix:**
  - Record each profile escalation as a `partner_record_events` row of kind `escalated` (replace `partner_record_events_validate` to allow it). The audit `ref` points to that row.
  - For change requests, keep the reason on the request row; the audit `ref` is the request id.
  - Alerts carry no reason. The UI reads it from the item.
  - Extend the `admin_shop_history` reason lookup to `shop.profile_escalated` and `shop_change.escalated`.
  - See also M16 (privacy).

### M3. The "same hourly decision cap" needs a P1 helper replaced

- **Lenses:** implementation-readiness, comprehension, synthesizer
- **Scope:** §3 M3
- **Problem:** `shop_staff_decisions_cap()` counts only `shop.profile_state_changed`, `shop_change.approved`, `shop_change.rejected` and `shop.reverified` (`shop_staff_functions.sql:78-80`; setting `staff_shop_decisions_per_hour`, default 120). Escalations would not be counted.
- **Fix:** add a `create or replace function public.shop_staff_decisions_cap()` that adds `shop_change.escalated` and `shop.profile_escalated`. Name the setting and default in the spec, and confirm with the owner that escalations should count against the decision cap.

### M4. The escalation columns on `shop_change_requests` have no enforcement rule

- **Lens:** implementation-readiness
- **Scope:** §3 M2
- **Problem:** "set together, only while pending" has no trigger behind it. The P1 `shop_change_requests_validate` and `_freeze` functions must not be edited (`20261207120200_shop_profile_tables.sql:491-547`).
- **Fix:** add a new BEFORE trigger, `shop_change_requests_escalation_guard`, with these rules:
  - all three columns null or all set;
  - they change only from null to set, while `old.status = 'pending'`;
  - they are never unset;
  - `escalation_reason` is 500 characters or fewer (`staff_reason_ok`).
- After a decision or withdrawal the values stay frozen (the P1 freeze trigger does this). If E7 picks un-escalate, allow set-to-null only through that function.

### M5. The check order, lock order and senior rules in the decide and escalate functions are not defined

- **Lenses:** implementation-readiness, design
- **Scope:** §3 M3
- **Problem:**
  - The escalation flag must be read under the partner lock and the row lock (`shop_staff_functions.sql:580-587`). Otherwise a concurrent escalate can slip past the check.
  - The escalate functions' check order, lock order and errors are not given.
  - P1's lock rule is the partner row first, then the request (`partner_records.sql:222`, `shop_staff_functions.sql:603`). Withdraw follows the same rule (`shop_owner_functions.sql:1199-1200`).
- **Fix:**
  - **Decide:** access check, own_record, input, reason, cap, `partner_lock`, suspended, row lock, status, then `if escalated_at is not null and not has_permission('partner.escalations.decide') then raise 'escalated_senior_only'`.
  - **Escalate:** the same order, including `partner_lock` for a change escalation even though `partners` is not written. It ends in `already_decided` or `invalid_transition`, then `already_escalated`, then `no_senior_available` (B6), and finally the fan-out insert.
  - State that `staff_notify` takes no locks, and that no staff-management function takes a partner lock.
  - A senior may not escalate: raise `invalid_input` when the caller holds `partner.escalations.decide`, to stop seniors passing work between themselves.
  - Pause and resume of an escalated profile need no senior rights.
  - State the de-escalate rule (B6/E7).

### M6. New partner notification kinds break the deployed partner app until it is updated

- **Lenses:** implementation-readiness, synthesizer
- **Scope:** §3 M1, §5
- **Problem:** the partner app looks up `portal.notifications.kinds.${n.kind}.title/body` (`apps/partner/src/portal/data/translate-shop.ts:134-135`). An older build shows raw keys or throws once the database writes `change_escalated`.
- **Fix:**
  - Release the partner build with the en and hi strings, or a safe fallback for unknown kinds, before M3 reaches the remote.
  - State the params: `change_escalated` uses `{change_kind}` and `profile_escalated` uses `{}`. Both pass `partner_notifications_validate` (`20261207120300_partner_notifications.sql:26-31`).

### M7. The owner and admin read changes are imprecise

- **Lenses:** implementation-readiness, codebase-details
- **Scope:** §3 M2 last bullet, §3 M3 reads
- **Problems:**
  - "Add one key" lists two keys.
  - `my_shop_dashboard` does not use `shop_profile_json` (`shop_owner_functions.sql:445-492`), so it needs a separate replacement.
  - `admin_change_requests(p_status text, p_kind, p_after jsonb, p_limit int)` accepts only `'pending'` and `'decided'` (`shop_staff_functions.sql:410-430`). Adding a parameter would need a drop and re-create, a new grant, test changes and new types.
  - `admin_shop_counts` returns rows `(view_name, item_count, oldest_at)`, not keys.
  - `admin_shop_get.can_decide` (`:347-348`) ignores escalation.
- **Fix:**
  - Give exact key paths and types: `changes[].open.escalated: boolean`, and a top-level `escalated: boolean` in both `my_shop_profile` and `my_shop_dashboard`, with the value rule. The partner gets only booleans, never the reason or who escalated (M16).
  - For `admin_change_requests`, use `p_status = 'escalated'` (same signature, so `create or replace` works).
  - For the new count, name the row `view_name = 'escalated'` and define it as items (changes plus profiles), not shops. Exclude suspended records, as P1 does (`:300`). Say what `oldest_at` holds.
  - In `admin_shop_get`, add `escalated_at`, `escalated_by` (in the `shop_staff_name` shape; say how a deactivated escalator is shown) and `escalation_reason` per change and for the profile, plus a server-computed `can_decide` that accounts for escalation. The UI must not derive the senior rule.
  - Update the `packages/core/src/partner/shop.ts` and admin `schema.ts` zod schemas to match.

### M8. Audit metadata and the admin audit list are not specified

- **Lens:** implementation-readiness
- **Scope:** §3 M3 last bullet
- **Problem:** the database allow-list covers `shop.*` and `shop_change.*`. But the admin app keeps an explicit action list and labels (`apps/admin/src/config/audit.ts:26-43`), and the metadata is not specified.
- **Fix:**
  - Metadata for `shop_change.escalated` is `{fields:[kind], ref}`, matching approve and reject (`shop_staff_functions.sql:597`). Metadata for `shop.profile_escalated` is `{ref}`.
  - State that the reason is never written to audit metadata.
  - Add both actions (and any E7 actions) to `audit.ts` and to the admin `en.json` labels.

### M9. The permission row is incomplete

- **Lens:** implementation-readiness
- **Scope:** §2.3, §3 M2
- **Problem:** `staff_permissions` needs `description` and `sort_order`, both not null (`20261127090600_staff_core.sql:11-16`). `super_admin` got its permissions from a one-time `select … from staff_permissions` (`:185`), so it does not get new ones automatically.
- **Fix:**
  - Insert `('partner.escalations.decide', 'Decide escalated partner requests.', 12)`.
  - Add explicit `staff_role_permissions` rows for `ops_admin` and `super_admin`.
  - Check that no test (for example `10_staff`) or admin roles page asserts a fixed permission count.
  - State the scoping rule: the permission is ANDed with `partner.<type>.decide`, so it carries over to clinic and doctor without rework.

### M10. The `08_function_grants` test will not see the new functions

- **Lens:** codebase-details
- **Scope:** §6
- **Problem:** the test finds P1 functions with a name regex and checks an exact list of 31 (`supabase/tests/08_function_grants.test.sql:46-58`). None of the P2 names match, so the P2 grants would go untested while the P1 check still passes.
- **Fix:** add a P2 section with an explicit name list. Assert that exactly the callable functions (5, plus any from E7) are executable by `authenticated`, that `staff_notify` and the trigger functions are executable by no role, that nothing is executable by `anon` or `service_role`, and raise `plan()` to match.

### M11. Steps from the `docs/SUPABASE.md` checklist are missing

- **Lens:** codebase-details
- **Scope:** §3, §6
- **Fix:** add a "Docs and types" list:
  - `docs/rls-matrix.md` rows for `staff_notifications` and the new functions (SUPABASE.md:164, :259), including who may read escalation reasons;
  - regenerate `packages/db/src/database.types.ts` with `pnpm db:types`;
  - `comment on` for the table, the new columns and every new or replaced function (update the P1 comments on the replaced decide functions to cover `escalated_senior_only` and clearing);
  - explicit `revoke … from public, anon, authenticated, service_role` on the table and on every internal function, as P1 does.

### M12. The `staff_notifications` table definition is incomplete and tied to partners

- **Lenses:** implementation-readiness, codebase-details, zoom-out
- **Scope:** §3 M2
- **Problem:**
  - Column types, nullability, foreign keys, a no-delete trigger and the validation trigger are all missing.
  - `partner_id` and an untyped `ref_id` cannot represent application alerts or later modules (bookings, complaints), which have no `partners` row.
- **Fix (only if E6 keeps the table):**
  - `staff_user_id uuid not null references staff_members(user_id) on delete restrict`;
  - `subject_type text not null` with `subject_id uuid not null` (no FK), or keep `partner_id` but make it nullable;
  - an index on every FK (SUPABASE.md:136);
  - a no-delete trigger (`reject_mutation`, as `partner_notifications_no_delete`);
  - a validate trigger that raises `invalid_field:kind` / `invalid_field:read_at` and allows only a null-to-set change of `read_at`.
  - Keeping `kind` as text is fine (it avoids the enum-in-transaction rule), but say why it differs from `partner_notifications.kind`.

### M13. The escalation copy is inconsistent, and no Hindi or full copy is given

- **Lens:** comprehension
- **Scope:** §2.1 step 3, §2.2 step 3, §4, §5, §7 E3
- **Problem:**
  - Five strings are used for one state: "With a senior reviewer", "Escalated", "Your change/profile is with a senior reviewer" and "Waiting for a senior HCQ reviewer". It is unclear which audience sees which.
  - §5 says "with en and hi text" but gives no Hindi, and no partner notification title or body.
  - There is no staff alert text for `profile_escalated`, and no "Mark all as read" or empty-state copy.
  - "HCQ" appears in partner-facing copy without being defined.
- **Fix:** add a copy table with columns Surface, App, Audience, key, en and hi (hi marked TODO-review):
  - staff surfaces use "Escalated" only;
  - partners see one phrase everywhere, for example "With a senior reviewer", collapsed into one shop-level line when both the profile and a change are escalated (M19);
  - drop "HCQ" from partner copy, or confirm it is the brand partners already see;
  - give staff alert text for all four kinds;
  - state that the admin app is en-only.

### M14. Project terms are used without a definition

- **Lens:** comprehension
- **Scope:** §1, §2.1, §2.3, §3
- **Problem:** `own_record`, `staff_reason_ok`, "same hourly decision cap", "P1 D16", "A1", "active staff member" and "the later module list" are used without being explained.
- **Fix:** add a short glossary with one line and a link for each:
  - `own_record`: the error raised when staff act on their own shop;
  - `staff_reason_ok`: the trimmed length is between `staff_reason_min_chars` and 500;
  - decision cap: `staff_shop_decisions_per_hour`, default 120;
  - D16: tables are closed and reached only through functions (`docs/specs/shop-partner-p1.md`);
  - A1: roles are data (`docs/specs/admin-foundation.md`);
  - active staff: B1;
  - link the module list.

### M15. "Senior reviewer" and "reviewer" are defined late, and read-only staff get alerts they cannot act on

- **Lens:** comprehension
- **Scope:** §2.1 (first use, line 29), §2.3, §2.1 step 2
- **Problem:**
  - §2.1 uses "senior reviewer" 18 lines before §2.3 defines it, and the definition is split across two sentences.
  - "Ordinary reviewer" is never defined.
  - Alerts go to holders of `partner.shop.read`, including staff who cannot decide.
- **Fix:**
  - Move §2.3 first and define: "reviewer = holds `partner.shop.decide`", "senior reviewer = holds both `partner.shop.decide` and `partner.escalations.decide`".
  - Decide whether new-item alerts go to `.read` or `.decide` holders. Recommended: `.decide`, since only they can act.
  - Use one audience phrase in §2.1, §2.2 and §4. State whether the bell and `/notifications` are hidden for staff without the permission.

### M16. The privacy of the escalation reason is not designed

- **Lenses:** design, synthesizer
- **Scope:** §2.1 step 3, §3 M2, E3
- **Problem:**
  - The reason is staff free text and may quote customer or prescription details.
  - Placing it on `partners`, the row that the owner reads (`shop_profile_json`, `my_shop_dashboard`) are built from, risks leaking it to the partner through shared helpers. This is the same coupling as B2.
  - If alerts copy it, a "never deleted" per-person table keeps it forever.
  - The spec does not say who may read it or whether it falls under a partner data-access request.
- **Fix:**
  - Classify the reason as staff-internal.
  - Store the profile reason in `partner_record_events` only (M2), and the change reason on the request row.
  - Never copy it into `staff_notifications`, audit metadata, partner notifications or logs.
  - pgTAP: the `my_shop_profile` / `my_shop_dashboard` JSON contains no key matching `escalat%reason%` or `escalated_by`.
  - Show a dialog hint in the escalate dialog: "Do not include customer or patient details".
  - Name the reader in `docs/rls-matrix.md`.
  - Add an owner decision on whether partner data-access requests include staff reasons (recommendation: no).

### M17. Suspension while escalated leaves items stuck, and §2.1 step 6 is false

- **Lenses:** design, synthesizer (verified)
- **Scope:** §2.1 steps 5-6, §2.2 step 4, §4 dashboard
- **Problem:**
  - Both decide functions raise `not_editable` when the record is suspended (`shop_staff_functions.sql:508-510, :581-583`).
  - `withdraw_shop_change` goes through `shop_owner_access`, which returns `not_found` for suspended records (`shop_owner_functions.sql:25-27`). So "a partner may still withdraw an escalated request" does not hold while suspended.
  - `admin_shop_counts` excludes suspended records (`:300`), and the escalated count is undefined for them.
- **Fix:**
  - Escalate raises `not_editable` when the record is suspended (checked after `partner_lock`).
  - Escalated items on suspended records are excluded from the escalated count and list, and shown read-only on the shop page.
  - On reinstatement the escalation stands, and nobody is re-alerted.
  - Correct §2.1 step 6 to "unless the record is suspended".
  - pgTAP: escalate then suspend, so decide and withdraw both fail.

### M18. Resubmission after a senior's "request changes" loses the escalation context

- **Lens:** design
- **Scope:** §2.2 step 4
- **Problem:** "any state change clears the escalation" means the partner's fixed resubmission goes back to the general pool. Ordinary reviewers then have no link to the senior's concerns.
- **Fix:** either accept this and say so, or show "previously escalated: <reason>, <date>" on the shop page to reviewers, read from the `partner_record_events` escalation row (M2).

### M19. An escalated profile and escalated change requests on the same shop interact without rules

- **Lens:** design
- **Scope:** §2.1, §2.2
- **Problem:**
  - While the profile is escalated (senior-only), an ordinary reviewer can still approve a non-escalated pending change. `shop_apply_change` then rewrites a reviewed field the senior is judging. Profile approval re-checks only the checklist (`shop_staff_functions.sql:520-525`).
  - The partner may see two "senior reviewer" lines.
- **Fix:**
  - While `partners.escalated_at` is set, every change-request decision on that shop also requires `partner.escalations.decide`. Check this in `admin_decide_shop_change` after `partner_lock`.
  - Collapse the partner copy into one shop-level line.
  - pgTAP: with the profile escalated, an ordinary reviewer approving a change gets `escalated_senior_only`.

### M20. Release and owner-decision bookkeeping

- **Lenses:** comprehension, synthesizer
- **Scope:** §7
- **Problem:** the decisions table lacks E6 (fan-out or derived bell), E7 (stuck-escalation recovery), the pause rule (B3), the cap rule (M3), the data-access rule (M16) and the release order (B2). E1 and E2 are written as already decided. E5 is a step, not a question.
- **Fix:** add these as rows with a recommendation and a "Spec assumes" column, and rephrase E5 as a question about release timing.

---

## Minors

1. **Application alerts are not mentioned** (zoom-out; §1). New partner applications (A2 queues, all three types) are the main intake event, and staff are not told about them either. List them in Out of scope with the reason, or add them (cheap under E6 option a).
2. **Why M1 is a separate file** (readiness; §3 M1). `ALTER TYPE … ADD VALUE` can run in a transaction, but the new value is unusable until that transaction commits. Each migration file is one transaction, so M2 and M3 must be later files. State that enum values cannot be removed (no rollback).
3. **Mark-read on open** (readiness; §4). Give the route or action, for example `/notifications/[id]` or a server action before redirect, and the bell refresh strategy (per navigation, no polling).
4. **J-A7 fixtures** (readiness; §6). Name the two staff users (an ordinary reviewer and a senior) and the changes to `apps/admin/e2e-journeys/helpers.ts`.
5. **Bell pattern reuse** (codebase-details; §4). The partner app has a bell with an unread badge and an aria-label (`apps/partner/src/features/portal-shell/top-bar.tsx:17-39`). Reuse its pattern, or promote a shared `NotificationBell` to `packages/ui` so the "9+" rule and labels match across apps.
6. **Two side-effect styles** (zoom-out; §3 M2). P1 notifies explicitly inside functions, while P2 uses triggers "so P1 functions are not replaced", yet M3 replaces the decide functions anyway. Add one line explaining why, or move to explicit calls.
7. **Permission key naming** (zoom-out; §2.3). `partner.escalations.decide` breaks the `partner.<type>.<verb>` pattern. Keep it, but make the description say "any type the role can decide".
8. **Withdraw while escalated** (codebase-details; §2.1 step 6). This is confirmed safe for non-suspended records: `withdraw_shop_change` checks only `status = 'pending'` (`shop_owner_functions.sql:1179-1208`). Say that seniors' alerts for a withdrawn item are closed (M1) and that the partner sees no escalation line afterwards. See M17 for suspended records.
9. **UI altitude** (zoom-out; §4). "9+", keyset "Show more" and the index shape belong in the build plan, not the design.
10. **Verified claims** (codebase-details), kept for the record:
    - `staff_members` PK is `user_id`;
    - "D16" means tables are closed and accessed only through functions;
    - 18 is the next free pgTAP number;
    - `staff_reason_ok` and `shop_staff_decisions_cap` exist;
    - `admin_shop_counts` clients look up rows by `view_name`;
    - staff-shell and mobile chrome both have room for a bell.
11. **`<field>` placeholder** (comprehension; §2.1). Call it `<field label>`, say it is the translated `change_kind` label, and confirm one field per request.
12. **What the partner sees after the decision** (comprehension; §2.1 step 5). Add: "after a decision the escalated line disappears and the P1 accepted or not-accepted copy shows".
13. **Opaque test labels** (comprehension; §6). Give the file paths for "pgTAP 18", "J-A7" and "J-P12", and link the journey catalogue.
14. **Audience wording drift** (comprehension; §2.1, §2.2, §4). "Every active staff member who can read shop records", "staff with partner.shop.read" and "any active staff" should be one phrase (see M15).
15. **Deactivated escalator display** (design; §4). Say how `escalated_by` shows when the escalator was deactivated, for example the display name with "(former staff)".
16. **Concurrent deactivation during fan-out** (design; §3). A senior deactivated at the same moment may still get one alert row. State that this is acceptable.
17. **Pause clears escalation, no re-alert** (synthesizer; §2.2). Whichever B3 option is chosen, say whether seniors' existing alerts close when pause clears the escalation.
18. **Senior-only buttons** (synthesizer; §4). Hide the decision buttons using the server-computed `can_decide` (M7), not a client permission check. This follows CLAUDE.md "no business rules in React components".
