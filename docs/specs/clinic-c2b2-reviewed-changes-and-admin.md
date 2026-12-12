# C2b-2: HCQ-reviewed clinic changes, licence, admin Clinics area

Status: rev 2 (2026-12-11), review applied (§6 wins over §2-§5); built and tested locally; migration pushed to xPress (2026-12-11, owner approved). Second slice of C2b. Owner decisions applied: Q-C2.2 (name, main phone,
logo, address and licence are reviewed), Q-C2.1 default (the clinic registration certificate is the licence;
authority and expiry are added, expiry optional). **Logo and postal address changes move to C2b-3** (logo needs
file upload; an address change must be reviewed together with the map pin or the clinic drops off the map).

## 1. Goal
A clinic owner or clinic admin asks to change the clinic's public name or main phone, or updates its licence
details; HCQ clinic reviewers approve or reject each request in a new admin **Clinics** area, where they also
see every clinic, its team, its licence (with "Verify") and its change history. Approved values become public.

## 2. Data
- `clinic_profiles` gains: `display_name`, `main_phone` (approved overrides; null = the application's value),
  `licence_number`, `licence_authority`, `licence_expires_on` (date), `licence_verified_at`,
  `licence_verified_by` (staff). Backfill: `licence_number` = application `clinic_registration_number`.
- `clinic_change_requests` (RLS on, no grants): `id`, `partner_id`, `kind` (`name`, `phone`, `licence`),
  `proposed` jsonb (`{name}`, `{phone}`, `{number, authority, expires_on}`), `status` (`pending`, `approved`,
  `rejected`, `withdrawn`), `requested_by`, `requested_at`, `decided_by`, `decided_at`, `decision_reason`.
  One pending request per clinic and kind (partial unique index). Append-only except the decision columns.
- Value rules: name 2-100 chars; phone `^\+91[6-9][0-9]{9}$`; licence number 2-60, authority 2-120, expiry
  a date from today (optional). Approving a licence change clears `licence_verified_at`.

## 3. Functions (definer, `search_path = ''`, `authenticated` only)
Partner (owner or clinic admin via `clinic_member_lock`; cap `clinic_write_cap`):
- `request_clinic_change(p_workspace, p_kind, p_proposed jsonb) returns uuid`: `already_pending`,
  `no_change` (equal to the current value), `invalid_field:<field>`. Audit `clinic_profile.change_requested`
  (`kind`).
- `withdraw_clinic_change(p_workspace, p_id)`: own clinic's pending row → `withdrawn`. Audit
  `clinic_profile.change_withdrawn`.
- `my_clinic_profile` (replace): name/phone are the effective values; adds `licence` `{number, authority,
  expires_on, verified_on, status}` (`status` = `expired` / `due_soon` (≤ 60 days) / `valid` / `unknown`), and
  `changes` (pending + the last 5 decided, with `decision_reason` for rejections; never staff names).
Staff (`staff_require('partner.clinic.read' | 'partner.clinic.decide')`; staff who are members of that clinic
or own it get `own_record`; cap `staff_action_cap(..., 'staff_clinic_decisions_per_hour', 120)`):
- `admin_clinic_list(p_q text default null)`: approved and suspended clinics: id, workspace id, reference,
  name, city, effective state, team size, pending changes, licence status. Search by name or reference.
- `admin_clinic_get(p_partner)`: the clinic, its team (name, role, status; no emails), licence, all change
  requests (requested by name), owner deletion flag.
- `admin_decide_clinic_change(p_id, p_decision 'approve'|'reject', p_reason)`: reason required to reject
  (`staff_reason_ok`); `already_decided`; `not_editable` when the clinic is suspended. Approve applies the
  value. Audit `clinic_profile.change_approved` / `.change_rejected` (`kind`).
- `admin_verify_clinic_licence(p_partner)`: sets verified at/by; `not_editable` without a licence number.
  Audit `clinic_profile.licence_verified`.
Public: `directory_row` and `partner_listing_name` use the effective clinic name and phone; `my_team_state`
uses the effective name. Shops unchanged.

## 4. Apps
- Partner Profile page: the registered-details card shows name and phone with "Request a change" (dialog),
  a Licence card (number, authority, expiry, status, "Verified by HCQ on …" or "Not verified yet", "Update
  licence details"), and pending/rejected requests with Withdraw. en + hi.
- Admin: nav item "Clinics" (`partner.clinic.read`), `/clinics` (list + search), `/clinics/[id]` (header,
  team, licence with Verify, change requests with Approve / Reject with reason). The "Patient directory" card
  and the application link reuse existing pieces. English only.

## 5. Tests
pgTAP `25_c2b2_clinic_changes.test.sql` (request/withdraw/approve/reject, one pending per kind, no_change,
value rules, removed admin refused, staff own_record for a member, reviewer roles, suspended not_editable,
directory shows the approved name, licence verify and status), grants (08). Unit: admin schema parsing,
partner change dialog validation. Journeys: partner requests a name change; admin approves it; partner sees
the new name.

## 6. Review decisions (rev 2)
- **New clinics get their licence number:** `partner_create_clinic_record` (replaced) stores the registration
  number (2-60 chars, else null); the backfill uses the same rule.
- **Audit metadata** uses `{fields: [kind]}` (visible in the viewer); the viewer lists the 5 new actions.
- **own_record:** `clinic_staff_record(partner, 'read'|'decide')`; decide and verify refuse the owner and any
  active team member (covers staff who joined before becoming staff); list and detail are open to
  `partner.clinic.read`.
- **Cap:** `staff_clinic_decisions_per_hour` (120, seeded) over `change_approved`, `change_rejected`,
  `licence_verified`.
- **Licence and the public directory:** no effect in C2b-2 (an expired clinic licence does not hide the clinic;
  staff see the status). Whether it should hide, like shops, is an HCQ question (added to List 2). The P3
  registration-document check stays separate: it decides "Registered" on the listing; "Verify licence" records
  that the number, authority and expiry match the certificate.
- **Notifications:** none in C2b-2; the clinic sees decisions on its Profile page.
- **Names** 2-120 chars (as applications). Approving a licence whose proposed expiry has passed raises
  `stale_request`. Withdraw sets status `withdrawn`, `decided_at`, `decided_by` (the member).
- **Admin list:** up to 200 rows, pending first, then name; search by name or reference (≤ 60 chars). Paging
  later if clinics exceed 200.

## 7. Build notes
- Admin: the Clinics area is a tab beside clinic applications on `/queues/clinic` (like shops); the sidebar
  highlights "Clinics" on `/clinics*`. Admin copy never uses the word for the clinic's registered partner
  role (admin wording rule): it says "Registered partner".
- Partner: the reviewed details (name, phone, address, licence) sit beside the profile form, not inside it
  (their own forms).
- Test purges remove `clinic_change_requests`; the admin staff purge clears licence verifications first.
- Results: pgTAP 25 files / 1,467 tests (38 new + grants); partner journeys 34 (1 new); admin journeys 34
  (1 new); web directory 7; smoke partner 13, web 121, admin 10; lint, typecheck and unit tests clean (the
  known flaky web unit test failed once and passed on rerun).
