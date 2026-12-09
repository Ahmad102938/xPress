# Goldfish Review Report (COMPLETE)

**Target:** `docs/specs/partner-p3-document-verification.md` (rev 1, lines 1-141)
**Date:** 2026-12-09

## Reviewer Status

| Reviewer                       | Status    |
| ------------------------------ | --------- |
| `egm-design`                   | completed |
| `egm-implementation-readiness` | completed |
| `egm-codebase-details`         | completed |

## Verdict: NOT READY

There are 2 blockers, 15 majors and 13 minors.

Both blockers are about tests and the trigger design, and each has a cheap fix. The overall design is sound:

- Doing the reject through the pinned `review_partner_application` works.
- Partners can see `verified_at` through the existing grants, as intended.
- Row locks already cover the races between reviewers.

What is missing is precision: the trigger rules, the gate scope, the release order, the schema and file list, the error keys, and the tests.

### Things the reviewers checked and found sound (all three agree)

- **The nested call works.** `admin_review_partner_document` (SECURITY DEFINER) calls `review_partner_application`, which is also SECURITY DEFINER and keeps its body:
  - `auth.uid()`, `has_permission` and `staff_authorised` read the request JWT settings, so they behave the same in a nested call.
  - There is no claim or picked-up check (`20261201090200_partner_review_decision_notes.sql:35-57`).
  - Locking the same application row again `FOR UPDATE` in the same transaction is a no-op.
  - The function's document-target rule (live and `uploaded`, `partner_review_target_valid`) matches §3.2.
  - The md5 pin (`13_p1_legacy.test.sql:76-77`) stays green.
- **Races.**
  - Verify vs. replacement: partners upload only in `draft`/`needs_changes`, and start, finalize and discard all lock the application row first (`20261127090500_partner_documents.sql:166,245,308`).
  - Two reviewers acting at once: the second gets `invalid_transition`.
- **Restore.** `suspended → approved` is the only other route to `approved` (`20261201090100_partner_review_reads.sql:30-37`), and leaving it ungated is correct. `partner_create_shop_record` returns early when a record exists (`20261207120600_shop_record_on_approval.sql:48-51`), so a restore copies nothing again.
- **Withdrawn applications.** A withdrawn application becomes `rejected`, which is terminal, so its documents can never reach approval. This is not a gap; it only needs one sentence in the spec.
- **What partners can see.**
  - `partner_documents` has a table-level `grant select` plus the owner-only RLS policy (`partner_documents.sql:75-82`). Owners therefore see `verified_at`, and leaving the staff id off the row is correct.
  - `shop_licences` has no API grant (D16), so `rejection_reason` reaches partners only through `shop_licences_json`.
- **Trigger order.** If a separate trigger were kept, BEFORE triggers fire alphabetically, so `_validate` runs before `_verified_documents`, and the AFTER `partner_applications_create_shop` runs after the gate. This is moot if you take the B1 fix.
- **Carry-over.** `shop_latest_document` picks the newest live `uploaded` document (`20261207120600:16-28`), which the gate guarantees is verified.

---

## Blockers

### B1. The new gate trigger breaks `13_p1_legacy`, a test that must stay unchanged

- **Lenses:** design, readiness, codebase-details (all three). The synthesizer re-read the test to confirm.
- **Scope:** §3.3, §4 M2, §8
- **Problem:** `supabase/tests/13_p1_legacy.test.sql:94-98` checks the exact list of triggers on `partner_applications`. It excludes only `partner_applications_create_shop` and expects `partner_applications_section_audit,partner_applications_set_updated_at,partner_applications_validate`. The file header says it "must stay green, unchanged". A new `partner_applications_verified_documents` trigger fails this check. §8's claim that the P1 legacy file stays green is true only for the md5 check.
- **Fix (recommended):** Add no new trigger. Re-create the body of `partner_applications_validate()` with the gate added. It is already a BEFORE INSERT OR UPDATE trigger (`20261127090300_partner_applications.sql:434-436`) and its body is not pinned. The new branch runs only when `tg_op = 'UPDATE' and new.status = 'approved' and old.status in ('submitted','under_review')`. Start from the latest body of that function. Other options:
  - a BEFORE INSERT trigger on `partner_decisions`. Note that direct-SQL status updates in test helpers would then skip the gate.
  - an owner-approved change to lines 94-98 of test 13.

  Update §3.3, §4 and §8 to match.

