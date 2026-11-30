# T4: Partner documents and storage

* **Author:** Ahmad102938
* **Date:** 2026-11-27 (revision 2, after review round 1)
* **Status:** APPROVED by the project owner, 2026-11-27.
* **Depends on:** T3 (`docs/specs/partner-t3-applications.md`, built locally). T4 replaces T3's two
  hook functions (T3-24) and updates two built T3 test files (§6).
* **Review:** round 1 found 5 blockers, 19 majors and 24 minors (`t4_goldfish_review.md`, repo root,
  not for commit). §11 shows how each blocker and major is handled.

---

## 0. Where T4 sits

| Task | Spec | Status |
|---|---|---|
| T1 | `docs/specs/partner-t1-patient-gate.md` | Approved, built locally |
| T2 | `docs/specs/partner-t2-shared-auth.md` | Approved, built locally, e2e green |
| T3 | `docs/specs/partner-t3-applications.md` | Approved, built locally |
| **T4** | this file: documents, private bucket, upload rules, document review | Draft |
| T5 | not written: screens, including the upload UI, its server actions and image re-encoding | Waits for T4 |
| SEC-1 | not written: block direct Auth API contact changes | Before production launch |

T4 and T5 land together before anyone uses the partner flow. Once T4 is in, submit requires
documents, and T5 provides the UI to upload them. Nothing is deployed today, so no draft already
exists without documents.

## 1. Glossary

| Term | Meaning |
|---|---|
| **project owner** | The project lead who approves this spec. |
| **applicant** | The owner of a partner application (`owner_user_id`). |
| **document** | One uploaded scan or photo: a `partner_documents` row plus one object in the private bucket `partner-documents`. |
| **doc type** | What a document is, for example `id_proof` (§5.1). |
| **live** | A row with `deleted_at is null`. |
| **pending** | `review_state = 'pending_check'`: started, upload link issued, not finalised yet. |
| **expired pending** | A pending row whose `pending_expires_at` has passed. It blocks nothing and can't be finalised. |
| **flagged** | `review_state = 'needs_replacement'`: a reviewer asked for a new file. |
| **editable** | Application status `draft` or `needs_changes` (T3). |
| **signed upload link** | Supabase Storage's `createSignedUploadUrl` token. The browser uploads straight to Storage with it. |

## 2. Problem

Every applicant must upload scans:
- **ID proof** for everyone: a PAN card, voter ID or passport scan. No Aadhaar, and no ID number
  field.
- **Shop:** drug licence, shop registration, and a photo of the name board.
- **Clinic:** registration certificate, plus an authorisation letter when the applicant is not the
  owner.
- **Independent doctor:** medical registration certificate and qualification certificate.
- **Everyone:** the logo (required). The GST certificate is optional.

HCQ reviews them later in the admin app. Files can be up to 5 MB and must be PDF, JPG or PNG. Bytes
go straight from the browser to Storage: Vercel rejects request bodies over 4.5 MB (P18). The
partner app uses no service role key. Documents are retained; the period is TODO_HCQ, and there is
no deletion job.

## 3. Step 0 results (local stack, 2026-11-27)

| # | Check | Result | Consequence |
|---|---|---|---|
| a | Creating a signed upload link without insert permission | Refused (400) | The insert policy is checked when the link is created. |
| b | Uploading with a link after the permission was removed | **Accepted (200)** | RLS is not re-checked at upload, so a late upload can land. |
| c | Signed upload link lifetime | 7200 s (2 h) | Longer than the pending window. |
| d | A migration can create a bucket and storage policies | Yes | Both ship in the migration. |
| e1 | Declared `text/plain` into a PDF/PNG-only bucket | Refused (400) | The bucket checks the **declared** type. |
| e2 | HTML bytes declared as `application/pdf` | Accepted; stored `mimetype = application/pdf` | Bytes are not checked. |
| f | Over the size limit | Refused (400) | The bucket enforces size. |
| g | Second upload to the same name | Refused (400) | No overwrite. |
| h | A definer function reads `storage.objects` metadata | Yes | `finalize` can check from SQL. |
| i | SQL delete from `storage.objects` or `storage.buckets` | Refused (`storage.protect_delete`) | Objects are removed only through the Storage API; T4 removes none. |
| j | **To verify during the build:** a 60 s signed download URL honours `Range: bytes=0-15` | — | If it doesn't, the UX type check reads the whole file (up to 5 MB) once (§5.7). |

