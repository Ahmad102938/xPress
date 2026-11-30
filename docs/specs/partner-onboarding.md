# Partner onboarding (apps/partner): sign-up, business registration, approval gate

* **Author:** Ahmad102938
* **Date:** 2026-11-26
* **Status:** DRAFT, awaiting owner approval. No migration may be written until the owner approves this file.
* **EGM stage:** brainstorm brief + spec, Goldfish review results in §20.

---

## 1. Overview

Medical shops, clinics and independent doctors need a way to apply to be listed on A-CureXpress.
Today `apps/partner` is a placeholder. This spec adds:

- a public landing page at partners.acurexpress.com;
- sign-up and login that reuse the patient app's auth rules;
- a multi-step business registration form with document uploads;
- an approval gate. Until an HCQ reviewer approves the application, a partner can only fill in the
  form, upload documents, submit, and track status.

The database decides everything that matters: who can see an application, when it can be edited,
which status changes are allowed and who may make them. The UI only renders what the database
allows. All three apps share one Supabase database (CLAUDE.md), so every change here must stay
backward compatible with the deployed `apps/web`.

## 2. Goals and non-goals

**In scope**

- Tables `partner_applications`, `partner_documents`, `partner_status_history`,
  `partner_review_items`, `partner_review_notes`, with RLS, explicit grants and pgTAP tests.
- Definer functions for every state change: create, submit, review, document start/finalise/delete,
  partner sign-up finish, partner consents.
- Private storage bucket `partner-documents` with owner-scoped policies.
- New roles `partner` (no MFA) and `partner_reviewer` (MFA).
- New consent types `partner_agreement` and `partner_listing`.
- Shared per-type checklist config used by both the landing page and the form.
- Shared auth extracted from `apps/web` into packages and used by both apps.
- `docs/dev-approve-partner.sql` (local/staging only, never a migration).

**Out of scope** (owner brief)

Admin review UI, payout or bank details, fees, schedules, doctor roster, inventory, earnings,
assisted onboarding by HCQ staff, the "A-CureXpress Verified" badge, payments, a document deletion
job, malware scanning (TODO only, see F7).

## 3. Owner decisions recorded (not reopened)

| ID | Decision |
|---|---|
| P1 | Three partner types: `shop`, `clinic`, `independent_doctor`. |
| P2 | Required documents: ID proof for everyone (PAN card, voter ID or passport scan; **no Aadhaar, no ID number field**). Shop: drug licence, shop registration, name-board photo. Clinic: registration certificate, plus authorisation letter when the applicant is not the owner. Doctor: medical registration certificate, qualification certificate. |
| P3 | HCQ staff review scans in the admin app. Target review time is a config value (default 7 working days). |
| P4 | Application statuses: `draft`, `submitted`, `under_review`, `needs_changes`, `approved`, `rejected`, `suspended`. `approved` means "Registered". The Verified badge is a later, separate step. |
| P5 | Agreement accepted in-app: checkbox, with version and timestamp recorded in `consents` / `legal_versions`. Text is a TODO_HCQ placeholder. |
| P6 | Documents are retained. Retention period is a config value (TODO_HCQ). No deletion job now. |
| P7 | English complete. Hindi for landing and onboarding labels, marked "needs native review". |
| P8 | GSTIN optional by default. A per-type checklist config flag can make it required without a code change. Format and checksum check only; the UI says "format check only, HCQ verifies". |
| P9 | No bank or payout details in this task. |
| P10 | Shop "I also want to receive online medicine orders" is stored in `requested_capabilities`. It is never a granted capability. Admin approves it separately later (D2). |
| P11 | Clinic roster, schedules and fees, and doctor fees and availability, come after approval (later tasks). |
| P12 | **One active application per user** (partial unique index). Active = every status except `rejected`. A suspended user cannot start again; an admin may move `suspended` to `rejected`, which frees the user. |
| P13 | Approval grants exactly one new role, `partner`. It does **not** grant `shop_partner`, `clinic_admin` or `doctor`; those stay for later modules and need MFA when granted. |
| P14 | `partner` is exempt from the MFA (`aal2`) rule in `has_role()`. It carries no broad access: all partner access is ownership-based RLS, and no patient-table policy mentions `partner`. |
| P15 | New role `partner_reviewer` (MFA required). `admin` may also review. A reviewer is a named HCQ staff member, not a full admin. |
| P16 | One login may hold a patient side and a partner side: same `auth.users` row, separated by roles. |
| P17 | `finish_partner_signup()`: creates or updates `profiles`, records platform `terms_privacy` consent, grants **no** role, creates **no** patient profile, records **no** patient-only consent. |
| P18 | Uploads go straight from the browser to Storage through signed upload URLs. No file bytes pass through a server action. The server then reads the file back to check its signature and size before the document counts. The bucket also enforces 5 MB and allowed MIME types. Phone photos are downscaled on the client first. |
| P19 | `partner_review_items` (append-only) lets a reviewer point "needs changes" at specific sections and documents. A reviewer-only internal note is never readable by the owner. |
| P20 | Two separate consents, `partner_agreement` and `partner_listing`, each versioned in `legal_versions`, both required to submit. A listing withdrawal is a new consents row. |

## 4. Findings: conflicts with existing code (resolution proposed, owner to confirm)