### B2. The gate breaks pgTAP test 07 and a partner journey, and §8 says nothing about it

- **Lenses:** all three
- **Scope:** §8 ("fixtures without documents are unaffected")
- **Problem:**
  - `supabase/tests/07_partner_applications.test.sql:239-242` inserts 5 live `uploaded` documents for `a_app`, and line 325 approves from `submitted`. With the gate on, that approval raises `documents_unverified`. Every step after it then fails too: suspend at 331, restore at 339, and the decision count at 342. TESTING.md §1.3 forbids loosening tests without saying so.
  - `apps/partner/e2e-journeys/journeys.spec.ts:125-129,185` uploads 5 documents through the UI and then approves through `helpers.ts:109-138`. It fails the same way.
- **Fix:**
  - Name both places in §8.
  - In 07, before line 323, verify the documents. Either set `verified_at` as postgres (`update public.partner_documents set verified_at = now() where application_id = a_app`) or call the new function as reviewer M, and adjust `plan()`.
  - In the partner journeys, add a named helper `verifyDocuments(applicationId)` in `apps/partner/e2e-journeys/helpers.ts` that runs as the existing `review()` staff session.
  - List the tests that pass only because their fixtures have no documents: 11, 13-18, and the admin direct-SQL approvals at `apps/admin/e2e-journeys/helpers.ts:335`, `review.spec.ts:109` and `snapshots.spec.ts:53`. Then nobody adds documents to them later without knowing about the gate.

---

## Majors

### M1. The `verified_at` trigger rule is unclear. Read literally, it breaks reject, replace and discard

- **Lenses:** all three · **Scope:** §3.1, §4 M2
- **Problem:** Verified rows legitimately leave the "live and uploaded" state:
  - `partner_review_items_mark_document` sets `needs_replacement` (`partner_documents.sql:412-432`). This happens on reject, and also when the A2 "Ask for changes" panel targets a verified document.
  - `finalize_partner_document` soft-deletes flagged rows (lines 273-276).
  - `discard_partner_document` soft-deletes any live row (line 317).

  If the trigger enforces "`verified_at` not null implies live and `uploaded`" on every row, all three paths raise an error. There is a second problem: `admin_partner_application` also returns `needs_replacement` documents (`partner_review_reads.sql:361`), so a UI that checks only `verified_at != null` would show "Verified" on a rejected document.

- **Fix:** Specify the trigger exactly:
  - Give the trigger function a name and revoke it from every role.
  - On INSERT, `verified_at` must be null.
  - On UPDATE, when `verified_at` changes, require all of these: `old.verified_at is null`, `new.verified_at is not null`, `old.review_state = 'uploaded'`, `old.deleted_at is null`, and the application `submitted`/`under_review`. Otherwise raise `invalid_field:verified_at` (22023).
  - Allow every other update.
  - State that `verified_at` stays on rows that later become `needs_replacement` or deleted.
  - Have the read functions return a computed `verified` boolean (the §3.1 definition), and make the UIs use only that.
  - State whether rejecting a document that is already verified is allowed. As written, §3.2 allows it.

### M2. The gate's scope ("every live document") contradicts §1 and journey J-A9

- **Lenses:** all three · **Scope:** §1, §2.1, §3.3, §8
- **Problem:** The required types are `id_proof` and `logo`, plus:
  - shops: `drug_licence`, `shop_registration`, `name_board_photo`
  - clinics: `clinic_registration_certificate` and, when it applies, `authorisation_letter`
  - doctors: two certificates

  There is also an optional `gst_certificate`, and up to 3 live documents per type (`partner_documents.sql:24-38,348-353`). A shop therefore needs at least 5 verifications, so J-A9's "verify both documents" cannot pass.

