# C5b: fees, the clinic's visit switch, appointment slots

Status: rev 2 (2026-12-12), review applied (§6 is the build contract and wins over §2-§5); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved). Second slice of C5 (C5a: `clinic-c5a-doctor-timings.md`). PC §21
("set per doctor; a clinic can switch a mode off"), D3 (fees are configurable rules; placeholder rates in
testing), D7, G5 (fixed slots), G10 (the doctor sets the fee within HCQ limits; platform charge separate).
HCQ List 2 defaults: Q-C5.2 three layers (doctor mode, per-link visits, clinic switch-off; a clinic can only
switch off), Q-C5.3 no clinic charge, Q-C5.4 15 minutes and no gap. No booking (C7), nothing public (C6).

## 1. Goal
A doctor sets a consultation fee for online and for each linked clinic, within HCQ's limits. A clinic can
switch off visits at the clinic for one linked doctor. The database computes a doctor's free appointment
slots per place and date from timings, clinic hours, holidays, closures and leave; doctor and clinic see a
preview. C6 and C7 reuse the same slot function.

## 2. Data
- **`doctor_fees`** (RLS on, no grants; append-only): `id`, `doctor_id`, `link_id` (null = online),
  `amount_paise` (integer), `set_by`, `set_at`. The current fee of a place = the latest row. Settings
  `doctor_fee_min_paise` (10000 = ₹100, placeholder), `doctor_fee_max_paise` (500000 = ₹5,000, placeholder),
  amounts in whole rupees (multiple of 100 paise).
- **`clinic_link_switches`** (RLS on, no grants): `link_id` pk → `clinic_doctor_links`, `visits_off` boolean,
  `changed_by`, `changed_at` (one row per link, updated in place; history in the audit log). Separate table
  because link rows are frozen outside their state transitions (C4).
- Settings: `doctor_slot_min_notice_minutes` (60: no slot starting sooner), `doctor_slot_max_days` (14 days per
  read). `doctor_slot_buffer_minutes` (C5a, 0) adds a gap after each slot.

## 3. Rules
- **Fees:** the doctor sets the fee of online (mode includes online, else `mode_not_offered`) or of an
  **active** link of theirs (`not_found` / `not_editable`; mode includes at-clinic). Amount within the limits
  and whole rupees, else `invalid_field:amount`. Same as current → `no_change`. Write cap
  `doctor_schedule_writes_per_hour` (shared with C5a). Audit `doctor_schedule.fee_set` `{side}`.
- **Visit switch:** a clinic owner or admin switches visits off or on for an active link of the clinic
  (`not_found` / `not_editable`); same value → `no_change`. Switching on only restores what the doctor offers;
  it cannot add a mode the doctor does not offer (the mode layer still applies). Audit
  `doctor_schedule.visits_switched` `{side}`.
- **Slots** — internal `doctor_slots(p_doctor, p_link, p_from date, p_days)` returns
  `(starts_at timestamptz, ends_at timestamptz)`, one row per free slot, ordered:
  - for each IST date D in `[p_from, p_from + p_days)`, `p_days` 1..`doctor_slot_max_days`:
  - the place's timings in effect on D (C5a: latest active version with `effective_from <= D`);
  - none when the doctor is on leave on D;
  - **online:** none unless the mode includes online;
  - **clinic:** none unless the link is live, the mode includes at-clinic and the switch is not off; the
    doctor's intervals are intersected with the clinic's intervals on D (`shop_day_intervals`: special day,
    else weekly hours), and none when a temporary closure covers D;
  - each interval is cut into slots of `slot_minutes`, each followed by the buffer; a slot must end by the
    interval's end;
  - slots starting before `now() + min notice` are dropped.
  - Bookings are subtracted in C7. The function decides availability only; whether a slot can be booked
    (booking switch, fee set, verification) is C7's check.
- **Reads:** `my_doctor_fees_and_slots(p_workspace, p_link, p_from, p_days)` for the doctor (`p_link` null =
  online), and `my_clinic_doctor_slots(p_workspace, p_link, p_from, p_days)` for the clinic: `{fee_paise,
  fee_limits: {min, max}, visits_off, slots: [{starts_at, ends_at}]}`. `my_doctor_schedules` and
  `my_clinic_doctor_schedules` (replaced from C5a) add `fee_paise` per place and `visits_off` per link.

## 4. Apps
- Doctor Availability page: a fee field on the online card and each clinic card ("₹" whole rupees, the limits
  shown), and a "Preview slots" panel per place (next 7 days, grouped by day).
- Clinic Schedule page ("Doctors' timings"): per doctor, the fee (read-only), a "Visits at this clinic" switch,
  and the slot preview.
- Admin doctor page Timings section: fees per place and the switch state.
- en + hi; amounts shown with `format.number(..., { style: "currency", currency: "INR" })`.

