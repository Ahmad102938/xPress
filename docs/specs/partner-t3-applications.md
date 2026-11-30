# T3: Partner applications, statuses and review

* **Author:** Ahmad102938
* **Date:** 2026-11-27 (revision 2, after review round 1)
* **Status:** DRAFT, awaiting project-owner approval. No migration is written until it is approved.
* **Depends on:** T1 (approved 2026-11-26) and T2 (approved 2026-11-27).
* **Review:** round 1 found 6 blockers, 29 majors and 18 minors (`t3_goldfish_review.md`, repo
  root, not for commit). §18 shows how each is handled.

---

## 0. Where T3 sits

| Task | Spec | Scope | Status |
|---|---|---|---|
| T1 | `docs/specs/partner-t1-patient-gate.md` | Patient sign-up gate requires the `patient` role | Approved 2026-11-26 |
| T2 | `docs/specs/partner-t2-shared-auth.md` | Shared server-side sign-in code, limits, logger | Approved 2026-11-27 |
| **T3** | this file | Partner sign-up finish, applications, statuses, decisions log, review items, review function, settings, consents | Draft |
| T4 | not written | Documents and storage. It replaces two small hook functions from T3 (§6.11) and adds the document settings. | Waits for T3 |
| T5 | not written | Partner screens, partner proxy, the moved UI leaves | Waits for T4 |
| SEC-1 | not written | Stop direct Auth API contact changes that skip the recent sign-in check | Approved in principle; before production launch |

## 1. Glossary and references

| Term | Meaning |
|---|---|
| **project owner** | The project lead who approves this spec. |
| **applicant** | The signed-in person who owns an application (`owner_user_id`). |
| **reviewer** | A user holding `partner_reviewer` or `admin`, on an MFA (`aal2`) session. |
| **partner type** | `shop` (medical shop or pharmacy), `clinic`, or `independent_doctor`. |
| **editable** | Status `draft` or `needs_changes`. Only then can the applicant change fields. |
| **active application** | Any status except `rejected`. A user has at most one. |
| **round** | `review_round`: 0 before the first submit, then +1 on each submit. Review items and decisions record their round. |
| **section** | A named group of fields (§6.5). Review items point at sections. |
| **sensitive column** | `pan` and `gstin`. The applicant can write them but never read them back; no API role can select them. |
| **recent sign-in** | The current session was created within `recent_auth_minutes` (T2 decision T2-8). It can be faked by a direct phone change until SEC-1 (T2 §3). |
| **onboarding open** | Both kill-switch layers are on (§6.7). |
| **environment marker** | The Vault secret `app_environment`, whose value is `local` or `staging`. Production never has it. The dev script requires it (§11). |

References used in this spec:
- **P1–P20** are the project owner's partner decisions (2026-11-26). Each one used here is restated
  where it applies.
- **PO-nn** ids are findings in the earlier register; **R-nn** ids are this spec's review round 1.
  Both are glossed in §18.
- **Cross-task rules** (project owner, 2026-11-26):
  1. Policy helpers get explicit EXECUTE grants, and a test checks them.
  2. Per-user limits live inside the database functions, counted from existing rows.
  3. Recent sign-in is enforced in the database.
  4. PAN and GSTIN are write-only and validated without CHECK constraints.
  5. Runtime settings live in `app_settings`.
  6. Each spec is self-contained.
  7. Stale docs are fixed in the PR that makes them stale.
- **D23** is the Product Context decision this spec proposes (§16).

## 2. Problem

HCQ needs medical shops, clinics and independent doctors to apply, and HCQ staff to approve or turn
them down, before anything about them reaches patients. The project owner's rules:

- A partner can only fill in a draft, submit it and see its status until it is approved.
- The database decides every status change, through `security definer` functions only.
- The applicant can never write status or review fields, never read another application, and never
  read PAN or GSTIN back.
- Approval grants the role `partner`. It carries no access to patient data and needs no MFA.

All three apps share one database, so the deployed patient site must keep working.

## 3. Goals and non-goals

**Goals**

| # | Goal |
|---|---|
| G1 | `finish_partner_signup()` gives a confirmed account a `profiles` row and current platform Terms. No role, no patient profile, never overwrites a profile field. |
| G2 | `partner_applications` with RLS, column grants, write-only sensitive columns, and validation in one trigger that never echoes a value. |
| G3 | Status changes only through `create_`, `submit_`, `withdraw_` or `review_partner_application`, with row locks, idempotent submit, per-user limits and audit. |
| G4 | `partner_decisions`: an append-only log of each status change with its reason (pending Q1), so no reason is lost. |
| G5 | `partner_review_items`: append-only, by round, section targets (document targets after T4). |
| G6 | `my_partner_state()`: one call that tells the partner site where the user belongs. |
| G7 | Runtime settings in `app_settings`; the kill switch in two layers. |
| G8 | Two consents, `partner_agreement` and `partner_listing`, recorded at submit. |
| G9 | `has_role('partner')` needs no MFA; `partner_reviewer` does. A partner-only user reads no patient rows. |
| G10 | The database recent-sign-in check and request ids in audit rows. |
| G11 | A catalog test of EXECUTE grants on every function that policies, CHECK constraints or column defaults call. |
| G12 | `docs/dev-approve-partner.sql` for test approvals, through the real function, never in production. |

**Non-goals**
- Documents, storage, the logo, document review items, document settings (T4).
- Screens (T5).
- Reviewer read policies, internal reviewer notes, a PAN reader, a function that grants
  `partner_reviewer`, enabling TOTP in local config (admin-app task).
- The Verified badge, payouts, fees, rosters, schedules, inventory.
- Licence-expiry handling and an `expired` status (D1; shop-profile module).
- Copying approved claims into operational profiles. Later modules read only approved rows,
  through their own snapshot at approval time (T3-C5).

## 4. Decisions

**(PO)** marks a project-owner decision.

