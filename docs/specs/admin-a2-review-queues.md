# A2: Partner review queues (list, application detail, documents, decisions, notes)

* **Author:** Ahmad102938
* **Date:** 2026-12-01 (rev 3, after Goldfish review rounds 1 and 2)
* **Status:** Approved by the project owner 2026-12-01 (rev 3; rev 4 adds §8.5a, approved the same day). Defaults Q1–Q6 confirmed. D25 applied to the Product Context (§22).
* **Builds on:** `docs/specs/admin-foundation.md` (A1, approved 2026-11-27, built, pushed to the staging project).

## Related documents

| Document | Why it matters here |
|---|---|
| `docs/ACureXpress_Product_Context.md` | Hard rules; D23 (partners are reviewed by HCQ before listing) |
| `docs/SUPABASE.md` | RLS, grants, SECURITY DEFINER rules; §7 table conventions; §11 private files |
| `docs/rls-matrix.md` | Who can do what; updated by this task |
| `docs/specs/admin-foundation.md` (A1) | Staff sessions, `has_permission`, `partner_permission_key`, `staff_setting`, `staff_actions_last_hour`, the audit viewer, `forbidden()` behaviour (§9.3, §21), P1 (MFA off on staging), §15 contracts handed to A2 |
| `docs/specs/partner-t3-applications.md` (T3) | `partner_applications`, `review_partner_application`, review items, PAN/GSTIN write-only (T3-5), T3-26 launch gate |
| `docs/specs/partner-t4-documents.md` (T4) | `partner_documents`, the private bucket, §5.7 file-type check, §5.9 staff file access gate |
| `docs/specs/partner-t5-screens.md` (T5) | What the applicant sees after a decision |
| `CLAUDE.md` | Hard rule: every admin page needs TOTP MFA (AAL2) before it ships |

## 1. Problem

HCQ (HCQ Care Private Limited, the company that runs A-CureXpress) must review every partner application
before the partner is listed (D23). Partners can register and submit, and the A1 dashboard counts open
applications, but no one at HCQ can open one:

- **Staff cannot read applications.** `partner_applications` has an applicant-only select policy. No staff
  function returns a row; `admin_queue_counts` returns counts only.
- **Staff cannot open documents.** The `partner-documents` bucket has applicant-only storage policies
  (T4 §5.9: "Until then no staff role has a read policy on the bucket").
- **The decision exists but has no screen.** `review_partner_application` (A1 migration M5) checks
  `partner.<type>.decide` and handles every transition; the queue page shows "Coming in the next release".
- **PAN and GSTIN cannot be compared with the documents.** They are write-only for every API role (T3-5).
  Even once staff can read applications, only the last 4 characters are selectable, which is not enough
  to check them against an uploaded PAN card or GST certificate.
- **Reviewers can explain decisions to the applicant (`p_reason`) but cannot keep staff-only notes.**
  `p_internal_note` raises `not_supported`.

Result: submitted applications cannot progress, and D23 cannot be met.

## 2. Summary

For each partner type a staff member may read, A2 adds:

1. A **queue page** `/queues/<type>` with five views: Waiting for HCQ (default), Waiting for the
   applicant, Approved, Rejected, Suspended; search; "Load more".
2. An **application page** `/queues/<type>/<id>`: every section, the documents, the decision history,
   the review items, internal notes, and a decision panel for staff who may decide.
3. **Documents** that open through an audited call, a file-type check, and a 60-second signed link that
   always downloads. Storage serves a file to staff only within 2 minutes of that staff member's own
   audited open of that same document (§7.3), so there is no unaudited path.
4. **Decisions** through the existing `review_partner_application`: start review, ask for changes,
   approve, reject.
5. **Internal notes**: staff-only, append-only text on an application.
6. **PAN/GSTIN reveal**: masked by default; one audited, capped call returns the full values.

Table reads go through SECURITY DEFINER functions. File reads use one new staff storage policy gated by
the audited open (TD2).

## 3. Glossary