## 4. Goals and non-goals

**Goals**

| # | Goal |
|---|---|
| G1 | A private bucket `partner-documents`: 5 MB, PDF/JPEG/PNG only. |
| G2 | `partner_documents` with RLS. The applicant reads their own rows; writes go only through definer functions. |
| G3 | Upload: `start` → signed link → browser upload → `finalize`. No bytes through the server, no service role. |
| G4 | Limits inside the functions, counted from rows: per application total (discarded included), per user per hour, per user per day, live per doc type. |
| G5 | Late or abandoned uploads never count. Expired pending rows never block submit. |
| G6 | A reviewer can flag a live uploaded document. Submit then needs a replacement of that doc type. A new upload of the type replaces the flagged ones. |
| G7 | Submit needs at least one live `uploaded` document for each required doc type, and no flagged document left unreplaced. |
| G8 | The applicant can view their own documents (60 s signed URLs) in every status. |
| G9 | pgTAP for every rule. The two built T3 tests (07, 08) are updated. |

**Non-goals**
- The UI, the server actions (`startUpload`, `finalizeUpload`) and their messages, and client-side
  re-encoding of images (strips EXIF, converts HEIC). All in T5, in
  `apps/partner/src/features/onboarding/`.
- Trusted byte checks, malware scanning, and staff access to files: the admin-app task, behind the
  gate in §5.9.
- Deleting objects or rows (retention). Orphan cleanup: no action now.
- Storing the client's file name (R23). The UI shows the doc type label and the upload time.

## 5. Design

### 5.1 Document types

| doc_type | Types | Required | MIME types |
|---|---|---|---|
| `id_proof` | all | yes | pdf, jpeg, png |
| `logo` | all | yes | jpeg, png |
| `gst_certificate` | all | no | pdf, jpeg, png |
| `drug_licence` | shop | yes | pdf, jpeg, png |
| `shop_registration` | shop | yes | pdf, jpeg, png |
| `name_board_photo` | shop | yes | jpeg, png |
| `clinic_registration_certificate` | clinic | yes | pdf, jpeg, png |
| `authorisation_letter` | clinic | yes only when `type_details.applicant_is_owner` is `false` | pdf, jpeg, png |
| `medical_registration_certificate` | independent_doctor | yes | pdf, jpeg, png |
| `qualification_certificate` | independent_doctor | yes | pdf, jpeg, png |

SQL: `partner_doc_type_mimes(partner_type, doc_type) returns text[]` gives the allowed MIME types,
or null when the doc type isn't allowed for that partner type. `partner_documents_missing(uuid)`
decides which are required, including the authorisation-letter condition. TypeScript:
`PARTNER_DOC_TYPES` in `@acurexpress/core`. Both test suites hold the same literal table.

### 5.2 Bucket

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-documents', 'partner-documents', false, 5242880,
        array['application/pdf', 'image/jpeg', 'image/png']);