| # | Decision | One-line reason |
|---|---|---|
| T3-1 | **(PO)** One new role, `partner`: granted at approval, revoked at suspension, granted again at restore. New role `partner_reviewer`; `admin` may also review. | Ownership RLS does the work; no broad access. |
| T3-2 | **(PO)** `has_role()` skips the `aal2` rule for `patient` and `partner` only. The legacy roles (`shop_partner`, `clinic_admin`, `doctor` and the others) keep needing `aal2`. | Partners use no MFA now; staff roles keep it. |
| T3-3 | **(PO)** One active application per user (unique index on `owner_user_id where status <> 'rejected'`). | A suspended user can't re-register. |
| T3-4 | **(PO)** The applicant edits fields with a direct `UPDATE` (column grants plus RLS limited to editable). Inserts and status changes go through definer functions. | Column grants make status and review columns unwritable. |
| T3-5 | **(PO)** `pan` and `gstin` are selectable by **no** API role, `service_role` included. The applicant sees `pan_last4` and `gstin_last4`. | Write-only (PO-47). The future reviewer reader is a definer function (admin task). |
| T3-6 | **No CHECK constraints on `partner_applications`** except `not null` and the enum types. All format rules live in one BEFORE trigger that checks only the columns that changed, uses regex comparisons (never casts that echo input), and raises `22023 invalid_field:<column>`. | Fixes R01: a CHECK calling an ungranted helper fails every applicant update, as tested locally. Fixes R08: a CHECK failure can describe the row in its error detail. One mechanism, one test. |
| T3-7 | Every partner read uses an explicit column list: `PARTNER_APPLICATION_COLUMNS` in `@acurexpress/core`. A pgTAP test checks that the list equals the selectable columns. | `select *` fails because of T3-5 (PO-41, R41). |
| T3-8 | **(PO)** `type_details` is one `jsonb` column. The trigger rejects unknown keys, wrong JSON types and out-of-range lengths on write, and caps the value at 4 KB. Submit checks completeness. No `pg_jsonschema`. Literal key lists are tested on both sides (§10.3). | Few fields, none queried. |
| T3-9 | **(PO)** Shop `shop_kind` takes `medical_shop`, `pharmacy` or `both`. Shops record `drug_licence_issuing_authority` (D1). `type_details.drug_licence_expiry` is the only expiry. | D1, PO-32. |
| T3-10 | Approval in T3 is the **shop listing** approval ("Registered"). For `pharmacy` and `both`, dispensing is the separate later approval of D2. The applicant's request for it is recorded as the requested capability `pharmacy_dispensing`, set automatically by the trigger when `shop_kind` is `pharmacy` or `both`, next to the optional `online_medicine_orders`. | D2 needs two approvals; `requested_capabilities` holds the second request (R24). |
| T3-11 | **(PO)** Dropped: `language`, claimed lat/lng, `previous_application_id`, the `(status, submitted_at)` index. Foreign-key indexes added. | PO-33. |
| T3-12 | `partner_status_history` stays dropped **(PO)**. **Proposed (Q1):** a narrower append-only `partner_decisions` table: one row per status change, with round, from, to, actor, reason and `created_at`. The applicant can read their own rows. | Product Context §20 says to log every status change with actor, previous state, new state and reason. `audit_log` can't hold reasons (no free text), and `decision_reason` is overwritten on the next change (R07). |
| T3-13 | **(PO)** Applicant withdrawal: `draft` or `needs_changes` → `rejected`, recorded with `withdrawn = true` in `partner_decisions` and `decision_reason = null`. A reviewer may also move `needs_changes` → `rejected`. | A wrong type or abandoned draft must not hold the slot. A flag, not reason text, so reviewer text can't collide with it (R45). |
| T3-14 | **(PO)** Items are not allowed with `approved`, `rejected`, `under_review`, `suspended` or a restore (`items_not_allowed`). `needs_changes` needs at least one. No auto-resolution: the applicant sees the latest round's items. | PO-38. |
| T3-15 | **(PO)** `submit_partner_application(p_id, p_agreement_version, p_listing_version)` records both consents. A version mismatch fails. "Current" for these two is the **latest** row per type, granted at the current version (`has_current_consent`). Platform Terms keep the existing `has_current_terms` (any granted row at the current version), unchanged. | One step. Listing can be withdrawn later by a newer row. Terms behaviour stays as approved in T1 (R22). |
| T3-16 | **(PO)** Runtime settings live in `app_settings` (§6.7). GSTIN required per type is a one-row migration. | P8, PO-10. |
| T3-17 | **(PO, approved 2026-11-27)** Section audit uses a BEFORE update trigger. Changed column names go into `audit_pending_fields`. One `partner_application.section_saved` row with the merged list is written when the last flush is older than `partner_section_audit_minutes` (default 10), and always inside submit, withdraw and every review transition. A draft that is abandoned keeps its unflushed names in the row; they are flushed when it next changes status. | Audit rows are append-only, so they can't be merged after writing. |
| T3-18 | `submit_partner_application` requires `session_is_recent()`, else `reauth_required`. `session_is_recent()` is internal (no API grant): the app's UX check stays the T2 cookie. With no session id, or no session row, it returns false. | Cross-task rule 3; one database clock (R36). |
| T3-19 | `write_audit` becomes plpgsql. It reads `request.headers` inside its own exception block, so an empty or malformed header never fails the write. It stores `metadata.request_id` only when the value matches `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`, and its comment calls it an untrusted correlation id. | R02: a cast error would break every audited patient write. |
| T3-20 | **(PO, approved 2026-11-27)** Kill switch in two layers. (a) `app_settings.partner_onboarding_enabled`, global, by migration, **not public**. (b) The Vault secret `partner_onboarding_env_enabled = 'yes'`, per environment, set in the dashboard. `partner_onboarding_open()` is true only when both hold, and false when Vault or the secret is missing. It gates `finish_partner_signup`, create and submit. Reviews and withdrawals keep working when it's off, so in-flight work can finish. | Production stays closed while staging tests. Gating sign-up keeps partner-first accounts out of production before launch, which preserves T1's rollback window (R10). |
| T3-21 | Per-user limits inside functions (cross-task rule 2): `create_partner_application` refuses with `rate_limited` when the user created `partner_max_applications_per_day` (default 3) applications in the last 24 h. Submit is bounded by idempotence; withdraw by the create cap. | Ends the create/withdraw loop (R11, T2-C3). |
| T3-22 | `finish_partner_signup` takes exactly the lock T1 uses: `pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0))`. | Both functions write `profiles` and Terms (R33). |
| T3-23 | State/UT codes are a literal list inside the trigger. Specialities, councils and languages are checked by zod in the app, and only by type and length in SQL. | No helper is called from a CHECK (R01). Content lists change with HCQ content. |
| T3-24 | T4 hooks: `submit` calls `partner_documents_missing(p_id) returns text[]` (T3 returns an empty array), and `review` calls `partner_review_target_valid(p_app, p_type, p_key) returns boolean` (T3 accepts only `section` targets). T4 replaces those two small functions, not the long ones. | R29. |
| T3-25 | `review_partner_application` takes `p_internal_note text default null` now, and raises `not_supported` when it isn't null until the admin task adds the notes table. | The admin task can add notes without a signature change or an overload (R31). |
| T3-26 | **(PO)** Production launch gate: the partner site does not go live in production until the admin review app, the file verifier and scanner (T4, its §5.9 gate) and SEC-1 exist. No break-glass function. Proposed as D23. The kill switch is how it's enforced in the database; the absence of a production Vercel deploy is how it's enforced in the app. | R50: these are one gate with two enforcement points. |

## 5. User journeys

