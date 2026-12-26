# C7c: partner appointment list and detail page

Status: rev 2 (2026-12-26), review applied; approved by the owner 2026-12-26. Follows C7a (`clinic-c7a-at-clinic-booking.md`),
C7b-1 (`clinic-c7b1-front-desk-and-reschedule.md`), C7b-2 (`clinic-c7b2-booking-notices.md`) and BP0a
(`booking-bp0a.md`). Owner request 2026-12-26: "show appointments as entries, not cards; clicking one opens a detail
page with the full information; routes must be clear and consistent." Owner decisions: §9.

## 1. Goal
A clinic team (owner, clinic admins, clinic staff) and a doctor scan their visits as a compact list and open any
visit on its own page that shows everything they may know about it: when, who, where, fee and payment, what has
happened so far, and what they can do next.

Non-goals: new statuses or actions (the actions stay those of C7a/C7b-1/BP0a); notes or health data of any kind;
patient contact beyond what C7a allows; online consultations (OC1a); printing, export, search; linking a moved
visit to its earlier booking (needs a `rescheduled_from` column, planned with OC1a; see §5.5). Reads are never
gated by `clinicBooking` or `booking_open()` (C7a §7: reads and outcomes are never gated). No new notices, so the
one-dispatcher rule (payments-and-mobile-rules §10.4) is not touched.

## 2. Today (what exists)
- Clinic: `/w/<ws>/clinic/appointments` shows today and the next 6 days as one card per day with buttons in each
  visit (`AppointmentsList`; data `my_clinic_appointments(p_workspace, p_from, p_days)`). Clinic staff may only ask
  for `p_from` between today-1 and today+13 (c7b1 migration 20261212160000:238-243).
- Doctor: `/w/<ws>/doctor/consultations`, same component, `my_doctor_appointments`.
- Both read `appointment_partner_rows(p_clinic, p_doctor, p_from, p_days)` (bp0a 20261225120000:280-320):
  `p_from` within today-30..today+60, `p_days` 1..14, an unordered `limit 500`. It returns reference, patient name
  (masked to "Patient" while the booking account has a pending deletion request), phone (only while the visit
  started less than `appointment_phone_days` ago, default 7), doctor, clinic, start/end, fee, status, cancel
  side/code, `needs_attention` (live rule: active, future, slot no longer valid) and the BP0a `can_*` keys.
- Notices (C7b-2) carry `params.reference` for the `appointment_*` kinds only; `my_workspace_notifications`
  returns the reference; `mark_workspace_notifications_read(p_workspace, p_ids uuid[])` marks up to 100 of the
  caller's own notices.
- Audit (`audit_log`, `subject_type = 'appointment'`, `subject_id`, index `audit_log_subject_created_idx`): actions
  `appointment.booked`, `appointment.rescheduled` (on the NEW visit), `appointment.checked_in`, `.completed`,
  `.no_show`, `.cancelled`; `metadata.side` is always `patient`, `clinic` or `doctor` (no code path writes `hcq`).
  The cancel code is not in the audit row (it is `appointments.cancel_code`). A reschedule cancels the old visit
  with `cancel_code = 'rescheduled'` and writes no audit row for it. Flagging (`attention_at`) writes no audit row.
  `metadata.request_id` comes from a client header and is never trusted or returned.

## 3. Routes (one pattern for both sides)
| Page | Clinic | Doctor |
|---|---|---|
| List | `/w/<ws>/clinic/appointments` | `/w/<ws>/doctor/consultations` |
| Detail | `/w/<ws>/clinic/appointments/<reference>` | `/w/<ws>/doctor/consultations/<reference>` |

- `<reference>` is the visit reference (`APT-XXXXXXXX`). The page trims and upper-cases it and checks
  `^APT-[A-Z2-9]{8}$` before any database call; a bad value is `notFound()` with no RPC.
- List views are query parameters on the same route: `?view=upcoming` (default), `?view=past`, `?view=cancelled`.
  An unknown view falls back to `upcoming`. `?from=YYYY-MM-DD` applies to Upcoming only (Previous week / Next week),
  clamped by the page to the caller's window (§6.1); other values are ignored.
- Row links and the detail page's Back link carry `?view=` (and `from` for Upcoming), so Back returns to the same
  list; the user never jumps to another section. One helper builds every link (§7).