These came from reading the current migrations and `apps/web` before drafting. Each one changes
what we build.

**F1. Rate limits cannot run without the service role key (OWNER DECISION O1).**
`rate_limit_hit()` is granted only to `service_role`. `apps/web` calls it through
`@acurexpress/db/admin` (`apps/web/src/features/auth/server/limiter.ts`), documented as "the one
service-role use near the patient area". The brief asks for sign-up, upload and submit limits in the
partner app *and* asks us to avoid the service role key there. Both can't hold at once:

- Pre-sign-in limits (OTP send, sign-up) have no user JWT, so only `anon` or `service_role` could
  call a limiter. Granting `anon` execute lets anyone fill `rate_limits` with junk keys.
- Per-user limits could go through a definer wrapper keyed by `auth.uid()`. But the owner could
  call that wrapper directly and never be stopped by it; a limit the caller controls protects
  nothing.

**Recommendation:** the partner app uses the same narrow pattern as `apps/web`. The
service role key appears in exactly one server-only module (the shared limiter, plus F5's
attestation if O2 picks that option), never in a client bundle, and touches no application rows.
The shared limiter moves into a package (Step 3) so this is one code path, not two.

**F2. A partner-only user would look like a finished patient to `apps/web` (must fix).**
`my_auth_state()` returns `has_profile` and `has_current_terms`, and the web gate treats
"profile + current Terms" as signed up. `finish_partner_signup()` (P17) creates both. A partner who
then opens acurexpress.com would skip "Finish sign-up", so `finish_signup()` never runs and the
`patient` role is never granted. Also, `finish_signup()` returns early when Terms are current: it
calls `ensure_self_profile()` but does **not** grant `patient` on that path.
**Resolution (new migration, same signatures):**
(a) `my_auth_state()` adds `has_patient_role`. The web gate's "signed up" check becomes
`has_profile and has_current_terms and has_patient_role`.
(b) `finish_signup()`'s early path also grants `patient` (idempotent, audited once). It records no
new Terms row when Terms are current, but the web Finish sign-up screen still asks for marketing
consent, which is patient-only.
(c) The deployed web build reads only the keys it knows, so adding a key is backward compatible.
Until (a) ships, a partner-only user on acurexpress.com would reach patient pages without a self
profile. **(a) and (b) must deploy before the partner app goes live.**

**F3. The "draft-" legal-version guard is global.** `hasPlaceholderLegalVersions()` in
`packages/core/src/legal.ts` checks every entry of `LEGAL_VERSIONS`, and production hides sign-in
while any entry is a placeholder. Adding `partner_agreement` and `partner_listing` as `draft-`
versions would keep patient sign-in hidden after HCQ supplies the patient Terms.
**Resolution:** the check takes the list of documents each app needs. Web: `terms_privacy`,
`marketing`. Partner: `terms_privacy`, `partner_agreement`, `partner_listing`.

**F4. The storage path breaks the documented convention.** `docs/SUPABASE.md` §11 says
`<owner_id>/<uuid>.<ext>`, and the `PRIVATE_PATH` regex in `packages/db/src/storage.ts` enforces
exactly that. The brief asks for `{application_id}/{doc_type}/{uuid}.{ext}`. Policies can still
check ownership by joining from the application id to `owner_user_id`.
**Resolution:** use the brief's path. `storage.ts` gets a per-bucket path pattern, and the policy
keys on the `partner_documents` row, not on parsing alone (§9). Proposed change to
`docs/SUPABASE.md` §11 (owner to apply): "or `<parent_record_id>/...` when the policy checks
ownership through that record".

**F5. Anything the server does with the user's token, the user can also do directly (OWNER DECISION O2).**
The partner app acts with the user's JWT, and the Supabase REST and RPC endpoints are public. So:

- zod in a server action is not authoritative. The owner can `PATCH` the table directly. **The
  database must enforce every format rule** (CHECK constraints) and every completeness rule (in
  `submit_partner_application`). zod mirrors those rules for messages and UX.
- The "finalise" step (P18) is the hard one. If `finalize_partner_document()` takes the server's
  signature-check result as arguments, the owner can call it with a fake "pdf, 1 MB" for any file.
  SQL cannot read object bytes.

Options for O2:
- **(A) Server attestation, no service role.** The server checks the bytes, then calls
  `finalize_partner_document(doc_id, detected_mime, size, attestation)`. `attestation` is an
  HMAC-SHA256 over `doc_id|mime|size|storage_path`, made with a secret held in Supabase Vault and
  in the server env (`PARTNER_DOC_ATTEST_SECRET`, server-only). The function recomputes it from
  Vault and rejects a mismatch. The owner cannot forge it. Cost: one more secret, and a Vault read
  inside a definer function.
- **(B) Service-role finalise.** The same narrow module as F1 calls a `service_role`-only
  finalise. Simpler, but a second service-role use.
- **(C) Accept the risk.** Owner-callable finalise; rely on the bucket MIME list, the reviewer
  opening files as downloads (`Content-Disposition: attachment`), and the future malware scan. The
  "signature check" then only catches mistakes, not abuse.

**Recommendation: (A).** It keeps the "no service role for data" rule and makes the check real.