- **Fix:** List the real document sets per type, then choose and record one of these as an owner decision:
  - (a) Gate every live document. J-A9 then becomes "verify all five".
  - (b) Gate only the regulatory doc_type list for each type (list it), and say whether the other types show Verify buttons at all.

  Make the DETAIL a distinct, sorted list with errcode P0001.

### M3. The release order can block every approval, and the new builds are not backward compatible

- **Lenses:** all three · **Scope:** §4, §7
- **Problem:**
  1. The gate goes live in M2, but the only way to verify arrives in M3. Each migration commits on its own, so if M3 fails, or the push is done in parts, no application with documents can be approved.
  2. The admin build that ships first calls an RPC that does not exist yet (PGRST202, an unmapped error).
  3. The partner build that adds `verified_at` to its explicit `select` (`apps/partner/src/app/[locale]/(private)/onboarding/documents/page.tsx:43-44`) gets a PostgREST error before M2 exists. "New keys optional" does not cover a column select.

  This conflicts with CLAUDE.md ("backward compatible with the app versions still deployed").

- **Fix:**
  - Create the gate last: at the end of M3, in a separate M4, or by inserting the setting as 0 and switching it to 1 as the last statement.
  - Add feature detection. The admin app shows Verify/Reject only when the document payload has the `verified_at` key, and maps a missing RPC to a friendly error.
  - Ship the partner build after the migrations, or have it read the column defensively.
  - Write out the exact order, for example: admin build, then M1-M3, then partner build.

### M4. Strict schemas will reject the new payloads. "Make tolerant" must not weaken the A2 privacy guard

- **Lenses:** all three · **Scope:** §3.4, §4 M3, §5-§7
- **Problem:**
  - `apps/admin/src/features/review/schema.ts:3-7,53-60` is strict on purpose, so that leaked keys fail to parse. The spec's "made tolerant" could be read as switching to `z.object`.
  - `apps/admin/src/features/shops/schema.ts:116-126`: the licence `strictObject` lacks `needs_update` and `rejection_reason`.
  - `schema.ts:220-229`: the event `kind` enum lacks `licence_rejected` (events come from `admin_shop_get`, `p2_functions.sql:242-246`). After one licence rejection, the shop page breaks.
  - `packages/core/src/partner/shop.ts:31-41` (non-strict) is not mentioned, so the partner view model would drop the new keys.
- **Fix:** Keep the schemas strict and add `.optional()` keys:
  - review documents: `verified_at` (and `verified` if M1 is taken)
  - shops licence: `needs_update`, `rejection_reason`
  - the events enum: `licence_rejected`
  - the same keys in `packages/core/src/partner/shop.ts`

  List these in the admin-first step of §7.

### M5. Error keys, reason rules and idempotency for the new functions are missing or contradictory

- **Lenses:** all three · **Scope:** §3.2, §3.4, §5
- **Problem:**
  - Reject allows "1-500" characters in the database, but §5's dialog uses the staff minimum. `staff_reason_ok` enforces `staff_reason_min_chars` (default 10) to 500 (`20261127090700_staff_access.sql:198-207`).
  - "Note rules" has no error key.
  - A missing document id is listed under both `not_reviewer` and `not_found`.
  - The licence functions have no error order. The P1 helper `shop_staff_record` raises `not_found`.
  - A null `p_kind`, or a kind with no licence row, is undefined.
  - Idempotency is undefined: does a second verify or reject audit or notify again?
