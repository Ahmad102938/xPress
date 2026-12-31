# DP4: saved doctors and moderated reviews

- **Status:** rev 2 (2026-12-31), two goldfish reviews applied. **§11 is the build contract and wins over §4-§9.** Scope, the two migrations and decisions D1-D7 approved by the owner 2026-12-31.
- **Depends on:** L1 (public directory), C7a (appointments), PA1 (visit page), A1 (staff permissions, audit), P2 (staff alerts), DP2 (doctor page).
- **Reference images:** `docs/design/doctor-profile/{desktop,mobile}.png`. The page shows a month where the image shows a day (D3).

## 1. Problem

A patient cannot keep a doctor to come back to, and cannot tell others what a visit was like. The rule until now (product context G11) sends feedback to HCQ only. The owner replaced it: reviews become public after HCQ approves each one.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | Text only, 20 to 1,000 characters. No stars, no average, no count used as a score. |
| D2 | One review per completed visit, by the account that booked it, up to 90 days after the visit. |
| D3 | The public sees first name, month, "Verified visit" and the text. The month is when the review was sent, not when the visit was: that says less about the patient. |
| D4 | A patient can delete a review at any time. They can edit only a rejected one; it goes back to pending. |
| D5 | A doctor can read their approved reviews and report one. A reported review stays public until HCQ decides. |
| D6 | For a family member's visit the account holder's first name is shown, never the family member's. |
| D7 | Saved doctors and reviews are deleted with the account. |

## 3. Non-goals

Reviews of clinics or shops; replies; ratings; sorting or search by reviews; a notice to the patient when HCQ decides (the visit page shows the state); saving clinics or shops. No text says that an SMS or email was sent.

## 4. Database

Two additive migrations. Both tables: RLS on, every privilege revoked from every API role, no policies; access only through security-definer functions with `search_path = ''`.

### 4.1 `dp4a_saved_doctors`

`saved_doctors (account_id → auth.users on delete cascade, doctor_id → partners on delete cascade, created_at, primary key (account_id, doctor_id))`, index on `doctor_id`.

| Function (authenticated) | What |
|---|---|
| `save_doctor(p_reference)` | `not_found` unless the caller has a patient profile (`profiles`) and the doctor is listed (`partner_listing_reasons` empty). Under the account's advisory lock: saving again does nothing; `limit_reached` at 100. |
| `unsave_doctor(p_reference)` | Deletes the caller's row. Works for a doctor no longer listed. No row: no error. |
| `doctor_saved(p_reference) → boolean` | For the button. |
| `my_saved_doctors() → jsonb` | Newest first. Listed: `{reference, saved_at, listed: true, name, speciality, city, photo, verified}`. Not listed: `{reference, saved_at, listed: false}` and nothing else. |

Not audited: a private list, no effect on anyone else.

### 4.2 `dp4b_doctor_reviews`

`doctor_reviews`: `id uuid`; `appointment_id uuid not null unique` → `appointments` on delete cascade; `account_id` → `auth.users` on delete cascade; `doctor_id` → `partners` on delete cascade; `shown_name text` (1-30, null when no usable first name); `body text` (20-1000); `revision integer` starting at 1; `status` pending / approved / rejected; `submitted_at`; `decided_at`, `decided_by` (plain uuid, no foreign key, like `audit_log.actor_id`); `reject_reason` (only with rejected); `report_state` null / open / kept / upheld; `report_code`; `reported_at`. Check constraints tie status to its fields. The unique `appointment_id` is what enforces one review per visit.

Indexes: `(doctor_id, status, submitted_at desc)`, `(status, submitted_at)`, `(account_id)`, partial on open reports.

**Shown name.** Taken from the account holder's own `profiles.full_name` when the review is sent, and stored, so a later name change cannot put unread text on a public page. First word after dropping a title (Dr, Mr, Mrs, Ms, Shri, Smt and Hindi forms). A word that holds a digit or `@`, or is over 30 characters, gives null; pages then say "Patient".

**Text check** (`review_text_clean`, internal): NFC, control and direction characters refused (the joiners Hindi needs are allowed), white space collapsed, 20 to 1,000 characters (`invalid_field:body`); phone numbers (8 or more digits in a row in any Indic script, ignoring spaces, dots and dashes), emails and links refused (`contact_details`). Health details cannot be detected by a rule: the form warns, and HCQ reads every review before it is public.

