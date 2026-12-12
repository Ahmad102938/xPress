# C3a: doctor record and profile

Status: rev 2 (2026-12-11), review applied (§5 is the build contract and wins over §2-§3); built and tested locally; migration pushed to xPress (2026-12-12, owner approved). Phase C3 of `docs/specs/clinic-discovery.md` is split: **C3a** (this:
record, profile, real workspace, public page, admin Doctors area) and **C3b** (Addendum B verification:
"A-CureXpress Verified" with recorded checks, signed agreement, expiry and revocation; reviewed credential
changes; the per-doctor booking switch). PC §19 (Addendum B), §6, hard rule 6.

## 1. Goal
Every approved independent doctor gets a real record and a profile they manage (biography, languages,
experience, consultation modes), a real doctor workspace (no sample data), and an improved public doctor
page; HCQ doctor reviewers get a Doctors area. The public label stays **"Registered Doctor"** (application
approval + verified registration certificate, as L1); no Verified badge in C3a.

## 2. Design
- **Record:** a `partners` row (`partner_type = 'independent_doctor'`, `profile_state = 'approved'`, adopting the
  listing's `DOC-` reference) created inside the existing approval trigger function after the listing row
  (as C2a for clinics) and backfilled for approved and suspended doctors. No team: one owner.
  `partner_verified_on` is never used for doctors.
- **`doctor_profiles`** (RLS on, no grants): `partner_id` pk, `biography` (1-1500), `languages` (text[] of up to
  10 names, 2-30 chars each), `years_experience` (0-70), `consult_modes` (subset of `video`, `audio`,
  `in_person`; G9), `updated_at`, `updated_by`. Initial values from the application (`languages`,
  `years_experience`, `consult_mode` → `online` = `{video, audio}`, `at_clinic` = `{in_person}`, `both` = all).
- **Not editable here (C3b, reviewed):** full name, qualifications, speciality, registration number, state
  council. Shown read-only with "Changes go through HCQ review (coming soon)".
- **Functions** (definer, `search_path = ''`, `authenticated` only; access = owner of the approved doctor
  application by application id, else `not_found`):
  - `my_doctor_profile(p_workspace)`: reference, credentials (read-only), editable fields, registration
    certificate verified (yes/no).
  - `save_doctor_profile(p_workspace, p_fields jsonb)`: present keys only; rules above; `invalid_input`;
    audit `doctor_profile.saved` (`fields`); cap `doctor_writes_per_hour` (60).
  - Staff: `admin_doctor_list(p_q)` (`partner.doctor.read`; up to 200; name/reference search),
    `admin_doctor_get(p_partner)` (profile, credentials, registration verified, consult modes, owner deletion
    flag; application link).
- **Public:** `directory_row` (doctor) reads `years_experience`, `languages` and consult modes from the profile
  when present; details add `biography`. Consult-mode wording on the page follows `consult_modes`
  (video/audio = online, in_person = at a clinic).
- **Audit viewer:** prefix `doctor_profile.` accepted (`admin_audit_page` replaced from its latest body).

## 3. Apps
- Partner: real doctor workspaces use the record (workspace id stays the application id). Doctor **Profile**
  page: read-only credentials card, editable biography, languages (comma list), years of experience,
  consultation modes (checkboxes). Doctor dashboard keeps the C1 directory card. Other doctor pages stay
  "available soon".
- Admin: a **Doctors** tab beside doctor Applications on `/queues/doctor`; `/doctors` list and `/doctors/[id]`
  detail (read-only in C3a; C3b adds Verify).
- Web: doctor page shows "About" (biography), languages, experience, modes.

## 4. Tests
pgTAP `29_c3a_doctor_record.test.sql`: record on approval with the listing reference; backfill; profile
defaults from the application; owner saves (rules, absent keys kept); another doctor / clinic owner
`not_found`; suspended doctor `not_found`; staff list/get roles (doctor_reviewer yes, shop/clinic reviewer no);
directory row shows biography and modes; audit; grants. Journeys: doctor edits profile; admin sees the doctor;
web doctor page shows the biography.

## 5. Review decisions (rev 2)
- **Consultation modes are NOT editable in C3a** (they drive search, online lists and whether a city is shown);
  `doctor_profiles` has no `consult_modes` column; modes keep coming from the application and change through
  HCQ review with the credentials in C3b. Search, nearest and online-doctor functions are unchanged.
- **Editable:** `biography` (null or 1-1500, refused with `invalid_field:biography` when it contains "verified"
  or "a-curexpress", case-insensitive: Addendum B), `languages` (null or 1-10 entries of 2-40 chars, trimmed,
  de-duplicated, empty entries dropped), `years_experience` (null or 0-70).
- **Copy on creation never fails:** languages are copied only when each entry is 2-40 chars (else dropped);
  experience only when 0-70 (else null). Null profile values fall back to the application in every read
  (biography has no fallback).
- **Record creation:** inside `partner_applications_create_shop()` (latest body in 20261211130000_c2a_clinic_team.sql) after `partner_listing_ensure`; `partner_create_doctor_record` is idempotent (restore
  after suspension makes no second record) and writes no audit rows (13_p1_legacy effects unchanged); backfill
  for approved and suspended doctors with a listing. `partner_listings.partner_id` stays null for doctors.
- **Cap:** `doctor_writes_per_hour` (60, seeded) over the caller's `doctor_profile.%` audit rows on this record in
  the last hour; save takes `partner_lock` first.
- **Admin:** list includes approved and suspended doctors (with the status); `doctor_profile.saved` added to the
  audit viewer and `admin_audit_page` accepts `doctor_profile.`; `/doctors*` highlights the doctor queue; a
  Doctors tab beside doctor Applications.
- **Public:** `badge` stays `registered`; tests assert it, and that `partner_verified_on` is null for doctors.
- **Tests added:** 40-character language and no `consult_mode` at approval; suspend/restore keeps one record;
  doctor ids refused by shop/clinic access helpers and absent from `my_partner_workspaces`/`my_team_state`;
  biography with "verified" refused.

## 6. Build notes
- Results: pgTAP 29 files / 1,557 tests (25 new + grants); partner journeys 38 (1 new: biography saved, wording
  refused); admin journeys 35 (1 new: Doctors tab and detail); smoke and web directory pass; lint, typecheck,
  unit clean (the known flaky web unit test passed on rerun). Test purges remove `doctor_profiles`.
