# C7b-1: front desk (Clinic Staff) and rescheduling

Status: rev 2 (2026-12-12), review applied (§6 is the build contract and wins over §2-§5); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved in advance). C7b is split: **C7b-1** (this: a "Clinic Staff" front-desk role that
sees and updates appointments only; patients move a visit to another free time) and **C7b-2** (in-app
notifications for booking events; flagging appointments when a link ends or a party is suspended, with HCQ
alerts). HCQ List 2 defaults: Q-C7.5 one "Clinic Staff" role for bookings and arrival; Q-C7.3 HCQ base rule
(patients change or cancel up to 2 hours before). PC G6, D8 (no health data), Q-C3.3 (one login per person).

## 1. Goal
A clinic owner invites front-desk staff by email as **Clinic Staff**. A Clinic Staff member signs in with their
own login and sees only the clinic's Appointments page (today and the next 6 days: name, phone, time, doctor,
status) and can mark arrived, completed, no-show or cancel with a reason code; nothing else of the clinic
(profile, team, timings, doctors, documents). A patient can move a booked visit to another free time with the
same doctor at the same clinic, up to the same notice as cancelling.

## 2. Data
- `partner_members.role` gains `clinic_staff` (`partner_members_validate` replaced: invited by email like a clinic
  admin). No other table changes.
- `appointments.cancel_code` gains `rescheduled` (check replaced).

## 3. Rules
- **Invite:** `clinic_invite_staff(p_workspace, p_email, p_role 'clinic_admin'|'clinic_staff')` (owner only, same
  checks, caps and audit as `clinic_invite_member`, which stays for older builds). Accept, decline, cancel,
  remove: unchanged (role-agnostic). `leave_clinic` (replaced) also lets a Clinic Staff member leave.
- **Access:** `my_clinic_appointments` and `set_clinic_appointment_status` (replaced) accept roles owner,
  clinic_admin, **clinic_staff**. Every other clinic function keeps `owner`/`clinic_admin`, so Clinic Staff get
  `not_found` there. `clinic_team` (team list) is not visible to Clinic Staff. Audit side stays `clinic`.
- **Reschedule** `reschedule_my_appointment(p_id, p_new_starts_at, p_expected_fee_paise)` → `{id, reference,
  starts_at, fee_paise}`: signed in; the appointment belongs to a profile the caller can `book` (`not_found`),
  `confirmed` (`already_decided`), at least `patient_cancel_notice_minutes` before its start (`too_late`); the
  new start differs (`no_change`); then, in one transaction, the old row becomes `cancelled` with side `patient`
  and code `rescheduled`, and the booking runs exactly as `book_clinic_appointment` for the same profile, clinic
  and doctor (booking open, bookable, fee unchanged, free slot, caps, one per day, no overlap). Any refusal
  rolls the whole change back (the old visit stays). Audit `appointment.rescheduled` `{side: 'patient'}`.
- `my_appointments` adds `can_reschedule` (same as `can_cancel` and booking open).

## 4. Apps
- **Partner:** the team page's invite form gets a role choice (Clinic admin / Clinic staff) and the list shows the
  role. A Clinic Staff member's workspace shows only **Appointments** (and Help); any other clinic page redirects to
  Appointments; the dashboard lands on Appointments. The workspace switcher shows the role.
- **Web:** on My appointments, "Change time" (when `can_reschedule`) opens the booking page for the same clinic
  and doctor in change mode (`?change=<appointment id>`): the profile is fixed; Confirm moves the visit. Behind the
  same `clinicBooking` flag.
- en + hi.

## 5. Tests
pgTAP `37_c7b1_staff_reschedule.test.sql`: invite as clinic staff; staff reads and updates appointments; staff
refused on profile, team, timings, links, hours; staff leaves; removed staff loses access; reschedule moves the
visit, the old one cancelled as rescheduled; a refused reschedule keeps the old visit; too late; another account's
appointment `not_found`; same time `no_change`. Journeys: partner owner invites staff, staff accepts and marks a
visit arrived, staff sees no other page; web: patient changes the time.