- **Fix:** Add a table per function: the ordered error keys, the validator for each argument, the idempotent outcome (whether it audits or notifies), and the audit metadata keys. Use `staff_reason_ok` / `shop_required_reason` in the database for both document reject and licence reject, so the database and the UI agree. Use `not_reviewer` for a missing document (the A2 no-probing rule). Base the licence functions on `admin_record_shop_reverification` (`20261207120500_shop_staff_functions.sql:607-635`), whose helper order is:
  1. `shop_staff_record(p_partner,'decide')`
  2. the own_record check
  3. `shop_required_reason`
  4. `shop_staff_decisions_cap`
  5. `partner_lock`
  6. `partner_effective_state` = suspended → `not_editable`

  Also:
  - Notices go through `partner_notify`.
  - Read the setting with `staff_setting(key, default)`.
  - Reuse the `has_file` expression from `shop_licences_json` (`shop_owner_functions.sql:264`).

### M6. Re-created functions must start from the P2 bodies

- **Lenses:** all three · **Scope:** §4 M2/M3
- **Problem:** P2 already re-created two functions:
  - `shop_staff_decisions_cap` (`20261209120200_p2_functions.sql:59-71`, pinned by `18_shop_escalation.test.sql:214`)
  - `partner_record_events_validate` (`20261209120100_p2_escalation.sql:84-107`)

  Starting from the P1 bodies would silently undo P2.

- **Fix:** Cite the P2 migrations as the base bodies. Add `shop.licence_verified` and `shop.licence_rejected` to the cap's action array. Put `licence_rejected` in both the "reason required" branch and the "from/to null" branch.

### M7. Rejecting one document per call forces extra review rounds, or a fallback path with no audit

- **Lenses:** design, codebase-details, readiness · **Scope:** §3.2, §5, V1
- **Problem:** After the first reject the application is `needs_changes`, and from there `partner_allowed_transitions` allows only `rejected` (`partner_review_reads.sql:33`). Every further document reject in the same round raises `invalid_transition`. A reviewer who finds 3 bad files must either send the application back 3 times, or use the existing "Ask for changes" dialog with document items, which writes no `partner_document.rejected` audit row.
- **Fix:** Let one call reject several documents, for example `p_items jsonb` of `[{id, note}]`, all in one `review_partner_application` call. State whether "Ask for changes" keeps its document targets, and if so, that it writes the same audit. Record this as a refinement of V1 for the owner.

### M8. A verified document stays verified after the partner edits the data it supports

- **Lens:** design · **Scope:** §2.1, §3.1
- **Problem:** In `needs_changes`, the partner can edit `type_details` (for example the drug licence number or expiry) and resubmit. The round-1 verification still counts, even though staff checked the document against the old values, and nothing tells the reviewer.
- **Fix:** Choose one and record it as a decision:
  - (a) At resubmit, clear verification for document types whose linked section changed, using the section-audit data from `partner_flush_section_audit`.
  - (b) Return a staff-only `changed_since_verified` flag and list those documents in the approval warning.

### M9. On the shop page, staff cannot open the licence file they are asked to verify

- **Lens:** design · **Scope:** §3.4, §5
- **Problem:** `shop_licences_json` returns no file id (`shop_owner_functions.sql:256-267`), and `admin_shop_get` "files" lists only `shop_files` (`p2_functions.sql:226-229`). For pre-P3 shops (Test1), the scan is a `partner_documents` row (`source_document_id`), so staff would verify blind.
- **Fix:**
  - Add a staff-only licence file reference to `admin_shop_get`: `{source: 'document'|'shop_file', id}`, opened through `admin_open_partner_document` or `admin_open_shop_file`.
  - Optionally require a recent `*.opened` audit row before verify or reject (the A2 TD2 pattern), for documents too.

### M10. A rejected licence has no effect on an approved shop, and staff have no list of such shops

- **Lens:** design (codebase-details N6 agrees) · **Scope:** §3.4
- **Problem:** The checklist is only re-checked on submit and approve (`p2_functions.sql:117-121`). An approved shop with a rejected drug licence stays approved and listed. The product context says a shop is not published until verification is complete (`ACureXpress_Product_Context.md:278`), and that revoked credentials are never shown as verified (`:516`). `admin_shop_list`/`admin_shop_counts` (`p2_functions.sql:289-290,380-420`) have no "licence rejected" view or count.
- **Fix:** Define what a rejected licence does, for example hide the shop from patients or move the profile to `changes_requested`, or record "no effect" as an owner-approved non-goal. Add a `licence_rejected` list view and dashboard count. Also state that the checklist now blocks `submit_shop_profile` and approve with `checklist_incomplete`.