**J1. Partner-first sign-up.** A new confirmed account on the partner site, with onboarding open,
calls `finish_partner_signup('Asha Test', 'email')`. A `profiles` row and the current Terms
consent are created. No role. `my_partner_state().application` is null, so the site routes to type
selection.

**J2. Existing patient applies.** The account already has a profile, `patient` and current Terms.
`finish_partner_signup` adds nothing and changes no field. Creating an application works as in J3.

**J3. Draft to submit.**
1. `create_partner_application('shop')` returns an id (status `draft`, round 0).
2. Autosave runs `UPDATE ... RETURNING id`. Each save is validated by the trigger, which also
   collects field names.
3. Submit: `submit_partner_application(id, '<agreement version shown>', '<listing version shown>')`
   checks onboarding is open, the recent sign-in, the versions, completeness and documents (T4). It
   records both consents, sets `submitted` and round 1, and flushes the section audit.
4. A second submit returns ok and adds nothing.

**J4. Needs changes, then resubmit.**
1. The reviewer sends `needs_changes` with a reason and items such as `{section: pan}`.
2. The applicant sees the reason and the round-1 items, edits, and resubmits (round 2).
3. Round-1 items are no longer shown.
4. Both decisions stay in `partner_decisions`.

**J5. Approve.** A reviewer on `aal2` approves. The status becomes `approved`, `partner` is
granted, and the site routes to the dashboard.

**J6. Reject, then start again.** A rejection with a reason. The applicant may create again, within
the daily cap.

**J7. Withdraw.** The applicant withdraws a draft to pick another type. The application becomes
`rejected` with `withdrawn = true`, and the slot is free.

**J8. Suspend and restore.** Suspension, with a reason, revokes `partner`. The applicant sees the
status page and can't create a new application. Restore, with a reason, grants it again. No
re-consent: the approved round's consents stand, unless withdrawn. Alternatively the reviewer moves
it to `rejected`, which frees the user.

**J9. A partner-only user touches patient data.**
- Selects on `patient_profiles`, `profile_access`, `patient_addresses` and
  `account_deletion_requests` return 0 rows.
- `create_dependent` raises `P0001 not_found` (no self grant, `03_patient_profiles.test.sql:193`).
- `record_consent` raises `42501` (T1-10).
- `has_role('patient')` is false.

**J10. One person, a clinic and a doctor practice.** Not supported yet (P12: one active
application). They apply for one and contact HCQ support (TODO_HCQ in the FAQ, T5).

## 6. Design

### 6.1 Enums (migration M1)

```sql
alter type public.app_role add value if not exists 'partner';
alter type public.app_role add value if not exists 'partner_reviewer';
alter type public.consent_type add value if not exists 'partner_agreement';
alter type public.consent_type add value if not exists 'partner_listing';
alter type public.consent_source add value if not exists 'partner_onboarding';
create type public.partner_type as enum ('shop', 'clinic', 'independent_doctor');
create type public.partner_application_status as enum
  ('draft', 'submitted', 'under_review', 'needs_changes', 'approved', 'rejected', 'suspended');
create type public.partner_review_target as enum ('section', 'document');
```

`'document'` is created now because enum values can't be removed later and T4 needs it. Until T4,
`partner_review_target_valid` rejects it. M2 and M3 use these values, so M1 is its own migration,
and so its own transaction.

### 6.2 Shared function changes (migration M2)

These change objects the patient site uses, so they sit in their own migration, separate from the
partner tables, with their own rollback (§12).

- **`has_role(app_role)`:** the body above, with `p_role in ('patient', 'partner')` instead of
  `p_role = 'patient'`. Same signature, grant and volatility. Comment: "Any role other than
  patient and partner requires an aal2 session."
- **`write_audit(uuid, text, text, uuid, jsonb)`:** plpgsql (T3-19):

  ```sql
  declare v_rid text; v_meta jsonb := coalesce(p_metadata, '{}'::jsonb);
  begin
    begin
      v_rid := nullif(current_setting('request.headers', true), '')::json ->> 'x-request-id';
    exception when others then v_rid := null;
    end;
    if v_rid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_meta := v_meta || jsonb_build_object('request_id', v_rid);
    end if;
    insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata)
    values (p_actor_id, p_action, p_subject_type, p_subject_id, v_meta);
  end;
  ```
- **New internal helpers:**
  - `session_is_recent()` (T3-18);
  - `has_current_consent(uuid, consent_type)` (T3-15). Latest row per type by
    `created_at desc, id desc`. Two rows of one type are never written in one transaction, so ties
    don't occur outside tests, and tests set `created_at` explicitly.
- **Legal rows** (TODO_HCQ text and versions):

  ```sql
  insert into public.legal_versions (consent_type, version) values
    ('partner_agreement', 'draft-2026-11'), ('partner_listing', 'draft-2026-11');
  ```

  `packages/core/src/legal.ts`: `LEGAL_VERSIONS` gains both keys, and
  `hasPlaceholderLegalVersions(documents = PATIENT_LEGAL_DOCUMENTS)` takes an optional list whose
  default is the patient list (`terms_privacy`, `marketing`). The patient caller
  (`apps/web/src/config/auth-methods.ts`) doesn't change (R28).
- New comments on `app_role`, `consent_type` and `consent_source`.

### 6.3 `partner_applications` (migration M3)

| Column | Type | Trigger rule (on change) | Required at submit |
|---|---|---|---|
| `id` | uuid pk default `gen_random_uuid()` | — | — |
| `owner_user_id` | uuid not null → `auth.users(id)` on delete restrict | — | — |
| `partner_type` | `partner_type` not null | — | — |
| `status` | status enum not null default `'draft'` | — | — |
| `review_round` | int not null default 0 | — | — |
| `business_name` | text | 2–120 characters after trim | yes |
| `description` | text | ≤ 500 | yes (≥ 20) |
| `website` | text | `^https?://[^\s]{3,190}$` | no |
| `contact_name` | text | 2–80 | yes |
| `contact_designation` | text | 2–80 | yes |
| `business_mobile` | text | `^\+91[6-9][0-9]{9}$` | yes |
| `business_email` | text | `^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$`, ≤ 254 | yes |
| `pan` | text, **sensitive** | `^[A-Z]{5}[0-9]{4}[A-Z]$` | yes |
| `pan_last4` | text generated always as `right(pan, 4)` stored | — | — |
| `gstin` | text, **sensitive** | `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` and checksum (§6.4); characters 3–12 must equal `pan` when both are set | when `partner_gstin_required_<type>` = 1 |
| `gstin_last4` | text generated always as `right(gstin, 4)` stored | — | — |
| `address_line1` | text | 3–120 | yes |
| `address_line2`, `landmark` | text | ≤ 120 | no |
| `city` | text | 2–60 | yes |
| `state_code` | text | in the literal list of 36 state/UT codes (T3-23) | yes |
| `pincode` | text | `^[1-9][0-9]{5}$` | yes |
| `requested_capabilities` | text[] not null default `'{}'` | each in (`online_medicine_orders`, `pharmacy_dispensing`); only for `shop`; `pharmacy_dispensing` set by the trigger per T3-10 | — |
| `type_details` | jsonb not null default `'{}'` | §6.6 write rules; ≤ 4096 bytes | §6.6 |
| `submitted_at`, `reviewed_at` | timestamptz | — | — |
| `reviewed_by` | uuid, no FK | — | — |
| `decision_reason` | text | — | — |
| `audit_pending_fields` | text[] not null default `'{}'` | — | — |
| `audit_flushed_at` | timestamptz not null default `now()` | — | — |
| `created_at`, `updated_at` | timestamptz | — | — |