## 6. Review decisions (rev 2)
- **Migration** `20261212160000_c7b1_staff_reschedule.sql`. Deploy: migration, then partner, admin and web.
  Old partner builds drop `clinic_staff` rows (fail closed); no Clinic Staff can be invited before the new partner
  build, and no reschedule happens before the new web build.
- **Least privilege (blocker):** functions that admitted any active member are narrowed to owner/clinic admin:
  `clinic_member_role` (replaced: ignores `clinic_staff`, so `my_listing_status`, `my_location_requests` and every
  `clinic_member_role(...)` check exclude staff), `partner_location_owner` (role filter) and
  `clinic_logo_readable` (role filter). Staff-side `own_record` checks (C2b, C4) stay role-agnostic (a staff member
  who is a clinic's Clinic Staff is `own_record` there; intended). `clinic_team_max` counts staff.
- **Staff window:** for `clinic_staff`, `my_clinic_appointments` accepts `p_from` from yesterday to today + 13 only
  (`invalid_field:from`).
- **Booking body (blocker):** `book_clinic_appointment`'s body moves into internal
  `appointment_book_internal(p_profile, p_clinic, p_doctor, p_starts_at, p_fee, p_idempotent, p_action,
  p_request)`; `book_clinic_appointment` calls it with idempotent = true, action `appointment.booked`.
- **Reschedule order:** `not_authenticated` → `p_new_starts_at` null (`invalid_field:starts_at`) → account advisory
  lock → the appointment `for update` among profiles the caller can `book` (`not_found`) → if `cancelled` with
  code `rescheduled` and the same profile has an active row with the same doctor at `p_new_starts_at`, return that
  row (double click), else not `confirmed` → `already_decided` → `too_late` → same start → `no_change` → cancel the
  old row (side `patient`, code `rescheduled`) → `appointment_book_internal(..., idempotent = false, action
  'appointment.rescheduled', request = old id)`; every refusal propagates (nothing is caught), so the old visit
  stays. One audit row per move (`appointment.rescheduled`, subject = the new visit). The new visit gets a new
  reference; `booked_by` and the phone snapshot are the caller's (intended). `patient_bookings_per_hour` counts
  reschedules (churn control).
- **`can_reschedule`** = `can_cancel` and booking open and `appointment_bookable(link)` and the profile is bookable
  by the caller.
- **Fixes:** `clinic_cancel_invite` audits the row's role. Admin clinic detail and partner team parsers accept
  `clinic_staff`. Partner and admin messages add `codes.rescheduled` (en/hi). The partner staff redirect covers
  every workspace page except Appointments and Help (including shared pages).
- **Fee wording:** "fee unchanged" means equal to the current fee shown on the change page.
- **Tests added:** staff refused by `my_listing_status`, `my_location_requests`, `request_location_change` and
  the logo storage helper; staff window; staff is `own_record` for HCQ decisions on their clinic; a reschedule
  onto an existing booking of the same doctor is refused and keeps the old visit; double click returns the new
  visit.

## 7. Build notes
- Partner: `PortalPage` takes `frontDeskAllowed` (Appointments and Help pages); every other workspace page redirects a
  Clinic Staff member to Appointments; the sidebar shows Appointments and Help only and the bottom bar is hidden.
  The team page's invite form has a role choice (`clinic_invite_staff`).
- Web: "Change time" on My appointments opens `/book/<clinic>/<doctor>?change=<id>`; the form is keyed by mode so
  a remembered "booked" state is not reused; the reschedule action does not revalidate (the page would re-check the
  moved visit and show not found).
- Results: pgTAP 37 files / 1,831 tests (28 new); partner journeys 44 (1 new: owner invites staff; staff land on
  Appointments and are sent back from other pages); admin 36; web sign-in e2e pass (booking journey now moves then
  cancels; failures in one long run were from the machine sleeping and passed on rerun); smoke partner 13, admin
  10, web 121 (port 3150); lint, typecheck (uncached), unit clean.