**F6. A signed upload token outlives the editable window.** `createSignedUploadUrl` checks storage
insert RLS when the URL is made. The token then stays valid (2 hours by default per current docs,
**to verify**). An owner could start an upload, submit, and finish the upload afterwards.
**Resolution:** the insert policy also requires a matching `partner_documents` row in
`pending_check` on an editable application (§9). `submit` refuses while any `pending_check` row
exists ("Finish or remove the uploads in progress"). `finalize` re-checks that the application is
editable. A late object with no usable row never counts, and is listed for cleanup (O5).
**To verify against current Supabase docs before Step 2:** whether storage RLS is evaluated again
when the signed-upload token is used, and the token lifetime.

**F7. The SOP requires a virus scan before staff open files.** `docs/SUPABASE.md` §11: "Uploaded
files go through virus scanning before staff can open them." This task has no admin UI, so no staff
opens anything yet. **The admin review UI task must not ship before scanning exists.** Recorded as
a TODO and a gate in §19.

**F8. There is no existing Google Maps loader.** The brief says "existing lazy-loaded Google Maps
loader". `apps/web` has none (location uses India Post and Nominatim, `lib/geo.ts`). A Maps script
is a new third-party processor (D4 data-flow register) and needs a CSP change.
**Resolution:** this task stores optional claimed `lat`/`lng` and shows the map pin **only when
`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set**. The loader is new code in `apps/partner`, with no npm
package (script tag with nonce). Owner to confirm (O4).

**F9. Enum values must be added in their own migration.** A value added with `alter type ... add
value` cannot be used in the same transaction. Following the existing pattern
(`20261124092144_patient_profile_enums.sql`), migration 1 adds the enum values and later migrations
use them.

**F10. `consent_source` has no fitting value.** It holds `phone`, `email`, `google`, `profile`.
Platform Terms at partner sign-up use the sign-in method, as today. The agreement and listing
consents are recorded at submit, so they get a new value, `partner_onboarding`.

## 5. Data model

### 5.1 Enums (migration 1: values only)

```
alter type public.app_role add value 'partner';
alter type public.app_role add value 'partner_reviewer';
alter type public.consent_type add value 'partner_agreement';
alter type public.consent_type add value 'partner_listing';
alter type public.consent_source add value 'partner_onboarding';

create type public.partner_type as enum ('shop', 'clinic', 'independent_doctor');
create type public.partner_application_status as enum
  ('draft', 'submitted', 'under_review', 'needs_changes', 'approved', 'rejected', 'suspended');
create type public.partner_document_state as enum
  ('pending_check', 'uploaded', 'needs_replacement', 'accepted', 'rejected');
create type public.partner_review_target as enum ('section', 'document');
```

Document types and section keys are `text` checked against an allowlist in SQL, not enums. The
checklist grows by config (D5, D9), and enum values can never be removed.

### 5.2 `partner_applications`

| Column | Type | Rule |
|---|---|---|
| `id` | uuid pk default `gen_random_uuid()` | |
| `owner_user_id` | uuid not null → `auth.users(id)` **on delete restrict** | Retention (P6). |
| `partner_type` | `partner_type` not null | Set at create, never updatable. |
| `status` | `partner_application_status` not null default `'draft'` | Changed only by definer functions. |
| `previous_application_id` | uuid null → `partner_applications(id)` | Set when started after a rejection (P12). |
| `business_name` | text null, 2–120 chars | |
| `description` | text null, ≤ 500 chars | Shown to patients after approval. |
| `website` | text null, `^https?://`, ≤ 200 | |
| `contact_name` | text null, 2–80 | |
| `contact_designation` | text null, ≤ 80 | |
| `business_mobile` | text null, `^\+91[6-9][0-9]{9}$` | |
| `business_email` | citext/text null, basic shape check, ≤ 254 | |
| `pan` | text null, `^[A-Z]{5}[0-9]{4}[A-Z]$` | **No SELECT grant to `authenticated`** (§10). |
| `pan_last4` | text generated always as `right(pan, 4)` stored | Readable; what the UI shows. |
| `gstin` | text null, `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` + checksum (SQL function) | Optional unless config says required (checked at submit). |
| `address_line1` | text null, 3–120 | |
| `address_line2`, `landmark` | text null, ≤ 120 | |
| `city` | text null, 2–60 | |
| `state_code` | text null, in the allowlist of Indian state/UT codes | |
| `pincode` | text null, `^[1-9][0-9]{5}$` | |
| `claimed_lat`, `claimed_lng` | numeric(9,6) null, inside India's bounding box, both or neither | Only for shop and clinic (CHECK). Admin confirms later (D9). |
| `requested_capabilities` | text[] not null default `'{}'`, each in the allowlist (`online_medicine_orders`) | Shop only (CHECK). Never read as granted. |
| `type_details` | jsonb not null default `'{}'` | Per-type fields (§5.3). |
| `language` | text not null default `'en'`, in (`en`, `hi`) | |
| `submitted_at`, `reviewed_at` | timestamptz null | |
| `reviewed_by` | uuid null (no FK, like `audit_log.actor_id`) | |
| `decision_reason` | text null, ≤ 1000 | Shown to the owner. |
| `review_round` | int not null default 0 | +1 on each submit. |
| `created_at`, `updated_at` | timestamptz | `set_updated_at` trigger. |

Fields are nullable because a draft is saved part-filled. Completeness is checked at submit.