Indexes:
- `partner_applications_one_active_idx`: unique `(owner_user_id) where status <> 'rejected'`;
- `partner_applications_owner_created_idx`: `(owner_user_id, created_at desc)`, for the latest
  rejected lookup and the daily cap.

Triggers (definer, `set search_path = ''`, no API execute; trigger functions aren't called by the
caller's privileges):
1. `partner_applications_validate`, BEFORE INSERT OR UPDATE. On insert it checks every non-null
   column; on update only `NEW` columns that differ from `OLD`. It also sets `pharmacy_dispensing`
   (T3-10).
2. `partner_applications_section_audit`, BEFORE UPDATE OF the 17 applicant columns (§6.8): T3-17.
3. `partner_applications_set_updated_at` (the existing `set_updated_at`).

### 6.4 GSTIN checksum

Map `0–9` to 0–9 and `A–Z` to 10–35. For positions i = 1..14:
- the factor is 1 for odd i and 2 for even i;
- p = value × factor;
- sum += floor(p / 36) + (p mod 36).

The check value is (36 − (sum mod 36)) mod 36, mapped back to a character. It must equal character
15. The same algorithm is in `packages/core` (zod) and in SQL. Test vectors are generated once from
the TypeScript function and pasted as literals into both test suites:
- three valid values;
- each with one character changed;
- a lower-case value (invalid).

### 6.5 Section keys

| Key | Columns |
|---|---|
| `business` | `business_name`, `description`, `website` (logo in T4) |
| `gstin` | `gstin` |
| `pan` | `pan` |
| `address` | `address_line1`, `address_line2`, `landmark`, `city`, `state_code`, `pincode` |
| `contact` | `contact_name`, `contact_designation`, `business_mobile`, `business_email` |
| `type_details` | `type_details`, `requested_capabilities` |

Exported as `PARTNER_SECTIONS` in core. In SQL it's a literal array inside
`partner_review_target_valid`. Literal lists are compared on both sides (§10.3).

### 6.6 `type_details` keys

Write rule = the JSON type and range the trigger enforces on every write. Submit rule = must be
present and non-empty.

| Type | Key | Write rule | At submit |
|---|---|---|---|
| shop | `shop_kind` | string in `medical_shop`, `pharmacy`, `both` | required |
| shop | `owner_name` | string 2–80 | required |
| shop | `drug_licence_number` | string 3–60 | required |
| shop | `drug_licence_issuing_authority` | string 2–120 | required |
| shop | `drug_licence_expiry` | string `^\d{4}-\d{2}-\d{2}$`, checked as a real date with `to_date` inside an exception block that raises only `invalid_field:type_details` | required; after today (IST) |
| shop | `pharmacist_name` | string 2–80 | required |
| shop | `pharmacist_registration_number` | string 3–60 | required |
| clinic | `clinic_registration_number` | string 3–60 | required |
| clinic | `owner_admin_name` | string 2–80 | required |
| clinic | `applicant_is_owner` | boolean | required |
| clinic | `specialities` | array of ≤ 20 strings, each 2–60 | optional |
| independent_doctor | `full_name` | string 2–80 | required |
| independent_doctor | `qualifications` | string 2–200 | required |
| independent_doctor | `speciality` | string 2–60 | required |
| independent_doctor | `medical_registration_number` | string 3–60 | required |
| independent_doctor | `state_medical_council` | string 2–120 | required |
| independent_doctor | `years_experience` | integer 0–70 | optional |
| independent_doctor | `consult_mode` | string in `online`, `at_clinic`, `both` | optional |
| independent_doctor | `languages` | array of ≤ 10 strings, each 2–40 | optional |

Keys of another type, or unknown keys, raise `invalid_field:type_details`. An `UPDATE` replaces the
whole `type_details` value, so the app sends the full object for the section. These are applicant
claims for the reviewer, never shown to patients as verified.

### 6.7 Settings (`app_settings`, M3)

| Key | int | Public | Meaning |
|---|---|---|---|
| `partner_onboarding_enabled` | 1 | **no** | Kill switch layer (a). Read only through `my_partner_state().onboarding_open`. |
| `partner_gstin_required_shop` | 0 | yes | 1 = GSTIN required at submit. |
| `partner_gstin_required_clinic` | 0 | yes | Same. |
| `partner_gstin_required_independent_doctor` | 0 | yes | Same. |
| `partner_review_working_days` | 7 | yes | Shown on status pages (TODO_HCQ). |
| `partner_section_audit_minutes` | 10 | no | T3-17. |
| `partner_max_applications_per_day` | 3 | no | T3-21. |

T4 adds its own document settings (R38). `supabase/tests/03_patient_profiles.test.sql:194` changes
from "count = 1" to "the set of public keys equals {recent_auth_minutes, partner_gstin_required_shop,
partner_gstin_required_clinic, partner_gstin_required_independent_doctor,
partner_review_working_days}" (R06).

`partner_onboarding_open()`: setting = 1 **and**
`exists (select 1 from vault.decrypted_secrets where name = 'partner_onboarding_env_enabled' and decrypted_secret = 'yes')`.
Any error (no Vault, no secret) counts as false.

### 6.8 Grants and RLS on `partner_applications`

```sql
revoke all on table public.partner_applications from public, anon, authenticated, service_role;
grant select (id, owner_user_id, partner_type, status, review_round, business_name, description, website,
  contact_name, contact_designation, business_mobile, business_email, pan_last4, gstin_last4,
  address_line1, address_line2, landmark, city, state_code, pincode, requested_capabilities,
  type_details, submitted_at, reviewed_at, decision_reason, created_at, updated_at)
  on public.partner_applications to authenticated, service_role;
grant update (business_name, description, website, contact_name, contact_designation, business_mobile,
  business_email, pan, gstin, address_line1, address_line2, landmark, city, state_code, pincode,
  requested_capabilities, type_details)
  on public.partner_applications to authenticated;
```

Those 17 update columns are the "applicant columns" the audit trigger watches.

