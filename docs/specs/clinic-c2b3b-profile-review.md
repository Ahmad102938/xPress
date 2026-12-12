# C2b-3b: HCQ review of the clinic profile before listing

Status: rev 2 (2026-12-11), review applied (§4); built and tested locally; migration pushed to xPress (2026-12-11, owner approved). Owner decision Q-C2.7: two steps like shops (application approval,
then profile review); clinics already listed stay visible.

## 1. Goal
A newly approved clinic completes its profile (description, opening hours, confirmed map pin, licence
number) and submits it; an HCQ clinic reviewer approves it or asks for changes with a reason. Only an
approved clinic profile is shown to patients. Clinics listed today are not hidden by this change.

## 2. Design
- States: the clinic record's `profile_state` (P1 enum): `draft` → `in_review` → `approved`, or
  `changes_requested` → back to `in_review` on resubmit. (`paused` is not used for clinics in C2b-3b.)
- **Existing clinics:** the migration sets `profile_state = 'approved'` (with `submitted_at` and
  `last_verified_at` left null) for every clinic record whose listing currently has no hiding reason, so they
  stay public; others stay `draft`.
- **Checklist** (`clinic_checklist(record)` → missing steps, in order): `description` (set), `hours` (a
  weekly interval exists), `location` (listing pin current), `licence` (licence number set).
- **Listing rule:** `partner_listing_reasons` (replaced from the L1 body) adds `clinic_profile` for a clinic
  whose record exists and is not `approved` (no record: unchanged, the C2a backfill created them all).
- Functions (definer, `search_path = ''`, `authenticated` only):
  - `submit_clinic_profile(p_workspace)`: owner or admin; from `draft` or `changes_requested`; all checklist
    steps done else `checklist_incomplete` (DETAIL = missing steps, comma separated, as P1); sets `in_review`,
    `submitted_at`; audit `clinic_profile.submitted`. Cap `clinic_write_cap`.
  - `admin_decide_clinic_profile(p_partner, p_decision 'approve'|'changes', p_reason)`: `partner.clinic.decide`,
    `own_record` rules of C2b-2, staff cap list extended with the two new actions; from `in_review` only
    (`invalid_transition`); `changes` needs a reason (`staff_reason_ok`), stored in `state_reason`; approve
    sets `approved`, `last_verified_at = now()` (never shown to anyone as "Verified": clinic reads do not use
    `partner_verified_on`); audit `clinic_profile.profile_approved` / `.profile_changes_requested`.
  - `my_clinic_profile` adds `review` `{state, reason (changes_requested only), submitted_at, missing[]}`;
    `my_listing_status` maps `clinic_profile` to its own partner text; `admin_clinic_list`/`admin_clinic_get`
    add `profile_state`; list sorts `in_review` first.
- Partner UI: Profile page "Profile review" card at the top (state, checklist with done marks and links to
  Opening hours / map card / licence, the reviewer's reason, "Submit for HCQ review"). Directory card text for
  `clinic_profile`: "HCQ has not approved your clinic profile yet. Finish it and submit it for review."
- Admin UI: clinic page "Profile review" section (state, checklist summary, Approve / Ask for changes with a
  reason); list column "Profile".

## 3. Tests
pgTAP `27_c2b3b_clinic_review.test.sql`: existing listed clinic stays approved and listed; a new approval is
draft and not listed (`clinic_profile`); submit refused with missing steps; complete → submit → in_review; staff
asks for changes (reason) → partner sees reason → resubmit → approve → listed; own_record; reviewer roles;
invalid_transition; audit rows. Journeys: partner submits; admin approves; dashboard card shows listed.

## 4. Review decisions (rev 2)
- **Grandfathering runs first**, before the new listing rule, and counts a clinic as reviewed when its only
  hiding reasons are not about its profile (`hidden`, `no_consent`, `deletion_requested`, `not_approved`):
  such a clinic is not sent back to review when that clears (owner intent of Q-C2.7). Each grandfathered
  record gets a `state_changed` history row (actor null).
- **History:** submit and decide write `partner_record_events` `state_changed` rows, as shops do; submit clears
  `state_reason`; approve clears it and sets `last_verified_at` (never shown as "Verified" for clinics).
- **Errors:** submit from `in_review`/`approved` → `invalid_transition`; decide on a suspended clinic →
  `not_editable`; asking for changes without a valid reason → `reason_required`. A suspended clinic keeps its
  profile state, so a restored approved clinic is listed again.
- **Finding work:** the admin clinic list sorts profiles waiting for review first; a dashboard count is out of
  scope for now.
- **Labels:** partner text for `clinic_profile` and for C2a's `owner_action`; admin reason label for
  `clinic_profile`.
- Edits after approval (e.g. clearing hours) do not change the state; the checklist shows them only while a
  profile is being prepared or reworked.

## 5. Build notes
pgTAP 27 files / 1,504 tests (20 new + grants); test 20 now marks its test clinics reviewed. Partner journeys 36
(1 new); admin clinics journey approves a profile; web directory seed marks its test clinic reviewed; smoke
tests pass. Whole-database count tests (02 #84, 11 #76, 20 #49) fail only after journeys leave data and pass
after `pnpm db:reset`.
