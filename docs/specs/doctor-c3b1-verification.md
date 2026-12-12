# C3b-1: A-CureXpress Verified doctors (Addendum B)

Status: rev 2 (2026-12-12), review applied (§6 is the build contract and wins over §2-§4); built and tested locally; migration pushed to xPress 2026-12-12. C3b is split: **C3b-1** (this: the Verified state, its record, badge,
expiry, revocation; the booking switch) and **C3b-2** (reviewed credential and consultation-mode changes, which
also end verification; the doctor uploading the signed agreement PDF). PC §19 (Addendum B), D5, G16 (default:
signed agreement, admin confirms), hard rule 6. HCQ answers pending (List 2 items 8-9): defaults used.

## 1. Goal
An HCQ doctor reviewer marks an approved doctor **"A-CureXpress Verified"** only after the required checks are
recorded and the signed agreement is confirmed; the public sees a distinct Verified badge with what was checked;
verification ends on expiry or revocation; HCQ can switch a doctor's bookings on or off.

## 2. Data
- `doctor_verifications` (RLS on, no grants; append-only except the revoke columns): `id`, `partner_id`,
  `agreement_version` (1-40), `agreement_signed_on` (date, not in the future), `valid_until` (date, =
  `agreement_signed_on` + `doctor_verification_months` months, default 12, setting), `checks` (jsonb list of the
  keys that were true at verification: `registration_certificate`, `qualification_certificate`, `identity`),
  `verified_by`, `verified_at`, `revoked_at`, `revoked_by`, `revoke_reason` (staff reason rules).
- **Current verification** of a doctor = the latest row with `revoked_at` null and `valid_until >= ist_today()`,
  and the application is `approved`. Anything else = not verified (expired, revoked, suspended).
- `doctor_profiles.booking_enabled` boolean not null default false (+ `booking_set_by/at`).

## 3. Rules
- **Verify** (`admin_verify_doctor(p_partner, p_agreement_version, p_signed_on)`, `partner.doctor.decide`): the
  doctor's application is approved; the registration certificate, qualification certificate and identity proof
  documents are verified (P3) — else `checklist_incomplete` (DETAIL = missing keys); `signed_on` not in the future
  and not so old that `valid_until` < today (`invalid_field:signed_on`); no current verification
  (`already_verified`); not the reviewer's own record (`own_record`); staff cap. Audit
  `doctor_profile.verified`.
- **Revoke** (`admin_revoke_doctor_verification(p_partner, p_reason)`): current verification only (`not_found`
  otherwise); reason required (`staff_reason_ok`); audit `doctor_profile.verification_revoked`.
- **Booking switch** (`admin_set_doctor_booking(p_partner, p_enabled)`): audit `doctor_profile.booking_set`.
  Enabling needs the registration certificate verified (Addendum B "checks complete"); stored only (booking
  arrives in C7).
- Reads: `my_doctor_profile` adds `verification` `{state: registered|verified|expired|revoked, valid_until,
  revoke_reason}` and `booking_enabled`; `admin_doctor_get` adds the current/latest verification, the check list
  status and `booking_enabled`; `admin_doctor_list` adds `verified`.