| Function | Who | What |
|---|---|---|
| `my_reviews(p_appointment uuid default null) → jsonb` | authenticated | For the caller's completed visits (booked by them and readable by them): `{appointment_id, state: none/pending/approved/rejected, body, reject_reason, shown_name, submitted_at, can_write, can_delete, until}`. One visit, or the newest 100. |
| `save_doctor_review(p_appointment, p_body)` | authenticated | Adds a review, or replaces a rejected one (revision + 1, back to pending, decision and report cleared). |
| `delete_doctor_review(p_appointment)` | authenticated | Deletes the caller's own row. Public at most a minute more (page cache). |
| `my_doctor_reviews(p_workspace) → jsonb` | authenticated, the doctor only (`doctor_owner_record`) | Approved reviews, newest 100: `{id, shown_name, month, body, report_state, can_report}`. |
| `report_doctor_review(p_workspace, p_id, p_code)` | same | Codes: `private_details`, `not_about_visit`, `abusive`, `untrue`, `other`. No free text, so no patient detail is typed in. One report per approved text. |
| `admin_reviews(p_tab, p_doctor, p_page) → jsonb` | `review.moderate` | Tabs pending (oldest first), reported, approved, rejected; 50 a page. |
| `admin_review_counts() → jsonb` | `review.moderate` | `{pending, reported}`. |
| `admin_decide_review(p_id, p_revision, p_decision, p_reason)` | `review.moderate` | approve (from pending), reject (from pending or approved, reason required), keep (closes an open report). |
| `directory_doctor_reviews(p_reference) → jsonb` | service_role | A listed doctor's approved reviews, newest 50: `{name, month, body}` and nothing else. Leaves out accounts with an open deletion request. |

`save_doctor_review` checks, in order: signed in; the visit exists, was booked by the caller and is readable by them (`not_found` for everything else, so ids tell nothing); completed (`not_completed`); not the doctor's owner nor a member of the clinic (`own_record`); within 90 days of the start, or for a rejected review 14 days after the decision if later (`review_closed`); no pending or approved review (`already_reviewed`); at most 10 writes a day (`rate_limited`). All under an account advisory lock; the unique key is the last word.

`admin_decide_review`: row locked; `stale_request` when `p_revision` is not the current one or the state has moved on, so nobody approves a text they have not read; `own_record` when the reviewer wrote it, is the doctor, or belongs to the clinic; staff hourly cap (`staff_review_decisions_per_hour`, 120); reason 10 to 500 characters by `staff_reason_ok`. The reason is shown to the patient, never audited.

