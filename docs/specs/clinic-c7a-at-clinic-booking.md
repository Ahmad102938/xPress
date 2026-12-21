# C7a: booking a visit at a clinic (pay at the clinic), behind a switch

Status: rev 2 (2026-12-12), review applied (§6 is the build contract and wins over §2-§5); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved). Booking stays closed (clinic_booking_open = 0, flag off). Phase C7 of `docs/specs/clinic-discovery.md` is split: **C7a**
(this: appointments table, booking from the patient site, patient cancellation, clinic and doctor appointment
lists with check-in / completed / no-show / cancel, HCQ read-only list, all behind a switch) and **C7b** (front
desk "Clinic Staff" role, reschedule, notifications, flagging bookings when a link ends or a party is suspended
with HCQ alerts). Online consultations are C9. PC §3, §8 (booking steps), D7 (no double booking), D8 (health
records only for the treating doctor and patient), G4 (pay at clinic first), G7, G8 (family bookings). HCQ List 2
defaults: Q-C7.1 pay at clinic, Q-C7.2 clinics see name, phone, time, mode, status (no reason or symptoms), Q-C7.3
HCQ base rule (patients cancel up to 2 hours before), Q-C7.7 family members through the account's profiles.

## 1. Goal
A signed-in patient books a visit with a linked doctor at a clinic, for themselves or a family profile, picking a
free time; payment happens at the clinic. The patient sees and can cancel their appointments. The clinic and the
doctor see the day's appointments (name, phone, time, status) and mark arrival, completion or no-show, or cancel
with a reason code. Nothing is bookable until HCQ turns booking on (web flag `clinicBooking` **and** the database
setting `clinic_booking_open`, both off by default).

Non-goals: online payment, refunds, reschedule (cancel and book again), notifications, front desk role, online
consultations, prescriptions or any health data, walk-in tokens.

## 2. Data
- **`appointments`** (RLS on, no grants): `id`, `reference` (`APT-` + 8 of `A-Z2-9`, unique), `patient_profile_id`,
  `booked_by` (auth user), `patient_name` and `patient_phone` (snapshot at booking: the profile's name; the
  dependent's contact phone, else the account's confirmed phone; nullable), `doctor_id`, `clinic_id`, `link_id`,
  `starts_at`, `ends_at`, `buffer_minutes`, `fee_paise`, `fee_id` (→ `doctor_fees`), `payment_mode`
  (`pay_at_clinic`), `status` (`confirmed` | `checked_in` | `completed` | `no_show` | `cancelled`),
  `cancelled_side` (`patient` | `clinic` | `doctor`), `cancel_code` (`patient_request` | `doctor_unavailable` |
  `clinic_closed` | `other`), `status_changed_by`, `status_changed_at`, `created_at`. No free text anywhere
  (Q-C7.2, D8). Index `(doctor_id, starts_at)` where status in (`confirmed`, `checked_in`); `(clinic_id,
  starts_at)`; `(patient_profile_id, starts_at)`; `(booked_by, created_at)`.
- **No double booking (D7):** every insert runs under `partner_lock(doctor)` and refuses an overlap with the
  doctor's `confirmed`/`checked_in` appointments (range `[starts_at, ends_at + buffer)`), in any place. (An
  exclusion constraint would need the `btree_gist` extension; not added in C7a.)
- Settings: `clinic_booking_open` (0), `patient_cancel_notice_minutes` (120), `patient_max_upcoming` (6 per
  account), `patient_bookings_per_hour` (10), `booking_horizon_days` (14).
- `doctor_free_slots(doctor, link, from, days)` = `doctor_slots` minus overlapping active appointments.

## 3. Rules
- **Book** `book_clinic_appointment(p_profile, p_clinic_reference, p_doctor_reference, p_starts_at)` →
  `{id, reference, starts_at, fee_paise}`. Order: signed in (`not_authenticated`) → `clinic_booking_open`
  (`booking_closed`) → the profile is bookable by the caller (`actable_profile_ids('book')`, else `not_found`) →
  the active link of that clinic and doctor, both listed, link live, visits on (`not_found`) → doctor
  `booking_enabled` and Verified-or-Registered rules as C3b-1 (`not_bookable`) → current fee set and within
  limits (`not_bookable`) → `partner_lock(doctor)` → the start is a free slot (`doctor_slot_ok` and no overlapping
  appointment: `slot_taken`) → caps: per hour (`rate_limited`), upcoming per account (`limit_reached`), one per
  profile per doctor per IST day (`already_booked`) → insert with snapshots, audit `appointment.booked`
  `{side: 'patient'}`.