Policies (`to authenticated`):
- `select`: `owner_user_id = (select auth.uid())`.
- `update`: using and with check `owner_user_id = (select auth.uid()) and status in ('draft','needs_changes')`.

No insert or delete policy or grant.

An autosave that races a submit updates 0 rows (the UPDATE re-checks the row after the lock). The
app sends `UPDATE ... RETURNING id` (supabase-js `.update(...).eq('id', id).select('id')`), so
"no row returned" is detectable and means `not_editable` (R32).

### 6.9 `partner_decisions` (M3; pending Q1)

`id` uuid pk; `application_id` → `partner_applications` on delete restrict (indexed);
`review_round` int; `from_status` (null on create); `to_status`; `actor_id` uuid (no FK);
`reason` text ≤ 1000; `withdrawn` boolean not null default false; `created_at`.

- RLS on. `authenticated` gets SELECT on every column except `actor_id`. Policy: application owned
  by the caller (subquery under the applicant's own select policy).
- `service_role` gets SELECT.
- Append-only: UPDATE, DELETE and TRUNCATE are rejected by `reject_mutation` for every role.
- Written only by the definer functions.

`decision_reason` on the application stays as the latest reason, for the status page.

### 6.10 `partner_review_items` (M3)

`id` uuid pk; `application_id` (indexed, on delete restrict); `review_round`; `target_type`;
`target_key` text ≤ 64; `partner_note` text 1–500; `created_at`.

- RLS on. `authenticated` gets SELECT. Policy: application owned by the caller. The admin task
  adds reviewer policies as separate policies, which RLS ORs (R42).
- Append-only for every role; written only by `review_partner_application`.

### 6.11 Functions

All are `security definer`, `set search_path = ''`, revoked from public, anon, authenticated and
service_role, then granted as listed.

**Error channel:** `raise exception '<key>' using errcode = 'P0001'`. The key is the whole message.
`incomplete` adds `detail` = a JSON array of section keys, never values. The trigger raises `22023`
`invalid_field:<column>`. An id the caller can't see gives `not_found`, like a missing one.

**Error keys:** `not_authenticated`, `not_found`, `onboarding_closed`, `already_active`,
`rate_limited`, `not_editable`, `invalid_transition`, `reason_required`, `items_required`,
`items_not_allowed`, `invalid_item`, `own_application`, `not_reviewer`, `incomplete`,
`consent_version_mismatch`, `reauth_required`, `invalid_input`, `not_supported`,
`identity_not_confirmed`, `signup_incomplete`.

| Function | Returns | Grant | Behaviour |
|---|---|---|---|
| `finish_partner_signup(p_full_name text, p_source consent_source)` | void | authenticated | Lock (T3-22). Onboarding open. Confirmed identity, else `identity_not_confirmed`. `p_source` not in (`profile`, `partner_onboarding`) and matches an `auth.identities` provider, else `invalid_input`. Name normalised like `finish_signup` (2–80). Insert `profiles (id, full_name, email, phone, avatar_url, last_seen_at)` exactly as `finish_signup` builds them, **on conflict do nothing**. Insert `terms_privacy` at the current version unless `has_current_terms`, then audit `consent.recorded {type: terms_privacy}`. No role, no patient profile. |
| `my_partner_state()` | json | authenticated | `{has_account_profile, has_current_terms, needs_step_up, recent_sign_in, has_partner_role, onboarding_open, agreement_current, listing_current, review_working_days, application}`. `application` is the active one, else the latest rejected (ties broken by `id`), else null. Its fields are `{id, status, partner_type, review_round, submitted_at, reviewed_at, decision_reason, withdrawn}`. `needs_step_up` uses the same expression as `my_auth_state` (`identity.sql:249-253`). |
| `create_partner_application(p_type partner_type)` | uuid | authenticated | Profile and current Terms, else `signup_incomplete`. Onboarding open. Daily cap (T3-21). Insert draft; a unique violation becomes `already_active`. Decision row `(null → draft)`. Audit `partner_application.created {type}`. |
| `submit_partner_application(p_id uuid, p_agreement_version text, p_listing_version text)` | void | authenticated | `select ... for update`. Not the owner: `not_found`. Already `submitted`: return. Not editable: `not_editable`. Onboarding open. `session_is_recent()`, else `reauth_required`. Versions equal current, else `consent_version_mismatch`. Missing = required columns (§6.3) + GSTIN per setting + strict `type_details` + expiry after today + `partner_documents_missing(p_id)`; if any, raise `incomplete` with the section keys. Insert agreement and listing rows (`partner_onboarding`) where not current. Set `submitted`, `submitted_at = now()`, `review_round + 1`. Decision row. Flush section audit. Audit `partner_application.submitted {round}`. |
| `withdraw_partner_application(p_id uuid)` | void | authenticated | Lock; owner; editable. Set `rejected`, `reviewed_at = now()`, `reviewed_by = null`, `decision_reason = null`. Decision row with `withdrawn = true`. Flush audit. Audit `partner_application.status_changed {from, to, withdrawn: true}`. |
| `review_partner_application(p_id uuid, p_decision partner_application_status, p_reason text, p_items jsonb default '[]', p_internal_note text default null)` | void | authenticated | `has_role('partner_reviewer') or has_role('admin')`, else `not_reviewer`. `p_internal_note` not null: `not_supported`. Lock; `not_found`; `own_application`. Transition §6.12, else `invalid_transition`. Reason rules, else `reason_required`. Items (T3-14), each `{target_type, target_key, partner_note}` passing `partner_review_target_valid`, at most 30, else `invalid_item`. Apply the column effects of §6.12, write the decision row and items, apply the role effect, flush audit. Audit `partner_application.status_changed {from, to, round, items}` and `role.granted` / `role.revoked {role: partner}`. |
| `partner_documents_missing(uuid)` | text[] | none | T3: always `'{}'`. Replaced by T4. |
| `partner_review_target_valid(uuid, partner_review_target, text)` | boolean | none | T3: `section` and key in the literal list. Replaced by T4. |
| `partner_onboarding_open()`, `session_is_recent()`, `has_current_consent(...)`, `gstin_checksum_valid(text)`, trigger functions | — | none | Internal. |

### 6.12 Transitions and column effects

| From | To | Who | Reason | Items | Column effects |
|---|---|---|---|---|---|
| none | `draft` | applicant (create) | — | — | defaults |
| `draft`, `needs_changes` | `submitted` | applicant | — | — | `submitted_at`, round + 1 |
| `draft`, `needs_changes` | `rejected` (withdrawn) | applicant | — | — | `reviewed_at`; `reviewed_by`, `decision_reason` null |
| `submitted` | `under_review` | reviewer | optional | not allowed | `reviewed_by`, `reviewed_at`; `decision_reason` = reason |
| `submitted`, `under_review` | `needs_changes` | reviewer | required | ≥ 1 | same |
| `submitted`, `under_review` | `approved` | reviewer | optional | not allowed | same; grant `partner` |
| `submitted`, `under_review`, `needs_changes` | `rejected` | reviewer | required | not allowed | same |
| `approved` | `suspended` | reviewer | required | not allowed | same; revoke `partner` |
| `suspended` | `approved` (restore) | reviewer | required | not allowed | same; grant `partner` |
| `suspended` | `rejected` | reviewer | required | not allowed | same |

Every change writes one `partner_decisions` row with the reason. Any other pair raises
`invalid_transition`. A Terms or agreement version bump while an application is under review
changes nothing for that application. The new version applies at its next submit.

### 6.13 Patient isolation

No patient-table policy mentions `partner`. Patient policies go through `actable_profile_ids()`,
which needs a `profile_access` row. T1's guard prevents a self profile without `patient`. J9 lists
what a partner-only user sees.

## 7. Migrations and files

| # | File | Contents |
|---|---|---|
| M1 | `supabase/migrations/<ts>_partner_enums.sql` | §6.1. |
| M2 | `supabase/migrations/<ts>_partner_shared_functions.sql` | §6.2. |
| M3 | `supabase/migrations/<ts>_partner_applications.sql` | §6.3–§6.11 objects, settings, `comment on` for every new object; new comments on `profiles` ("created by finish_signup or finish_partner_signup") and `consents` (writers list). |

Other files:
- `supabase/tests/07_partner_applications.test.sql` and `08_function_grants.test.sql` (new);
- `01_foundation.test.sql` (legal rows: 4) and `03_patient_profiles.test.sql:194` (public keys
  set);
- `supabase/seed.sql`: local Vault secrets `partner_onboarding_env_enabled = 'yes'` and
  `app_environment = 'local'`;
- `packages/core`: `legal.ts` and its test, `partner/` (sections, `type_details` keys, zod schemas,
  GSTIN, `PARTNER_APPLICATION_COLUMNS`) and their tests;
- `packages/db/src/database.types.ts` (`pnpm db:types`);
- `docs/rls-matrix.md` (every new table, function, trigger and changed function);
- `docs/AUTH.md` (partner sign-up, `has_role` MFA rule);
- `docs/dev-approve-partner.sql`.

## 8. Deploy order

1. **Prerequisites:**
   - T1 has passed its step 7 in the target environment;
   - the CI migration jobs exist (T1 C0);
   - T2 can deploy in either order.
2. **Local:** `pnpm db:reset` (the seed adds the local Vault secrets), `pnpm db:test`,
   `pnpm supabase db lint`, `pnpm db:types`, then `pnpm lint`, `typecheck`, `test`, `build`,
   `test:e2e` and the web e2e-auth suite.
3. **K5 Step 0 (local, before the PR):**
   - a failing direct PATCH with a bad PAN and an unknown `type_details` key;
   - confirm that the PostgREST response and the Postgres log contain no value;
   - record the result here.
4. **Staging:** CI applies M1, M2, M3. Then the project owner:
   - sets the Vault secrets `partner_onboarding_env_enabled = 'yes'` and `app_environment = 'staging'`
     in **staging only** (dashboard, Vault);
   - runs CQ1–CQ4 (§9);
   - checks `log_parameter_max_length_on_error` is 0 in the staging Postgres settings (K5).
5. **Production:** the project owner approves the CI job. **No Vault secrets** are set, so
   onboarding stays closed (T3-20, T3-26). Then CQ1–CQ4.

## 9. Check queries (read-only, counts only)

```sql
-- CQ1 partner role without an approved application (0)
select count(*) from public.user_roles r where r.role = 'partner'
  and not exists (select 1 from public.partner_applications a where a.owner_user_id = r.user_id and a.status = 'approved');
-- CQ2 approved application whose owner lacks the role (0)
select count(*) from public.partner_applications a where a.status = 'approved'
  and not exists (select 1 from public.user_roles r where r.user_id = a.owner_user_id and r.role = 'partner');
-- CQ3 status changes without a decision row (0)
select count(*) from public.partner_applications a
  where not exists (select 1 from public.partner_decisions d where d.application_id = a.id and d.to_status = a.status);
-- CQ4 T1 invariant (0)
select count(*) from public.profile_access pa where pa.revoked_at is null
  and not exists (select 1 from public.user_roles r where r.user_id = pa.account_id and r.role = 'patient');
```

## 10. Tests

### 10.1 `supabase/tests/07_partner_applications.test.sql`

**Fixture** (as `postgres`, `plan(N)`):
- confirmed users with identities and `auth.sessions` rows (one recent, one backdated 2 h), as in
  `02_identity.test.sql:12-25`;
- **A** partner-first applicant; **B** second applicant; **P** patient; **R** reviewer
  (`partner_reviewer`, plus its own application for the `own_application` case); **M** admin;
  **N** confirmed with no role;
- Vault secret rows created inside the transaction;
- JWT claims per call, with `aal1` or `aal2` and the matching `session_id`.

| Area | Cases |
|---|---|
| Sign-up | A: profile and Terms, no role, no patient profile; repeat adds nothing; P: no field changes, no rows; `profile` / `partner_onboarding` source → `invalid_input`; onboarding closed → `onboarding_closed`. |
| Isolation | B sees 0 of A's applications, decisions and items; every function with A's id as B → `not_found`. |
| Column grants | A: `update set status / reviewed_at / decision_reason / review_round / partner_type / owner_user_id` → 42501; `select pan`, `gstin` → 42501 for authenticated **and** service_role; `select *` → 42501; `PARTNER_APPLICATION_COLUMNS` (literal) selects fine and equals the granted columns from `information_schema.column_privileges`. |
| Trigger validation | Each rule in §6.3 and §6.6: one valid and one invalid write. Invalid → `22023 invalid_field:<col>`; `sqlerrm` and the detail contain no part of the input (checked with `strpos`). GSTIN vectors (§6.4); GSTIN/PAN mismatch; a 5 KB `type_details`; wrong-type key; another type's key; `pharmacy_dispensing` auto-set. An unchanged column with an old bad value doesn't block an update of another column. |
| Editable window | Update works in `draft` and `needs_changes`; `RETURNING` gives 0 rows in every other status. |
| Create | `already_active`; works after a rejection; the 4th create in 24 h → `rate_limited` (the create/withdraw loop stops); `onboarding_closed` with the setting at 0, the secret missing, or the secret ≠ `yes`. |
| Submit | `reauth_required` with the backdated session; `consent_version_mismatch`; `incomplete` with exact section keys for an empty draft; GSTIN required only when the type's setting is 1; past expiry → `incomplete`; success writes 2 consents and 1 decision; repeat adds nothing; after a listing-withdrawal row (explicit `created_at`), submit adds a new granted row. |
| Withdraw | From draft and needs_changes; `not_editable` from submitted; decision `withdrawn = true`, `decision_reason` null. |
| Review | `not_reviewer` for N, A, and R on `aal1`; `own_application`; every §6.12 row works; every other pair → `invalid_transition`; `reason_required`; `items_required`; `items_not_allowed`; `invalid_item` (unknown section, `document` target, 31 items); `not_supported` with a note; column effects per §6.12. |
| Roles | Approve grants `partner` once; suspend revokes; restore grants; `has_role('partner')` true on `aal1`; `has_role('partner_reviewer')` false on `aal1`, true on `aal2`; `has_role('doctor')` still needs `aal2`. |
| Append-only | `partner_decisions` and `partner_review_items`: update, delete and truncate rejected for authenticated and service_role. |
| Audit | Partner payload keys ⊂ {type, round, from, to, items, withdrawn, fields, role, request_id}. Two saves within the window → no row until a flush; after setting `audit_flushed_at` back 11 minutes, the next save writes one row with merged fields. Submit flushes. A status change alone writes no `section_saved`. No PAN, GSTIN, name, email, mobile or reason text in any partner audit row (searched with `strpos` on `metadata::text`). |
| write_audit | With `request.headers` = a UUID header → `request_id` stored; `''`, `'{bad'`, non-UUID → no `request_id`, and the insert succeeds; a patient function (`create_dependent`) still writes its audit with a malformed header. |
| Patient isolation | J9 exactly; P (both roles) sees only their own patient rows. |
| my_partner_state | Values for: no application, draft, submitted, needs_changes, approved, rejected (latest), suspended. |
| Legal | Four `legal_versions` rows. |

### 10.2 `supabase/tests/08_function_grants.test.sql` (cross-task rule 1)

- For every function referenced in a `public` or `storage` policy, a CHECK constraint or a column
  default, assert `has_function_privilege('authenticated', oid, 'execute')`. References are found
  from the catalog (`pg_depend` on `pg_policy`, `pg_constraint` and `pg_attrdef`), not by text
  matching (R40).
- `actable_profile_ids` is the only one today. T3 adds none, by design (T3-6).
- Every `public.partner_*` table has RLS on and no grant to `anon`.

### 10.3 Vitest

- `packages/core/src/partner/*.test.ts`: zod schemas (PAN, GSTIN with the §6.4 vectors, pincode,
  mobile, email, description, `type_details` per type).
- Literal key lists (`PARTNER_SECTIONS`, `type_details` keys per type, state codes) are asserted
  equal to the same literals written in `07`. A change on one side fails one suite until the other
  side matches (R05).
- `legal.test.ts`: the default patient list; the partner list.

### 10.4 Goal-to-test map

| Goal | Tests |
|---|---|
| G1 | 07 Sign-up |
| G2 | 07 Column grants, Trigger validation, Editable window |
| G3 | 07 Create, Submit, Withdraw, Review |
| G4 | 07 Submit, Withdraw, Review (decision rows), CQ3 |
| G5 | 07 Review, Append-only |
| G6 | 07 my_partner_state |
| G7 | 07 Create, Sign-up (onboarding closed) |
| G8 | 07 Submit, Legal |
| G9 | 07 Roles, Patient isolation |
| G10 | 07 Submit (reauth), write_audit |
| G11 | 08 |
| G12 | §11 guard, tested locally |

## 11. `docs/dev-approve-partner.sql`

Never placed in `supabase/migrations/`.

**Guard (fails closed):** it raises unless the Vault secret `app_environment` exists and is `local`
or `staging`. Production never gets that secret, before or after launch, so the guard doesn't
depend on the kill switch (R03).

**Steps:**
1. Look up the test reviewer by an email that must end in `@example.test`, else raise.
2. Grant `partner_reviewer` if missing, and write
   `write_audit(null, 'role.granted', 'user', <id>, {role: partner_reviewer, via: dev_script})`.
3. `set local role authenticated`, with the reviewer's `sub` and `"aal":"aal2"` claims.
4. `select public.review_partner_application(<application id>, 'approved', 'Test approval')`.
5. `reset role`.

It runs inside one transaction and calls the real function, so every check applies.

**Where it runs:** locally, without question. On staging, through the SQL editor, which is a
**data write to a remote environment** (Q2).

## 12. Rollback

- **M3 problem (partner objects):**
  - Default: **disable, don't drop.** A forward migration sets `partner_onboarding_enabled = 0`
    and revokes EXECUTE on `finish_partner_signup`, `create_` and `submit_partner_application`.
    No data is lost.
  - Dropping the tables is a separate, destructive migration that needs the project owner's
    explicit approval at the time, and is only sensible while no real applications exist.
- **M2 problem (shared functions):** a forward migration restores the previous `has_role` (patient
  only) and `write_audit` (sql) bodies. Patient behaviour returns exactly. `partner` holders then
  need `aal2`, which effectively locks the partner role until fixed.
- M1 enum values stay; they are harmless.
- **Trigger:** a patient-site regression, CQ1–CQ4 not 0, or staging `db:test` failing.
  **Decider:** the project owner.

## 13. Contracts for later tasks

| # | Contract | Owner |
|---|---|---|
| T3-C1 | T4 replaces `partner_documents_missing` and `partner_review_target_valid` (T3-24), and adds its own settings. | T4 |
| T3-C2 | T5 reads with `PARTNER_APPLICATION_COLUMNS`, updates with `RETURNING id` (0 rows = `not_editable`), sends whole `type_details` objects, and maps the error keys and `invalid_field:*` to messages. It logs refusals with the T2 logger as `partner.*` events (outcome = error key), because the database can't keep a record of a call it refuses (R35). | T5 |
| T3-C3 | The admin task adds: reviewer read policies; the notes table and `p_internal_note` support; the audited PAN reader; a definer function that grants `partner_reviewer`; TOTP enabled in `supabase/config.toml` (R15); a review-queue age signal (R53). | admin task |
| T3-C4 | The shop-profile module handles licence expiry (D1) from `type_details.drug_licence_expiry`, and the D2 dispensing approval from `requested_capabilities`. | later |
| T3-C5 | Later partner modules read only approved applications and keep their own snapshot. They never join live on `type_details` (R30). | later |

## 14. Risks

| # | Risk | Handling |
|---|---|---|
| K1 | Recent sign-in can be faked through a direct phone change. | SEC-1 before launch (T3-26). |
| K2 | List values in `type_details` aren't checked against the list in SQL. | Visible to the reviewer; change nothing automatically (T3-23). |
| K3 | Abandoned drafts keep unflushed field names. | Kept in the row and flushed on the next status change (T3-17). |
| K4 | `on delete restrict` blocks deleting an auth user who applied. | Intended (P6 retention). Applicants are confirmed, so the unconfirmed-user cleanup never meets this. |
| K5 | Values in Postgres or PostgREST error output. | No CHECK constraints; the trigger never echoes; a Step 0 check (§8 step 3) and a staging setting check (§8 step 4). |
| K6 | Vault secrets set in production by mistake. | Named staging-only steps; `my_partner_state().onboarding_open` shows the state; the dev guard uses a separate secret. |

## 15. Project-owner answers so far

- **Kill switch:** two layers (T3-20), approved 2026-11-27.
- **Section-audit throttle:** BEFORE trigger (T3-17), approved 2026-11-27.

## 16. Proposed Product Context decision D23 (for the project lead to apply)

**D23. Partner onboarding.**
- Three partner types.
- Required documents per type, with an ID-proof scan for everyone (PAN card, voter ID or passport;
  no Aadhaar, no ID number field).
- PAN is a write-only field; GSTIN is optional per type through `app_settings`.
- Statuses: draft, submitted, under_review, needs_changes, approved ("Registered"), rejected,
  suspended. Verified is a separate later step.
- One active application per user; applicants may withdraw.
- Every status change and its reason is kept (`partner_decisions`, if Q1 is approved).
- Approval grants `partner` (no MFA, no patient access). Reviewers hold `partner_reviewer` (MFA).
- Shop listing approval and pharmacy dispensing approval are separate (D2).
- The agreement and listing consents are separate, versioned, and recorded at submit.
- **Launch gate:** no production launch of the partner site until the admin review app, the file
  verifier and malware scanner (docs/specs/partner-t4-documents.md §5.9), and SEC-1 exist. No
  break-glass function.

## 17. Open questions for the project owner

- **Q1. Decision reasons (R07).** You dropped `partner_status_history`. Reasons still need a home
  that isn't overwritten, because Product Context §20 requires actor, from, to and reason for every
  change, and `audit_log` can't hold free text. Approve the narrower append-only
  `partner_decisions` (§6.9)? Otherwise each reason is lost when the next change overwrites
  `decision_reason`.
- **Q2. Dev script on staging (R04).** T1 says we never write to staging through the SQL editor.
  Running `docs/dev-approve-partner.sql` there is such a write: a role grant and an approval. Allow
  it as a recorded exception (staging only, guarded by `app_environment`, `@example.test` reviewers
  only, audited)? Otherwise test approvals happen only locally until the admin app exists.

## 18. Review round 1: how each finding is handled

| Finding | Sev. | Handling |
|---|---|---|
| R01 CHECK calls ungranted helper | B | T3-6 (no CHECKs), T3-23; 08 covers CHECKs and defaults. |
| R02 `write_audit` cast can break patient writes | B | T3-19, §6.2, tests. |
| R03 dev script runs in production after launch | B | §11 guard on `app_environment`. |
| R04 dev script writes staging | B | Q2. |
| R05 pgTAP can't read the fixture file | B | §10.3 literal lists on both sides. |
| R06 `03` public-settings count | B | §6.7 and §7. |
| R07 reasons lost | M | T3-12, Q1. |
| R08 CHECK detail leaks | M | T3-6. |
| R09 `service_role` reads PAN | M | §6.8, T3-5. |
| R10 sign-up not gated | M | T3-20. |
| R11 no per-user limits | M | T3-21. |
| R12 throttle loses edits | M | T3-17 flush points, K3, test with a backdated `audit_flushed_at`. |
| R13 global row public; blocks resubmits | M | Not public. Blocking resubmits while off is intended (incident switch); reviews and withdrawals still work. |
| R14 no local Vault secret | M | `seed.sql`; `partner_onboarding_open()` fails closed. |
| R15 no TOTP locally | M | Tests use `aal2` claims; TOTP config is T3-C3. |
| R16 whole-row revalidation | M | §6.3: changed columns only, plus a test. |
| R17 required fields not listed | M | §6.3 column. |
| R18 write-time rules, size cap | M | §6.6, 4 KB. |
| R19 GSTIN algorithm and vectors | M | §6.4. |
| R20 error channel | M | §6.11. |
| R21 profile columns | M | §6.11 `finish_partner_signup`. |
| R22 two meanings of current; ties | M | T3-15, §6.2. |
| R23 column effects | M | §6.12. |
| R24 `both` vs D2 | M | T3-10. |
| R25 rollback drops data; M2 bundles | M | §12; M2/M3 split. |
| R26 files and docs list | M | §7. |
| R27 isolation claims | M | J9 corrected to the code. |
| R28 `hasPlaceholderLegalVersions` breaking | M | §6.2 default parameter. |
| R29 T4 copy-redefines | M | T3-24. |
| R30 later coupling | M | T3-C5. |
| R31 no slot for notes | M | T3-25. |
| R32 0-row update undetectable | M | §6.8 `RETURNING id`. |
| R33 lock expression | M | T3-22. |
| R34 two meanings of "Q1" | M | Checks renamed CQ1–CQ4. |
| R35 refusals leave no trace | M | T3-C2 app logs. |
| R36–R53 | m | R36: T3-18. R37: §6.1. R38: §6.7. R39: reuse `set_updated_at`, `reject_mutation`, `current_session_id`, `finish_signup`'s profile build. R40: §10.2 catalog. R41: T3-7 test. R42: §6.10. R43: T3-2, §6.2. R44: T3-19. R45: T3-13. R46: §6.11. R47: J8, §6.12. R48: J10; a Terms bump on the partner site follows `has_current_terms`. R49: §1. R50: T3-26. R51: §6.3 email and website rules; definer wording; §6.6 whole-object writes; anon has no grants. R52: §10.1 fixture. R53: §8 step 4, T3-C3. |
| Earlier register (PO-08, -10, -11, -12, -13, -14, -16, -22, -29, -30, -31, -32, -33, -35, -36, -37, -38, -39, -40, -41, -47, -48, -51, -55, -59, -60, -61) | — | Covered in §4 and §6. PO-11: PAN stays (project owner). PO-13: non-goal. PO-31: no status history; decisions log pending Q1. |

## 19. Alternatives considered

| Alternative | Why not |
|---|---|
| CHECK constraints with granted helpers | Two mechanisms, and a CHECK failure can describe the row (T3-6). |
| A definer function per section save | Column grants plus the trigger give the same guarantees (PO). |
| Typed child tables per type | Rejected by the project owner. |
| `audit_log` holding reasons | Free text in audit breaks its "no personal data" rule (Q1). |
| A single migration | Enum values must be committed before use. Shared functions get their own rollback. |
| Kill switch as one row | Same value in every environment (approved two layers). |
| Gate reviews by the kill switch too | Incidents shouldn't strand applications already in review. |
