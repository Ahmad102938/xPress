# C3b-2: reviewed doctor credential changes and the signed agreement

Status: rev 2 (2026-12-12), review applied (§10 is the build contract and wins over §2-§8); built and tested locally; migrations pushed to xPress 2026-12-12 (owner approved). Second slice of C3b (C3b-1: `doctor-c3b1-verification.md`).
PC §19 (Addendum B steps 1, 5, 6), D5, G16; HCQ List 2 item 8 default ("HCQ checks + signed agreement
uploaded and confirmed; valid 12 months").

## 1. Goal
An approved doctor can ask HCQ to change a reviewed detail (name, registration, qualifications and
speciality, consultation mode), attaching proof where the detail is a credential. A doctor reviewer
approves or rejects it. An approved **credential** change ends the doctor's "A-CureXpress Verified" badge
until HCQ verifies again (Addendum B step 6). The doctor uploads the signed A-CureXpress agreement (PDF); HCQ
can only mark a doctor Verified once an agreement file is uploaded, and the verification records which file.

Non-goals: providing the agreement template (HCQ sends it outside the app for now), notifications, e-sign,
clinic-side changes to doctor details (never: R3), changes to biography/languages/experience (already
self-service, C3a).

## 2. Change kinds
| Kind | Proposed (jsonb) | Rules | Proof file | Ends Verified when approved |
|---|---|---|---|---|
| `name` | `{full_name}` | 2-120 chars, trimmed | required (identity proof) | yes |
| `registration` | `{registration_number, state_council}` | number 2-60, council 2-120 (as the application) | required (registration certificate) | yes |
| `qualifications` | `{qualifications, speciality}` | 2-200 / 2-60 (as the application) | required (qualification certificate) | yes |
| `consult_mode` | `{consult_mode}` | `online` / `at_clinic` / `both` | none | no (service setting, not a credential) |

`no_change` when every proposed value equals the current one; one pending request per doctor and kind.

## 3. Data
- **Enums** (own migration, before use): `shop_file_purpose` gains `credential_proof` and `agreement`.
- **Files reuse `shop_files`** (record = the doctor's `partners` row, uploader = the doctor, private bucket
  `partner-documents`, path `<uid>/<uuid>.<ext>`). Existing storage policies already allow the doctor to
  upload and read their own files and staff to read after an audited open (`partner.doctor.read`).
  Proof: PDF/JPEG/PNG ≤ 5 MB. Agreement: PDF ≤ 5 MB.
- **`doctor_change_requests`** (RLS on, no grants): `id`, `partner_id`, `kind` (check), `proposed` jsonb,
  `previous` jsonb (values at request time), `file_id` → `shop_files` (null only for `consult_mode`),
  `status` (`pending`, `approved`, `rejected`, `withdrawn`), `requested_by`, `requested_at`
  (`clock_timestamp()`), `decided_by`, `decided_at`, `decision_reason`. Partial unique index on
  `(partner_id, kind) where status = 'pending'`. Trigger: only a pending row may change, and only its status
  and decision columns.
- **`doctor_profiles`** gains `agreement_file_id` (→ `shop_files`, the doctor's latest uploaded agreement) and
  `agreement_uploaded_at`.
- **`doctor_verifications`** gains `agreement_file_id` (nullable: rows from C3b-1 have none); the update
  trigger is replaced so this column is frozen too.

## 4. Where approved values go
Approval writes the new values into the doctor's application `type_details` (`full_name`,
`medical_registration_number`, `state_medical_council`, `qualifications`, `speciality`, `consult_mode`).
Every existing reader (directory, search, nearest, online lists, listing name, admin pages, the partner
profile) already reads them there, so nothing else needs to change. The request row keeps `previous`, so
history is not lost. The application's P3 document-reset rule only runs while an application is editable,
so it does not fire on an approved one.

## 5. Verified and credential changes
- `doctor_verification_current` (replaced) additionally requires that **no `name`, `registration` or
  `qualifications` change was approved after the verification's `verified_at`**.
- `doctor_verification_state` (replaced) adds the state `credentials_changed` (precedence: `revoked` >
  `expired` > `credentials_changed` > `checks_lapsed` > `verified`).
- HCQ re-verifies with the normal Verify action; the checks then count the approved proof (approval means
  the reviewer checked it) or the application document.
- **Verify** (`admin_verify_doctor`, replaced, same signature): also requires an uploaded, intact agreement
  file on the profile (`agreement_missing`); stores its id in the new row.

## 6. Functions (definer, `search_path = ''`, `authenticated` only)
Doctor (via `doctor_owner_record` + `partner_lock`; cap `doctor_writes_per_hour`):
- `start_doctor_file(p_workspace, p_purpose text 'credential_proof'|'agreement', p_mime, p_size) returns jsonb`
  (`invalid_file`, `rate_limited`, `too_many_files` as shop files); audit `shop_file.upload_started`.
- `finalize_doctor_file(p_workspace, p_file)`: object exists, MIME matches, size ≤ 5 MB, stores version;
  audit `shop_file.uploaded`. The partner action then checks the first bytes (PDF/JPEG/PNG signature) and
  calls `discard_doctor_file` on failure.
- `discard_doctor_file(p_workspace, p_file)`: refuses a file used by a pending/approved request, the current
  agreement or a verification (`not_editable`).
- `submit_doctor_agreement(p_workspace, p_file)`: an uploaded agreement file of this doctor → profile
  `agreement_file_id`, `agreement_uploaded_at`; audit `doctor_profile.agreement_uploaded`.
- `request_doctor_change(p_workspace, p_kind, p_proposed jsonb, p_file uuid default null) returns uuid`:
  rules in §2; the file is this doctor's, purpose `credential_proof`, uploaded, intact, on no other request
  (`invalid_file`); `already_pending`, `no_change`, `invalid_field:<field>`. Audit
  `doctor_profile.change_requested` (`{fields: [kind]}`).
- `withdraw_doctor_change(p_workspace, p_id)`: own pending → `withdrawn`; audit `doctor_profile.change_withdrawn`.
- `my_doctor_profile` (replaced): adds `changes` (pending + last 5 decided: kind, proposed, status, dates,
  rejection reason; never staff names) and `agreement` (`{uploaded_on}` or null).

Staff:
- `admin_decide_doctor_change(p_id, p_decision 'approve'|'reject', p_reason)` (`doctor_staff_record`:
  `partner.doctor.decide`, own_record, cap, lock): reason required to reject; `already_decided`;
  `not_editable` when the application is not approved; approve re-checks the file is intact
  (`stale_request`), writes the values (§4). Audit `doctor_profile.change_approved` / `.change_rejected`.
- `admin_open_doctor_file(p_file)` (`partner.doctor.read`): a credential proof on a request, or an agreement
  of a doctor record; audited `shop_file.opened` (subject = file; the existing staff storage read then
  allows a 60-second signed link); staff cap `staff_document_opens_per_hour`.
- `doctor_staff_record` (replaced): the cap also counts `change_approved` and `change_rejected`.
- `admin_doctor_get` (replaced): adds `changes` (all, with requester and decider names), `agreement`
  (`{file_id, uploaded_on}`), and the verification's `agreement_file_id`. `admin_doctor_list` adds
  `pending_changes` and sorts doctors with pending changes first.
- The audit viewer lists the five new `doctor_profile.*` actions (prefix already accepted).

## 7. Apps
- **Partner doctor Profile:** the read-only credentials card gets "Request a change" per kind (dialog with
  the fields and, for credentials, a proof upload) and lists pending/rejected requests with Withdraw. The
  Verification card gets "Upload signed agreement" (PDF) and shows "Agreement uploaded on …", and explains
  the `credentials_changed` state ("Your credentials changed. HCQ will check them before restoring the
  Verified badge."). en + hi.
- **Admin doctor page:** a "Change requests" section (kind, current → proposed, Open proof, Approve / Reject
  with reason); the Verification panel shows the agreement (Open agreement) and explains
  `agreement_missing`. Doctors list: pending changes column. English only, no word "owner".
- **Web:** no change (approved values flow through the directory; Verified disappears automatically).

## 8. Tests
pgTAP `31_c3b2_doctor_changes.test.sql`: each kind's rules, proof required/forbidden, foreign or pending file
refused, `no_change`, one pending per kind, withdraw, approve writes `type_details` and the directory row
shows the new name, reject needs a reason, own_record, roles, suspended `not_editable`, stale file; approved
credential change ends Verified (`credentials_changed`), consult_mode change does not; re-verify works;
verify refused without an agreement (`agreement_missing`) and stores the file; staff open audited; grants.
Journeys: doctor requests a qualification change with a PDF; admin opens and approves it; doctor uploads an
agreement; admin verifies. Unit: input schemas, signature check.

## 9. Open (HCQ)
- Agreement template: who sends it and how (default: HCQ by email; a download in the app later).

## 10. Review decisions (rev 2)
- **Lengths match the application validator** (`partner_type_details_ok`): `full_name` 2-80,
  `registration_number` 3-60, `state_council` 2-120, `qualifications` 2-200, `speciality` 2-60 (trimmed).
  `request_doctor_change` also runs `partner_type_details_ok('independent_doctor', type_details || mapped, true)`
  and refuses with `invalid_field:<field>` so nothing can fail at approval.
- **Request order:** `doctor_owner_record` (suspended or foreign: `not_found`) → `partner_lock` → owner record again
  → unknown kind `invalid_input` → proposed must be an object with exactly the kind's keys, else
  `invalid_field:<first missing/bad key>` → file: required for credential kinds (`file_required`), forbidden for
  `consult_mode` (`invalid_file`) → `no_change` (absent current `consult_mode` counts as different) →
  `already_pending` → file checks (this doctor's, purpose `credential_proof`, uploaded, intact, on no
  pending/approved request: `invalid_file`) → cap → insert.
- **Cap:** `doctor_writes_per_hour` keeps counting `doctor_profile.%` rows (request, withdraw, agreement, save);
  the file functions use the shop-file upload caps (`partner_max_uploads_per_hour/_per_day`, 3 pending per
  purpose).
- **Approve order** (`admin_decide_doctor_change`): `staff_require('partner.doctor.decide')` → read the request
  (`not_found`) → `doctor_staff_record(partner)` (own_record, cap now also counting
  `doctor_profile.change_approved/_rejected`, lock) → re-read `for update` (`already_decided`) → application
  approved (`not_editable`; a suspended doctor's requests stay pending and can be decided after restore) →
  decision value (`invalid_input`) → reject: reason (`reason_required` unless `staff_reason_ok`) → approve:
  current values still equal `previous` (`stale_request`), file intact (`stale_request`), and **the deciding
  staff member opened the proof** (`shop_file.opened` by them for that file since the request: `proof_not_opened`).
- **Approve writes** under `set_config('app.clinic_staff_change', '1', true)` (the existing switch that makes
  `partner_applications_section_audit` skip staff-approved writes; reset afterwards) so no
  `partner_application.section_saved` row appears. A `name` change also sets `business_name` (the portal header
  reads it). `updated_at` of the application changes (nothing treats it as a review marker).
- **Checks after a change:** approval is HCQ's check of the new proof (enforced by the opened rule), so the
  three checks keep counting the application documents' verified state; `doctor_missing_checks` is unchanged.
  The audit trail and the request row record which proof was checked.
- **Badge and bookings (Addendum B step 6):** an approved `name`, `registration` or `qualifications` change
  ends Verified (`doctor_verification_current`: no such approved request with `decided_at > verified_at`;
  both writes take `partner_lock`) **and switches bookings off** (`booking_enabled = false`, audited
  `doctor_profile.booking_set` with `{cause: 'credential_change'}`). HCQ re-verifies and switches bookings on
  again. `consult_mode` changes end neither.
- **Verify** (replaced, same signature) order: staff record → approved (`not_editable`) → `checklist_incomplete`
  → `agreement_missing` (no uploaded intact agreement on the profile) → `agreement_not_opened` (the verifier has
  not opened that file) → `change_pending` (a pending `name`/`registration`/`qualifications` request) →
  `signed_on` rules → `already_verified`. The new row stores `agreement_file_id`. Re-verify may reuse the same
  agreement file; `valid_until` still comes from the typed signing date.
- **State precedence:** `revoked` > `expired` > `credentials_changed` > `checks_lapsed` > `verified`.
- **Agreement:** `submit_doctor_agreement` refuses the current file (`no_change`) and other purposes
  (`invalid_file`); a new upload does not affect a current verification. `shop_files_validate` (replaced) allows
  only `application/pdf` with a `.pdf` path for `agreement`.
- **Discard** refuses files on pending/approved requests, the profile's agreement or any verification
  (`not_editable`); files on rejected/withdrawn requests may be discarded.
- **Staff open** (`admin_open_doctor_file(p_file)`, `partner.doctor.read`): any credential proof on a request of
  that doctor (any status) or any agreement file of that doctor; `file_unavailable` when not intact; audit
  `shop_file.opened`; cap `['partner_document.opened','shop_file.opened']` / `staff_document_opens_per_hour`.
  Not limited by own_record (read only).
- **Index:** `doctor_change_requests (partner_id, decided_at desc) where status = 'approved'`.
- **Apps:** partner and admin parsers add `credentials_changed`; admin error keys add `agreement_missing`,
  `agreement_not_opened`, `change_pending`, `proof_not_opened`, `stale_request`, `already_decided`,
  `file_unavailable`; partner shop error messages gain `file_required`, `already_pending`, `no_change`,
  `invalid_file` where missing. Old builds show `credentials_changed` as Registered (understates; accepted).
- **Deploy order:** `20261212100000_c3b2_enums.sql`, `20261212100100_c3b2_doctor_changes.sql`, then admin and
  partner; web unchanged.
- **Purges:** test helpers clear `doctor_profiles.agreement_file_id`, delete `doctor_change_requests` and
  `doctor_verifications` before `shop_files`.
- **Files:** migrations above; pgTAP `31_c3b2_doctor_changes.test.sql`; core `doctorChangeInput`,
  `doctorFileStartInput` in `packages/core/src/partner/clinic-team.ts`; partner
  `features/doctor-profile/{change-actions.ts,credential-changes.tsx}`; admin
  `features/doctors/components/doctor-changes.tsx`.
- **Tests added:** no section_saved row; verify refused while a change is pending; re-verify with the same
  agreement; expired outranks credentials_changed; bookings switched off by a credential change; discard
  rules; another doctor's withdraw `not_found`; no staff names in `my_doctor_profile`; directory after an
  `online` change; proof_not_opened and agreement_not_opened.

## 11. Build notes
- "Opened" means the staff member's `shop_file.opened` row is at or after the file's `uploaded_at` (one rule,
  `staff_opened_file`, for proofs and agreements).
- `request_doctor_change` checks the merged `type_details` with the non-strict validator (older approved
  applications may lack optional keys).
- The doctor Profile page replaces the read-only credentials card with the reviewed-details card; the
  agreement upload sits in the Verification card. The admin Doctors list gains a Verified column with the
  number of waiting change requests.
- The C3b-1 pgTAP file seeds an opened agreement before verifying.
- Results: pgTAP 31 files / 1,630 tests (48 new); partner journeys 39 (1 new: qualifications change with a PDF
  proof, agreement upload, HCQ approval); admin journeys 35 (the Doctors journey now approves a change after
  opening the proof and verifies after opening the agreement); web directory 8; smoke partner 13, admin 10,
  web 121; lint, typecheck and unit tests clean (new core and partner unit tests).
