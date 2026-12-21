# C7b-2: booking notices and flagging

Status: rev 2 (2026-12-12), review applied (§6 is the build contract and wins over §2-§5); built and tested locally; migrations pushed to xPress 2026-12-12 (owner approved). Second slice of C7b (C7b-1: `clinic-c7b1-front-desk-and-reschedule.md`).
PC D6/G17 (a link that ends or a suspension flags existing bookings; HCQ is alerted), Q-C7.6 default (in-app only
until SMS DLT registration), hard rule: no health data or personal data in notification text or rows.

## 1. Goal
Everyone involved in a visit learns about changes inside the app. A clinic (all active members, including Clinic
Staff) and the doctor see a notice when a visit is booked, moved or cancelled by someone else. A patient sees a
notice when the clinic or doctor cancels, or when their visit needs attention. When a doctor-clinic link ends or
the clinic or doctor is suspended, every upcoming visit it affects is flagged: the patient, the clinic and the
doctor are told, and HCQ sees the flagged visits first in its Appointments list.

Non-goals: SMS, email, WhatsApp; automatic refunds or rebooking (C8); push notifications.

## 2. Data
- **`patient_notifications`** (RLS on, select policy through the account only, no grants; reads by definer
  functions): `id`, `account_id` (the account that booked), `appointment_id`, `kind` (`cancelled_by_clinic`,
  `cancelled_by_doctor`, `needs_attention`), `read_at`, `created_at`. No text, no names.
- **Partner notices** reuse `partner_notifications` (one row per recipient user): new kinds `appointment_booked`,
  `appointment_moved`, `appointment_cancelled`, `appointment_attention` (own enum migration); params gain
  `reference` (`^APT-[A-Z2-9]{8}$`) next to `change_kind` (validator replaced). The workspace is the partner
  record (clinic or doctor). No patient names in rows; the app shows the reference and time by reading the
  appointment through the member's own access.
- **Flag:** `appointments.attention_at` (set once when a visit is first flagged; cleared never). The live
  `needs_attention` rule (C7a) stays the source of truth for lists.

## 3. Rules
- **Fan-out** (one internal function, called from the C7a/C7b-1 write paths, not triggers on the table):
  - booked (patient) → clinic members + doctor: `appointment_booked`;
  - moved (patient) → clinic members + doctor: `appointment_moved` (one notice, reference of the new visit);
  - cancelled by the patient → clinic members + doctor: `appointment_cancelled`;
  - cancelled by the clinic → doctor `appointment_cancelled`, patient `cancelled_by_clinic`;
  - cancelled by the doctor → clinic members `appointment_cancelled`, patient `cancelled_by_doctor`;
  - arrived / completed / no-show → nobody.
- **Flagging:** when a link becomes `ended` (C4 end by either side or HCQ), and when a clinic's or doctor's
  application becomes `suspended`, every `confirmed` visit of that link/party starting in the future gets
  `attention_at` (if null) and notices: patient `needs_attention`, clinic members and doctor
  `appointment_attention`. Implemented by `appointment_flag_for_link(link)` / `appointment_flag_for_party(partner)`
  called from `end_clinic_doctor_link`, `admin_end_clinic_doctor_link` (replaced) and an AFTER UPDATE trigger on
  `partner_applications` when the status changes to `suspended`.
- **Reads:** `my_patient_notifications()` (latest 50 for the caller's account: kind, created_at, read_at and the
  appointment's reference, doctor and clinic names, starts_at) and `mark_patient_notifications_read(p_ids)`;
  `my_workspace_notifications(p_workspace)` (clinic members incl. staff, or the doctor) and
  `mark_workspace_notifications_read(p_workspace, p_ids)`; shop reads unchanged.
- **HCQ:** `admin_appointment_list` (replaced) orders flagged upcoming visits first and accepts
  `p_status = 'attention'`.

## 4. Apps
- **Web:** an "Updates" list at the top of My appointments (unread first; "Mark as read"), and a dot on the
  header "My appointments" link when there are unread notices. en + hi.
- **Partner:** the Notifications page for real clinic and doctor workspaces lists these notices (reference, time,
  what happened) with Mark all read; the bell count includes them.
- **Admin:** an "Needs attention" filter on Clinics → Appointments.

## 5. Tests
pgTAP `38_c7b2_notices.test.sql`: each fan-out case; nobody notified for status marks; link end and suspension
flag only future confirmed visits and notify the three parties once; notices hold no names or phones; each reader
sees only their own; staff (Clinic Staff) see clinic notices; admin list attention first; grants. Journeys: clinic
cancels → the patient sees the update; doctor sees a booked notice.

## 6. Review decisions (rev 2)
- **Migrations:** `20261212170000_c7b2_enums.sql` (the four partner kinds, own migration first), then
  `20261212170100_c7b2_notices.sql`.
- **One notice per event (blocker):** the booked/moved fan-out runs inside `appointment_book_internal` right after
  the INSERT only (`appointment.booked` → `appointment_booked`; `appointment.rescheduled` → `appointment_moved`);
  the double-click return path and the `rescheduled` cancellation never notify. Cancel fan-out runs in
  `cancel_my_appointment` and `appointment_transition` (status `cancelled` only, by side); `hcq` cancellation is
  out of scope. pgTAP: one move = exactly one row per recipient.
- **Suspended party (blocker):** on a party's suspension only the other side and the patients are notified (a
  suspended party cannot read notices until restored; no rows are written for it).
