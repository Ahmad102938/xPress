# DP1: doctor profile details (conditions, education, experience, registration year, photo)

- **Status:** rev 2 (2026-12-30), goldfish review applied. **§13 is the build contract and wins over §5-§11.** Scope and decisions approved by the owner 2026-12-30.
- **Depends on:** C3a (doctor record), C3b-1/C3b-2 (verification, reviewed changes), C6 (public places), C11 (photo handling), L1 (directory), BP0a.
- **Reference images:** `docs/design/doctor-profile/`. A visual direction, never a source of data or claims.
- **Next phases:** DP2 public page, DP3 booking panel, DP4 saved doctors and reviews. Each has its own approval.

## 1. Problem

The public doctor page can show a name, speciality, qualification line, years, languages, biography, clinics, fees and timings. The approved design also needs conditions treated, education and experience entries, the registration (number, council, year), a photo, each clinic's address, hours and pin, and similar doctors. No table holds the first group, and the public reads do not return the rest.

## 2. Owner decisions (2026-12-30)

| # | Decision |
|---|---|
| DP-1 | A **first-time fill** of education or registration year is reviewed by HCQ but **keeps** Verified and booking. Changing a value that is already approved follows the existing rule: Verified ends and booking is switched off. |
| DP-2 | Registration number, council and year are **public** on a listed doctor's details page. This replaces L-3. |
| DP-3 | A doctor photo is included. HCQ reviews it before patients see it. It never affects the badge. |
| DP-4 | Conditions come from a list kept in the database. We draft it, HCQ approves the wording, and later changes go through migrations. No admin editor now. |

## 3. Goals

- **G1** A doctor picks up to 12 conditions from the list and enters up to 10 experience entries. Both save at once, like the biography.
- **G2** A doctor proposes the education list (up to 10), the registration year or a photo. HCQ sees proposed next to current, opens the proof, and approves or rejects with a reason.
- **G3** Until HCQ approves, patients keep seeing the last approved values.
- **G4** The public reads return everything DP2 needs and nothing private.

## 4. Non-goals

The public page itself (DP2); slot status and holds (DP3); saved doctors and reviews (DP4); an admin editor for conditions; collecting the new fields at onboarding; changing the free-text speciality; checking experience entries.

## 5. Data

All new tables: RLS on, **every privilege revoked from every API role**, no policies (deny by default), read and written only by `security definer` functions with `search_path = ''`. This is the house pattern of `doctor_profiles`.

| Object | Columns and rules |
|---|---|
| `conditions` | `slug` text PK `^[a-z0-9-]{2,60}$`; `name_en`, `name_hi` 2-80; `active` boolean; `sort_order`; timestamps. Seeded in the migration (about 60; Hindi TODO-review; wording TODO_HCQ). |
| `doctor_conditions` | PK (`partner_id`, `condition_slug`); `position` 1-12; index on `condition_slug`. |
| `doctor_experience` | `id`; `partner_id`; `position` 1-10; `role` 2-80; `place` 2-120; `start_year` required; `end_year` null means present. |
| `doctor_education` | `id`; `partner_id`; `position` 1-10; `degree` 2-120; `institution` 2-120; `start_year` optional; `end_year` required (completed degrees only); `request_id` → `doctor_change_requests`. |
| `doctor_profiles` | adds `photo_file_id` → `shop_files`. |
| `doctor_change_requests` | kind check gains `education`, `photo`; adds `keeps_verification boolean not null default false`. |
| `type_details` | new optional key `registration_year`, a string `^(19|20)[0-9]{2}$`. |
| `shop_file_purpose` | new value `doctor_photo` (own migration: an enum value cannot be used in the transaction that adds it). |

Years are 1940 to the current IST year, and end is not before start. `role`, `place`, `degree` and `institution` refuse `verified` and `a-curexpress` in any case, as the biography does.

The history of education is in the approved requests, so approval **replaces** the doctor's `doctor_education` rows.

## 6. Writes

### 6.1 Direct (doctor)

`save_doctor_profile` accepts two more optional keys; the deployed app, which sends three, is unaffected:
- `conditions`: array of slugs, 0-12, distinct. Each must exist and be active, or already be on this doctor.
- `experience`: array of `{role, place, start_year, end_year}`, 0-10, stored newest first.

Present keys replace the whole list. Errors are `invalid_field:conditions` and `invalid_field:experience`. The audit row carries field names only, as today.

### 6.2 Reviewed (doctor asks, HCQ decides)

| Kind | Proposed | File | Ends Verified when approved |
|---|---|---|---|
| `registration` | number, council, optional `registration_year` | proof | Yes, unless only a missing year is filled |
| `education` | `{entries: [{degree, institution, start_year, end_year}]}`, 1-10 | proof | Yes, unless the approved list was empty |
| `photo` | `{}`; the server records `{photo_file_id}` | `doctor_photo`, JPEG, up to 2 MB | Never |