```

The path is `<owner_user_id>/<document id>.<ext>` (`docs/SUPABASE.md` §11; PO-23). The extension
comes from the declared MIME type (`pdf`, `jpg`, `png`). `partner-documents` is added to
`PRIVATE_BUCKETS` in `packages/db/src/storage.ts`; the existing path pattern already matches.

### 5.3 `partner_documents`

| Column | Rule |
|---|---|
| `id` | uuid pk |
| `application_id` | → `partner_applications(id)` on delete restrict |
| `owner_user_id` | → `auth.users(id)` on delete restrict; copied from the application |
| `doc_type` | text; allowed for the application's type |
| `storage_path` | text unique; `<owner_user_id>/<id>.<ext>` |
| `declared_mime` | text, in the doc type's list |
| `declared_size` | int, 1..5 242 880 |
| `size_bytes` | int, set by `finalize` from `storage.objects.metadata.size` |
| `review_state` | `partner_document_state`: `pending_check`, `uploaded`, `needs_replacement` |
| `pending_expires_at` | timestamptz not null, set at start as `now() + partner_pending_upload_hours`. One column, so the rule lives in one place and old rows don't change when the setting changes (R12). |
| `uploaded_at`, `deleted_at`, `created_at`, `updated_at` | timestamptz |

Indexes:
- `(application_id, doc_type) where deleted_at is null`;
- `(owner_user_id, created_at)`.

RLS on. `authenticated` gets SELECT (every column); the policy is
`owner_user_id = (select auth.uid())`. No insert, update or delete grant. `service_role` gets SELECT.

### 5.4 Storage policies (`storage.objects`, `to authenticated`)

- **INSERT:** `bucket_id = 'partner-documents' and public.partner_document_upload_allowed(name)`.
  The helper is true only when a document row exists with:
  - `storage_path = name`;
  - `owner_user_id = auth.uid()`;
  - pending, live, and `pending_expires_at > now()`;
  - an editable application;
  - onboarding open.

  Step 0 a: this runs when the link is created.
- **SELECT:** `bucket_id = 'partner-documents' and public.partner_document_readable(name)`, which
  is true for a live row with that path owned by the caller, in any status.
- **UPDATE, DELETE:** no policy.

Both helpers are `security definer`, `stable`, return boolean, and are executable by `authenticated`
(cross-task rule 1). `08_function_grants.test.sql` changes from "no `partner_%` helper is called by a
policy" to "exactly these two `partner_%` helpers are called by policies, and both are granted" (R01).

### 5.5 Functions

All are `security definer`, `set search_path = ''`. Errors use the T3 channel (P0001, the key as
the message).

**Lock order:** every function that touches a document locks the application row first, then the
document row (R13).

**New error keys**, added to `PARTNER_ERROR` in core (R04):
- `invalid_doc_type`;
- `invalid_file`;
- `upload_missing`;
- `upload_expired`;
- `too_many_files` (the total per application, or live per type).

The hourly and daily per-user caps reuse `rate_limited` (R11).

| Function | Grant | Behaviour |
|---|---|---|
| `start_partner_document(p_application uuid, p_doc_type text, p_mime text, p_size int)` | authenticated | Lock the application. Owner, else `not_found`; editable, else `not_editable`; onboarding open. Doc type allowed, else `invalid_doc_type`; MIME in its list and size 1..5 MB, else `invalid_file`. Caps (settings, §5.6): uploads by the user in the last hour ≤ 20 and in the last 24 h ≤ 60, else `rate_limited`; rows for the application, all states and discarded included, < 30, else `too_many_files`; live rows of this doc type that are pending-not-expired or uploaded < 3, else `too_many_files` (flagged rows don't count, so a replacement is always possible, R08). Inserts a pending row and audits `partner_document.upload_started {doc_type}`. Returns `{id, storage_path, pending_expires_at}`. |
| `finalize_partner_document(p_id uuid)` | authenticated | Lock application, then document. Owner, else `not_found`. **Already `uploaded`: return ok** (idempotent retry, R21). Application editable and onboarding open, else `not_editable`; row live, pending and not expired, else `upload_expired`. A `storage.objects` row in `partner-documents` with `name = storage_path`, else `upload_missing`. `metadata.mimetype = declared_mime` and `metadata.size` 1..5 MB, else `invalid_file`. Sets `uploaded`, `size_bytes`, `uploaded_at`. Soft-deletes every live flagged row of the same doc type for that application (the replacement). Audit `partner_document.uploaded {doc_type, replaced: n}`. No claims from the caller (O2 = C). |
| `discard_partner_document(p_id uuid, p_reason text default 'user')` | authenticated | Lock application, then document. Owner; application editable; row live. `p_reason` in (`user`, `check_failed`), else `invalid_input`. Sets `deleted_at`; the object stays. Audit `partner_document.deleted {doc_type, reason}` (R20). |
| `partner_documents_missing(uuid)` (replaces T3's hook) | none | Returns, in this order (R14): `doc:<type>` for each required type with no live `uploaded` row; `replace:<type>` for each type with a live flagged row; `pending_uploads` if any live pending row hasn't expired. |
| `partner_review_target_valid(uuid, target, text)` (replaces T3's hook) | none | Sections as in T3. A `document` target must match the UUID pattern before any cast (R06) and be the id of a live `uploaded` document of that application (R07). |
| `partner_document_upload_allowed(text)`, `partner_document_readable(text)` | authenticated | Policy helpers (§5.4). |
| `partner_doc_type_mimes(partner_type, text)` | none | Internal (§5.1, R27). |

**Trigger** `partner_review_items_mark_document` (AFTER INSERT on `partner_review_items`, definer):
for a `document` target, it sets that row's `review_state = 'needs_replacement'`. Items stay
append-only.

`submit_partner_application`'s `incomplete` detail is T3's section keys followed by the hook's keys,
in the order above. Example: `["business", "pan", "doc:id_proof", "doc:logo", "pending_uploads"]`.

### 5.6 Settings (`app_settings`)

All created by T4's migration (R03: `partner_max_docs_per_application` was planned in T3 but never
created there). The four caps are **public**, so the form can show what is left (R22).

| Key | int | Public |
|---|---|---|
| `partner_max_docs_per_application` | 30 | yes |
| `partner_max_uploads_per_hour` | 20 | yes |
| `partner_max_uploads_per_day` | 60 | yes |
| `partner_max_live_docs_per_type` | 3 | yes |
| `partner_pending_upload_hours` | 3 | no |
| `partner_document_retention_days` | null (TODO_HCQ) | no |

The public-key assertion in `03_patient_profiles.test.sql` gains the four cap keys.

**Recovery when the 30-row total is reached (R11):** the applicant withdraws, which T3 allows, and
starts a new application (T3 caps that at 3 a day). The form shows the remaining count before it
gets close. Counting per review round (C8) would change the project owner's rule, so it is not done.

**Storage per user (R17):** 60 uploads a day × 5 MB = at most 300 MB per user per day, plus orphans
from late uploads, which are bounded by the same caps.

### 5.7 Shared server helpers (`@acurexpress/db/storage`)

These are used by T5's server actions:
- `createPartnerUploadUrl(client, path)`: the user's client, `createSignedUploadUrl`.
- `readFileHead(client, path, 16)`: a 60 s signed download URL fetched with `Range: bytes=0-15`.
  If the server ignores the range (Step 0 j, checked in the build), the body is read once and cut to
  16 bytes.
- `detectFileType(bytes)`: pure. Recognises `%PDF-`, `FF D8 FF`, and `89 50 4E 47 0D 0A 1A 0A`.
  **UX only**: on a mismatch the action calls `discard_partner_document(id, 'check_failed')`.

### 5.8 Late and abandoned uploads

A signed link works for 2 hours. `finalize` refuses unless the row is still pending and unexpired
and the application is still editable. An object without a finalised row never counts and is never
shown as uploaded. Orphans: no action now.

### 5.9 Gate for the admin review task (part of D23)

Types are checked as declared (Step 0 e2), so the stored type can be a lie. The admin review UI must
not ship until:
- a service-role verifier reads the bytes and marks each document;
- a malware scanner has passed each file;
- staff downloads are served with `Content-Disposition: attachment`.

Until then no staff role has a read policy on the bucket.

## 6. Migrations and files

| # | File | Contents |
|---|---|---|
| M1 | `supabase/migrations/<ts>_partner_document_enums.sql` | `partner_document_state` enum. |
| M2 | `supabase/migrations/<ts>_partner_documents.sql` | Settings (§5.6); `partner_documents`; the bucket; storage policies and helpers; functions; the replaced hooks; the trigger; comments. |

Changed tests and files:
- `supabase/tests/07_partner_applications.test.sql` (R02): a fixture inserts uploaded document rows
  as `postgres` for A before A submits, and `doc:*` keys are added to the expected `incomplete`
  lists. The plan count changes.
- `supabase/tests/08_function_grants.test.sql` (R01): the exact allow-list of the two helpers.
- `supabase/tests/03_patient_profiles.test.sql`: the public setting keys.
- `apps/web/e2e-auth/local-db.ts` (R16): the local purge deletes `partner_documents` before the
  applications.
- New: `supabase/tests/09_partner_documents.test.sql`.
- `packages/core/src/partner/documents.ts` and its test: `PARTNER_DOC_TYPES`, `detectFileType`,
  the error keys.
- `packages/db/src/storage.ts` and its test (§5.7).
- `database.types.ts`.
- `docs/rls-matrix.md`.
- T3 spec T3-26 and §16 D23: point to §5.9 for the admin gate (R19).

## 7. Deploy order and rollback

- **Order:** after T3, M1 then M2, together with T5.
- **Rollback (R05):** first turn the T3 kill switch off (`partner_onboarding_enabled = 0` by
  migration). `start`, `finalize` and the upload policy then refuse, because all three check
  onboarding open. Then a forward migration revokes EXECUTE on `start_` and
  `finalize_partner_document`. **T3's empty document hook is never restored**, so submit can't open
  without documents. The bucket and rows stay (retention; Step 0 i). Dropping the table needs the
  project owner's explicit approval at the time.

## 8. Tests

| Area | Cases |
|---|---|
| Start | `not_found` for another user's application; `not_editable` after submit; `onboarding_closed`; `invalid_doc_type` (a clinic type on a shop; `aadhaar`); `invalid_file` (gif; pdf for `logo`; size 0; 5 MB + 1); path `<uid>/<id>.<ext>`; `pending_expires_at` about 3 h ahead. |
| Caps | 4th live row of one type → `too_many_files`; a flagged row doesn't block its replacement; start/discard loop stops at 30 total; 21st start in an hour → `rate_limited`; the daily cap → `rate_limited`. |
| Finalize | `upload_missing`; declared vs stored mimetype differ → `invalid_file`; stored size over 5 MB → `invalid_file`; expired, discarded, or after submit → `upload_expired` / `not_editable`; success; a retry after success is ok and adds no audit row; replacement soft-deletes the flagged row of the type. |
| Submit hook | Empty shop draft lists `doc:id_proof`, `doc:logo`, `doc:drug_licence`, `doc:shop_registration`, `doc:name_board_photo` after the section keys; the clinic authorisation letter only when `applicant_is_owner` is false; `pending_uploads` while a pending row is unexpired, and not once it has expired; a flagged row gives `replace:<type>` even when another uploaded row of that type exists; complete → submit succeeds. |
| Review | `document` target of a live uploaded row → accepted and flagged; a non-UUID key, another application's id, a pending row or a deleted row → `invalid_item`. |
| Storage | Bucket exists, private, 5 MB, three types. Policy helpers: owner yes, other user no, expired or deleted or submitted no (upload); owner yes in every status, other user no (read). Objects inserted as `postgres` with fixture paths, read under `authenticated` claims. |
| Isolation | B sees 0 of A's documents; no write grants. |
| Audit | Payload keys only `doc_type`, `replaced`, `reason`, `request_id`. |
| Vitest | `detectFileType` (pdf, jpeg, png, truncated, empty, HTML renamed); `PARTNER_DOC_TYPES` equals the SQL literal table; error keys parse. |

## 9. Findings carried from the earlier register

PO-23 (path), PO-25/-17/-26 (O2 = C), PO-27 (Step 0), PO-34 (replacement), PO-42 (re-encode in T5;
declared and stored type compared), PO-43 (16-byte read), PO-44 (caps), PO-45 (expired pending),
PO-46 (view after submit), PO-49 (reason in the discard audit), PO-62 (orphans: no action), PO-36
(helper grants): handled in §5 as noted.

## 10. Project-owner answers (2026-11-27)

- **Q1.** Approved: the logo is a required private document now; it is made public for the patient
  profile later, by a copy at approval time.
- **Q2.** Approved: keep `gst_certificate` as an optional upload for every partner type.
- **C8** (count the 30-row total per review round): not adopted. It would change the project owner's
  rule (§5.6 recovery path instead).

## 11. Review round 1: handling

| Finding | Sev. | Handling |
|---|---|---|
| R01 test 08 bans partner helpers in policies | B | §5.4: exact allow-list; 08 changes. |
| R02 test 07 breaks | B | §6: fixture document rows, new expected lists. |
| R03 setting never created | B | §5.6: T4 creates every document setting. |
| R04 error keys | B | §5.5: added to `PARTNER_ERROR`. |
| R05 rollback fails open | B | §7. |
| R06 uuid guard | M | §5.5 target check. |
| R07 flag pending or stale rows | M | Only live uploaded rows can be flagged. |
| R08 cap blocks replacement | M | Flagged rows don't count. |
| R09 flag ignored; mass soft-delete | M | `replace:<type>` blocks submit; finalize replaces the flagged rows of its own type. |
| R10 16-byte read | M | §5.7 Range request; Step 0 j. |
| R11 one key, stuck at the total | M | `rate_limited` for time caps; recovery path; public caps. |
| R12 stale rule copied | M | `pending_expires_at`. |
| R13 lock order | M | §5.5. |
| R14 detail order | M | §5.5. |
| R15 drafts between T4 and T5 | M | §0: they ship together; nothing deployed. |
| R16 e2e purge | M | §6. |
| R17 per-user storage | M | Daily cap; §5.6. |
| R18 server action owner | M | Non-goals: T5, `apps/partner/src/features/onboarding/`. |
| R19 stale T3 text | M | §6: T3 spec references updated. `docs/specs/partner-onboarding.md` is the superseded draft; its superseded banner is still the project owner's open question. |
| R20 discard reason | M | `p_reason`. Refused calls are logged by T5 (T3-C2). |
| R21 finalize retry | M | Idempotent. |
| R22 caps invisible | M | Caps public; `pending_expires_at` readable. |
| R23 original name | M | Dropped. |
| R27 rule function shape | M | §5.1. |
| Minors | m | Folded into §5 and §8. |

## 12. Build notes (2026-11-27)

- Built as specified: migrations `20261127090400_partner_document_enums.sql` and
  `20261127090500_partner_documents.sql`; `supabase/tests/09_partner_documents.test.sql` (61
  checks); 03, 07 and 08 updated; all nine pgTAP files pass locally.
- **Step 0 j, confirmed:** a 60 s signed download URL answers `Range: bytes=0-15` with `206` and
  exactly 16 bytes, so `readFileHead` reads 16 bytes only.
- Core: `PARTNER_DOC_TYPES`, `requiredDocTypes`, `detectFileType`, `parseIncompleteKey`, and the
  new error keys. `@acurexpress/db/storage`: `PRIVATE_BUCKETS = ["partner-documents"]`,
  `createPartnerUploadUrl`, `readFileHead`. The e2e purge deletes `partner_documents` first.
- Storage objects in pgTAP are inserted as `postgres` with fixture paths; the real browser upload
  is covered by Step 0 and by T5's e2e.
