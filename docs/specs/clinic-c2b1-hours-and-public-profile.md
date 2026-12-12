# C2b-1: clinic hours and the public clinic profile

Status: rev 2 (2026-12-11), review applied (§5); built and tested locally; migration pushed to xPress (2026-12-11, owner approved). First slice of C2b (`docs/specs/clinic-discovery.md` §5). C2b is
split into C2b-1 (this), C2b-2 (HCQ-reviewed changes: name, phone, logo, address, licence; admin Clinics
area) and C2b-3 (profile review gate, workspace URL switch, `partner_listings.partner_id`).

## 1. Goal
A clinic's owner or clinic admin sets weekly opening hours, special days and a temporary closure; patients
see the clinic's hours, "Open now / Closed now", the description, facilities, accessibility and appointment
instructions on the public directory. No HCQ review (hours are live, as for shops, P1).

## 2. Scope

| # | What |
|---|---|
| D1 | Clinic hours reuse the P1 hours tables (`shop_hours_versions`, `shop_special_days`, `shop_temporary_closures`), which are keyed by `partners.id` with no type rule; a clinic's rows use its clinic record id. Same validation helpers (`shop_week_ok`, `shop_intervals_ok`, `shop_parse_date`, `shop_closure_set_internal`, settings `shop_max_intervals_per_day`, `shop_max_special_days`, `shop_special_day_horizon_days`). Shop functions are not changed. |
| D2 | New functions (definer, `search_path = ''`, `authenticated` only; access = `clinic_member_access(p_workspace, owner/clinic_admin)` then `partner_lock`): `my_clinic_hours(p_workspace)` (= `shop_hours_json(record)`), `save_clinic_hours(p_workspace, p_week, p_closure)`, `save_clinic_special_day(p_workspace, p_id, p_date, p_label, p_closed, p_intervals)`, `remove_clinic_special_day(p_workspace, p_id)`. Same rules, errors and no-op behaviour as the shop versions. Cap: `clinic_writes_per_hour` (default 60) audited clinic writes per clinic per actor per hour → `rate_limited`. |
| D3 | Audit: `clinic_profile.hours_saved` (`fields`, `ref`), `clinic_profile.special_day_saved` (`ref`), `clinic_profile.special_day_removed` (`ref`); subject = clinic record. Audit viewer lists them. |
| D4 | `directory_row` (create or replace from the latest L1 body): clinic rows add `open_now` and `has_hours` (from the clinic record, if any); clinic detail adds `hours`, `special_days` (next 30 days), `closure`, `description`, `facilities`, `accessibility`, `appointment_instructions` (never `email`: the L1 rule stands). Older web builds ignore the new keys (non-strict schemas). Shop and doctor rows unchanged. Search and nearest are unchanged (the "Open now" filter stays shops-only). |
| P1 | Partner app: the clinic "Schedule" page (`/w/[id]/clinic/schedule`) becomes **Opening hours** for real clinics: the P1 hours form (weekly, special days, temporary closure) bound to the clinic actions. Sample workspaces unchanged. |
| W1 | Web: clinic cards show Open now / Closed now / Hours not listed; the clinic details page shows the hours section (no medicine line), and an "About this clinic" section (description, facilities, accessibility, appointment instructions) when present. "Call the clinic to check timings" stays only when no hours are listed. en + hi. |

## 3. Not in scope
Doctor timings (C5), "Open now" search filter for clinics, reviewed fields, admin area (C2b-2), review gate
(C2b-3).

## 4. Tests
pgTAP `24_c2b1_clinic_hours.test.sql`: owner and admin save week/closure/special day; invalid week, past
date, duplicate date, limit; removed admin refused; another clinic `not_found`; shop functions refuse a
clinic id; directory row shows `open_now`/`has_hours`/hours/about fields for a clinic and unchanged shop row;
audit actions; grants (08). Unit (web): card and details render clinic hours and about. Journey (partner):
an admin sets hours; the public detail page shows them.

## 5. Review decisions (rev 2)
- **Email:** never public (L1 rule); clinic email stays private to the team.
- **Lock:** `clinic_member_lock` checks access, locks the record, then checks again (a member removed
  meanwhile cannot write). Helpers `clinic_write_cap` and `clinic_member_lock` are internal (grants test).
- **Cap:** `clinic_write_cap` counts the caller's `clinic_profile.%` audit rows for this clinic in the last
  hour against `clinic_writes_per_hour` (60, seeded); profile saves count too.
- **Payload:** clinic rows always carry `open_now` and `has_hours` (false without a record or hours); details
  carry `hours` (`{}` when none), `special_days` (`[]`), and description/facilities/accessibility/
  instructions only when set (empty lists omitted). Web schema fields are optional, so either deploy order
  parses; deploy the migration first anyway.
- **Directory record lookup:** `partners.application_id` with `partner_type = 'clinic'`
  (`partner_listings.partner_id` stays null until C2b-3).
- **Partner form:** `HoursForm` gets a `clinicId` prop that switches its three actions to
  `features/clinic-team/actions.ts` (`saveClinicHours`, `saveClinicSpecialDay`, `removeClinicSpecialDay`, same
  input shapes, `shopId` carrying the workspace id) and the clinic wording (`tempInfoClinic`, clinic icon).
  `loadClinicHours` maps `my_clinic_hours` to `HoursVM` with the shop translator. `effective_state` is not
  used by the form. The sample per-doctor overview stays on sample workspaces only.
- **Web cards:** the listing card shows the hours line for clinics with hours; other rows (home, nearby)
  keep their current content. Facility and accessibility labels live in `directory.clinicAbout` (en, hi).
- **Audit:** subject type `partner`; `ref` is not on the viewer's allow-list (same as shop actions); the
  viewer lists the three actions.

## 6. Build notes
pgTAP 24 files / 1,428 tests (25 new) + grants; partner journeys 33 (1 new); web directory journey adds a
clinic details check; unit tests pass in every workspace.