**Never leaves the database:** patient id, account id, appointment id or reference, full name, family member's name. Staff and doctors get the review's own id only. (The patient's own read has their own appointment id.)

**Audit:** `review.submitted`, `review.edited`, `review.deleted` (`side: patient`), `review.reported` (`side: doctor`), `review.approved`, `review.rejected`, `review.report_kept` (`side: hcq`). Subject `doctor_review` and its id; never the text, name, code or reason. `admin_audit_page` allows `review.%` and hides the actor of patient events, as it does for bookings.

**Permission:** new `review.moderate`, given to Super Admin. Staff alerts: `my_staff_alerts` adds one row per doctor with pending reviews (`reviews_pending`) and one per doctor with open reports (`reviews_reported`), for holders of the permission only. `mark_staff_alerts_seen` accepts any holder of an alert permission.

**Settings:** `review_window_days` 90, `review_edit_after_reject_days` 14, `review_writes_per_day` 10, `saved_doctors_max` 100, `staff_review_decisions_per_hour` 120.

## 5. Web

- **Save button** beside Share (image order: share, save). Pressed state in the label and `aria-pressed`, not colour alone. Signed out: remember the doctor in `sessionStorage` (15 minutes), open the sign-in panel; when the session becomes signed in the save completes and says so. Closing the panel without signing in forgets it. No query parameter: a link must not be able to save for someone.
- **Saved doctors** at `/account/saved-doctors` (private route class already covers `/account`), linked from the account page and the user menu. Remove asks nothing and offers Undo. A doctor not listed any more shows "No longer listed" and the date saved, with Remove only.
- **Reviews on the doctor page**: section "Patient reviews" after Clinics, and its tab, only with at least one approved review. Three shown, then "Show all". Month and "Verified visit" as text.
- **Writing**: in Past, a completed visit shows "Write a review" (or its state), leading to `/appointments/[id]#review`. The card holds the form, the warning ("Do not write about your illness, test results or medicines. This will be public."), how the name will appear, a counter, then the state: "HCQ is reading it", "Published", or "Not published" with the reason and Edit. Delete asks to confirm.
- A database without the functions: no review entry and no section; the Save button answers with an error message.

## 6. Admin

`/reviews` (nav item, `review.moderate`): tabs Pending, Reported, Published, Rejected. Each card: doctor, name as shown, date sent, text, report code. Approve, Reject with a reason, Keep. The page says to check for health details, other people's names and claims.

## 7. Partner

`doctor/reviews`, "Reviews": the approved ones and Report with a reason list. It says HCQ decides and that doctors cannot edit or remove reviews. Sample workspaces see an empty state, never invented reviews.

## 8. Tests

| What | Where |
|---|---|
| Saved: no table privileges for any API role, own rows only, limit, idempotent, unlisted shape, cascade | pgTAP 50 |
| Reviews: no table privileges; every refusal; unique key by direct insert; other account; family visit shows holder's name; edit only after rejection; window; stale revision; own record; permission; reason; audit rows without text; public payload keys exactly `{body, month, name}`; doctor payload; report once; alerts; deletion | pgTAP 51 |
| Two tabs sending a review at once: one row | pgTAP unique key + lock; web journey double submit |
| Save signed out → sign in → saved; list; remove; undo | `e2e-auth/saved-doctors.spec.ts` |
| Review written, approved, visible, rejected with a reason, edited; axe, en and hi | `e2e-auth/reviews.spec.ts` |
| Moderation page, permission | admin journeys |
| Doctor reads and reports | partner journeys |
| Parsing, form, section and tab rules | Vitest |

## 9. Order and rollback

Database, then admin (someone must be able to approve), then partner, then web. Old apps ignore everything new; the old admin app counts the new alerts in its bell but does not list them until deployed. Rollback of an app needs no database change.

## 10. For HCQ and the project lead

Record the replacement of G11 and D1-D7 in the product context. HCQ approves the review policy and the warning wording before launch. Hindi is first-pass.

## 11. Build contract (rev 2)

### 11.1 Account deletion (D7)

An account with a visit is never removed from `auth.users` today: `appointments.booked_by` is `on delete restrict`, visits cannot be deleted, and `request_account_deletion` only records the request. The cascades alone would never run. So:
- While a deletion request is open, the account's reviews are left out of every read by others: public, doctor, staff list, counts and alerts. New text is refused (`deletion_requested`). Cancelling the request brings them back.
- `purge_account_saved_and_reviews(p_account)` (service_role) deletes both tables' rows, and only when a request is open. **Nothing calls it yet:** the erasure process itself waits on HCQ (retention rules) and must call it. The cascades stay as a second line.

### 11.2 State

One `version`, bumped by **every** change. Every decision and report names the version it was made on, else `stale_request`. Deleting keeps the row as a marker without text, name or reason (`status = deleted`), so the visit's `version` and `rejections` go on and staff see "Rejected before: n". A reject reason stays on the row through an edit, so the next reviewer sees it; approval clears it.

| Action | From | To |
|---|---|---|
| send | no row, or deleted | pending; report null; name and date taken now |
| edit | rejected | pending; report null; name and date taken now |
| delete | pending, approved, rejected | deleted; text, name, reason, report cleared |
| approve | pending | approved; reason cleared |
| reject | pending | rejected; rejections + 1 |
| reject | approved | rejected; rejections + 1; an open report becomes upheld |
| report | approved, report null | report open |
| keep | approved, report open | report kept (cannot be reported again until the text changes) |

### 11.3 Other database rules

- **No CHECK on the row's content:** a failed CHECK puts the whole row, text included, in the error and the logs. A BEFORE trigger raises `invalid_field:<column>` only. A pgTAP test looks for text in error details.
- **Phone rule:** 10 or more digits in a row on a separate NFKC copy, joiners removed, Indic digits folded, ignoring spaces, dots, dashes and brackets, after dates are taken out ("12-11-2026" is fine).
- **Order in the two doctor functions:** `doctor_owner_record` first, always.
- **Write limit** through `rate_limit_hit` (86,400 s). It counts saved texts; a refused attempt rolls back and does not count. Deleting never resets it.
- **Delete** needs only that the account wrote it, whatever its access to the family profile now.
- **Month** is computed in the database in Asia/Kolkata.
- **Alerts and counts** leave out the caller's own records. The doctor's name goes in the existing `shop_name` column.
- **Audit viewer:** both action lists, the actor mask and the `p_actor` exclusion.

### 11.4 Web

- Reviews have their own cached read (`revalidate 30, expire 60`, tag per doctor). The patient's own delete expires the tag at once; a staff decision shows within about a minute.
- **Save intent** (`acx:save-doctor` in `sessionStorage`): the doctor and the time, 15 minutes. Cleared when the panel closes without a sign-in, and when a page loads and finds nobody signed in (an abandoned Google sign-in), so it cannot act for the next person. Removed before the save is sent. "Saved" is said only after the server confirms; `limit_reached`, `not_found` and failure each have a message, and the button works again.
- Undo is offered for listed doctors only: an unlisted one cannot be saved again.

### 11.5 Admin

One `ALERT_PERMISSIONS` list for the bell and `/alerts`, matching the database. Alert links: `/reviews?tab=pending` and `/reviews?tab=reported`.

### 11.6 Existing tests that pin lists

`08_function_grants` (service-role `directory_%`), `10_staff` (Super Admin's permissions), `packages/core/src/staff.test.ts` (reads later permission inserts too), `apps/partner/src/portal/nav.test.ts`, `alerts.test.ts`, `nav.test.ts`. They are extended with the new entries, never loosened.

## 12. Built (2026-12-31)

Database: `20261231090000_dp4a_saved_doctors.sql`, `20261231090100_dp4b_doctor_reviews.sql`, tests `50_dp4_*` and `51_dp4_*`. Web: `features/saved-doctors`, `features/reviews`, `features/directory/doctor/reviews.tsx`, `/account/saved-doctors`, `#review` on the visit page. Admin: `features/reviews`, `/reviews`. Partner: `features/doctor-reviews`, `doctor/reviews`. Browser tests: `e2e-auth/saved-doctors.spec.ts`, `e2e-auth/reviews.spec.ts`, admin `reviews.spec.ts`, and the DP4 part of the partner C7a journey.

Still open: the account-erasure process does not exist yet and must call `purge_account_saved_and_reviews`; HCQ approves the review policy and the warning text; Hindi review.