## 5. Tests
pgTAP `34_c5b_fees_slots.test.sql`: fee limits, whole rupees, mode rule, active link only, `no_change`, audit;
switch by the clinic only, active link only; slots: online week cut into slots with buffer, min notice drops
today's early slots, leave removes a day, clinic intersection with weekly hours and a special day, closure
removes days, switch off removes clinic slots, mode not offered → none, link not live → none, effective-date
change mid-range, `p_days` bounds; grants. Journeys: doctor sets fees and sees the slot preview; clinic
switches visits off and the preview empties.

## 6. Review decisions (rev 2)
- **Migration** `20261212130000_c5b_fees_slots.sql`. "Admin" in §3 means a clinic admin (partner side); HCQ only
  reads in C5b.
- **`set_doctor_fee(p_workspace, p_link, p_amount_paise)`** → `{link_id, amount_paise, set_at}`. Order: doctor
  record (`not_found`) → amount null, outside the limits or not a multiple of 100 (`invalid_field:amount`) →
  online: `doctor_owner_lock`, mode (`mode_not_offered`); link: the link is the doctor's (`not_found`), pair
  lock, access again, link `for update`, not active (`not_editable`), mode at-clinic (`mode_not_offered`) →
  same as current (`no_change`) → cap (`rate_limited`) → insert, audit `doctor_schedule.fee_set`
  `{side: 'doctor'}`. Fees take effect at once (no dates); there is no "clear"; a new link starts with no fee.
  Table check `amount_paise > 0 and amount_paise % 100 = 0`; current = latest by `set_at`
  (`clock_timestamp()`) then `id`, index `(doctor_id, place key, set_at desc, id desc)`. A fee outside newer
  limits is kept and flagged `fee_outside_limits` (C7 refuses to book it). C7 stores `fee_paise` and the fee row
  id on the hold/booking.
- **`set_clinic_doctor_visits(p_workspace, p_link, p_off)`** → `{link_id, visits_off, changed_at}`. Order:
  `clinic_member_access(owner, clinic_admin)` → `p_off` null (`invalid_input`) → the link is the clinic's
  (`not_found`) → pair lock, access again, link `for update` → not active (`not_editable`) → same value
  (`no_change`) → cap → upsert, audit `doctor_schedule.visits_switched` with `{side: 'clinic'}` and the
  switch table keeps the latest value; history: audit rows carry subject = the doctor and the C4 `side`; the
  table also records `changed_by/at`. No row = visits on. Switching off with confirmed bookings is a C7 rule
  (`bookings_affected`).
- **Slot grid:** cutting starts at the **doctor's** interval start and steps `slot_minutes + buffer`; a slot is
  kept only when it lies wholly inside the clinic's interval for that day (clinic hours changes never move
  slot times). The buffer need not fit after the last slot.
- **Time maths:** integer minutes (`dsched_min`; 24:00 = 1440), `starts_at = (D::timestamp + minutes) at time zone
  'Asia/Kolkata'`; never the session time zone.
- **Closures and leave:** a closure blocks a slot when `starts_on <= D`, `ends_on` null or `>= D`, and `ended_at`
  null or later than the slot's start; leave counts only when `removed_at` is null.
- **Performance:** `doctor_slots` is one set-based SQL query (dates by `generate_series`, the version in effect
  via the active index, special days, closures and leave joined once for the range, slots by
  `generate_series`), returning `starts_at, ends_at, slot tstzrange` for C7's anti-join. `doctor_slot_ok(doctor,
  link, starts_at)` is the point check for C7 writes. C6 public reads cache 60 s (B2).
- **Reads:** `p_from` today to today + `doctor_schedule_lead_days` (`invalid_field:from`), `p_days` 1..max
  (`invalid_field:days`), a link not the caller's → `not_found`. Payload `{fee_paise, fee_outside_limits,
  fee_limits: {min, max}, visits_off, unavailable, slots: [{starts_at, ends_at}]}` with `unavailable` one of
  `null | mode_not_offered | link_not_live | visits_off | no_timings`. The clinic read shows only the fee of its
  own link.
- **Buffer:** slots read the setting at read time; C7 stores the buffer on the booking (a later setting change
  can differ: accepted).
- **Tests added:** closed special day, a closure ended early, a timing ending at 24:00, buffer > 0, slot grid
  start with an intersection, fee outside new limits.

## 7. Build notes
- The visit switch audit row carries `{side: 'clinic', to: 'on'|'off'}` (both keys are on the audit viewer's
  allow-list), so the history is visible without exposing the link id.
- `doctor_slots` is a single `language sql` query; `doctor_slot_ok` and the preview payload reuse it.
- Partner: fee fields (whole rupees, limits shown) on the doctor's online and clinic cards, a "Preview the next
  7 days" panel per place; the clinic sees the fee at its clinic, a visits switch and the preview. Admin: the
  Timings section shows fees and a switched-off clinic.
- Results: pgTAP 34 files / 1,745 tests (32 new); partner journeys 42 (1 new: fees, preview, visits switched
  off); admin journeys 36; web directory 8; smoke partner 13, admin 10, web 121 (four footer smoke tests failed
  once in the long combined run and passed on rerun: unrelated, the web app is unchanged); lint, typecheck,
  unit clean.