- **Patient cancel** `cancel_my_appointment(p_id)`: an appointment of a profile the caller can `read`
  (`not_found`), `confirmed` (`already_decided`), at least `patient_cancel_notice_minutes` before start
  (`too_late`) → `cancelled`, side `patient`, code `patient_request`.
- **Clinic** (owner/admin via `clinic_member_lock`) `set_clinic_appointment_status(p_workspace, p_id, p_status,
  p_code)`: `checked_in` (from `confirmed`, from 60 minutes before start until the end of that IST day),
  `completed` (from `checked_in`), `no_show` (from `confirmed`, after the start), `cancelled` (from `confirmed`,
  code `doctor_unavailable` | `clinic_closed` | `patient_request` | `other`). Wrong transition →
  `invalid_transition`. **Doctor** `set_doctor_appointment_status(p_workspace, p_id, p_status, p_code)`: same
  transitions for their own appointments, cancel code `doctor_unavailable` or `other`.
- Audit `appointment.<status>` with `{side}`; subject = the appointment; no names or phones in audit rows.
- **Reads:** `my_appointments(p_tab 'upcoming'|'past'|'cancelled')` (profiles the caller can `read`):
  `{id, reference, patient_name, doctor: {reference, name, speciality}, clinic: {reference, name, address},
  starts_at, ends_at, fee_paise, payment_mode, status, cancelled_side, cancel_code, can_cancel}`;
  `my_clinic_appointments(p_workspace, p_from, p_days)` and `my_doctor_appointments(p_workspace, p_from,
  p_days)`: `{id, reference, patient_name, patient_phone, doctor or clinic name, starts_at, ends_at, status,
  needs_attention (link no longer live or doctor on leave that day)}`; `admin_appointment_list(p_status,
  p_partner)` (`partner.clinic.read` or `partner.doctor.read`): reference, clinic, doctor, times, status,
  needs_attention; **no patient name or phone**.
- **Public free times:** `directory_free_slots(p_clinic_reference, p_doctor_reference, p_from, p_days)`
  (service_role only): `[]` unless the same bookability checks as Book pass; else free slots
  `{starts_at, ends_at}` and `fee_paise`.

## 4. Apps
- **Web** (flag `clinicBooking`, off): on the clinic page each doctor card gets "Book a visit" →
  `/book/<clinic ref>/<doctor ref>` (signed-in, `requirePatient`): choose profile (self or family), day (next 7),
  time; review (clinic, doctor, time, fee, "Pay at the clinic", the 2-hour cancellation rule) → Confirm →
  success with the reference. `/appointments` lists real appointments per tab with Cancel (confirm dialog).
  Flag off: no Book buttons, `/book/*` returns 404, the appointments page keeps its empty states.
- **Partner clinic Appointments page** (real): today and the next 6 days, per day: time, patient name, phone,
  doctor, status; actions Arrived, Completed, No-show, Cancel (reason code). **Doctor Consultations page**: the
  same for the doctor's own appointments.
- **Admin:** an "Appointments" tab under Clinics, read-only, no patient details.
- en + hi.

## 5. Tests
pgTAP `36_c7a_booking.test.sql`: booking closed; profile not the caller's; link not live / visits off / not
listed / booking switch off / no fee → refused; a slot that is not free; double booking across two clinics
refused; caps; snapshots; patient cancel before and after the notice; clinic and doctor transitions and wrong
ones; clinic sees name and phone, staff do not; free slots exclude booked times; audit rows carry no personal
data; grants. Web: flag off hides booking; journey (flag and setting on in the test build): book, see it, cancel.
Partner journey: clinic marks arrived and completed.

## 6. Review decisions (rev 2)
- **Migration** `20261212150000_c7a_booking.sql`; web flag `clinicBooking` (`FLAG_CLINIC_BOOKING`, default false).
- **No double booking at database level (blocker, PC hard rule):** a BEFORE INSERT OR UPDATE OF (status,
  starts_at, ends_at, doctor_id) trigger on `appointments` takes `partner_lock(new.doctor_id)` and raises
  `slot_taken` when the new active row's `[starts_at, ends_at + buffer)` overlaps another active row of the same
  doctor (`[s', e' + b')`), any place. "Active" comes from one helper `appointment_active(status)` (`confirmed`,
  `checked_in`; C8 adds held/pending). This replaces B2's `btree_gist` exclusion constraint (no new extension).
  Also refused: the same profile with an overlapping active appointment with any doctor (`overlaps_own`).