- Breadcrumb: Partner portal / Appointments / APT-XXXXXXXX (doctor: Partner portal / Consultations /
  APT-XXXXXXXX). TopBar today builds two levels from the pathname (top-bar.tsx:56-101); it gains one rule: when the
  path is a list path followed by a reference segment, the list crumb becomes a link and the reference is the last
  crumb. The doctor list's page title becomes "Consultations" to match its menu item.
- Not found: a detail reference the caller cannot read (unknown, another workspace, outside the caller's window,
  suspended party) shows an in-shell page "This visit is not available" with a link back to the list. The same page
  answers a notice link to a visit the caller can no longer open (payments-and-mobile-rules §10.3).
- Highlighting stays on Appointments/Consultations through the existing path-prefix rule (`portal/nav.ts`
  `activeItem`). Only the clinic detail page sets `frontDeskAllowed` (staff may open visits in their window).
- Sample workspaces: the `[reference]` pages call `notFound()` for `ws.sample` before any database call; sample
  list rows do not link.

## 4. List (entries, not cards)
- Grouped under day headings (Today, Tomorrow, then "Sunday, 27 Dec"). Each visit is one row and the whole row is
  the link (one tab stop, 44 px minimum): `11:00 AM · patient name · Dr name (clinic side) or clinic name (doctor
  side) · status · APT-XXXXXXXX`, plus "Needs attention" when the live rule says so.
- At 360 px a row stacks into two lines (time + status; name + reference); nothing scrolls sideways.
- No buttons in rows: every action is on the detail page (owner decision 4).
- Tabs: Upcoming / Past / Cancelled (links that set `?view=`). Clinic staff see the Upcoming tab only.
- Views (the database decides; §6.1):
  - Upcoming: visits starting from 00:00 IST on `from` (default today) for 7 days, every status except
    `cancelled`, earliest first.
  - Past: visits that started in the 30 days before today (today excluded; today is in Upcoming), every status except
    `cancelled`, newest first.
  - Cancelled: `cancelled` visits whose cancel code is not `rescheduled` (a move is shown on the new visit), starting
    between today-30 and today+60, newest start first.
- Empty states: "No visits in these 7 days.", "No visits in the last 30 days.", "No cancelled visits."

## 5. Detail page
Sections, top to bottom (en + hi; no health data; status labels are the existing ones: Booked, Arrived, Completed,
No-show, Cancelled):
1. **Header:** patient name (or "Patient" while the account is being deleted), status, reference with a copy button,
   and the existing "Needs attention" notice when the live rule says so (same rule and copy as the list).
2. **When and where:** date, start-end time (IST), duration; doctor name and speciality (clinic side) or clinic name
   and address (doctor side).
3. **Patient:** name; phone as a `tel:` link only when the database returns one (inside the phone window), else
   "The patient's phone is shown only for recent visits." No family or account details.
4. **Fee and payment:** fee in rupees; payment: "Pay at the clinic" (the only mode today). Nothing about refunds.
5. **What happened:** events in time order, each with a side label written from the viewer's point of view
   ("by the patient", "by your clinic" / "by the clinic", "by you" / "by the doctor"):
   - `appointment.booked` → "Booked"; `appointment.rescheduled` → "Moved to this time" (this visit replaced an
     earlier booking; no link back, see §1);
   - `appointment.checked_in` → "Arrived"; `.completed` → "Completed"; `.no_show` → "No-show";
     `.cancelled` → "Cancelled" plus the cancel-code text from the visit row;
   - for a visit with `cancel_code = 'rescheduled'` (no audit row), one closing event "Moved to a new time" at
     `status_changed_at`, side from `cancelled_side`;
   - any other action is dropped (fixed allow-list). Patient-side events show the date only (not the time), and while
     the account is being deleted they collapse to "Booked" with no date.
6. **Actions:** the same buttons, rules and server actions as today, shown from the `can_*` keys only: Arrived,
   Completed, No-show, Cancel with a reason (confirm dialog). After an action the page refreshes in place.
7. **Back** to the list view the user came from.

When the page shows a visit that has unread notices for the caller, it marks them read (owner decision 3), as in §6.3.

## 6. Data
### 6.1 Readers (functions only; no table changes)
- **Internal helpers** (`language sql stable`, revoked from every API role):
  - `appointment_partner_row(a public.appointments)`: builds the row object exactly as `appointment_partner_rows`
    does today (same keys, masking and `can_*`), used by the list and the detail so they cannot drift.
  - `appointment_partner_window(p_role text)`: returns the readable range of start dates: everyone today-30 ..
    today+60; `clinic_staff` today-1 .. today+13 (the C7b-1 window).