**Indexes:** `unique (owner_user_id) where status <> 'rejected'` (P12); `(status, submitted_at)`
for the future review queue.

### 5.3 Type-specific fields: `jsonb` plus an SQL validator (decision, justified)

Chosen: one `type_details jsonb` column, checked by
`partner_type_details_valid(partner_type, jsonb, strict boolean)`:

- **CHECK constraint** (`strict = false`): only known keys for that type, each with the right JSON
  type and length or format. Unknown keys are rejected. This runs on every write, so a direct
  `PATCH` can't store junk.
- **At submit** (`strict = true`): every key the config marks required is present and non-empty.

Keys:
- Shop: `shop_kind` (`medical_shop` | `pharmacy`), `owner_name`, `drug_licence_number`,
  `drug_licence_expiry` (date, in the future at submit), `pharmacist_name`,
  `pharmacist_registration_number`.
- Clinic: `clinic_registration_number`, `owner_admin_name`, `applicant_is_owner` (bool),
  `specialities` (text[] from the config list).
- Doctor: `full_name`, `qualifications`, `speciality`, `medical_registration_number`,
  `state_medical_council`, `years_experience` (0–70), `consult_mode`
  (`online` | `at_clinic` | `both`), `languages` (text[]).

Why not typed child tables: three extra tables, three extra sets of RLS and grants and tests, and a
join on every read, for about six fields each. None of these fields is queried or joined on in this
task; the review queue filters by status and type only. The later modules that make them
operational (doctor profile, clinic profile, shop licence with expiry reminders, D1) will copy the
approved values into their own typed tables at approval time. The jsonb holds what the applicant
*claimed*, which is what a review needs.
Risk: the allowed keys live in two places (SQL validator and zod config). A unit test checks the
zod key list against a fixture of the SQL allowlist, and a pgTAP test checks the reverse, so drift
fails CI.

### 5.4 `partner_documents`

| Column | Rule |
|---|---|
| `id` uuid pk | Also the object file name. |
| `application_id` uuid not null → `partner_applications` on delete restrict | |
| `doc_type` text not null | In the allowlist for that application's type (SQL function, mirrors config). |
| `storage_path` text not null unique | `{application_id}/{doc_type}/{id}.{ext}`, built by the start function, never by the client. |
| `declared_mime`, `detected_mime` | text; detected set by finalise, in (`application/pdf`, `image/jpeg`, `image/png`) |
| `size_bytes` | int, 1..5 242 880, set by finalise from the real object |
| `original_name` | text ≤ 120, cleaned (path stripped, control characters removed); display only, never used in a path |
| `expiry_date` | date null (licences) |
| `review_state` | `partner_document_state` not null default `'pending_check'` |
| `uploaded_at` | timestamptz null (set by finalise) |
| `deleted_at` | timestamptz null (soft delete) |
| `created_at`, `updated_at` | |

Index: `(application_id) where deleted_at is null`. Logos are a `doc_type = 'logo'` (jpg/png only).
Making a logo public is a later copy into a public bucket at approval.

### 5.5 `partner_status_history` (append-only)

`id`, `application_id`, `from_status` (null on create), `to_status`, `actor_id` (no FK), `reason`
(≤ 1000, null), `review_round`, `created_at`. UPDATE, DELETE and TRUNCATE are rejected by
`reject_mutation` triggers **for every role, including `service_role`** (same pattern as
`audit_log`). Rows are written only inside the definer functions.

### 5.6 `partner_review_items` (append-only, except resolve)

`id`, `application_id`, `review_round`, `target_type`, `target_key` (a section key from the config
allowlist, or a document id of **that** application), `partner_note` (≤ 500), `resolved_at`,
`created_at`. The only allowed update is `resolved_at null → now()`, by a definer trigger
(guard like `consents_guard`). Delete and truncate are rejected.

### 5.7 `partner_review_notes` (reviewer-only)

`id`, `application_id`, `author_id`, `body` (≤ 2000), `created_at`. Append-only. **No grant to
`authenticated` at all in this task.** The admin app task adds a reviewer select policy. Separate
table (not a column) so no future `select *` grant to the owner can expose it.

## 6. State machine

| From | To | Who | Function | Reason | Items |
|---|---|---|---|---|---|
| (none) | `draft` | owner | `create_partner_application` | — | — |
| `draft`, `needs_changes` | `submitted` | owner | `submit_partner_application` | — | — |
| `submitted` | `under_review` | reviewer | `review_partner_application` | optional | ignored |
| `submitted`, `under_review` | `needs_changes` | reviewer | same | **required** | **required ≥ 1** |
| `submitted`, `under_review` | `approved` | reviewer | same | optional | ignored |
| `submitted`, `under_review` | `rejected` | reviewer | same | **required** | ignored |
| `approved` | `suspended` | reviewer | same | **required** | ignored |
| `suspended` | `approved` (restore) | reviewer | same | **required** | ignored |
| `suspended` | `rejected` | reviewer | same | **required** | ignored |

Any other pair raises `P0001 invalid_transition`. A reviewer can never review an application they
own (`owner_user_id <> auth.uid()`).
Role effects: `approved` inserts `(owner, 'partner')` into `user_roles` (idempotent, audited
`role.granted`). `suspended` deletes that row (audited `role.revoked`). Restore grants it again.
`rejected` from `suspended` leaves it removed. The status is the source of truth for the gate; the
role is what later modules' policies check. Both are written in the same transaction.