- **`keeps_verification`** is computed by the database at approval, never sent by a client, and is true only for the two "unless" cases.
- **`doctor_credentials_changed_since`** covers name, registration, qualifications and education, and skips rows with `keeps_verification`.
- Booking is switched off only for a credential kind without `keeps_verification`.
- `admin_verify_doctor` also refuses (`change_pending`) while an education request waits.
- **Compatibility:** a registration request without a year (older app) carries the current year over. The current registration value contains `registration_year` only when one is set, so requests already pending do not become stale.
- Education entries are normalised (trimmed, integer years, sorted by end year then start year, newest first), so reordering alone is `no_change`.
- One pending request per kind, proof opened by the deciding reviewer, stale check, caps and own-record refusal: unchanged.

### 6.3 Photo

1. The browser re-encodes to JPEG, at most 1600 px and 2 MB (C11 code), which strips location data.
2. `start_doctor_file` and `finalize_doctor_file` accept `doctor_photo` with those limits. The partner server checks the JPEG signature before asking for review.
3. Approval sets `doctor_profiles.photo_file_id`.
4. `remove_doctor_photo(workspace)` lets the doctor take it down at once. `admin_remove_doctor_photo(partner, reason)` does the same for `partner.doctor.decide`, with a reason, audited without the reason text.
5. Bytes follow the existing `shop_files` retention.

## 7. Reads

- `my_doctor_profile`: adds `registration_year`, `conditions` (slugs), `condition_options` (active list, plus any inactive one still selected), `experience`, `education`, `photo` (8-character key).
- `admin_doctor_get`: adds the same without the options, with condition names, and `photo_file_id`.
- `directory_row`, doctor branch:
  - always `photo` (8-character key) when approved and intact;
  - details only: `registration {number, council, year}`, `conditions [{slug, en, hi}]` (active only), `education`, `experience`.
- `directory_places`, doctor branch: each clinic adds `address`, `area`, `pincode`, `lat`/`lng` (current confirmed pin only), `hours`, `open_now`, `logo`. These are already public on the clinic's own page.
- `directory_doctor_photo(reference)` → path and MIME for the web server; listed doctor and intact file only.
- `directory_similar_doctors(reference)` → at most 3 listed doctors sharing a city (`directory_city_key`), the same speciality first (trimmed, case-insensitive), then the soonest free slot, then name. Each has name, photo key, speciality, verified, lowest public fee and `next_slot` (only when booking is open). Slots are computed for at most 12 candidates. An online-only doctor returns none.

New public functions are granted to `service_role` only. Conditions appear on the details page only, never in lists or home cards (Product Context §25).

**Never returned:** documents, file paths to browsers, phone, email, owner, PAN, request history, staff names, or any address or city of an online-only doctor.

## 8. Screens

**Partner, My profile** (current UI-R1 design):
- The public-profile form gains "Conditions you treat" (searchable multi-select from the list) and "Experience" (add, edit and remove rows). The live preview shows both.
- The credentials table gains rows for Registration year, Education and Photo, each with the existing request-a-change dialog.
- The dialog says plainly whether approval will remove the badge and pause booking, or not.

**Admin, `/doctors/[id]`:** Credentials shows registration year and education. Profile shows conditions and experience ("Entered by the doctor, not checked by HCQ") and the photo status with audited Open and Remove. Change requests render education as a list, current next to proposed.

**Web:** only the payload schema in `packages/db` changes, all fields optional.

New strings in en and hi (admin en only).

## 9. Sample data

`supabase/sample/doctor-profile.sql`, run by `pnpm db:sample` on the local stack only. It creates "Sample" doctors and clinics with example.test logins and reserved test numbers. It stops unless the Vault secret `app_environment` is `local` or `staging`. Running it on the shared remote needs a separate owner approval. It is not part of `seed.sql`, because pgTAP and the journeys count rows.

## 10. Migrations

| File | Content |
|---|---|
| `dp1a_enums` | `doctor_photo` |
| `dp1b_doctor_details` | tables, list, `registration_year`, writes, own and staff reads |
| `dp1c_doctor_photo` | photo column, file rules, photo request, remove functions |
| `dp1d_public_reads` | §7 public reads |

Additive only. Old apps keep working: admin and partner ignore unknown request kinds; the web parser ignores unknown keys. **Deploy order:** database, admin, partner, web. Rollback: a new migration restoring the replaced bodies; tables may stay.

## 11. Tests

- **pgTAP `48_dp1_doctor_details`:** no API role can read or write any new table; another doctor, a clinic owner, anon and a clinic reviewer are refused; list limits, bad years, unknown or inactive conditions and verification wording; first-time fill keeps Verified and booking; a later change ends both; photo never does; stale, duplicate and unopened proof; registration request without a year; public payload allowed keys, and none of the private ones; online-only doctor shows no address; suspended doctor returns nothing; similar doctors order, city and limit.
- **Unit:** core schemas, payload parsers with and without the new keys, partner form states and errors, admin rendering of education.
- **Journeys:** doctor fills conditions and experience and requests education; admin opens the proof and approves.

## 12. Risks

