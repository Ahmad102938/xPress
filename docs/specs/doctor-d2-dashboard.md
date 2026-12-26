# D2: The real doctor dashboard

Status: approved by the owner 2026-12-26 ("yss go ahead", after D1). Scope: partner app only. No migration and no new
dependency. D2 follows `docs/specs/clinic-d1-dashboard.md` (D1). Its rules (§2), responsive rules (§6), errors
(§10.4) and readiness reasons (§10.1) apply unchanged. This doc lists only the differences.

## 1. Layout (one column on phones, two from `lg`)

1. **Header** (existing).
2. **Needs you** (D1 §5 pattern). The doctor's items, most urgent first:
   1. verification `expired`, `revoked`, `checks_lapsed` or `credentials_changed` (links to `doctor/profile`);
   2. visits in the next 7 days that need a new time (links to `doctor/consultations`);
   3. clinic link requests waiting for the doctor (`pending_party`, not sent by us) (links to `doctor/clinics`);
   4. clinic timings proposed by a clinic and waiting for the doctor (`LinkPlace.proposed`) (links to
      `doctor/availability`);
   5. clinics where the doctor can't take bookings yet: the first D1 §10.1 reason that applies, from
      `DoctorTimings.clinics` joined to the links (links to `doctor/availability`, or `doctor/clinics` for `other`);
   6. no signed agreement on file (`agreementUploadedOn = null`) (links to `doctor/profile`).
3. **Today** (shared with D1): the same tiles, Next up and 7-day bars, from
   `my_workspace_appointment_list(ws,'upcoming',null)`. Rows show the clinic instead of the doctor, links go to
   `doctor/consultations[/<ref>]`, and the title link reads "See all consultations".
4. **Clinics** and **Setup**, side by side from `lg`:
   - *Clinics:* active clinics, requests waiting for you, requests with HCQ. Each active clinic shows "Taking bookings"
     with its fee, or its reason (D1 §10.1).
   - *Setup:*
     - verification (state, valid until);
     - profile (changes waiting for HCQ);
     - signed agreement (on file since, or missing);
     - next leave (from `DoctorTimings.leave`);
     - online consultations, shown only when the consult mode includes online: "Timings set" or "No online timings
       yet", always followed by "Online booking isn't open yet". This truthfully keeps the consult entry point
       (owner rule) without claiming bookings;
     - patient directory, with reasons (D1 rule).
5. **Completed visits** (`my_doctor_earnings`) and **Updates** (shared), side by side from `lg`. Completed visits
   shows the latest week's visits and fees, summed across clinics, with one line per clinic. It is information only:
   the clinic and the doctor settle between themselves (the existing statement wording). It links to `earnings`.

## 2. Reads

- `my_workspace_appointment_list`, `my_clinic_doctor_links` (via `loadLinks`, doctor side), `my_doctor_schedules`
  (`loadDoctorTimings`), `my_doctor_profile`, `my_doctor_earnings`, `my_workspace_notifications` and
  `my_listing_status` (best-effort).
- "All set" requires the appointment, profile, links and timings reads to have loaded.

## 3. Code

- `features/clinic-dashboard` moves to `features/dashboard`. Shared parts are `TodayCard` and `UpdatesCard` (now taking
  `side`), `settle`, `summariseVisits` and the readiness reasons. The doctor-specific parts go in `doctor-*.ts(x)`.
- The doctor page renders `RealDoctorDashboard` for real workspaces. Sample workspaces keep `DoctorDashboard`.

## 4. Tests

- Unit: doctor readiness per clinic and the doctor needs-you order (including verification and agreement).
- Journey: a doctor linked to a clinic, with a fee, no timings and one booked visit, sees Needs you (the clinic without
  timings), Today with the visit, Clinics and Setup, and each links on. Also axe, every D1 width, and Hindi (last).

## 8. Redesign (owner reference, 2026-12-27)

Replaces the §1 layout for real doctors (`features/dashboard/doctor-home.tsx`, `doctor-dashboard.tsx`). UI only: no
database change. Every figure is read, never invented.

- **Hero:** blue banner with the A-CureXpress symbol as a faint watermark; today as a desk-calendar page (amber band,
  off-white sheet); "Good morning/afternoon/evening, Dr. {first name}" (IST); clinics count and, when the doctor
  offers online consultations, "Online booking not open yet". Badges: "A-CureXpress Verified" only when the database
  says `verified`, otherwise "Registered partner"; the DOC- reference. The next visit (someone already here first)
  with "View appointment".
- **Counts** (overlapping the hero): visits today (vs the same weekday last week, from the Past view; omitted when
  that view is unreadable or cut short), arrived, completed (share of today), no-show (latest one).
- **Today's schedule:** a day calendar, one row per hour from 8 AM to 8 PM (stretched for visits outside), empty
  hours shown. On today, hours already gone fold into one "Earlier today" row with its counts, which opens to the
  visits; a "Now" line sits in the current hour. Today / Tomorrow tabs; cancelled visits come from the Cancelled
  view (left out if it can't be read). The card fills the screen height and scrolls inside.
- **Right column:** Needs attention (§1 items), Next 7 days as a bar chart (today solid, count above each bar),
  Your clinics (fee per visit, visits in the next 7 days by clinic reference, Taking bookings or the reason), then
  Updates, filling the column beside the schedule.
- **Visit fees this week:** fees of completed visits Monday to today, vs last week to the same weekday, a daily
  sparkline, and the "information only" note (fees are collected at the clinic; not "earnings").
- **Updates** (right column): latest four notices with patient, time and clinic when the visit is in the Upcoming view; "Mark all
  read" (up to 100, `mark_workspace_notifications_read`).
- **Setup** (beside the fees, bottom row): "Profile setup complete" with the verified date, or the open items (verification, agreement,
  profile changes with HCQ, not visible to patients with reasons, online timings) plus planned leave.

### 8.1 Phones and the Updates column (owner, 2026-12-27)

- **Phones (< 640 px):** the hero drops the calendar tile and the button spans the width; Needs attention shows
  each item with its own amber action button (named "Fix: <item>" for screen readers). Today's schedule becomes
  an agenda: arrivals, the "Now" line, visits still ahead in time order, then finished ones latest first
  (`agendaOrder`). From 640 px up the hour calendar stays.
- **Updates** stretch to the schedule's bottom on wide screens and scroll inside. They merge booking notices with
  HCQ's answers to the doctor's profile change requests (approved, declined with the reason, or still with HCQ),
  newest first, labelled "Booking" or "From HCQ" (`doctorUpdates`). Read from data the doctor can already see;
  no database change. Other HCQ messages (document reviews, verification) need their own notice source: later.