### M11. Verify or reject on a legacy licence can fail with an unmapped error

- **Lenses:** readiness (major), design and codebase-details (nit) · **Scope:** §3.4
- **Problem:** `shop_licences_validate` re-checks `number`, `issuing_authority`, `issued_on` and `expires_on` on every UPDATE (`20261207120200_shop_profile_tables.sql:311-317`). The copied values were never validated (`20261207120600:59-60`). Setting `last_verified_at` or `rejected_*` on Test1-style rows can therefore raise `invalid_field:*` (22023).
- **Fix:** Choose one, and add a pgTAP case:
  - re-create `shop_licences_validate` to validate only when the value columns change, or
  - catch the error and raise a stated key with UI copy.

### M12. Missing states: legacy approved applications, and partner wording per status

- **Lens:** readiness · **Scope:** §5, §6
- **Problem:**
  - Documents approved before P3 have a null `verified_at`. The partner would see "Waiting for HCQ to check" forever, and the admin Documents tab would offer nothing.
  - That wording is also wrong in `draft`/`needs_changes`.
  - The status page (`onboarding/status/page.tsx:83,88`) has no document query today.
- **Fix:**
  - Add a label matrix of application status × document state, including legacy approved documents.
  - Specify the status page's new query: table, columns, filter (`deleted_at is null`, review states), and ordering.
  - State that Verify/Reject appear only when `can_decide` and the status is `submitted`/`under_review`.

### M13. The approve-panel rule would live in a React component

- **Lens:** readiness · **Scope:** §5
- **Problem:** CLAUDE.md says there are no business rules in components. The UI cannot read `partner_require_verified_documents` (it is not public), so it would have to re-implement the gate.
- **Fix:** Have `admin_partner_application` return a per-document `verified` boolean and a top-level `unverified_documents text[]`, empty when the setting is 0. List the knock-on edit: the key-set assertion at `supabase/tests/11_partner_review.test.sql:209-210`.

### M14. Function grants and the grant-catalog test are underspecified

- **Lenses:** readiness (codebase-details N1) · **Scope:** §4
- **Problem:** `supabase/tests/08_function_grants.test.sql:48-58` pins the executable functions matching `^(shop_|…|partner_record|…)`. Any new `shop_*` helper or trigger function that keeps PUBLIC execute fails it. SUPABASE.md §8.4 requires revoking first.
- **Fix:**
  - Name every new function, trigger functions included.
  - For each, give: definer or not, `search_path ''`, `revoke … from public, anon, authenticated, service_role`, then the grant.
  - Add a P3 block to test 08 asserting exactly the 3 RPCs are executable by authenticated, and never by anon or service_role.

### M15. Test plan, file list and i18n are not specific enough to build from

- **Lenses:** readiness (with codebase-details N7 and the design and codebase-details standard gaps) · **Scope:** §4-§8, the whole document
- **Problem:**
  - **Missing deny tests:** another type's reviewer, read-only staff, aal1, another partner reading `verified_at`, an owner updating `verified_at`.
  - **Missing state tests:** reject of a `needs_replacement` or `pending_check` document, and verify after the application has moved to `needs_changes`.
  - **Missing rule tests:** the M1 trigger cases and event-kind validation.
  - **Missing unit tests:** `schema.test.ts`, `shops.test.ts`, `translate-shop.test.ts`.
  - **J-A11:** it needs a shop whose licences have files, but `seedShopRecord` (`apps/admin/e2e-journeys/helpers.ts:322-346`) creates none, so verify would raise `file_required`.
  - **File list:** none, although the standard requires one.
  - **Types:** no `pnpm db:types` step.
  - **i18n:** no keys, no Hindi, no error copy.
  - **Error mapping:** `REVIEW_ERROR_KEYS` (`apps/admin/src/features/review/errors.ts:5-20`) is a closed list, and `toReviewError` drops DETAIL.
  - **Standard sections:** there is no Alternatives Considered or Risks & Mitigations section.
