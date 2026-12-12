# C5a: doctor timings (weekly patterns, clinic proposals, leave)

Status: rev 2 (2026-12-12), review applied (§7 is the build contract and wins over §2-§6); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved). Phase C5 of `docs/specs/clinic-discovery.md` is split: **C5a**
(this: a doctor's weekly timings online and at each linked clinic, leave days, the no-overlap rule) and
**C5b** (fees within HCQ limits, the clinic's mode switch, slot computation). No booking (C7), nothing public
(C6). PC §3, §5, §21, D7 ("one doctor cannot be booked in two places or modes at the same time"), G5 (fixed slots
at launch). HCQ List 2 defaults: Q-C5.1 the clinic proposes, the doctor accepts; Q-C5.4 15-minute slots, no gap.

## 1. Goal
A doctor sets their own weekly online timings, and accepts or declines the weekly timings a linked clinic
proposes for in-clinic visits. A doctor marks leave days. The database refuses any set of timings in which
the doctor would be in two places at once, and in-clinic timings outside the clinic's opening hours. HCQ sees
a doctor's timings read-only.

## 2. Data
- **`doctor_schedule_versions`** (RLS on, no grants): `id`, `doctor_id` → partners, `link_id` →
  `clinic_doctor_links` (null = online), `week` jsonb (the shop hours format: keys "1".."7", ISO weekday,
  each a sorted list of non-overlapping `["HH:MM","HH:MM"]` pairs, at most 4 per day, IST), `slot_minutes`
  (10-60, multiple of 5), `state` (`proposed` | `active` | `declined` | `withdrawn` | `superseded`),
  `proposed_side` (`clinic` | `doctor`), `proposed_by`, `proposed_at`, `decided_by`, `decided_at`,
  `decline_reason` (≤ 500). Partial unique indexes: one `active` and one `proposed` per (doctor, place), place
  = link or online. Identity and proposal columns frozen; transitions only as in §3; no deletes.
- **`doctor_leave`** (RLS on, no grants): `id`, `doctor_id`, `starts_on`, `ends_on` (≥ starts_on, at most 90
  days, not in the past when added), `created_by/at`, `removed_by/at` (only removal is an update). At most 30
  current or future rows.
- Settings: `doctor_slot_minutes_default` (15), `doctor_slot_buffer_minutes` (0, used in C5b),
  `doctor_schedule_writes_per_hour` (60).

## 3. Rules
- **Online timings:** the doctor saves a week (+ slot minutes) → a new `active` version (the previous active
  becomes `superseded`). Allowed only when the doctor's consultation mode includes online (`online` or `both`),
  else `mode_not_offered`. An empty week is allowed (no online timings).
- **Clinic timings:** a clinic owner or admin proposes a week for an **active** link (`not_editable`
  otherwise) when the doctor's mode includes at-clinic (`at_clinic` or `both`, else `mode_not_offered`).
  A newer proposal replaces a pending one (old → `withdrawn`). The clinic may withdraw its proposal. The doctor
  accepts (→ `active`, previous active → `superseded`) or declines with an optional reason (→ `declined`).
- **Clinic hours:** every in-clinic interval must lie inside the clinic's weekly hours for that weekday
  (`outside_clinic_hours`, DETAIL = weekday); checked at propose and again at accept. Special days and
  closures are applied to slots in C5b, not here.
- **No overlap (D7):** at every activation (online save, accept), the candidate week must not overlap the
  doctor's other active weeks: online plus every **live** link (`clinic_doctor_link_live`). Touching intervals
  are allowed. Refusal `schedule_overlap`, DETAIL = the other place (`online` or the clinic reference). A
  proposal is also checked when made (early warning, same error) but only activation is binding.
- **Leave:** the doctor adds or removes leave days; they block every place (C5b).
- **Link ends or stops being live:** its versions stay (history) and stop counting; a pending proposal
  for an ended link is shown as stale and cannot be accepted (`not_editable`).
- **Caps:** `doctor_schedule_writes_per_hour` over the caller's `doctor_schedule.%` audit rows.
- **Audit** (subject = the doctor record): `doctor_schedule.online_saved`, `.proposed`, `.withdrawn`,
  `.accepted`, `.declined`, `.leave_added`, `.leave_removed` with `{side}`; the audit viewer accepts
  `doctor_schedule.`.

## 4. Functions (definer, `search_path = ''`, `authenticated` only)
Doctor (`doctor_owner_lock`): `save_doctor_online_schedule(p_workspace, p_week, p_slot_minutes)`,
`respond_doctor_schedule(p_workspace, p_version, p_accept, p_reason)`, `add_doctor_leave(p_workspace,
p_starts_on, p_ends_on)`, `remove_doctor_leave(p_workspace, p_id)`, `my_doctor_schedules(p_workspace)` →
`{consult_mode, slot_minutes_default, online: {active, proposed:null}, clinics: [{link_id, clinic: {reference,
name}, live, clinic_week, active, proposed}], leave: [...]}` where a version is `{id, week, slot_minutes,
state, proposed_at, decided_at, decline_reason}`.
Clinic (`clinic_member_lock`, owner/admin): `propose_doctor_schedule(p_workspace, p_link, p_week,
p_slot_minutes)`, `withdraw_doctor_schedule(p_workspace, p_version)`, `my_clinic_doctor_schedules(p_workspace)`
→ `{clinic_week, doctors: [{link_id, doctor: {reference, name, speciality}, live, active, proposed,
last_declined, leave: [{starts_on, ends_on}] (current/future only)}]}`.
Staff: `admin_doctor_schedules(p_partner)` (`partner.doctor.read` or `partner.clinic.read`) → the doctor's
online and per-link active versions and leave.

## 5. Apps
- **Partner doctor "Availability and leave"** (real workspaces): online week editor (when the mode includes
  online), per-clinic cards with the active week and a pending proposal (Accept / Decline), leave list (Add /
  Remove). Overlap and other errors are explained in plain words naming the other place.
- **Partner clinic "Schedule"** (real): below opening hours, "Doctors' timings": per linked doctor, the active
  week, a pending proposal (Withdraw), the last decline reason, leave dates, and "Propose timings" (week
  editor limited to clinic hours).
- **Admin doctor page:** "Timings" section (read-only).
- Reuse the shop week editor component where possible.

## 6. Tests
pgTAP `33_c5a_doctor_timings.test.sql`: online save (mode rule, empty week, superseded), propose (active link
only, mode rule, clinic hours, replaces pending), accept/decline/withdraw by the right side only, overlap
online vs clinic and clinic vs clinic (touching allowed), link ended → not counted and proposal not acceptable,
leave rules, caps, audit, grants. Journeys: doctor saves online timings; clinic proposes; doctor accepts; an
overlapping proposal is refused with the clinic named.

## 7. Review decisions (rev 2)
- **Migration** `20261212120000_c5a_doctor_timings.sql`; settings `doctor_slot_minutes_default` (15),
  `doctor_slot_buffer_minutes` (0), `doctor_schedule_writes_per_hour` (60), `doctor_max_intervals_per_day` (4),
  `doctor_schedule_lead_days` (60).
- **Effective dates:** every version has `effective_from` (IST date, today to today + 60; default today). An
  `active` version applies from its `effective_from` until the next `active` version of the same place takes
  effect. Activating a version marks the place's active versions with `effective_from >= ` the new one's as
  `superseded`; earlier ones stay `active` (they apply until the new date). Unique: one active version per
  (doctor, place, effective_from) and one `proposed` per (doctor, place). Place key = the link id, or a fixed
  zero uuid for online. C7 will refuse an activation that strands confirmed bookings (`bookings_affected`).
- **Overlap set (D7, blocker):** the candidate is compared with every other place of the doctor whose link
  `state = 'active'` (live or not: liveness only affects booking) plus online: for each such place, the
  version in effect on the candidate's `effective_from` and every later active version. Ended links drop out
  (ending is final; a re-link is a new link). Touching intervals are allowed. The doctor sees DETAIL = `online`
  or the clinic reference; the clinic side sees DETAIL `other_place` (privacy).
- **Locks (blocker):** every function touching a link's version takes `clinic_doctor_pair_lock` (clinic, then
  doctor), re-checks the caller's access under the lock, then reads the link and the version `for update`.
  Online save and leave use `doctor_owner_lock` (doctor only). Activations of one doctor are therefore serial.
- **Week rules:** `shop_week_ok(week, doctor_max_intervals_per_day)`; each interval's length is a multiple of
  `slot_minutes` (else `invalid_field:week`); slot minutes 10-60, multiple of 5 (`invalid_field:slot_minutes`);
  `invalid_field:effective_from` outside the window. An empty week is allowed for online and for a clinic
  proposal (clears the doctor's timings there without ending the link).
- **Clinic hours later:** the clinic may still change its hours; C5b slots are the intersection of the doctor's
  week and the clinic's hours on that date. `my_clinic_doctor_schedules` and `my_doctor_schedules` flag a
  current in-clinic week that is no longer inside the clinic's hours (`outside_clinic_hours: true`).
- **Mode changes later** (C3b-2): versions are kept; C5b checks the mode when building slots; the apps show
  "not offered" (`mode_offered: false`).
- **Orders.** Propose: clinic access (`not_found`) → week/slot/date (`invalid_field:*`) → the link is this
  clinic's (`not_found`) → pair lock, access again, link re-read → link not `active` (`not_editable`) → mode
  (`mode_not_offered`) → clinic hours (`outside_clinic_hours`, DETAIL weekday 1-7) → overlap
  (`schedule_overlap`, DETAIL `other_place`) → write cap (`rate_limited`) → withdraw the old proposal, insert,
  audit. Respond: doctor record (`not_found`) → `p_accept` null or reason > 500 (`invalid_input`) → the version
  is the doctor's and has a link (`not_found`) → pair lock, access again, version `for update` → not `proposed`
  (`already_decided`) → link not `active` (`not_editable`) → write cap → decline, or re-run mode, clinic
  hours, overlap (DETAIL unredacted), then supersede and activate. Withdraw: clinic side only (`not_found`),
  state `proposed` (`already_decided`). Online save: doctor lock → validation → mode → overlap → cap →
  supersede, insert. Leave: dates (`invalid_field:starts_on|ends_on`), overlapping leave (`leave_overlap`),
  more than 30 current/future (`limit_reached`), cap.
- **Proposals** never expire; a proposal on a link that is no longer active is returned with `stale: true` and
  cannot be accepted.
- **Payloads:** a version is `{id, week, slot_minutes, effective_from, state, proposed_at, decided_at,
  decline_reason, stale}`; "active" in reads = the version in effect today plus `upcoming` (later active
  versions). Writes return `{id, state, effective_from}`.
- **Audit:** prefix `doctor_schedule.` added to `admin_audit_page` (replaced from the C4 body); actions in the
  admin audit list; metadata `{side}`.
- **Purges:** delete schedule versions and leave (triggers paused) before links and partners in all helpers.

## 8. Build notes
- Times use the shop hours grid (30 minutes), so timings start and end on the hour or half hour; slot lengths
  10-60 minutes must divide each block.
- A consultation mode that is not recorded on the application counts as both (online and at a clinic).
- The C4 pgTAP audit check now looks for any `clinic_link.ended` row with the side (rows in one test
  transaction share a timestamp, so "the latest" was not stable).
- Partner: the doctor's Availability page and a "Doctors' timings" section under the clinic's opening hours
  reuse the opening-hours week editor; admin: a read-only Timings section on the doctor page.
- Results: pgTAP 33 files / 1,713 tests (39 new); partner journeys 41 (1 new: online timings, an overlapping
  clinic proposal refused, a proposal accepted); admin journeys 36; web directory 8; smoke partner 13, admin 10,
  web 121; lint, typecheck and unit tests clean.