| Risk | Answer |
|---|---|
| Experience looks checked by HCQ | Label in admin now, "Provided by the doctor" on the page in DP2 |
| A first-time education list contradicts the certificate | The reviewer must open the proof before approving |
| Free-text speciality ("Cardiologist", "Cardiology") weakens matching | Accepted now; a speciality list is a later decision |
| Slot computation for similar doctors is slow | At most 12 candidates, cached 60 s; measured in T1 |

## 13. Review decisions (rev 2, build contract)

Four reviewers (accuracy, design, readiness, scope). Applied:

**Data**
- `registration_year` is `doctor_profiles.registration_year smallint` (check 1940-2100), **not** a `type_details` key: applicants can write `type_details` directly while drafting, so an unreviewed year could have been published. `partner_type_details_ok` is unchanged.
- No `keeps_verification` column. `doctor_change_ends_verification(kind, previous, proposed)` derives it from the frozen request. It is the only place the rule lives; approval, `doctor_credentials_changed_since` and both apps' dialogs (`ends_verification` on pending rows, `first_fill` for the doctor) use it.
  - registration keeps Verified only when number and council are unchanged, no year was approved and one is proposed;
  - education keeps Verified only when the approved list was empty;
  - photo and consult_mode never end it.
- The three doctor tables stay as approved. `doctor_photo_purges` (file_id PK, claimed_until, bytes_deleted_at) is added: without it a removed face photo would stay in storage for ever.
- `doctor_profiles` also gets `photo_removed_at`, `photo_removed_reason` (HCQ removals; shown to the doctor; cleared by the next approved photo).

**Requests, per kind**

| | registration | education | photo |
|---|---|---|---|
| `p_proposed` | number, council, optional `registration_year` (string) | `{entries: [...]}` | exactly `{}` |
| Stored and current value | year key only when set | `{entries: [...]}`, `[]` when none | `{photo_file_id: id or null}` |
| File purpose | `credential_proof` | `credential_proof` | `doctor_photo` |
| Approval writes | `type_details`, year | `doctor_education` | `photo_file_id` |
| Stale check | yes | yes | no: each photo stands on its own |

- `type_details` is written only for name, registration, qualifications and consult_mode.
- An omitted year is carried over only when number and council are unchanged; otherwise the year is cleared. The result is written into `proposed`, so the reviewer sees exactly what will be published. A year cannot be cleared by itself.
- Every education entry stores all four keys (`start_year` null when absent). Sort: end year, start year (nulls last), degree, institution. Case-insensitive duplicates are refused.
- One proof file must show every entry. The admin sees the approved qualifications line beside the entries, and the dialog says to reject an entry that goes beyond it.
- Error codes: `invalid_field:education|registration_year|conditions|experience`, `file_required`, `invalid_file`, `reason_required`, `not_found`, plus the existing ones.

**Text checks.** `role`, `place`, `degree` and `institution` use one helper: control characters, links, emails, phone numbers and verification wording are refused.

**Photo**
- `shop_files_validate`: `doctor_photo` is JPEG, `.jpg`, up to 2,097,152 bytes. The partner server runs C11's full header check (no Exif, at most 4000 px). Direct RPC calls can skip that server, so the admin's Open photo step repeats it (it refuses to show such a photo and asks for a rejection) and the DP2 public route must refuse to serve one.
- `admin_open_doctor_file`, `discard_doctor_file`, `doctor_file_in_use` learn the purpose.
- The doctor removing a photo also withdraws a pending photo request. HCQ removing one leaves it.
- Purge: `claim_doctor_photo_purge` takes `doctor_photo` files older than 3 hours that are neither the current photo nor on a pending request; the existing daily `photo-purge` job deletes them.
- The uploader confirms the picture shows only them. The partner app shows it through its own byte route.

**Reads**
- `my_doctor_profile.changes`: the pending and the latest decided request **per kind** (the shared "last 5" could hide a rejection).
- Public payloads drop nulls: an absent `end_year` means present.
- `directory_places` takes the clinic fields from `directory_row(clinic, true)`, including `special_days`, so the pin and logo rules exist once. The clinic's hours are `hours`; `week` stays the doctor's timings.
- Similar doctors: city = live clinic cities, else the registration city; online-only doctors excluded on both sides; same speciality first, then a hash that rotates daily (fair, no paid placement); take 3; the next slot is computed for those 3 only, and only while booking is open. Payload includes `reference`.

**Rollout.** Stages: T1 database, T2 admin, T3 partner, T4 web payload, purge job, sample data, docs. Never deploy partner before admin. HCQ approves the conditions list before the migration is pushed. `doctor_staff_record` caps the new staff action; the audit viewer gets labels; test 08's pinned function list and the e2e cleanup helpers are updated.

**Accepted risks**
- Once the registration number is public, it no longer proves that a clinic knows a doctor (C4). The doctor and HCQ still approve every link.
- Listing consent text predates DP-2. The remote has test users only; HCQ must confirm the final consent wording covers registration details before launch.
- Clearing an approved education list needs HCQ help; there is no self-service for it.