- **Fix:**
  - Add a test table (name, setup, expected key, `plan()` count) and the J-A11 fixture.
  - Add a §10 file list. Admin: review `{schema,actions,errors,data}.ts`, `documents-card.tsx`, `decision-panel.tsx`, `checklist.ts`; shops `{schema,actions,errors,decisions}.ts`, `shop-cards.tsx`; `config/audit.ts`; `en.json`. Shared and partner: `packages/core/src/partner/shop.ts`; `translate-shop.ts` (`toDocumentRow` at 72-79; reuse the existing `needs_update` in `portal/data/types.ts:54`); the partner documents and status pages; `en/hi.json`; `database.types.ts`; tests 07, 08 and 19; both journey helper files.
  - List every i18n key with its English text and first-pass Hindi (TODO-review).
  - Add `documents_unverified` and `file_required` to the error maps, and pass DETAIL through.
  - Add an Alternatives section and a Risks section. Alternatives should cover the gate location, verifier id on the row vs audit only, single vs batched reject, reusing "Ask for changes", and backfilling legacy licences from `reviewed_at` vs per-licence verify. Risks should cover B1, B2, M3 and M11.

---

## Minors

1. **Missing-id key.** Use `not_reviewer` for a missing document, a wrong type or no permission, and `invalid_transition` for state problems (§3.2).
2. **Caps.** Document verify and reject have no hourly cap. Add `staff_action_cap` for the two document actions, or state why they are uncapped.
3. **Verify does not pick up the application.** Verify on a `submitted` application leaves it there, so the queue's "picked up by" stays empty. Say whether that is intended.
4. **P2 escalation.** Say whether licence verify and reject are senior-only while the profile is escalated (`shop_is_senior`).
5. **Shop-level date bump.** One licence verify bumps `partners.last_verified_at` even when the other licence is rejected. Bump it only when no licence is rejected.
6. **Reject requires a file.** That stops staff rejecting a legacy licence that has no scan, in order to ask for an upload. Confirm this is intended.
7. **Notification kind.** `toNotification` maps every kind except `licence_due` to `"profile"` (`translate-shop.ts:136`). Say whether the new licence notices map to `"licence"`.
8. **DETAIL list.** De-duplicate and sort it so tests are stable. The `needs_replacement` branch is redundant after submit, because `partner_documents_missing` already blocks submit.
9. **Carry-over source.** State that `last_verified_at` comes only from the `shop_latest_document` row, and that backfill and restore need nothing (creation is idempotent, and the backfill ran only in P1).
10. **Clinic and doctor carry-over.** Addendum B (`Product_Context.md:523`) needs the reviewer and verification date. Say that the future carry-over reads the reviewer from the audit trail (`subject_id` = document id).
11. **Audit viewer.** The new audit actions already fall under `admin_audit_page`'s `partner_document.%`/`shop.%` filters, and `doc_type`/`fields` are on the metadata allow-list. Add audit labels in `config/audit.ts`. Say that `shop.licence_rejected` relies on `admin_shop_history` resolving `metadata.ref` (`shop_staff_functions.sql:386-390`).
12. **One sentence on the nested call.** Add a line to §3.2 saying the nested call is safe (see "found sound") and that the outer function locks the application row before checking document state.
13. **Existing bug, outside P3 scope.** `apps/partner/src/portal/data/translate-shop.ts:89-96` always shows the GSTIN row as "verified". This conflicts with the truthful-verification rule (`Product_Context.md:300`). Raise it with the owner as a separate fix.

## Suggested owner decisions to add to §9

- Gate scope (M2): all live documents, or only the regulatory types.
- Reject several documents in one round (M7).
- What happens to verification after the data changes (M8).
- What a rejected licence does to an approved shop (M10).
- How the gate is switched on (M3): setting 0, then 1 after the admin build is confirmed.