## 7. Functions (all `security definer`, `set search_path = ''`, revoke from public/anon/authenticated/service_role, then grant as listed)

Errors use `P0001` with a closed key list (as in `raise_profile_error`). An application id the
caller can't see raises the same `not_found` as a missing one (404-style, no existence leak).

| Function | Grant | What it checks and does |
|---|---|---|
| `finish_partner_signup(p_full_name text, p_source consent_source)` | authenticated | Confirmed identity; source matches an identity; upsert `profiles`; record `terms_privacy` at the current version if not current; **no role, no patient profile**. Idempotent. Audit `consent.recorded`. |
| `my_partner_state()` | authenticated | Returns `{has_profile, has_current_terms, needs_step_up, application: {id, status, partner_type, review_round} \| null, has_partner_role}` for the caller only. Used by the proxy and every page. |
| `create_partner_application(p_type partner_type, p_language text)` | authenticated | Needs profile and current Terms. Fails `already_active` against the partial index. Links `previous_application_id` to the latest rejected one. Inserts history (`null → draft`). Audit `partner_application.created`. Returns id. |
| `submit_partner_application(p_id uuid)` | authenticated | Owner; status in (`draft`, `needs_changes`) **or already `submitted` → return ok (idempotent double submit)**; every required field per config (incl. GSTIN when required); `type_details` strict-valid; every required document present with state `uploaded` or `accepted` (and not `needs_replacement`); no `pending_check` rows; licence expiry in the future; current-version `partner_agreement` **and** `partner_listing` consents granted by the owner. Sets `submitted`, `submitted_at`, `review_round + 1`. History row, audit. Takes a row lock (`for update`) so two calls serialise. |
| `record_partner_consents(p_agreement boolean, p_listing boolean)` | authenticated | Version from `legal_versions`, never from the caller; source `partner_onboarding`. Withdrawal of listing = new row with `granted = false`. Audit with type only. |
| `start_partner_document(p_application uuid, p_doc_type text, p_declared_mime text, p_declared_size int, p_original_name text, p_expiry date)` | authenticated | Owner; editable; doc_type allowed for type; mime in allowlist; size ≤ 5 MB; at most N live documents per type (config, default 3). Inserts `pending_check` row and returns `{id, storage_path}`. Audit `partner_document.upload_started`. |
| `finalize_partner_document(p_id uuid, p_detected_mime text, p_size int, p_attestation text)` | authenticated (O2-A) or service_role (O2-B) | Row is `pending_check`; application editable; `storage.objects` row exists at `storage_path` with matching size; attestation valid (O2-A). Sets `uploaded`, `uploaded_at`. If the same doc_type had a `needs_replacement` item, resolves it. Audit `partner_document.uploaded`. |
| `discard_partner_document(p_id uuid)` | authenticated | Owner; editable; sets `deleted_at` (soft). Object kept (retention). Audit `partner_document.deleted`. |
| `review_partner_application(p_id uuid, p_decision partner_application_status, p_reason text, p_items jsonb default '[]', p_internal_note text default null)` | authenticated | `has_role('partner_reviewer') or has_role('admin')` (both need `aal2`); not own application; transition allowed (§6); reason rules; items validated (each `target_key` in section allowlist, or a document id of this application); writes status, `reviewed_by/at`, `decision_reason`, history, items, note, role effect, audit. Marks targeted documents `needs_replacement`. |
| `reviewer_partner_pan(p_id uuid)` | authenticated | Reviewer role (aal2). Returns full PAN. Audit `partner_pan.viewed` (ids only). Not called by the partner app. |
| `has_role(app_role)` | (unchanged grant) | Redefined: `p_role in ('patient', 'partner')` skips the `aal2` requirement. |
| `my_auth_state()`, `finish_signup(...)` | (unchanged) | F2 changes. |
| `partner_type_details_valid`, `gstin_checksum_valid`, `partner_doc_type_allowed`, `partner_section_keys`, `partner_application_editable(uuid)`, `partner_section_audit()` trigger, `partner_review_item_resolve()` trigger | none | Internal. |

`partner_application_editable(id)` = caller owns it and status in (`draft`, `needs_changes`).
Policies call it once per statement (`(select ...)` wrapper).

**Owner field edits are direct table updates** with column grants (§8), not a definer per section.
An `after update` trigger (`partner_section_audit`, definer) writes one
`partner_application.section_saved` audit row with `{"fields": [changed column names]}` and
resolves open section items whose section maps to a changed column. It never writes values.

## 8. RLS and grants

`anon`: nothing on any partner table, function or bucket.

| Table | authenticated | service_role | Policy |
|---|---|---|---|
| `partner_applications` | SELECT (all columns **except `pan`**); UPDATE (`business_name`, `description`, `website`, `contact_name`, `contact_designation`, `business_mobile`, `business_email`, `pan`, `gstin`, `address_line1`, `address_line2`, `landmark`, `city`, `state_code`, `pincode`, `claimed_lat`, `claimed_lng`, `requested_capabilities`, `type_details`, `language`); **no INSERT, no DELETE** | SELECT | select: `owner_user_id = (select auth.uid())`. update: using and with check `owner_user_id = (select auth.uid()) and status in ('draft','needs_changes')`. |
| `partner_documents` | SELECT (all columns) | SELECT | select: application owned by caller and `deleted_at is null`. No write grants (definer functions only). |
| `partner_status_history` | SELECT | SELECT | select: application owned by caller. Append-only triggers. |
| `partner_review_items` | SELECT | SELECT | select: application owned by caller. |
| `partner_review_notes` | — | SELECT | none for authenticated (admin task adds reviewer select). |