- **`appointment_partner_rows`** is replaced (CREATE OR REPLACE) to call `appointment_partner_row`; its signature,
  keys, `p_days ≤ 14` check and behaviour are unchanged for the deployed app. A new pgTAP test pins its sorted
  `jsonb_object_keys` before and after.
- **`my_workspace_appointment_list(p_workspace uuid, p_view text, p_from date) returns jsonb`**: access as the list
  functions (clinic member with owner/clinic_admin/clinic_staff via `clinic_member_access`, or the doctor via
  `doctor_owner_record`), then the view rules of §4 in SQL with `order by` before `limit 300`, restricted to the
  caller's window; `clinic_staff` may ask only for `upcoming`. After access, a bad view or `from` raises
  `invalid_field:view` / `invalid_field:from` (the role matrix in `40_c10a` treats only `not_found` as "no access").
  Returns `{view, from, role, truncated, rows[]}`
  (`role`: `owner|clinic_admin|clinic_staff|doctor`, so the app hides tabs from the database's answer). Any
  invalid input after access → `not_found`.
- **`my_workspace_appointment(p_workspace uuid, p_reference text) returns jsonb`**: access first, then the
  reference format, then the visit (same party, inside the caller's window), else `not_found` for every failure.
  A malformed reference after access raises `invalid_field:reference`; an unknown visit, another party's visit or one
  outside the window raises `not_found`. The app treats both as "This visit is not available". The caller's role is
  read from their active membership (`clinic_member_role` never answers `clinic_staff`).
  Returns the row object plus:

  | key | type | source |
  |---|---|---|
  | `created_on` | date (IST) | `appointments.created_at`, date only |
  | `payment_mode` | text | `appointments.payment_mode` (`pay_at_clinic`) |
  | `doctor.speciality` | text or null | doctor application `type_details->>'speciality'` |
  | `clinic.address` | text | `concat_ws(', ', address_line1, address_line2, city, pincode)` as in `my_appointments` |
  | `role` | text | as above |
  | `history` | array of `{event, on, at, side, code}` | §5.5; `at` null for patient-side events; no actor ids, no request ids |
  | `unread_notice_ids` | uuid[] | the caller's unread `partner_notifications` with `user_id = auth.uid()`, `partner_id` = this workspace's party, `kind` in the `appointment_*` kinds, `params->>'reference'` = this reference |

- Grants for both new functions: `revoke all … from public, anon, authenticated, service_role; grant execute … to
  authenticated`, with a `comment on function`. Both join the role matrix in `40_c10a_lifecycle.test.sql`. A
  suspended or non-approved party gets `not_found` (existing helpers); a paused or closed clinic keeps read access.

### 6.2 List data in the app
- Both list pages call `my_workspace_appointment_list` (one call per view; owner decision 2 is met by this reader,
  without raising the 14-day cap of the existing functions). `truncated: true` shows "Showing the first 300 visits."
- `loadPartnerAppointments` stays for nothing else and is removed with its old call sites in the same change.

### 6.3 Marking notices read
- The detail RPC returns `unread_notice_ids`. Only when it is not empty, the page mounts a small client component
  whose effect calls a server action once (guarded by a ref, because development runs effects twice). The action
  checks the partner session (`requireActionState`), validates the workspace id and ids with zod, and calls the
  existing `mark_workspace_notifications_read(p_workspace, p_ids)` (caller-scoped, up to 100 ids). Then it
  revalidates the workspace layout and the client calls `router.refresh()`, so the bell and the sidebar badges drop.
- Nothing is written during render, so link prefetching never marks anything read.

### 6.4 Migration, rollout, rollback
- One migration with the helpers, the replaced `appointment_partner_rows` and the two new functions. No table or
  policy changes.
- Order (payments-and-mobile-rules §10.7): migrate, then deploy the partner app. The deployed app keeps working
  because the existing functions keep their signatures and shapes.
- Rollback is a new migration that restores the BP0a body of `appointment_partner_rows` and revokes the new
  functions (forward-only migrations, SUPABASE.md §14); the app is rolled back first.
- Pushed to xPress only after the owner approves the dry run.

## 7. App (partner)
- `features/appointments`:
  - `appointmentHref(ws, side, reference, view?, from?)`: the one link builder (rows, Back, notices);
  - `AppointmentRows` (list) and `AppointmentDetail` (detail body);
  - `AppointmentActions` (moved out of `AppointmentsList`, same server actions);
  - `MarkNoticesRead` (client, §6.3);
  - `data.ts`: `loadAppointmentList`, `loadAppointmentDetail` with typed parsers; `invalid_field:*` and `not_found`
    map to "not available", anything else to `GateUnavailableError`.
- Pages: `clinic/appointments/page.tsx` and `doctor/consultations/page.tsx` (rewritten for views),
  `clinic/appointments/[reference]/page.tsx` and `doctor/consultations/[reference]/page.tsx`, plus a shared
  "This visit is not available" body.
- Notifications page: appointment notices (kinds `appointment_*`) become links through `appointmentHref`; the page
  passes the workspace side to `WorkspaceNotices`. Other kinds stay plain.
- TopBar: the reference crumb (§3).
- Copy: `pageIntro` drops "Patients pay securely online" until PAY1 ("Times in IST. Patients pay at the clinic.").
- Files: one migration; `supabase/tests/45_c7c_appointment_detail.test.sql`; the `40_c10a` matrix; `pnpm db:types`;
  the feature files above; four pages; notifications page; top-bar; `en.json` and `hi.json`; partner journeys
  (`portal.spec.ts` rows in C7a/C7b-1 switch from row buttons to the detail page; the "No appointments in the next
  7 days." expectation changes to the new copy); `appointments-list.test.tsx` replaced by row and detail tests.

### Phases
1. Database: migration + pgTAP (red first for the new functions, the pinned shape green before and after).
2. Partner: list views, detail page, actions, mark-read, notices links, breadcrumb, copy, unit tests.
3. Journeys, full gate, then the dry run for the owner.

## 8. Tests
- pgTAP: access (owner, clinic_admin, clinic_staff, doctor allowed; another clinic, another doctor, a removed member
  → `not_found`; anon → permission denied); staff outside today-1..today+13 → `not_found` and staff views other than
  upcoming → `not_found`; a 31-day-old visit → `not_found`; masking parity with the list (pending deletion, phone
  window); history order, labels, sides, the rescheduled closing event, no actor or request ids, patient-side `at`
  null; `unread_notice_ids` holds only the caller's notices of this workspace and reference (not another member's,
  not the same user's other workspace); view rules (past excludes today and cancelled; cancelled excludes
  rescheduled); order before limit and `truncated`; `appointment_partner_rows` keys unchanged; role matrix.
- Unit: `appointmentHref`; reference normalising; one link per row and no buttons; detail sections per status; actions
  from `can_*` only; history labels per viewer side; `MarkNoticesRead` calls once; parsers fail closed.
- Journeys (partner): list → detail → Arrived → Completed with both in history; Back returns to the same view; a
  doctor opens the same visit from Consultations; a notice link opens the detail and the badges clear; front-desk
  staff open a visit and see only Upcoming; an unknown and a malformed reference show "This visit is not available"
  (no RPC for the malformed one); Hindi render; 360 px; axe on all three views, the detail and the not-available page.

## 9. Owner decisions (2026-12-26)
1. The visit reference is in the URL.
2. The Past tab covers 30 days in one request (met by the new list reader; the existing 14-day cap is unchanged).
3. Opening a visit marks its unread notices read (§6.3).
4. Actions are only on the detail page.

## 10. Review log
- rev 1: draft; owner accepted the four recommendations.
- rev 2.1 (build): invalid input after access is `invalid_field:*`, not `not_found`, so the role matrix still sees
  access; the role comes from the membership row.
- rev 2: goldfish review (6 High, 9 Medium, 8 Low) applied: reschedule history from the visit row, exact audit
  action map and viewer-side labels, the C7b-1 staff window and a 30/60-day window on every read, input validated in
  the page and `not_found` after access, mark-read through a mounted client action reusing the existing function,
  one list reader with ordered limits and the role answer, `booked_for_other` and `attention_reason` dropped,
  patient-side times reduced to dates, notice links for appointment kinds only, breadcrumb mechanism, doctor title,
  anon expectation, forward-only rollback and deploy order, file list and phases, sample and lifecycle rules.