- **Book order (blocker):** signed in → `clinic_booking_open` (`booking_closed`) → profile `book` (`not_found`)
  → references `^CLN-`/`^DOC-[A-Z2-9]{6}$` (`not_found`) → `starts_at` not null, after now + notice and before now
  + `booking_horizon_days` (`invalid_field:starts_at`) → `pg_advisory_xact_lock` on the account → caps (hourly
  counts all bookings incl. cancelled: `rate_limited`; upcoming: `limit_reached`) → `partner_lock(doctor)` →
  bookability (`appointment_bookable(link)`: link active and live, both listed, visits on, mode, `booking_enabled`;
  else `not_bookable`) → fee in limits (`not_bookable`) and equal to `p_expected_fee_paise` (`fee_changed`) →
  `doctor_slot_ok` (`slot_taken`) → one per profile per doctor per IST day: an existing one with the **same
  start** is returned (double click), another → `already_booked` → `overlaps_own` → insert (trigger re-checks),
  audit. `buffer_minutes` = `doctor_slot_buffer_minutes` at booking. `APT-` references retry on collision.
- **Transitions (blocker):** every change reads the row `for update` after the access check and re-checks the
  status. Windows (IST): `checked_in` from 60 min before start to end of that day; `completed` from `confirmed` or
  `checked_in`, from the start until 7 days after; `no_show` from `confirmed`, from the start until 7 days after;
  clinic/doctor `cancelled` only before the start; patient cancel up to `patient_cancel_notice_minutes` before.
  `cancelled_side` includes `hcq` (C7b uses it).
- **Switch semantics (blocker):** the web flag hides only the Book buttons and `/book/*`; `/appointments`
  always shows real rows. `clinic_booking_open` gates only Book and `directory_free_slots`, never cancel, status
  changes or reads. HCQ turns it on/off with `admin_set_clinic_booking_open(p_open)` (`settings.manage`,
  Super Admin; audited `staff.setting_changed`); an admin Settings card shows it.
- **Privacy:** partner reads limited to `p_from >= today - 30` and `p_days <= 14`; the phone is hidden 7 days
  after the visit (`appointment_phone_days`); retention of snapshots is TODO_HCQ; when the booking account asks
  for deletion, reads show the name as "Patient" and no phone. `appointment.*` audit rows are **not** shown in the
  staff audit viewer (patient events; the viewer says "no patient events"). Audit of partner list reads moves to
  C10 (risk 12).
- **needs_attention** = `appointment_slot_valid(appointment)` false: the doctor's timings, clinic hours, closures,
  leave, link live, visits and listing no longer offer that start (ignoring notice and other bookings). C7b
  flagging reuses it.
- **Reuse:** `appointment_bookable` is used by Book, `directory_free_slots` and `needs_attention`.
- **Tests:** concurrency is covered by the trigger test in one session (a second insert overlapping is refused
  even when written directly); a parallel two-session check is added to the partner journey helpers only if
  cheap (otherwise noted).
- **Errors (en/hi):** `booking_closed`, `not_bookable`, `fee_changed`, `slot_taken`, `already_booked`,
  `overlaps_own`, `limit_reached`, `rate_limited`, `too_late`, `invalid_transition`, `already_decided`.

## 7. Build notes
- `doctor_slots` now calls `doctor_slots_at` with an explicit earliest start (validity checks pass `-infinity`).
- `appointments` carries an RLS select policy through `actable_profile_ids('read')` (the 05 catalog rule) although
  no role has a table privilege; the 08 grants test lists 8 public directory reads.
- Web: `/book/<clinic>/<doctor>` (flag `clinicBooking`), the real `/appointments` list with Cancel; `booking` and
  `appointments` messages are sent to the browser. Partner: real clinic Appointments and doctor Consultations
  pages. Admin: Clinics → Appointments (no patient details) and the booking switch (Super Admin).
- Tests: the web sign-in e2e server runs with `FLAG_CLINIC_BOOKING=true`; the directory journey books and cancels
  a visit (the database switch is opened and closed inside the test). The partner C1 journey now expects the real
  Appointments page. Six signed-in home tests still expected the old "Near you" heading (renamed earlier to
  "Doctors and clinics near you"); updated.
- Results: pgTAP 36 files / 1,803 tests (36 new); partner journeys 43; admin journeys 36; web sign-in e2e all
  passing (directory 10, signed-in home 12, rest unchanged); smoke partner 13, admin 10, web 121 (port 3150);
  lint, typecheck (uncached), unit clean.
- Known: the web server logs "unstable value Date.now() while prerendering" for `/profile` and `/appointments`
  (log only; pages render and tests pass). To be looked at separately.