Notes:
- Owner insert happens only through `create_partner_application`, so the one-active rule and the
  history row can't be skipped.
- `status`, `reviewed_*`, `decision_reason`, `submitted_at`, `review_round`, `owner_user_id`,
  `partner_type`, `previous_application_id` have no UPDATE grant: a direct `PATCH` fails with
  `42501`.
- Owner can read their application in every status (the status page needs it). Writes only while
  editable.
- **Patient isolation:** no policy on any patient table mentions `partner`. Patient policies use
  `actable_profile_ids()`, which needs a `profile_access` row; a partner-only user has none. pgTAP
  proves both directions (§17).
- Reviewer read policies for the admin app are deliberately **not** added now (out of scope). The
  review function is definer and needs none.
- `docs/rls-matrix.md` gets every row above in the Step 2 PR.

## 9. Storage: bucket `partner-documents`

Created in the migration: `public = false`, `file_size_limit = 5242880`,
`allowed_mime_types = {application/pdf, image/jpeg, image/png}`.

Policies on `storage.objects` (`to authenticated`, `bucket_id = 'partner-documents'`):
- **INSERT:** a `partner_documents` row exists with `storage_path = name`,
  `review_state = 'pending_check'`, `deleted_at is null`, and
  `partner_application_editable(application_id)`.
- **SELECT:** a non-deleted `partner_documents` row with `storage_path = name` whose application is
  owned by the caller **and editable**. Used for the finalise read-back and the owner's preview.
- **UPDATE, DELETE:** none. Objects are never overwritten (unique path, `upsert: false`) and
  never deleted by the owner (retention). A failed check marks the row `deleted_at` and leaves an
  orphan object for the cleanup list (O5).
- No public URLs. Owner preview uses `createSignedFileUrl` (60 s) from `@acurexpress/db/storage`,
  with `partner-documents` added to `PRIVATE_BUCKETS` and its path pattern added (F4).

