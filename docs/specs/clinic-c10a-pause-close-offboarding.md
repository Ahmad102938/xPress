# C10a: pause, close and offboarding for clinics

Status: rev 2 (2026-12-12), built and pushed to xPress 2026-12-13; review applied (§6 is the build contract and wins over §1-§5). Phase C10 of `docs/specs/clinic-discovery.md` (owner 2026-12-12: C9
waits for HCQ's video, consent and payment answers; C10 goes first). **C10a** (this): a clinic pauses itself, HCQ
pauses or closes a clinic, future visits of a closing clinic or a departing owner are flagged (never cancelled
silently, G17), and a per-role access test matrix. **C10b** (later, own spec): admin-assisted ownership transfer
(Q-C10.2). Q-C10.1: no new roles (G6 only). Q-C10.3 default: pause hides from search and keeps bookings; close
ends future bookings by the G17 pattern. Q-C10.4 default (P1 D3): delist, keep records.

## 1. Goal
- **Pause (temporary, keeps bookings):** the clinic owner or a clinic admin pauses the clinic (holiday,
  renovation) and resumes it. HCQ can pause with a reason; a clinic cannot resume an HCQ pause. A paused clinic
  leaves the directory and cannot be booked; its confirmed visits stay and the team keeps managing them.
- **Close (HCQ only, reason):** at the clinic's request or for cause. The clinic leaves the directory, cannot be
  booked or paused, and its future confirmed visits are flagged: the patient and the doctor are told, staff see
  them under "Needs attention", the team can still cancel them. HCQ can reopen with a reason.
- **Owner or doctor asks to delete their account:** already delists (listing reason `deletion_requested`); now
  their future confirmed visits are flagged the same way, once.
- **Role matrix:** a pgTAP matrix of owner, clinic admin, Clinic Staff and outsider against every clinic
  workspace function.

Non-goals: ownership transfer (C10b), new roles, deleting records, refunds (no online money yet).

## 2. Data
- `partners`: `paused_at`, `paused_side` (`clinic` | `hcq`), `pause_reason` (HCQ only, ≤ 500), `closed_at`,
  `close_reason` (≤ 500). Check: closed and paused are exclusive; clinic rows only.
- `partner_listing_reasons` adds `paused` and `closed` (clinic records).
- Events: `partner_record_events` kinds reuse `state_changed` with reason; audit `clinic_lifecycle.paused`,
  `.resumed`, `.closed`, `.reopened` (subject `partner`, metadata `{side}`).
- Partner notifications: `clinic_paused`, `clinic_resumed`, `clinic_closed`, `clinic_reopened` (HCQ actions only)
  to the clinic team.

## 3. Functions
- `clinic_set_paused(p_workspace, p_paused boolean)` (owner, clinic admin): `closed` → `not_editable`; resuming an
  HCQ pause → `not_allowed`; no-op → `invalid_transition`.
- `admin_clinic_lifecycle(p_partner, p_action, p_reason)` (`partner.clinic.decide`, reason required):
  `pause` | `resume` | `close` | `reopen`. Close flags future confirmed visits (`appointment_flag`). Own-record
  rule and decision cap as C2b.
- Trigger on `account_deletion_requests` insert: for each clinic or doctor record owned by the account, flag
  future confirmed visits.
- `my_clinic_profile` and `admin_clinic_get` add `{paused_at, paused_side, pause_reason, closed_at, close_reason}`.

## 4. Apps
- Partner clinic Profile: a "Pause bookings" / "Resume bookings" card (owner, clinic admin); a banner when HCQ
  paused or closed the clinic, with the reason. en + hi.
- Admin clinic page: Pause, Resume, Close, Reopen with a reason dialog; state shown in the header.

## 5. Tests
pgTAP `40_c10a_lifecycle.test.sql`: transitions and refusals, directory and booking blocked while paused or
closed, visits kept on pause and flagged on close and on deletion request (once), notifications, audit, the role
matrix. Journeys: a clinic pauses and resumes; HCQ closes a clinic with a booked visit, which shows under
"Needs attention".

## 6. Review decisions (rev 2)
- **Migrations:** `20261212190000_c10a_enums.sql` (notification kinds `clinic_paused`, `clinic_resumed`,
  `clinic_closed`, `clinic_reopened`; params `{}`; the reason is read from `my_clinic_profile`) and
  `20261212190100_c10a_lifecycle.sql`.
- **No booking slips past close (blocker):** close and the deletion trigger take the clinic lock, set `closed_at`
  (or see the committed request), then lock every doctor on a not-ended link of the clinic in id order (the same
  doctor lock booking takes), then `appointment_flag`. Booking re-checks `appointment_bookable` after its doctor
  lock, so it either commits first (and is flagged) or sees the close (and is refused).
- **A closed clinic is read-only (blocker), enforced in the database:** a guard trigger refuses (`not_editable`)
  writes for a closed clinic on `clinic_profiles`, clinic hours and special days, new `clinic_change_requests`, new
  `partner_members`, new `clinic_doctor_links`, new `shop_files`, and any `profile_state` change on `partners`.
  Still allowed: arrival, completion and cancellation of remaining visits, leaving the team, notifications,
  statements and earnings. Links are not ended (no second notice); doctors keep their timings (booking is blocked).
- **Events:** `partner_record_events` gains kinds `paused`, `resumed`, `closed`, `reopened` (no states; reason
  required for HCQ actions) by replacing `partner_record_events_validate`.
- **Pause model:** separate columns; clinic functions never set `profile_state = 'paused'`. An HCQ pause of a
  clinic-paused clinic moves `paused_side` to `hcq`; HCQ may resume either; the clinic resumes only its own pause.
  Close clears the pause; reopen leaves the clinic unpaused. Pause works in any review state and the review goes
  on. Listing reasons `paused` and `closed` are separate from `clinic_profile`.
- **Deletion trigger:** after insert on `account_deletion_requests`; for each `partners` row the account owns with
  `partner_type in ('clinic', 'independent_doctor')`, flag future confirmed visits with `p_skip` = that record.
  Cancelling the request does not unflag; a new request flags only visits booked since (`attention_at` makes it
  once). Clinic admins and staff asking to delete are out of scope (they leave the team). Patient accounts own no
  records, so the trigger does nothing for them.
- **Payloads and errors:** `clinic_set_paused` → `{paused_at, paused_side}`; `admin_clinic_lifecycle` →
  `{state, flagged}`. Bad action or reason over 500 → `invalid_input`; missing reason → `reason_required`;
  suspended application or closed (for pause) → `not_editable`; wrong state → `invalid_transition` (the UI
  treats a repeated click as done); clinic resuming an HCQ pause → `not_allowed`. Actions added to the decision cap.
  `admin_clinic_list` rows show `lifecycle` (`open` | `paused` | `closed`).
- **Patients:** the 60 s directory cache can show a paused or closed clinic for up to a minute; booking is refused
  live (`not_bookable`). Pause also blocks patient reschedule; cancel stays. A closed or paused clinic's page is
  not found, as for any delisted clinic.
- **Role matrix:** the test lists every function with a `p_workspace` argument from `pg_proc` and checks it against
  a fixed expectation table (owner, clinic admin, Clinic Staff, outsider); a new workspace function fails the test
  until it is added.
- Pinned md5s in `13_p1_legacy` are unaffected (`write_audit`, `audit_metadata_visible` untouched).

## 7. Build notes (2026-12-13)
- Migrations `20261212190000_c10a_enums.sql`, `20261212190100_c10a_lifecycle.sql`; pgTAP `40_c10a_lifecycle.test.sql`
  (31 tests, including the role matrix).
- Role matrix: a probe with empty arguments reads `not_found` from a missing target as refused too, so the owner's
  and the clinic admin's lists are pinned exactly (they differ only on cancel-invite and remove-member, where the
  probes stop at different rules). Clinic Staff reach only appointments, notices and leaving the team.
- The closed-clinic guard reads the clinic column through `to_jsonb(new)` (one trigger function for tables with
  `partner_id` or `clinic_id`).
- Partner: `LifecycleCard` on the clinic Profile page (`features/clinic-team/lifecycle-card.tsx`), notice kinds in
  `portal.notices.kinds`. Admin: `ClinicLifecycle` on `/clinics/[id]`, state under the profile state in the list.