- **Public:** `directory_row` (doctor) keeps `badge: 'registered'` for older web builds and adds
  `verification: {checked: [...], valid_until}` only while currently verified. The web shows the **Verified**
  badge (shield, distinct) with a short explanation ("HCQ checked this doctor's registration, qualifications and
  identity, and the doctor signed the A-CureXpress agreement. This is not a guarantee of clinical outcomes.")
  when `verification` is present, otherwise the Registered badge. Never both.

## 4. Apps
- Admin doctor page: "Verification" section (state, checks with done/missing, Verify form: agreement version +
  signed-on date; Revoke with reason) and "Bookings" switch. Doctors list: Verified column.
- Partner doctor Profile: a "Verification" card (Registered Doctor / Verified until date / Expired / Revoked with
  reason) and "Bookings: on/off (set by HCQ)".
- Web: doctor card and page badge as above; Verified explanation on the page.

## 5. Tests
pgTAP `30_c3b1_doctor_verification.test.sql`: verify refused with missing checks (DETAIL), future or too-old
signed date, own record, roles; verify → directory `verification` present, badge key still `registered`;
second verify `already_verified`; revoke needs reason → directory has no `verification`; expiry (valid_until in
the past) → not verified; suspended → not verified; booking switch rules; audit; grants. Web unit: card/page show
exactly one badge. Journeys: admin verifies; partner sees Verified; web page shows the Verified badge.

## 6. Review decisions (rev 2)
- **Checks (live):** keys and document types, in this order: `registration_certificate` =
  `medical_registration_certificate`, `qualification_certificate` = `qualification_certificate`, `identity` =
  `id_proof`; a document counts when `deleted_at is null and review_state = 'uploaded' and verified_at is not
  null`. `checklist_incomplete` DETAIL = missing keys, comma-separated, in that order. `checks` stores all three.
- **One shared rule** `doctor_verification_current(partner) returns doctor_verifications` (internal): the latest
  row (`verified_at desc, id desc`) that is not revoked, `valid_until >= ist_today()`, the application is
  `approved`, **and all three documents are still verified** (P3 clears `verified_at` when credentials change, so
  verification ends automatically: Addendum B step 6). Used by every read, the directory and the booking rule.
- **State for display** (latest row, precedence): `revoked` > `expired` (`valid_until < ist_today()`) >
  `checks_lapsed` (a document no longer verified) > `verified`; no row = `registered`. A suspended doctor shows
  as not verified everywhere; after a restore the verification counts again if still within `valid_until` and
  the checks hold (intended).
- **All three staff actions** (`partner.doctor.decide`): `staff_require` first, then `own_record`
  (`partner_applications.owner_user_id = auth.uid()`), then `staff_action_cap(array['doctor_profile.verified',
  'doctor_profile.verification_revoked', 'doctor_profile.booking_set'], 'staff_doctor_decisions_per_hour', 120)`
  (seeded), then `partner_lock`, then the checks. Revoke reason: `reason_required` unless `staff_reason_ok`.
- **Dates:** `valid_until = (signed_on + make_interval(months => N))::date`, N read at verify time; `valid_until`
  is the last valid day (IST). `signed_on` in the future or with `valid_until < ist_today()` →
  `invalid_field:signed_on`.
- **Booking:** `booking_enabled` is stored; it counts for bookings (C7) only while the application is approved
  and the registration certificate is verified. Enabling needs the registration certificate verified
  (`checklist_incomplete`).
- **Two-person removal (G18):** deferred; one reviewer revokes with a reason (audited). Added as an HCQ question.
- **Web:** `doctorRow.verification: z.object({ checked: z.array(z.string()), valid_until: z.string() }).optional()`
  (non-strict; unknown check keys ignored). The doctor badge is chosen **only** from `verification` (never from
  `badge`, which stays `'registered'` for older builds) on the listing card, the nearby card and the details
  page; exactly one badge. Revocation shows publicly within about a minute (60 s directory cache).
- **Admin:** error keys `checklist_incomplete`, `already_verified`, `own_record`, `invalid_field`,
  `reason_required`, `rate_limited`, `not_editable` with messages; audit viewer lists the three actions.
- **Out of scope:** notifications (verified, expiry reminders), admin queue filters by verification state.

## 7. Build notes
- Results: pgTAP 30 files / 1,582 tests (24 new + grants); partner journeys 38, admin journeys 35 (the Doctors
  journey now verifies a doctor through the panel); web directory 8 (1 new: Verified badge and explanation, no
  Registered label in the page content); web unit tests parse payloads with and without `verification`;
  lint, typecheck and unit clean. Web smoke: `patient-only.spec.ts` "removed partner stubs…" failed once on
  `/for-doctors` and passed on rerun (intermittent, unrelated).
- Test purges remove `doctor_verifications`; the admin staff purge clears doctor booking setters and
  verifications first.