Upload flow:
1. Server action `startUpload` (user's client): zod checks metadata, checks the rate limit, calls
   `start_partner_document`, then calls `createSignedUploadUrl(storage_path)` with the user's
   client (insert policy passes because the row exists).
2. Browser: downscale images over 2000 px on the long side (canvas, JPEG 0.85; no new
   dependency), then `uploadToSignedUrl`.
3. Server action `finalizeUpload`: downloads the object with the user's client. Checks:
   - magic bytes: `%PDF-` for PDF, `FF D8 FF` for JPEG, `89 50 4E 47 0D 0A 1A 0A` for PNG;
   - the detected type is allowed for that doc_type;
   - the real size is 5 MB or less.

   Then it calls `finalize_partner_document` (O2) on success, or `discard_partner_document` and
   shows "This file could not be checked. Upload a PDF, JPG or PNG under 5 MB."
4. TODO(security): malware scan before any staff access (F7).

Inbound download to a Vercel function isn't limited by the 4.5 MB request-body cap. Only the
request body is.

## 10. PAN: recommendation (OWNER DECISION O3)

Threat: PAN plus name plus mobile is enough for financial-identity fraud. Ways it could leak: a
broad `select *` reaching a browser, logs, URLs, analytics, a DB dump.

**Recommended: write-only column, no column encryption now.**
- `authenticated` has UPDATE on `pan` but **no SELECT** on it. The owner, and anyone holding their
  token, can never read it back through the API. The UI shows `pan_last4` ("XXXXXX1234F"-style
  mask, last 4 only). Re-entering replaces it.
- Reviewers read it only through `reviewer_pan()` (MFA, audited).
- Never in audit payloads (field name `pan` only), logs, URLs or analytics; the server action
  never echoes it.
- At-rest protection: Supabase disk encryption plus backups in the Mumbai region (D4).

**Why not pgcrypto or Vault column encryption now:** to decrypt inside the database, the key must
be reachable by a definer function. A DB compromise that can read the column can usually also call
that function, so the gain is mostly against raw dump or backup leaks. The costs: key rotation, no
uniqueness or duplicate check without a separate hash, and more moving parts before any reviewer
exists. **Revisit when the admin app ships**: if HCQ's legal review asks for field-level
encryption, add `pan_ciphertext` (Vault-keyed) plus `pan_hash` in a new migration and drop the
plain column through a backward-compatible two-step change.

**Owner decides:** (a) write-only + RLS now, encryption reconsidered with the admin app; or
(b) Vault encryption now.

## 11. Audit events (`write_audit`, ids and field names only)

| Action | target | payload |
|---|---|---|
| `partner_application.created` | application id | `{type}` |
| `partner_application.section_saved` | application id | `{fields: [...]}` |
| `partner_document.upload_started` / `.uploaded` / `.deleted` / `.check_failed` | document id | `{doc_type, application_id}` |
| `partner_application.submitted` | application id | `{round}` |
| `partner_application.status_changed` | application id | `{from, to, round, items: n}` |
| `role.granted` / `role.revoked` | user id | `{role: 'partner'}` |
| `consent.recorded` | user id | `{type}` |
| `partner_pan.viewed` | application id | `{}` |

Never: PAN, GSTIN, names, phone, email, addresses, reasons, notes, file names.

## 12. Rate limits (`rate_limits`, HMAC keys, per F1 / O1)

Added to the shared `LIMITS` config:

| Limit | Key | Default |
|---|---|---|
| `partnerSignupPerIp` | ip | 10 / hour (in addition to the shared OTP limits) |
| `partnerCreatePerUser` | user | 5 / day |
| `partnerUploadPerUser` | user | 40 / hour |
| `partnerSubmitPerUser` | user | 10 / hour |
| `partnerSectionSavePerUser` | user | 300 / hour (autosave) |

Messages: "Too many attempts. Try again in a little while." No message ever says whether an email
or phone exists.

## 13. Shared checklist config (single source of truth)

`packages/core/src/partner/checklist.ts`, a pure TypeScript object per `partner_type`:
- sections (key, required fields, which columns map to it);
- documents (doc_type, required or optional, condition such as `applicant_is_owner = false`,
  allowed MIME types, expiry needed);
- `gstinRequired` (default false);
- the specialities list and the state/UT list.

The landing page "What you will need", the form, zod schemas and the SQL allowlists all come from
it. The SQL side is a hand-written mirror: a generator is not worth it for about 20 keys, and
§5.3's two-way tests catch drift.

Labels live in `apps/partner/src/i18n/messages/{en,hi}.json`, keyed by doc_type and field. A test
fails if any config key lacks an EN or HI label.
Other config (`app_settings`, public): `partner_review_working_days` (7),
`partner_document_retention_days` (TODO_HCQ), `partner_max_docs_per_type` (3). The landing and
status pages read them; nothing is hard-coded in copy.

## 14. Shared auth (Step 3, no schema, summary only)

- Pure code moves to `@acurexpress/core`: `auth-schemas`, `auth-errors`, `auth-methods`,
  `next-path` (allowlist per app), `legal` (per-app document list, F3), `LIMITS`.
- Server-only code that needs `next/headers` and the Supabase server client (gate, `limiter`,
  `requireRecentAuth`, method cookie, OTP actions core) moves to a new workspace package,
  **`@acurexpress/auth`** (server-only entry plus a `/client` entry). It isn't a new third-party
  dependency, but it is a new package, so the owner confirms (O6). Putting this in `core` would
  break `core`'s "pure helpers" rule.
- UI pieces (method buttons, OTP input, panel shell) go in `@acurexpress/ui`, with their own
  messages.
- Each app keeps its own routes, gate destinations and copy. Cookies stay host-only per app (no
  `domain` attribute), so a patient session on acurexpress.com and a partner session on
  partners.acurexpress.com are separate sessions of the same user.
- `apps/web` tests stay green as the acceptance bar for the extraction.

## 15. Routing (proxy plus every page and action)

`resolvePartnerDestination(state)` is a pure function in `packages/core`, tested for every status:

| State | Destination |
|---|---|
| signed out | `/` or `/login` (protected path → `/login?next=` from the allowlist) |
| signed in, no profile or Terms not current | `/signup/finish` |
| no application | `/onboarding/start` |
| `draft`, `needs_changes` | `/onboarding` (needs_changes: reason banner plus highlighted items) |
| `submitted`, `under_review` | `/onboarding/status` |
| `rejected` | `/onboarding/status` (reason, support contact, "Start a new application") |
| `suspended` | `/onboarding/status` (reason, support contact) |
| `approved` | `/dashboard` |

Every authenticated route: `getUser()` on the server, `Cache-Control: private, no-store`,
`noindex`, nonce CSP, ids only in URLs. `?type=` is checked against the enum and carried in a
short-lived, host-only cookie, not trusted beyond preselecting a card.

## 16. UI notes affecting data (UI itself skips EGM)

- Autosave on section change and blur (debounced 1.5 s). "Resume where left off" = the first
  incomplete section, computed from the row, with no extra column.
- Submit button disabled until the client-side completeness check passes; the server re-checks.
- `requireRecentAuth` before submit uses `recent_auth_minutes` and the existing step-up columns on
  `profiles` (that's why P17 needs a profiles row).

## 17. Tests

**pgTAP (`supabase/tests/`)**

- Owner A can't select, update or see B's application, documents, history or items; a foreign id
  through every function gives `not_found`.
- Owner can't update `status`, `reviewed_*`, `decision_reason`, `partner_type` or `owner_user_id`
  (42501), and can't select `pan` (42501) but can select `pan_last4`.
- Update rejected once the status is `submitted`, `under_review`, `approved`, `rejected` or
  `suspended`.
- History, items and notes are append-only for authenticated and service_role.
- Submit rejects: a missing required field, an invalid `type_details`, a missing required document,
  a `pending_check` row, a missing or old-version agreement or listing consent, an expired licence,
  and a GSTIN missing while config says required. A double submit is idempotent.
- Review rejects: a non-reviewer, a reviewer without aal2, reviewing your own application, a bad
  transition, a missing reason (rejected, needs_changes, suspended, restore), missing items for
  needs_changes, a foreign document id in items.
- Approve grants `partner`; suspend revokes it; restore grants it again.
- The one-active index: a second create fails; create after rejected works and links the previous
  application.
- Storage: B can't insert into or read A's folder; nobody can insert without a pending row; no
  insert or read after submit; no update or delete.
- `has_role('partner')` is true without aal2; `has_role('partner_reviewer')` is false without
  aal2.
- **Patient isolation:** a user with only `partner` reads zero rows from `patient_profiles`,
  `profile_access`, `patient_addresses` and `account_deletion_requests`. A user with both roles
  sees only their own patient rows through patient policies.
- F2: `finish_signup()` after `finish_partner_signup()` grants `patient` and the self profile;
  `my_auth_state().has_patient_role` reflects it.
- Catalog: every `partner_*` table has RLS on, and no `partner_*` table is reachable by `anon`.

**Vitest:** PAN, GSTIN (with checksum vectors), pincode, mobile and description schemas; checklist
completeness EN/HI; the SQL-mirror fixture; `resolvePartnerDestination` for all states; the
landing forbidden-words test; key parity; the magic-byte checker (truncated, renamed and empty
files).

**Components and e2e:** as in the brief (Step 8).

## 18. Manual steps for the owner (dashboard)

1. Auth → URL configuration: add `https://partners.acurexpress.com/auth/callback`,
   `/auth/confirm`, the staging partner URL, and `http://localhost:3001/**` (local only) to the
   redirect allowlist.
2. Google OAuth client (Google Cloud console): add the partner callback origin, if the Supabase
   callback is not already the only redirect.
3. Auth email templates: the confirm link must use `{{ .RedirectTo }}` so partner sign-ups return to
   the partner host. Check the current template.
4. Vault (if O2-A): create secret `partner_doc_attest_secret`; put the same value in the partner
   Vercel project as `PARTNER_DOC_ATTEST_SECRET` (server env only).
5. Vercel partner project env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `NEXT_PUBLIC_SITE_URL`, `AUTH_METHODS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`,
   `RATE_LIMIT_HMAC_SECRET`, plus `SUPABASE_SERVICE_ROLE_KEY` only if O1 is accepted, and
   optionally `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (restricted by HTTP referrer to the partner host).
6. The bucket is created by migration. Confirm in Storage that it shows **Private** after
   deployment.
7. Grant `partner_reviewer` to named staff: a definer admin function arrives with the admin app;
   until then, local/staging only via `docs/dev-approve-partner.sql`.

## 19. Open decisions for the owner

| ID | Question | Recommendation |
|---|---|---|
| O1 | Allow the one narrow service-role use (shared limiter) in the partner app? | Yes (F1). |
| O2 | How finalise proves the file check really ran | (A) Vault-HMAC attestation (F5). |
| O3 | PAN: write-only plus RLS now, or Vault encryption now | Write-only now (§10). |
| O4 | Build a new Google Maps loader (new processor, CSP), or skip the map pin this task | Store lat/lng; show the pin only when the key is set (F8). |
| O5 | Orphan objects (failed checks, abandoned uploads): list-only now, cleanup job later? | List-only now (retention P6). |
| O6 | New workspace package `@acurexpress/auth` for server-side auth helpers | Yes (§14). |
| O7 | Proposed `docs/SUPABASE.md` §11 path wording (F4), applied by the owner | Apply. |
| Gate | The admin review UI must not ship before malware scanning (F7) | Record as a product-context decision. |

**Proposed product-context additions (owner to apply, not edited by us):** P12–P20 as a decision
block (e.g. D21 partner onboarding), and the F7 gate.

## 20. Goldfish review

Round 1 (2026-11-26): seven lenses (design, codebase-details, zoom-out, comprehension,
implementation-readiness, structural, inventive-catalyst). 63 findings: 10 blockers, 37 majors,
16 minors. Full report with fixes: `concepts_brief.md` (repo root, working file, not for commit).
Verified by the author against the code: PO-36 (policy helpers need an execute grant, as
`actable_profile_ids` has) and PO-58 (`requireRecentAuth` reads the signed `acx_recent` cookie, not
`profiles`; a direct RPC call to submit skips it). **Status: not ready for approval.** Revision
pending the owner's answer on scope (PO-02).

## 21. Alternatives weighed

- **Typed child tables per partner type:** rejected for this task (§5.3).
- **A definer function per section save:** rejected. Column grants plus CHECK constraints plus
  an audit trigger give the same guarantees with less code, and the trigger can't be skipped.
- **Routing uploads through a server action:** rejected by the owner (Vercel 4.5 MB body cap, P18).
- **Generic `partner` role with MFA, or reusing `shop_partner`/`clinic_admin`/`doctor`:** rejected by
  the owner (P13, P14).
- **Listing consent inside the agreement:** rejected by the owner (P20).
- **Encrypting PAN now:** recommended against (§10), pending O3.
- **Anon-callable rate limiter:** rejected (F1): anyone could fill the table.
- **Trusting server-reported file checks in an owner-callable RPC:** rejected (F5), pending O2.

## 22. TODO_HCQ

Partner agreement text and version; listing consent text and version; document retention period;
review working days (default 7); company support contact in `config/company.ts`; legal page
content; whether GSTIN becomes required; Hindi native review; malware scanning vendor; the Maps
provider (D9).