- **Once:** notices for flagging are sent only for the rows returned by `update appointments set attention_at =
  now() where ... and attention_at is null returning ...`.
- **Locks:** the flag functions take `partner_lock` on each affected doctor (id order) before scanning, matching
  the booking path (doctor lock), so no booking slips past.
- **Recipients:** clinic = distinct active `partner_members.user_id` (owner row included; Clinic Staff included);
  doctor = `partners.owner_user_id`; patient = `appointments.booked_by`. Set-based `insert ... select distinct`.
  Readers show a member only notices created since their current membership began (`responded_at`/`created_at`
  of the active row).
- **Readers:** `my_workspace_notifications(p_workspace)` (clinic members incl. staff via `clinic_member_access`
  with the three roles, or the doctor via `doctor_owner_record`) joins the appointment by reference inside the
  function and returns `{id, kind, created_at, read_at, reference, starts_at, status}`; latest 50.
  `mark_workspace_notifications_read(p_workspace, p_ids)`. `my_patient_notifications()` returns `{id, kind,
  created_at, read_at, reference, starts_at, doctor_name, clinic_name}` only while the appointment's profile is in
  `actable_profile_ids('read')`; `mark_patient_notifications_read(p_ids)`; `my_patient_unread_count()`.
- **Validator:** allowed keys `change_kind`, `reference`; `reference` (`^APT-[A-Z2-9]{8}$`) required for the
  `appointment_*` kinds and forbidden otherwise; `change_kind` forbidden on appointment kinds; existing rows and
  kinds keep passing. Shop readers filter by shop `partner_id`, so deployed apps are unaffected.
- **Patient table:** `kind` check (`cancelled_by_clinic`, `cancelled_by_doctor`, `needs_attention`); FKs on delete
  restrict; index `(account_id, created_at desc)`; select policy `account_id = auth.uid()`; no grants.
- **HCQ:** `admin_appointment_list` applies the attention ordering before the limit; `p_status = 'attention'` =
  future, active, and (`attention_at` set or the live rule).
- **Trigger:** `after update of status on partner_applications ... when (old.status is distinct from new.status
  and new.status = 'suspended')`, partner by `application_id`, clinic vs doctor branch.
- **Web:** the Updates list on My appointments; the unread dot on the mobile bottom-nav "Appointments" item and
  the account menu's "My appointments" entry, loaded inside the authenticated dynamic part only.
- **Non-goals:** visits switched off, profile paused and other live-rule changes show the live flag only (no
  notice).

## 7. Build notes
- Web: the Updates list sits above the tabs on My appointments (Mark as read). The unread dot on navigation is
  deferred (the header has no appointments link; the list itself shows unread items).
- Partner: real clinic and doctor workspaces show booking notices on the Notifications page (Clinic Staff too).
  Admin: Clinics → Appointments has an "All / Needs attention" filter.
- `13_p1_legacy` now ignores the new `partner_applications_flag_suspended` trigger in its pin of older triggers.
- Test fixes: the web directory suite resets limits first, and its online-doctors check waits out the 60 s
  directory cache (an earlier spec file can cache the list before the suite's seed).
- Results: pgTAP 38 files / 1,853 tests (22 new); partner journeys 44; admin journeys 36; web sign-in e2e 59 (the
  booking journey now checks the patient's Updates after a clinic cancellation); smoke partner 13, admin 10, web
  121; lint, typecheck (uncached), unit clean.