| Term | Meaning |
|---|---|
| **Applicant** | The partner user who owns an application (`owner_user_id`). Never "owner" alone. |
| **Project owner** | The person who approves specs and waivers for A-CureXpress. Never "owner" alone. |
| **Staff-visible application** | `status <> 'draft'` and `submitted_at is not null`. This excludes drafts and drafts the applicant withdrew (they become `rejected` with `submitted_at` null). Every A2 function uses this rule. |
| **Openable document** | `deleted_at is null` and `review_state in ('uploaded', 'needs_replacement')`. (T4's "live" means `deleted_at is null` only; `pending_check` rows have no finished file.) |
| **`.read` / `.decide`** | Short for `has_permission(partner_permission_key(<application type>, 'read' / 'decide'))`. `has_permission` is true only in a registered, valid staff session (A1). |
| **Queue view** | One of `hcq`, `applicant`, `approved`, `rejected`, `suspended` (§8.3). |
| **Waiting since** | For `submitted`/`under_review`: `submitted_at` (reset on every resubmission, so it measures HCQ's current wait). For other statuses: `reviewed_at` (the last decision). |
| **Review round** | `partner_applications.review_round`, incremented on each submit. Review items are written with the round in which the decision was made. |
| **F7** | The planned malware-scanning task named in T4 §5.9 and A1 §15. Not built. |
| **Staging project** | The hosted Supabase project used for staging (named xPress in the dashboard). |

## 4. User journeys (also the e2e list)

| # | Journey | Expected result |
|---|---|---|
| J1 | A shop reviewer opens Medical shops | View "Waiting for HCQ" lists `submitted` and `under_review`, longest wait first; under-review rows show who picked them up |
| J2 | Reviewer opens the oldest, clicks **Start review** | Status Under review, `reviewed_by` = the reviewer |
| J3 | Reviewer clicks **Download** on the drug licence | File type checked; the browser downloads the file; audit row `partner_document.opened` on that document |
| J4 | A file's bytes don't match its declared type | No download; message; the document is pre-ticked in the "Ask for changes" checklist |
| J5 | Reviewer clicks **Reveal PAN and GSTIN** | Full values shown until the page is left; audit row `partner_application.tax_ids_revealed` without values; the page HTML/RSC before the click contains no full PAN |
| J6 | Reviewer asks for changes on the PAN section and one document, with notes and a reason | Status Needs changes; applicant sees the items (T5) |
| J7 | Reviewer approves / rejects (rejection needs a reason) | Status Approved (applicant gets the `partner` role) / Rejected |
| J8 | Reviewer adds an internal note | Note listed with author and time; applicant screens never show it |
| J9 | Staff member with `partner.shop.read` but not `.decide` | Can read, download, reveal, add notes; no decision panel; a direct decision call fails `not_reviewer` |
| J10 | Shop reviewer opens a clinic application by id or a wrong-type URL | Generic no-access content (HTTP 200, A1 §21) |
| J11 | Staff member who is also the applicant opens their own application | Read-only: no decision panel, no note form, message "You cannot decide or add notes on your own application"; they can see existing notes (project-owner decision O5) |
| J12 | Reviewer switches to Approved | Closed applications, most recent decision first; documents still downloadable |

## 5. Decisions

### 5.1 Confirmed by the project owner on 2026-12-01

| # | Decision |
|---|---|
| O1 | Scope: queue, detail, documents, decisions (start review, ask for changes, approve, reject) and internal notes. **No suspend/restore screen** in A2 (the function supports both; a suspension still needs SQL until a later task). |
| O2 | PAN/GSTIN: masked by default; an audited **Reveal** per application; needs `.read`. Re-confirmed after review round 1, where reviewers preferred a compare-only check (§14). |
| O3 | Documents: audited open, file-type check, 60-second signed link that forces download, "Not virus-scanned" label. |
| O4 | Queue scope: open work **and** closed filters (Approved, Rejected, Suspended) on the same page. |
| O5 | A staff member's own application: **read-only**. They may read it (including internal notes colleagues wrote) but cannot decide or add notes. |
| W1 | **Project-owner waiver of the F7 malware-scan gate, for staging and production, until F7 ships** (§5.2). |

### 5.2 Waiver W1 (confirmed 2026-12-01)

T4 §5.9 says, verbatim: "The admin review UI must not ship until: a service-role verifier reads the bytes
and marks each document; a malware scanner has passed each file; staff downloads are served with
`Content-Disposition: attachment`. Until then no staff role has a read policy on the bucket."

What A2 does against each line:

| T4 §5.9 line | A2 | Status |
|---|---|---|
| (a) verifier reads bytes and marks each document | A per-open check of the first 16 bytes with the staff session (TD4). Nothing is stored; an unopened document is never checked. | **Partly met** (substitute) |
| (b) malware scanner passed each file | Not done | **Waived** |
| (c) attachment download | Every link A2 creates is a download link | Met |
| "no staff role has a read policy on the bucket" | One staff policy, gated by the audited open (§7.3) | **Waived** |

The same waiver covers `docs/SUPABASE.md` §11 ("files go through virus scanning before staff can open
them") and the scanner part of the T3-26/D23 gate. The type check is an **integrity** check, not a malware
defence (it does not catch malicious PDFs or polyglot files).

**Residual risk, accepted:** a malicious partner file reaches an HCQ staff device, in production too.
Mitigations: download only (never rendered under the admin origin), integrity check, visible label,
audited per-document opens, and an operational rule: reviewers open documents only on HCQ-managed devices
with up-to-date antivirus (§12).

**Proposed for the project lead (not applied by this spec):**
- **D25:** "A2 ships staff document review before malware scanning, on staging and production (project-
  owner waiver W1, 2026-12-01). Files are download-only, integrity-checked per open, labelled unscanned, and
  each open is audited. F7 scanning will replace the waiver when built."
- `docs/SUPABASE.md` §11: replace the scanning sentence with a pointer to D25 until F7 ships.

### 5.3 MFA (hard rule)

CLAUDE.md requires TOTP MFA (AAL2) on every admin page before it ships. A1 P1 runs staff at AAL1 while
`staff_mfa_required = 0`, on staging only. A2 follows A1: AAL1 on staging, and **MFA enrollment and
`staff_mfa_required = 1` remain a production gate (§12)**. A2 adds no new MFA code.

### 5.4 Defaults for the project owner to confirm or change at approval

| # | Question | Default |
|---|---|---|
| Q1 | Audit detail views? | **Yes, de-duplicated:** one `partner_application.viewed` row per staff member per application per 60 minutes (setting `partner_view_audit_minutes`). The page shows contact details, which are personal data for independent doctors; audited reads give accountability without one row per page load. |
| Q2 | Reveal cap | **30 per staff member per hour** (setting `staff_reveals_per_hour`), counted under a per-staff lock. Expected volume is a few dozen applications per day across HCQ, so 30/h does not slow honest work; it limits, not prevents, bulk extraction, and every reveal is audited. |
| Q3 | Document-open cap | **120 per staff member per hour** (`staff_document_opens_per_hour`). |
| Q4 | Notes | Anyone with `.read`, except on their own application (O5). Append-only. 1–2000 characters after trimming. **60 per staff member per hour** (`staff_notes_per_hour`). UI hint: "Staff only. Never include patient details or anything you would not show the applicant's regulator." Notes saved with a decision do not count toward the cap. |
| Q5 | Show who picked an application up? | Yes: `reviewed_by`'s staff display name on `under_review` rows, shown to other reviewers of that type. |
| Q6 | Page size | 25 rows. |

### 5.5 Technical decisions

| # | Decision | Why |
|---|---|---|
| TD1 | Table reads only through SECURITY DEFINER functions; no new select policy on `partner_applications`, `partner_documents`, `partner_decisions`, `partner_review_items`. | Per-type checks in SQL in one place; output shaping (staff names, flags, notes); `actor_id` and `owner_user_id` never leave the database. |
| TD2 | Documents: one storage select policy for staff whose helper requires a `partner_document.opened` audit row **by the same staff member, for the same document, in the last 2 minutes**. Links are created with the staff member's own session. No service role. | Closes the unaudited path without a grant table (a one-use grant would be consumed by the type check's own read, TD4). Keeps the A1 rule that the admin app uses the service role only for the listed auth calls. |
| TD3 | `partner_document.opened` records the **request** (written before the type check). Delivery is not recorded. | The row must exist before Storage will serve the file (TD2). |
| TD4 | Type check per open: `readFileHead` (first 16 bytes) then `detectFileType(head) === declared_mime` (`packages/core/src/partner/documents.ts`, already used by the partner app). Two signing calls per open (one inline for the range read, one download link); only the download link reaches the browser. | Reuses existing code; no new job or column. |
| TD5 | Reveal is called from a **server action** that returns the values to a client component and does nothing else with them: no logging of arguments or results, no caching, no revalidation. The values live only in client component state for that page view. | The browser never holds a database session token to call the function directly (sessions are httpOnly cookies, A1). The server action is the only server code that sees the values. |
| TD6 | Notes: new append-only table `partner_review_notes`, RLS on, no grants. Written by `admin_add_partner_note` and, with a decision, by `p_internal_note`. | A1 §15 contract. |
| TD7 | `review_partner_application` **body is replaced** in a new migration: (1) `p_internal_note` is accepted and stored; (2) the transition list moves into `partner_allowed_transitions(status)`, which the detail function also uses. Signature, rules and error keys otherwise unchanged; the existing T3/A1 tests run against the new body. | One rule list for UI and function. |
| TD8 | Pages render per request (`instant = false`, the Next.js route setting A1 uses so each request gets the CSP nonce). A missing permission or a `not_found` renders the A1 no-access content with **HTTP 200 and `noindex`** (A1 §9.3, §21). A2 does not add a proxy 403. | Matches A1 as built. |
| TD9 | The reveal and document-open caps use one internal helper `staff_action_cap(actions, setting, default)`: a transaction-scoped advisory lock per staff member, then `staff_actions_last_hour`. The notes cap takes the same lock but counts `partner_review_notes` rows (§8.8), so notes saved with a decision are not counted. | Concurrent calls cannot overshoot; A1's `staff_change_prelude` is not reusable (it needs `staff.manage` and counts only `staff.*`). |

## 6. Goals and non-goals

**Goals**
1. A staff member can find, read and check every staff-visible application of the types they may read,
   and decide those of the types they may decide.
2. Every return of partner data to staff goes through a per-type permission check in SQL.
3. Every PAN/GSTIN reveal, document open and (de-duplicated) detail view writes an audit row first; Storage
   serves no document to staff without that row.
4. Every new table has RLS on in the same migration, with allow and deny pgTAP tests.

**Non-goals**
- Suspend/restore screens (O1); assigning work to a reviewer; SLAs, reminders, emails to applicants.
- Malware scanning (F7), stored verification results, thumbnails, inline previews.
- Editing applicant data; the "Verified" badge; dashboard charts.
- MFA enrollment (production gate, §5.3).

## 7. Data model (migration M1 `20261201090000_partner_review_notes.sql`)

### 7.1 `partner_review_notes`

| Column | Type | Rule |
|---|---|---|
| `id` | uuid pk | `gen_random_uuid()` |
| `application_id` | uuid not null | fk `partner_applications(id)` on delete restrict |
| `author_id` | uuid not null | fk `auth.users(id)` on delete restrict: blocks deleting a user who has written notes (same rule as `partner_documents.owner_user_id`) |
| `decision_id` | uuid null | fk `partner_decisions(id)` on delete restrict; set when written with a decision |
| `body` | text not null | stored trimmed; `char_length(body) between 1 and 2000` (CHECK) |
| `created_at` | timestamptz not null | `now()` |

- RLS **enabled** in the same migration. No policies. `revoke all ... from public, anon, authenticated, service_role`.
- Append-only: triggers `partner_review_notes_append_only` (before update or delete, for each row) and
  `partner_review_notes_no_truncate` (before truncate, for each statement), both executing
  `public.reject_mutation()`, as `partner_decisions` does. No `updated_at` (append-only exception, like
  `audit_log`).
- Indexes: `(application_id, created_at desc)`, `(author_id)`, `(decision_id)`.

### 7.2 `app_settings` rows (`is_public = false`)

| Key | Value |
|---|---|
| `staff_reveals_per_hour` | 30 |
| `staff_document_opens_per_hour` | 120 |
| `staff_notes_per_hour` | 60 |
| `partner_view_audit_minutes` | 60 |

## 8. Functions

Common rules for every function below:
- `security definer`, `set search_path = ''`; `revoke execute ... from public, anon, authenticated,
  service_role`; then `grant execute ... to authenticated` only where the heading says **(API)**, plus the one storage
  policy helper named in §8.1.
- **Prelude for functions that take an application or document id:** load the row (and its
  application); if the row is missing, the application is not staff-visible, or the caller lacks `.read`
  → raise `not_found`. Missing and forbidden look the same. These functions do **not** call A1's
  `staff_require` (it raises `not_authorised`).
- Functions without an id (`admin_partner_queue`, `admin_partner_queue_summary`) raise `not_authorised`
  when the caller lacks `.read` for `p_type`.
- Errors are raised as `P0001` with the key as the message, like A1.

### 8.1 Internal helpers (M2; only `partner_document_staff_readable` is granted to `authenticated`)

| Function | Returns | Rule |
|---|---|---|
| `partner_staff_visible(p_status partner_application_status, p_submitted_at timestamptz)` | boolean, immutable | `p_status <> 'draft' and p_submitted_at is not null` |
| `partner_allowed_transitions(p_status partner_application_status)` | `partner_application_status[]`, immutable | Table in §8.1.1 |
| `staff_cap_lock()` | void, volatile | `pg_advisory_xact_lock(hashtextextended('staff_cap:' \|\| auth.uid(), 0))`: the per-staff cap lock, shared by `staff_action_cap` and the notes cap |
| `staff_action_cap(p_actions text[], p_setting text, p_default int)` | void, volatile | `staff_cap_lock()`; if `staff_actions_last_hour(auth.uid(), p_actions) >= staff_setting(p_setting, p_default)` raise `rate_limited` |
| `partner_document_staff_readable(p_name text)` | boolean, stable | **Granted to `authenticated`** (storage policies run as the caller). True when an openable document with `storage_path = p_name` exists, its application is staff-visible, the caller has `.read` for its type, and an `audit_log` row exists with `actor_id = auth.uid()`, `action = 'partner_document.opened'`, `subject_id = <document id>`, `created_at > now() - interval '2 minutes'` (index `audit_log_actor_action_created_idx`). |

#### 8.1.1 `partner_allowed_transitions`

| From | To (the review function accepts) |
|---|---|
| `draft` | none |
| `submitted` | `under_review`, `needs_changes`, `approved`, `rejected` |
| `under_review` | `needs_changes`, `approved`, `rejected` |
| `needs_changes` | `rejected` |
| `approved` | `suspended` |
| `suspended` | `approved` (restore), `rejected` |
| `rejected` | none |

The review function keeps its reason rules (reason required for `rejected`, `needs_changes`, `suspended`
and restore) and item rules. The UI list (`allowed_decisions`, §8.5) is this table minus `suspended` and
the restore (`suspended → approved`), and is empty when `can_decide` is false.

### 8.2 Storage policy (M2)

```sql
create policy partner_documents_read_staff on storage.objects for select to authenticated
  using (bucket_id = 'partner-documents' and public.partner_document_staff_readable(name));
```

The applicant's existing `partner_documents_read_own` policy is unchanged; policies are OR-ed.

### 8.3 `admin_partner_queue` (API, stable)

`admin_partner_queue(p_type partner_type, p_view text default 'hcq', p_search text default null,
p_after_at timestamptz default null, p_after_id uuid default null, p_limit int default 25)`

- `.read` for `p_type`, else `not_authorised`.
- `p_view`: `hcq` (`submitted`, `under_review`), `applicant` (`needs_changes`), `approved`, `rejected`,
  `suspended`; anything else → `invalid_input`.
- Only staff-visible applications.
- `p_search`: null, or 2–100 characters after trimming (else `invalid_input`). Case-insensitive substring
  match on `business_name` or `city` with `%`, `_` and `\` escaped. When the text is exactly 8 hex characters, a
  prefix match on the id text is OR-ed with the name/city match.
- Sort key `sort_at`: `hcq` → `submitted_at` ascending; `applicant` → `reviewed_at` ascending; closed views
  → `reviewed_at` descending. Ties by `id` in the same direction.
- Keyset: both `p_after_at` and `p_after_id` or neither (else `invalid_input`); ascending views use
  `(sort_at, id) > (p_after_at, p_after_id)`, descending views use `<`.
- `p_limit` clamped to 1–101 (up to 100 rows plus one look-ahead row). The app asks for 26 and shows "Load more" when 26 rows come back.

Returns `table(id uuid, business_name text, city text, state_code text, status partner_application_status,
review_round int, sort_at timestamptz, picked_up_by_name text, document_count int, withdrawn boolean,
is_self boolean)`:
- `picked_up_by_name`: `staff_members.display_name` of `reviewed_by` when status is `under_review`, else null.
- `document_count`: openable documents.
- `withdrawn`: a `partner_decisions` row with `withdrawn = true` exists (only possible in `rejected`).
- `is_self`: `owner_user_id = auth.uid()`.

### 8.4 `admin_partner_queue_summary(p_type partner_type)` (API, stable)

`.read` for `p_type`, else `not_authorised`. Returns `table(view_name text, app_count int, oldest_at timestamptz)`
for the five views (`oldest_at` = the smallest `sort_at` in `hcq` and `applicant`, null for closed views).
Used for the tab counts and the header, so the queue page does not depend on `dashboard.view`.

### 8.5 `admin_partner_application(p_id uuid)` returns jsonb (API, volatile)

Prelude (§8 common rules). Then, unless a `partner_application.viewed` row by the caller for this
application exists within `partner_view_audit_minutes`, write one: subject `partner_application`/`p_id`,
metadata `{ "round": review_round }`.

Returns exactly these keys:

| Key | Content |
|---|---|
| `application` | `id, partner_type, status, review_round, business_name, description, website, contact_name, contact_designation, business_mobile, business_email, pan_last4, gstin_last4, address_line1, address_line2, landmark, city, state_code, pincode, requested_capabilities, type_details, submitted_at, reviewed_at, decision_reason, created_at, updated_at`. Not `pan`, `gstin`, `owner_user_id`, `reviewed_by`, `audit_*`. |
| `picked_up_by_name` | as §8.3 |
| `is_self` | `owner_user_id = auth.uid()` |
| `can_decide` | `.decide` and not `is_self` |
| `allowed_decisions` | §8.1.1 rule (empty when `can_decide` is false) |
| `documents` | openable documents: `id, doc_type, declared_mime, size_bytes, review_state, uploaded_at` (no `storage_path`) |
| `missing_documents` | `partner_documents_missing(p_id)` (T4 helper) |
| `decisions` | all rows oldest first: `review_round, from_status, to_status, reason, withdrawn, created_at, actor_kind, actor_name`. `actor_kind`: `staff` when `actor_id` is in `staff_members` (`actor_name` = display name), `applicant` when it equals `owner_user_id`, else `unknown` (`actor_name` null). Staff wins if both apply. The UI translates the kind. |
| `review_items` | items of the **latest round that has items**, with `review_round, target_type, target_key, partner_note`, and for documents the `doc_type` (kept even if that document was later replaced) |
| `notes` | newest first, at most 200: `id, body, author_name, created_at, decision_id` |
| `notes_total` | int: the count of all notes on the application |

Type: a zod schema `applicationDetailSchema` in `apps/admin/src/features/review/schema.ts`. `zod` is added to
`apps/admin/package.json` at the version `packages/core` already uses (`^4.6.7`; project-owner approval
2026-12-01; no new package in the repo). The page parses the jsonb and treats a parse failure as `unavailable`.

### 8.5a `admin_partner_applicant(p_id uuid)` returns jsonb (API, stable) — rev 4

Migration M4 `20261201090300_partner_review_applicant.sql`. Prelude as §8 (staff-visible, `.read`,
`not_found`). No audit row of its own: it is called only by the application page, whose view is already
audited (§8.5). Returns exactly:

| Key | Content |
|---|---|
| `account` | `full_name`, `email` (profile, else auth), `email_verified`, `phone`, `phone_verified`, `preferred_language`, `sign_in_methods` (distinct `auth.identities.provider`), `account_created_at`, `last_sign_in_at`. Never the user id. |
| `consents` | The latest row per type for `terms_privacy`, `partner_agreement`, `partner_listing`: `consent_type`, `document_version`, `granted`, `source`, `recorded_at`. Never marketing. |
| `journey` | The applicant's own `audit_log` rows on this application and its documents (`partner_application.*`, `partner_document.*`), oldest first, at most the latest 200: `action`, `created_at`, `metadata` passed through `audit_metadata_visible` (allow-listed values only). Staff actions are not included (they are in History). |
| `other_applications` | The applicant's other staff-visible applications of types the caller may read: `id`, `partner_type`, `status`, `submitted_at`, `reviewed_at`. |

Nothing from the patient side of the account is returned, not even whether a patient role exists
(reviewer roles say "no patient data"). UI: an "Applicant account" card first in the main column,
parsed by `applicantSchema` (zod, strict). Tests: `supabase/tests/12_partner_applicant.test.sql` (16),
a `fgrants` row in test 10, a schema unit test, and J2 checks the card.

### 8.6 `admin_reveal_partner_tax_ids(p_id uuid)` (API, volatile)

Prelude. `staff_action_cap(['partner_application.tax_ids_revealed'], 'staff_reveals_per_hour', 30)`.
Audit `partner_application.tax_ids_revealed`, subject the application, metadata `{ "round": review_round }`.
Returns `table(pan text, gstin text)` (either may be null).

### 8.7 `admin_open_partner_document(p_id uuid)` (API, volatile)

Prelude on the document (openable, application staff-visible, `.read`). `staff_action_cap(
['partner_document.opened'], 'staff_document_opens_per_hour', 120)`. Audit `partner_document.opened`,
subject `partner_document`/`p_id`, metadata `{ "doc_type": ... }`. Returns `table(storage_path text,
declared_mime text)`. Called only by the `openDocument` server action (the browser has no database
session, TD5); the function itself is granted to `authenticated`.

### 8.8 `admin_add_partner_note(p_id uuid, p_body text)` returns uuid (API, volatile)

Order: prelude; `is_self` → `own_application`; body trimmed, 1–2000 characters, else `invalid_input`;
`staff_cap_lock()`; if the count of `partner_review_notes` rows with
`author_id = auth.uid()`, `decision_id is null` and `created_at > now() - interval '1 hour'` is at least
`staff_setting('staff_notes_per_hour', 60)` → `rate_limited`; insert; audit `partner_application.note_added`,
subject the application, metadata `{ "round": review_round }` (no body).

### 8.9 `review_partner_application` body (M3)

Same signature, grants and error keys. Changes only:
1. `p_internal_note`: `nullif(btrim(p_internal_note), '')`; longer than 2000 → `invalid_input`, checked
   with the other inputs before any write. The `not_supported` branch is removed.
2. The transition check becomes `if p_decision is null or not (p_decision = any (partner_allowed_transitions(v_from)))
   then raise invalid_transition` (the null guard stays).
3. The decision insert uses `returning id`; when a note is present it is inserted with that
   `decision_id`, and an audit row `partner_application.note_added` (`{ "round": review_round }`) is written. These
   notes **do not** count toward `staff_notes_per_hour`, because that cap counts only notes with
   `decision_id is null` (§8.8); decisions are limited by the `.decide` check, the transition check and the row lock.
4. Function comment updated: `p_internal_note` stored in `partner_review_notes`.

### 8.10 Audit rows written by A2

| Action | Subject | Metadata | Written by |
|---|---|---|---|
| `partner_application.viewed` | `partner_application` / id | `round` | §8.5 (de-duplicated) |
| `partner_application.tax_ids_revealed` | `partner_application` / id | `round` | §8.6 |
| `partner_application.note_added` | `partner_application` / id | `round` | §8.8, §8.9 |
| `partner_document.opened` | `partner_document` / id | `doc_type` | §8.7 |

All metadata keys are already in A1's `audit_metadata_visible` allow-list and in test 07's allowed
`partner_application.*` key list and in test 09's `partner_document.*` key list, so none of them changes. A file-type mismatch is **not** an audit row: the
server action logs `admin.action` with outcome `type_mismatch` (no ids).

### 8.10.1 Error keys (database → admin UI)

New closed list `REVIEW_ERROR_KEYS` in `apps/admin/src/features/review/errors.ts`; messages under
`review.errors` in `en.json` (the A1 `errors.*` texts are not changed). Unknown keys map to `unavailable`.

| Key | Raised by | English text |
|---|---|---|
| `not_found` | §8.5–8.8 | "This isn't available, or you don't have access to it." |
| `not_authorised` | §8.3, §8.4 | "You don't have access to this queue." |
| `not_reviewer` | §8.9 | "You can't decide applications of this type." |
| `own_application` | §8.8, §8.9 | "You cannot decide or add notes on your own application." |
| `invalid_transition` | §8.9 | "This application changed while you were looking at it. Refresh the page." |
| `reason_required` | §8.9 | "Write a reason for the applicant." |
| `items_required` | §8.9 | "Tick at least one section or document and say what to fix." |
| `items_not_allowed`, `invalid_item` | §8.9 | "Something in the checklist isn't valid any more. Refresh the page." |
| `invalid_input` | all | "Please check what you entered." |
| `rate_limited` | §8.6–8.8 | "You've reached the hourly limit for this action. Try again later." |
| `type_mismatch` | server action | "This file isn't the type it claims to be. Ask the applicant to upload it again." |
| `file_unavailable` | server action | "We couldn't open this file. Try again." |
| `unavailable` | fallback | "Something went wrong on our side. Please try again." |

Read-only messages (not errors): J9 "You can read this application but can't decide applications of this type.";
J11 "You cannot decide or add notes on your own application."

## 9. Admin app

### 9.1 `/queues/[type]` (replaces the placeholder)

- Guard `requireStaff('partner.<type>.read')`. The slug maps to a type with a new helper
  `partnerTypeFromSlug(slug): PartnerType | null` next to `PARTNER_TYPE_SLUGS` in `packages/core/src/staff.ts`;
  an unknown slug → `notFound()` (as today).
- Data: `admin_partner_queue_summary` (tabs and header) and `admin_partner_queue` (rows).
- **URL parameters:**

| Parameter | Values | Bad value |
|---|---|---|
| `view` | `hcq` (default), `applicant`, `approved`, `rejected`, `suspended` | falls back to `hcq` |
| `q` | 2–100 characters after trimming | shows "Type at least 2 characters." under the search box and makes no RPC call with `q` |

- **Load more:** a client component calls the `loadQueuePage` server action (§9.4) with the last row's
  `sort_at` and `id` and appends the returned rows; it is not in the URL. The first page is server-rendered.
- Header: type name; "Oldest waiting" = the `hcq` summary's `oldest_at`.
- Tabs (links with `?view=`, keeping `q`): Waiting for HCQ, Waiting for the applicant, Approved, Rejected,
  Suspended, each with its count.
- List: a table from the `md` breakpoint (768 px) up, cards below. Columns: business, city, status (icon +
  text), waiting since / decided on, picked up by, round, documents. Withdrawn rejections show "Withdrawn by
  the applicant". Rows where `is_self` show "Your application".
- Empty states: `hcq` with no search → "Nothing is waiting for HCQ."; any view with a search → "No
  applications match this search."; other views with no search → "No applications here yet."

### 9.2 `/queues/[type]/[id]`

- Guard as above. A non-UUID `[id]` → `forbidden()` without an RPC call. `not_found`, a parse failure is
  `unavailable` (error boundary), and an application whose type does not match the URL slug → `forbidden()`.
- Header card: business name, status, round, waiting since, picked up by, short id (first 8 characters).
- Main column: section cards (Business, Contact, Address, Tax IDs, Type details, Requested capabilities),
  using the labels in §9.5. Tax IDs shows `••••` + `pan_last4` / `gstin_last4` and **Reveal PAN and GSTIN**
  (TD5). Documents card: type label (§9.5), size, state, **Download**, "Not virus-scanned" label; the
  missing-documents list parses each `missing_documents` key with `parseIncompleteKey`
  (`packages/core/src/partner/documents.ts`): `document` → "Missing: <label>", `replace` → "Asked to
  replace: <label>", `pending_uploads` → "Uploads still in progress", `section` → ignored here.
- Side column (sticky from the `lg` breakpoint, 1024 px): the decision panel when `can_decide`, else the
  read-only message (§8.10.1, J9/J11); history; review items; internal notes with the add form (hidden when
  `is_self`).
- **Download** (`openDocument`, §9.4): after a `type_mismatch`, the client pre-ticks that document in the
  checklist only when `can_decide` and the document's `review_state = 'uploaded'` (the only state a review
  item may target).
- **Ask for changes** checklist → review items:

| Checklist entry | `target_type` | `target_key` |
|---|---|---|
| Business | section | `business` |
| PAN | section | `pan` |
| GSTIN | section | `gstin` |
| Address | section | `address` |
| Contact | section | `contact` |
| Type details | section | `type_details` |
| One entry per document with `review_state = 'uploaded'` | document | the document id |

  Section keys come from `PARTNER_SECTION_KEYS`. Each ticked entry needs a note of 1–500 characters (the
  `partner_review_items.partner_note` CHECK). The reason for the applicant is 1–1000 characters
  (`partner_decisions.reason` CHECK), required for Ask for changes and Reject. The internal note (0–2000)
  is optional on every decision. The client checks these limits before calling; the database checks again.
- After a decision or a note: `router.refresh()` and a status message naming the result.

### 9.3 `packages/db/src/storage.ts`

`createSignedFileUrl(client, bucket, path, options?: { download?: boolean; allowedBuckets?: readonly
string[] })`. The fourth argument changes from `allowedBuckets` to an options object. Only
`packages/db/src/storage.test.ts` passes a fourth argument today (the partner app and `readFileHead` pass
three), so only that test changes. `StorageClientLike.createSignedUrl` gains the optional third parameter
`{ download?: boolean }`. Doc comments: `readFileHead` ("Used only for the UX file-type check") and
`detectFileType` ("UX only") both become "Also used by the A2 staff file-type check (TD4)".

### 9.4 Server actions (`apps/admin/src/features/review/actions.ts`)

Same pattern as A1's `apps/admin/src/features/staff/actions.ts`: no separate app-side staff check (the
database function checks the staff session and the permission itself); each action validates its input,
calls the RPC with the user's session client, maps errors with `toReviewError` and returns
`{ ok: true, ... } | { ok: false, error: ReviewErrorKey }`. No action logs its inputs or outputs; each logs
one `admin.action` outcome (`ok` or the error key).

| Action | Input | Checks before the RPC | RPC | Returns on success |
|---|---|---|---|---|
| `loadQueuePage` | `{ type, view, q?, afterAt, afterId }` | slug, view and `q` rules (§9.1); UUID and ISO date | `admin_partner_queue(..., p_limit => 26)` | `{ rows, hasMore }` |
| `openDocument` | `{ documentId }` | UUID | `admin_open_partner_document`, then `readFileHead` (null → `file_unavailable`), `detectFileType(head) === declared_mime` (else `type_mismatch`, also for a short or empty head), `createSignedFileUrl(..., { download: true })` (null → `file_unavailable`) | `{ url }` |
| `revealTaxIds` | `{ applicationId }` | UUID | `admin_reveal_partner_tax_ids` | `{ pan, gstin }` |
| `addNote` | `{ applicationId, body }` | UUID; trimmed 1–2000 | `admin_add_partner_note` | `{ id }` |
| `decide` | `{ applicationId, decision, reason?, items?, internalNote? }` | UUID; decision in `under_review`, `needs_changes`, `approved`, `rejected`; §9.2 limits | `review_partner_application` | `{ status: decision }` |

### 9.5 Labels (`review.*` in `apps/admin/src/i18n/messages/en.json`)

The partner app's labels cannot be imported (apps never import each other), and the admin messages test
forbids the word "owner", so the admin app has its own:

| Key group | Entries (English) |
|---|---|
| `review.docTypes` | `id_proof` "ID proof (PAN card, voter ID or passport)", `logo` "Business logo", `gst_certificate` "GST registration certificate", `drug_licence` "Drug licence", `shop_registration` "Shop registration", `name_board_photo` "Photo of the shop's name board", `clinic_registration_certificate` "Clinic registration certificate", `authorisation_letter` "Authorisation letter from the clinic's proprietor", `medical_registration_certificate` "Medical registration certificate", `qualification_certificate` "Qualification certificate" |
| `review.typeDetails` (shop) | `shop_kind` "Type of shop", `owner_name` "Proprietor's name", `drug_licence_number` "Drug licence number", `drug_licence_issuing_authority` "Issuing authority", `drug_licence_expiry` "Licence expiry", `pharmacist_name` "Pharmacist's name", `pharmacist_registration_number` "Pharmacist registration number" |
| `review.typeDetails` (clinic) | `clinic_registration_number` "Clinic registration number", `owner_admin_name` "Proprietor or administrator", `applicant_is_owner` "Applicant is the proprietor", `specialities` "Specialities" |
| `review.typeDetails` (doctor) | `full_name` "Full name", `qualifications` "Qualifications", `speciality` "Speciality", `medical_registration_number` "Medical registration number", `state_medical_council` "State medical council", `years_experience` "Years of experience", `consult_mode` "Consultation mode", `languages` "Languages" |
| `review.enums` | `shop_kind`: `medical_shop` "Medical shop", `pharmacy` "Pharmacy", `both` "Medical shop and pharmacy"; `consult_mode`: `online` "Online", `at_clinic` "At a clinic", `both` "Online and at a clinic"; booleans "Yes"/"No" |
| `review.capabilities` | `online_medicine_orders` "Online medicine orders", `pharmacy_dispensing` "Pharmacy dispensing" |

Keys come from `TYPE_DETAILS_KEYS`, `PARTNER_DOC_TYPES` and `REQUESTABLE_CAPABILITIES`
(`packages/core/src/partner/`); a unit test checks every key has a label. The placeholder keys
`queues.comingSoon` and `queues.body` are removed.

## 10. Migrations and rollback

| # | File | Contents |
|---|---|---|
| M1 | `supabase/migrations/20261201090000_partner_review_notes.sql` | §7.1 table, RLS, triggers, indexes; §7.2 settings |
| M2 | `supabase/migrations/20261201090100_partner_review_reads.sql` | §8.1 helpers, §8.2 policy, §8.3–§8.8 functions, grants, comments |
| M3 | `supabase/migrations/20261201090200_partner_review_decision_notes.sql` | §8.9 body |

Backward compatible: web and partner call none of the new functions; the applicant storage policy is
unchanged; M3 keeps the signature. **Rollback** is new forward migrations, applied in the order M3, M2,
M1: restore the A1 M5 body of `review_partner_application`; drop the storage policy, the §8.1 helpers and
the §8.3–§8.8 functions; delete the §7.2 settings rows; drop the table if it is empty; if it has rows, the
project owner decides whether to keep or archive them.

## 11. Tests

### 11.1 pgTAP `supabase/tests/11_partner_review.test.sql` (new)

Fixtures reuse the A1 staff-session recipe (admin-foundation §13.1: staff rows plus a registered
`staff_sessions` row and matching JWT claims).

- Table: RLS on; no table privileges for `anon`/`authenticated`/`service_role`; update, delete and
  truncate raise for the table owner (`postgres`) too.
- Visibility: drafts and withdrawn drafts are absent from every function; a withdrawn `needs_changes`
  application appears under `rejected` with `withdrawn = true`.
- For each API function: allowed (right type), denied for another type, a patient session, a staff
  session that is not registered, and deactivated staff; `not_found` is identical for a missing id and a
  wrong-type id.
- Queue: each view's statuses and order; keyset over 3 pages; half a cursor and 1-character search →
  `invalid_input`; `%`/`_` in search are literal; 8-hex id prefix OR-ed with name match;
  `picked_up_by_name`, `document_count` (openable only) and `is_self` values.
- Summary: counts per view and `oldest_at` for `hcq` and `applicant`, null for closed views.
- Detail: exact key set (including `notes_total`); no `pan`/`gstin`/`owner_user_id` keys; `actor_kind` for
  staff, applicant and unknown actors; `review_items` after a resubmission still shows the last round's
  items; `allowed_decisions` equals `partner_allowed_transitions` minus suspend and restore for all 7
  statuses (table-driven); empty when read-only or own; view audit de-duplicated within 60 minutes.
- Reveal: values returned; audit row without values; the 31st call in an hour → `rate_limited`.
- Document open: audit row; deleted, `pending_check` and draft-application documents → `not_found`.
- Storage policy (`partner_document_staff_readable` called directly with a staff session): true within 2
  minutes of the caller's own open; false for another staff member's open; false for a back-dated open row
  (inserted as `postgres` with `created_at = now() - interval '3 minutes'`, since `audit_log` rejects
  updates); true for `needs_replacement`, false for a deleted document; the applicant's own read still
  works. The Storage API path itself (JWT claims inside Storage) is covered by J3.
- Notes: insert, trim, 2001 characters → `invalid_input`; own application → `own_application`; the 61st
  standalone note in an hour → `rate_limited`, while a decision note in the same hour still succeeds.
- Decision notes: stored with `decision_id`; blank treated as none; 2001 characters → `invalid_input`.

### 11.2 Existing tests changed

| File | Change |
|---|---|
| `supabase/tests/07_partner_applications.test.sql` lines 307–308 | Replace both lines with: `lives_ok(... 'under_review', null, '[]', 'Picked up; checking the licence')` ("R starts the review with an internal note") and `is((select count(*)::int from public.partner_review_notes where application_id = <a_app> and decision_id is not null), 1, 'the internal note is stored with its decision')`. Two assertions out, two in: `plan(138)` is unchanged. |
| `supabase/tests/08_function_grants.test.sql` lines 39–43 | The expected array becomes `partner_document_readable`, `partner_document_staff_readable`, `partner_document_upload_allowed`; the message becomes "exactly the three storage policy helpers (T4 §5.4, A2 §8.2) are partner functions called by policies; none from a CHECK or default (T3-6)". |
| `supabase/tests/10_staff.test.sql` lines 121–158 | Add `fgrants` rows (sig, anon, auth, svc): `admin_partner_queue(partner_type,text,text,timestamptz,uuid,integer)` f,t,f; `admin_partner_queue_summary(partner_type)` f,t,f; `admin_partner_application(uuid)` f,t,f; `admin_reveal_partner_tax_ids(uuid)` f,t,f; `admin_open_partner_document(uuid)` f,t,f; `admin_add_partner_note(uuid,text)` f,t,f; `partner_document_staff_readable(text)` f,t,f; `partner_staff_visible(partner_application_status,timestamptz)` f,f,f; `partner_allowed_transitions(partner_application_status)` f,f,f; `staff_action_cap(text[],text,integer)` f,f,f (each with the `public.` prefix and full type names, as the existing rows). |

### 11.3 Vitest

| File | Cases |
|---|---|
| `packages/db/src/storage.test.ts` | `{ download: true }` reaches `createSignedUrl`; default call unchanged; `allowedBuckets` in the options object |
| `apps/admin/src/features/review/actions.test.ts` | `openDocument`: null head → `file_unavailable`; mismatch → `type_mismatch` and one log line with no ids; short head → `type_mismatch`; signing failure → `file_unavailable`; success → URL. `revealTaxIds` logs neither PAN nor GSTIN (the log mock sees no value). Input checks of every action. |
| `apps/admin/src/features/review/errors.test.ts` | Every key of §8.10.1 maps to itself; anything else → `unavailable`; every key has an `en.json` text |
| `apps/admin/src/features/review/checklist.test.ts` | Checklist → items mapping (§9.2 table); only `uploaded` documents offered |
| `apps/admin/src/features/review/schema.test.ts` | `applicationDetailSchema` accepts the fixture; rejects a payload with `pan`, `gstin` or `owner_user_id` |
| `apps/admin/src/features/review/labels.test.ts` | Every `TYPE_DETAILS_KEYS`, `PARTNER_DOC_TYPES` and `REQUESTABLE_CAPABILITIES` key has a `review.*` label |
| `apps/admin/src/features/review/components/components.test.tsx` | Decision panel renders only `allowed_decisions`; read-only and own messages; reveal renders no values before the click and clears them on unmount; Load more appends rows |
| `packages/core/src/staff.test.ts` | `partnerTypeFromSlug` for each slug and an unknown slug |

### 11.4 Playwright journeys (local stack, port 3400)

J1–J12 at 360 px and 1280 px viewport widths, axe with no critical or serious issues. J3 covers the
staff storage policy through the real Storage API. J5 also asserts the detail page HTML and RSC response
contain no full PAN before the click.

Fixtures (LOCAL only, `apps/admin/e2e-journeys/helpers.ts`):
- `seedSubmittedApplication(type, ownerEmail)`: local SQL creates the applicant user (`admin.e2e.applicant.*`)
  and a submitted application.
- `uploadDocumentBytes(applicationId, docType, mime, bytes)`: uploads to `<owner uuid>/<uuid>.<ext>` through
  the local Storage REST API with the local service-role key (exported by `scripts/journeys-env.sh`), then
  inserts the `partner_documents` row with local SQL (`review_state = 'uploaded'`, `size_bytes`,
  `uploaded_at`). J4 uploads PNG bytes declared as `application/pdf`.
- `grantTestRole(userId)`: local SQL inserts a staff role `e2e_shop_viewer` with only `partner.shop.read`
  and assigns it (J9).
- J11: the Super Admin journey user also gets an application through `seedSubmittedApplication`.
- `purgeReviewData()`: one local transaction, run before `purgeStaff()`: disables
  `partner_decisions_append_only`, `partner_review_items_append_only` and the two `partner_review_notes`
  triggers; deletes notes, items, decisions, `storage.objects` rows of those documents, documents and
  applications of `admin.e2e.%` users; re-enables the triggers; deletes the `e2e_shop_viewer` assignments,
  role permissions and role.
- `apps/partner/e2e-journeys/helpers.ts` `purgeJourneyUsers()` also deletes `partner_review_notes` of its
  applications (with the notes triggers paused) before the decisions, because notes reference decisions.

## 12. Launch gates

| Gate | Staging | Production |
|---|---|---|
| F7 malware scanning | Waived (W1) | **Waived (W1) until F7 ships** |
| TOTP MFA for staff (CLAUDE.md hard rule) | Not required (A1 P1) | **Required** |
| Reviewers open documents only on HCQ-managed devices with up-to-date antivirus | Required (W1); HCQ IT confirms | Required (W1); HCQ IT confirms |
| Custom SMTP | Recommended (staff sign-in codes) | Required |

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Unscanned malicious file on a staff device | W1 mitigations (§5.2), managed devices, F7 later |
| A staff member opens a document and then fetches it again directly within 2 minutes | Not recorded separately; covered by the earlier `partner_document.opened` row, and limited by the 2-minute window and the hourly open cap |
| PAN leaks through logs or caches | Not in server-rendered HTML/RSC (J5 test); the reveal action logs no values (Vitest); not in URLs (design rule, TD5); audit metadata has no values (pgTAP) |
| Bulk extraction through Reveal | 30/h cap under lock, audit per reveal |
| UI offers a decision the function refuses | Shared `partner_allowed_transitions`; table-driven test |
| Two reviewers act at once | The function locks the row and re-checks; `invalid_transition` message; "picked up by" shown |
| Own-application reader sees colleagues' notes | Accepted by the project owner (O5) |
| Storage policy cost (one audit lookup per staff object read) | Index `audit_log_actor_action_created_idx`; at most 120 opens per staff member per hour, two object reads each (TD4) |

## 14. Alternatives considered

| Topic | Rejected | Chosen | Why |
|---|---|---|---|
| Staff table reads | Select policies on partner tables | Definer functions (TD1) | Per-type checks and output shaping in one place; hide `actor_id`/`owner_user_id` |
| Document delivery | Server streams files with the service role | Policy gated by the audited open (TD2) | No new service-role use; Storage sets the attachment header |
| Document gate | One-use grant table | 2-minute window on the audit row | The type check's own read would consume a one-use grant |
| Document delivery | Inline preview | Download only | Unscanned content never renders under the admin origin |
| PAN/GSTIN | Compare-only check (typed value → match/no match) | Reveal (O2) | Declined by the project owner: reviewers read the value off the screen when a card is unclear; compare-only can be added later |
| Detail-view audit | Separate access-log table | De-duplicated audit rows | No new table; visible in the existing audit viewer |
| File verification | Background verifier storing results | Per-open check (TD4) | No new job or column |
| Notes | Column on the application | Append-only table | History, author and time per note |
| Detail payload check | Hand-written parser | zod (already used by `packages/core`) | Same validation style as the rest of the repo; no new package |

## 15. Files (single list)

**Phase A2a: database.** Exit: `pnpm db:reset`, `pnpm db:test`, `pnpm exec supabase db lint`, `pnpm db:types`.

| File | Action |
|---|---|
| `supabase/migrations/20261201090000_partner_review_notes.sql` | Create |
| `supabase/migrations/20261201090100_partner_review_reads.sql` | Create |
| `supabase/migrations/20261201090200_partner_review_decision_notes.sql` | Create |
| `supabase/tests/11_partner_review.test.sql` | Create |
| `supabase/tests/07_partner_applications.test.sql` | Modify (§11.2) |
| `supabase/tests/08_function_grants.test.sql` | Modify (§11.2) |
| `supabase/tests/10_staff.test.sql` | Modify (§11.2) |
| `packages/db/src/database.types.ts` | Regenerate |
| `docs/rls-matrix.md` | Modify: `partner_review_notes` row, the staff storage policy, the new functions, and the `review_partner_application` row (stores `p_internal_note`) |

**Phase A2b: app.** Exit: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
`pnpm --filter @acurexpress/admin test:e2e`, `pnpm --filter @acurexpress/admin test:e2e:journeys`,
`pnpm --filter @acurexpress/partner test:e2e:journeys`.

| File | Action |
|---|---|
| `packages/db/src/storage.ts` | Modify (§9.3) |
| `packages/db/src/storage.test.ts` | Modify |
| `packages/core/src/partner/documents.ts` | Modify (doc comment only) |
| `packages/core/src/staff.ts` | Modify (`partnerTypeFromSlug`) |
| `packages/core/src/staff.test.ts` | Modify |
| `apps/admin/package.json`, `pnpm-lock.yaml` | Modify (add `zod` ^4.6.7) |
| `apps/admin/src/app/(staff)/queues/[type]/page.tsx` | Modify (replace the placeholder) |
| `apps/admin/src/app/(staff)/queues/[type]/[id]/page.tsx` | Create |
| `apps/admin/src/features/review/data.ts` | Create (RPC wrappers for the pages) |
| `apps/admin/src/features/review/actions.ts`, `actions.test.ts` | Create (§9.4) |
| `apps/admin/src/features/review/schema.ts`, `schema.test.ts` | Create |
| `apps/admin/src/features/review/errors.ts`, `errors.test.ts` | Create |
| `apps/admin/src/features/review/checklist.ts`, `checklist.test.ts` | Create |
| `apps/admin/src/features/review/labels.test.ts` | Create |
| `apps/admin/src/features/review/components/queue-tabs.tsx` | Create |
| `apps/admin/src/features/review/components/queue-list.tsx` | Create (table, cards, Load more) |
| `apps/admin/src/features/review/components/application-header.tsx` | Create |
| `apps/admin/src/features/review/components/section-cards.tsx` | Create |
| `apps/admin/src/features/review/components/tax-ids-reveal.tsx` | Create |
| `apps/admin/src/features/review/components/documents-card.tsx` | Create |
| `apps/admin/src/features/review/components/decision-panel.tsx` | Create (includes the checklist) |
| `apps/admin/src/features/review/components/history-card.tsx` | Create (decisions and review items) |
| `apps/admin/src/features/review/components/notes-panel.tsx` | Create |
| `apps/admin/src/features/review/components/components.test.tsx` | Create |
| `apps/admin/src/config/audit.ts` | Modify: add the 4 actions |
| `apps/admin/src/lib/log.ts` | Modify: outcomes `type_mismatch`, `file_unavailable` and the review error keys |
| `apps/admin/src/i18n/messages/en.json` | Modify: `review.*`, `audit.actions.*` labels; remove `queues.comingSoon`, `queues.body` |
| `apps/admin/e2e-journeys/helpers.ts` | Modify (§11.4 fixtures) |
| `apps/admin/e2e-journeys/review.spec.ts` | Create (J1–J12) |
| `apps/partner/e2e-journeys/helpers.ts` | Modify (purge notes) |

## 16. Open questions

None blocking. Q1–Q6 (§5.4) are defaults for the project owner to confirm.

## 17. Review log

| Round | Date | Reviewer | Outcome |
|---|---|---|---|
| 1 | 2026-12-01 | EGM review, interactive, all rubrics: Stage 5 zoom-out + inventive catalyst; Stage 6 comprehension; Stage 7 design, structural, style (rev 1 lines 1–156); Stage 8 intermediate zoom-out; Stage 9 implementation readiness, codebase details, style (rev 1 lines 157–384). Reports in `egm-review-a2/` (working files). | Rev 1: S5 0/7/7, S6 0/4/9, S7 2/17/20, S8 0/6/6, S9 4/23/14 (blocker/major/nit). Concluded without fixes. |
| 1 → rev 2 | 2026-12-01 | Author, with project-owner decisions O2 (keep Reveal), O4 (open + closed views), O5 (own application read-only), W1 (staging and production) | Rev 2 addresses the round-1 blockers (round 2 found two only partly resolved): audit gate on the storage policy (TD2, §8.1); TD8 restated as built (200 + noindex); helper grant and test 08 change; own cap helper (TD9) instead of the staff-management limiter; file list and phases (§15); mismatch audit function removed (logged instead). Majors addressed: staff-visible rule, queue views and keyset, exact payload keys, openable-document term, latest-round items, transition table, error-key table and namespace, audit table using existing keys, `detectFileType` reuse, checklist mapping, fixtures, MFA and W1 wording, detail-view audit. Compare-only PAN declined by the project owner (O2, §14). Round 2 review pending. |
| 2 | 2026-12-01 | EGM review, implementation plan only: Stage 9 implementation readiness, codebase details, style on rev 2 lines 182–571; context as round 1 plus `20261127090700_staff_access.sql` and `docs/rls-matrix.md`. Report `egm-review-a2/implementation_readiness_report_r2.md`. | 1 blocker / 12 major / 25 nit. Concluded without fixes. Round-1 blockers: storage grant and mismatch function resolved; note cap and file list partly resolved. **Open blocker:** decision notes write `partner_application.note_added`, so they count toward `staff_notes_per_hour` despite §8.9 (needs a separate action or counting from `partner_review_notes` where `decision_id is null`). **Open majors:** test 07 edit also breaks the next assertion and `plan(138)`; e2e purge vs restrict FKs and append-only triggers, partner e2e helpers missing from §15; §15 globs and placeholders; `zod` is not an admin dependency (needs approval or a hand-written parser); reveal/decision/note/load-more actions unspecified; queue URL parameters and bad-input fallbacks (non-UUID id); admin labels for document types and type details, `parseIncompleteKey`; §8.1 heading vs the helper grant and exact test 10/08 rows; `allowed_decisions` reference should be §8.5; `notes_total` placement; §13 "still audited" overclaim. Settled decisions O2, O5, W1 not re-raised. |
| 2 → rev 3 | 2026-12-01 | Author; project owner approved adding `zod` to the admin app | B1: the notes cap counts `partner_review_notes` with `decision_id is null` (§8.8), so decision notes are not counted. M1: exact test 07 replacement, plan unchanged. M2: `purgeReviewData`, upload method, partner purge. M3: every file named. M4: zod at the core version. M5: §9.4 actions table. M6: URL parameters and fallbacks, non-UUID id. M7: §9.5 labels without "owner", `parseIncompleteKey`. M8: §8.1 heading, exact test 10 rows and test 08 message. M9–M12: references and wording. Nits N1–N23 applied. Not re-reviewed. |
