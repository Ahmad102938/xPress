# Goldfish Review Report: T4 partner documents and storage

**Target:** `/Users/masum/Desktop/acurexpress/docs/specs/partner-t4-documents.md` (whole document, lines 1-313)
**Mode:** BRAINSTORM (multi-lens review of a draft spec)
**Date:** 2026-11-27

The owner-fixed items in the GoldfishContext were not challenged. No reviewer argued against them. Where a proposed fix would touch a fixed item, this report says so (see "Contradictions", C8).

## Reviewer Status

| Reviewer                       | Lens                                  | Status                                                   |
| ------------------------------ | ------------------------------------- | -------------------------------------------------------- |
| `egm-design`                   | Skeptical Architect Brainstormer      | completed (13 findings: 0 blocker, 6 major, 7 minor)     |
| `egm-codebase-details`         | Codebase Accuracy Brainstormer        | completed (4 blocker, 6 major, 9 minor, 4 observability) |
| `egm-zoom-out`                 | Simplicity and Scope Brainstormer     | completed (2 blocker, 4 major, 9 minor)                  |
| `egm-comprehension`            | Naive Reader Brainstormer             | completed (3 blocker, 9 major, 7 minor)                  |
| `egm-implementation-readiness` | Implementation Readiness Brainstormer | completed (2 blocker, 7 major, 9 minor)                  |
| `egm-structural`               | Document Structure Brainstormer       | completed (3 blocker, 7 major, 11 minor)                 |
| `egm-inventive-catalyst`       | Inventive Catalyst Brainstormer       | completed (2 blocker, 5 major, 5 minor)                  |

I spot-checked these claims against the repo, and all of them hold:

- `08_function_grants.test.sql:39-43` asserts that zero `partner\_%` functions are policy helpers, and its view includes `storage` policies (line 20).
- The T3 settings insert (`20261127090300_partner_applications.sql:12-19`) has no `partner_max_docs_per_application`.
- `PARTNER_ERROR` is a closed list in `packages/core/src/partner/config.ts:171` and already contains `rate_limited`.
- `apps/web/e2e-auth/local-db.ts:74-82` deletes `partner_applications` directly, with no step for documents.

Overall verdict: **not ready to build.** The design is in proportion to the problem and reuses the T3 hook seam (T3-24) well. However, as written it breaks two built test suites, relies on a setting that does not exist, has a rollback that fails open, and leaves the review and replacement semantics unclear.

---

## Prioritized Findings (Blockers -> Major -> Minor)

### Blockers

#### T4-R01 Test 08 fails once the storage policy helpers exist - Severity: Blocker

- **Reviewer Lens:** all seven (design rated it major).
- **Affected Scope:**
  - §5.4 ("the T3 catalog test covers it");
  - §8 Storage RLS row ("pass `08_function_grants`");
  - §9 PO-36;
  - §6 file list.
- **Discrepancy Description:** `supabase/tests/08_function_grants.test.sql:39-43` asserts `count(*) where proname like 'partner\_%' = 0`. The `called_functions` view already includes policies on `storage` (line 20). `partner_document_upload_allowed` and `partner_document_readable` raise the count to 2, so the test goes red. §6 does not list 08 as a changed file.
- **Rationale & Recommendation:**
  - List 08 as Modify in §6.
  - Replace assertion 3 with an exact allow-list: the set of `partner_%` policy helpers equals `{partner_document_readable, partner_document_upload_allowed}`.
  - Keep the T3-6 intent (no partner helper in a CHECK or default, and none on `public.partner_*` tables) as its own assertion.
  - Add `ok(exists ...)` for both helpers, as is done for `actable_profile_ids`.
  - Correct the §8 and §9 wording.

#### T4-R02 The built T3 test suite 07 breaks when the hooks are replaced - Severity: Blocker

- **Reviewer Lens:** structural, comprehension, implementation-readiness, zoom-out, design (major), codebase-details.
- **Affected Scope:** §5.5 hook rows, §6, §8.
- **Discrepancy Description:** These lines in `07_partner_applications.test.sql` stop holding:
  - line 233 expects exactly `incomplete|["business", "pan", "address", "contact", "type_details"]`;
  - line 249 expects exactly `incomplete|["type_details"]`;
  - lines 255, 256 and 292 expect A to submit or resubmit with no documents;
  - line 280 is labelled "document targets wait for T4".

  Every later review, approve, suspend and restore assertion depends on A's submit, so the failure cascades. `plan(138)` also changes.

- **Rationale & Recommendation:**
  - List 07 as Modify in §6.
  - Before line 255, add a `postgres` fixture that inserts live `uploaded` `partner_documents` rows for every required shop doc type of `a_app`. `partner_documents_missing` reads rows only, so no object is needed.
  - Update the two exact arrays, using a stated key order (see R14).
  - Relabel line 280, keeping its `invalid_item` expectation (see R06).
  - Fix the plan count.

#### T4-R03 `partner_max_docs_per_application` is not "already created by T3" - Severity: Blocker

- **Reviewer Lens:**
  - Blocker: structural, comprehension, codebase-details.
  - Major: implementation-readiness, zoom-out.
  - Minor: design, inventive-catalyst.
- **Affected Scope:** §5.6 (line 198), §5.5 start.
- **Discrepancy Description:** The T3 settings insert (migration lines 12-19) creates seven keys, and this is not one of them. T3 spec line 359 says "T4 adds its own document settings". If M2 trusts the note, a `coalesce(..., 30)` silently hides the missing row. Also, `docs/specs/partner-onboarding.md:496` names the per-type setting `partner_max_docs_per_type`, and calls it public.
- **Rationale & Recommendation:**
  - M2 inserts all T4 integer settings with `is_public = false`, and the "already created by T3" note is removed.
  - Add a pgTAP check that each key exists with its default and is not public.
  - State the coalesce fallback each function uses.
  - Choose one name and mark partner-onboarding.md:496 as superseded (see R19).

#### T4-R04 New error keys cannot live in `documents.ts` alone - Severity: Blocker

- **Reviewer Lens:** codebase-details.
- **Affected Scope:** §5.5 (line 178), §6.
- **Discrepancy Description:** `PARTNER_ERROR` is a closed `as const` array in `packages/core/src/partner/config.ts:171-192`, and `parsePartnerError` (lines 196-205) accepts only its members. Keys defined in `documents.ts` would parse as `unknown`. `packages/core/src/partner/index.ts` would also need a `documents` re-export.
- **Rationale & Recommendation:**
  - Mark `config.ts` (append the new keys to `PARTNER_ERROR`), `index.ts` and `partner.test.ts` (parse cases) as Modify in §6.
  - Settle the final key list first (R11, R24).

#### T4-R05 Rollback re-opens submit with no documents - Severity: Blocker

- **Reviewer Lens:**
  - Blocker: inventive-catalyst.
  - Major: structural, implementation-readiness, design.
  - Minor: comprehension.
- **Affected Scope:** §7.
- **Discrepancy Description:**
  - "Restores T3's two hook bodies" brings back `select '{}'::text[]` (migration 545-553), so any application can then be submitted without the scans §2 calls mandatory. The rollback fails open.
  - Revoking EXECUTE on start and finalize leaves the storage INSERT policy live for pending rows, so links can still be minted for up to 3 h.
  - T5 calls get 42501 rather than a P0001 key, so `parsePartnerError` returns `unknown`.
  - Discard and the review trigger are not mentioned.
- **Rationale & Recommendation:**
  - Make the first rollback lever the existing kill switch (`partner_onboarding_enabled = 0` or the Vault secret, T3-20). Submit already checks it (migration line 878).
  - Add the `partner_onboarding_open()` check to `finalize_partner_document` and `partner_document_upload_allowed`. The kill switch then stops every write path, and no migration is needed.
  - If a forward migration is still wanted, keep T4's `partner_documents_missing` body, or a body that returns a blocking key such as `documents_unavailable`. Never restore the empty array.
  - State what happens to discard and the helpers, and what client error T5 should expect.

### Major

#### T4-R06 Review-target hook: an unguarded `p_key::uuid` cast raises 22P02 - Severity: Major

- **Reviewer Lens:** all seven.
- **Affected Scope:** §5.5 `partner_review_target_valid`, trigger, §8 Review.
- **Discrepancy Description:**
  - `target_key` is free text of 1..64 characters (migration line 514).
  - `review_partner_application` calls the hook with no exception block (lines 1051-1052).
  - 07:280 sends `target_key = 'x'` for a `document` target and expects `invalid_item`.
  - A direct cast raises `invalid_text_representation`, which echoes the input, breaks the P0001 channel, and goes against T3-6's rule against casts that echo input. The same applies if the trigger casts.
- **Rationale & Recommendation:**
  - Specify either a lowercase-uuid regex check before the cast, or a text comparison (`d.id::text = p_key`).
  - Bad input returns false, which surfaces as `invalid_item` and never raises.
  - Add a §8 case: non-uuid key gives `invalid_item`.

#### T4-R07 A review item can target a pending or stale row - Severity: Major

- **Reviewer Lens:** structural, comprehension, inventive-catalyst, zoom-out, design, implementation-readiness (minor).
- **Affected Scope:** §5.5 hook ("live document of that application"), trigger (lines 190-192).
- **Discrepancy Description:**
  - "Live" includes `pending_check` rows.
  - Stale pending rows stay live indefinitely, and a submitted application can still carry them.
  - The trigger would set `needs_replacement` on a row that never held a finalised file, and a later finalize would then soft-delete it as if it were a real document.
- **Rationale & Recommendation:**
  - The hook accepts a document target only when `deleted_at is null` and `review_state = 'uploaded'`. Some reviewers would also accept `needs_replacement`; see C9.
  - As defence in depth, the trigger updates only `where review_state = 'uploaded'`.
  - Test that a pending id and a stale id each give `invalid_item`.
  - Comment the cross-table write on `partner_review_items` and in rls-matrix.md, and give the T3-24 reason for using a trigger, so nobody "simplifies" it later.
  - Say whether the trigger bumps `updated_at`.

#### T4-R08 The per-type live cap blocks the replacement it is meant to allow - Severity: Major

- **Reviewer Lens:** comprehension, inventive-catalyst, implementation-readiness, design; zoom-out and codebase-details rated it minor.
- **Affected Scope:** §5.5 start ("live non-stale rows of this doc type ≤ 3"), G6.
- **Discrepancy Description:** `needs_replacement` rows are live and count toward the cap. With 3 live rows of a type and one flagged, `start` refuses the replacement. The applicant has to discard the very file the reviewer pointed at, which contradicts "replacement on finalize".
- **Rationale & Recommendation:**
  - Count only non-stale `pending_check` rows and `uploaded` rows toward the per-type cap, or allow the cap plus the number of `needs_replacement` rows.
  - Add a test: 3 uploaded, 1 flagged; `start` succeeds; finalize soft-deletes the flagged row.
  - The total cap still bounds storage.

#### T4-R09 A flagged document can be ignored, and replacement deletes every flagged row of the type - Severity: Major

- **Reviewer Lens:** comprehension, inventive-catalyst, implementation-readiness, design; zoom-out rated it minor.
- **Affected Scope:** G6, G7, §5.5 finalize and `partner_documents_missing`.
- **Discrepancy Description:**
  - With two `id_proof` rows and one flagged, the other row satisfies G7, so resubmit passes with the flag unaddressed.
  - Flagging the optional `gst_certificate` never blocks anything.
  - Finalize soft-deletes _every_ live `needs_replacement` row of the type. Adding an unrelated page removes the flagged one, and one upload can clear two flags.
- **Rationale & Recommendation:** Pick one rule, write it into G6 and G7, and test it. See C3 for how reviewers split.
  - (a) Additive to the fixed rule: `partner_documents_missing` also returns a blocking key (for example `replace:<doc_type>`) while any live `needs_replacement` row exists. The applicant resolves it by replacing or by an explicit, audited discard.
  - (b) Add an optional `p_replaces uuid` to `start`, validated as a live `needs_replacement` row of the same application and type. Finalize soft-deletes only that row.
  - (c) Drop automatic replacement entirely. The applicant discards the flagged row.

  Tests:
  - "two uploaded, one flagged: submit blocked, or explicitly allowed";
  - "two flagged, one replaced: the other stays".

#### T4-R10 The 16-byte head read has no mechanism; `download()` fetches the whole object - Severity: Major

- **Reviewer Lens:** all seven (inventive-catalyst rated it minor).
- **Affected Scope:** §5.7 steps 4-5 (`readFileHead`), §9 PO-43.
- **Discrepancy Description:**
  - supabase-js `storage.download()` has no byte-range option, so each finalize could pull up to 5 MB into the Vercel function, which also counts as Supabase egress. That re-opens PO-43.
  - Step 0 did not measure whether Storage honours a Range request.
  - `StorageClientLike` in `storage.ts` covers only `createSignedUrl`.
- **Rationale & Recommendation:**
  - Specify `createSignedFileUrl` (60 s, reusing the bucket allow-list and path check), then a server `fetch` with `Range: bytes=0-15` and an `AbortController` timeout.
  - Accept a 206 response. On a 200, read 16 bytes and abort the stream; never buffer the whole body.
  - If the fetch fails, treat the UX check as unavailable and still call finalize.
  - Add a Step 0 check (j): a Range GET on a signed URL returns 206.
  - Add a Vitest case asserting the Range header is sent.
  - Extend `StorageClientLike` for `createSignedUploadUrl`.

#### T4-R11 Caps: one error key for three limits, and a lifetime cap with no stated recovery - Severity: Major

- **Reviewer Lens:** all seven (zoom-out and implementation-readiness rated parts of it minor).
- **Affected Scope:** §5.5 start, §5.6, §5.7 step 4, error keys.
- **Discrepancy Description:**
  - `too_many_files` covers three different situations:
    - the hourly cap, which clears by itself;
    - the per-type cap, which clears after a discard;
    - the 30-row application total, which never clears, because discarded and stale rows count (fixed).
  - Every network retry, double click, failed signature check (auto-discard), abandoned upload and replacement round spends a row.
  - At 30 rows, an application in `needs_changes` can never upload again. The only exit is withdraw plus a new application, under T3-21's limit of 3 per day, which loses the review history.
  - T3 already has `rate_limited` for a per-user window cap.
- **Rationale & Recommendation:**
  - Use the existing `rate_limited` for the hourly cap.
  - Distinguish per-type from per-application, either with keys (e.g. `too_many_files` and `document_limit_reached`) or with a DETAIL `{"cap":"type|application"}` in the style of `incomplete`. Each key needs UI copy.
  - Size the caps against each other: a shop's full set, plus two replacement rounds, plus headroom must fit under 30, otherwise raise it to about 40.
  - Document the operator recovery path (support, or a one-row settings migration).
  - Cut wasted rows without touching the fixed rule:
    - run `detectFileType` in the browser before `start` (T5 already holds the bytes), keeping the server check as a backstop;
    - optionally make `start` idempotent with a per-file `p_client_key` (see R40).
  - Optionally expose the remaining budget to the UI (see R22).
  - See C8 before adopting any "per round" counting.

#### T4-R12 "Stale" is a time predicate copied into about six places, and it applies retroactively - Severity: Major

- **Reviewer Lens:** structural (major); inventive-catalyst and implementation-readiness (minor).
- **Affected Scope:** §1, §5.4, §5.5, §5.8.
- **Discrepancy Description:**
  - `created_at > now() - partner_pending_upload_hours` plus `deleted_at is null` must be written identically in:
    - the INSERT helper;
    - the cap in start;
    - finalize;
    - `partner_documents_missing`;
    - the review hook;
    - the tests.
  - When copies drift they disagree, and the owner requires `deleted_at is null` in every pending predicate.
  - Raising the setting turns stale rows back into finalisable ones.
  - The UI has to recompute staleness against the client's clock.
- **Rationale & Recommendation:**
  - Add one internal stable helper, e.g. `partner_document_pending_live(state, deleted_at, created_at)` or `partner_pending_cutoff()`, and use it everywhere.
  - Either document the retroactive effect, or store `pending_expires_at` at start and use that.
  - Optional lazy sweep in start, finalize or submit that soft-deletes stale pending rows of the locked application and audits `partner_document.expired`. Caps are unaffected, because totals include discarded rows. See C7.

#### T4-R13 Lock order is not stated - Severity: Major

- **Reviewer Lens:** structural (major); implementation-readiness, zoom-out, design and codebase-details (minor).
- **Affected Scope:** §5.5 (start, finalize, discard, trigger).
- **Discrepancy Description:**
  - start and submit lock the application first (migration lines 868 and 937).
  - `review_partner_application` holds the application lock (line 999) and then updates a document through the trigger.
  - finalize locks "the row and its application" in no stated order, and discard states no lock at all.
  - Locking the document first can deadlock (40P01).
- **Rationale & Recommendation:**
  - One rule for every T4 function: read `application_id` unlocked, lock `partner_applications ... for update`, then lock and re-check the document row.
  - State that the per-application caps are serialised by that lock.
  - State that the hourly per-user cap is safe because a user has only one editable application at a time. Under R17 the per-user cap would need its own advisory lock.

#### T4-R14 The `incomplete` detail mixes section keys, doc types and a status flag - Severity: Major

- **Reviewer Lens:** structural and codebase-details (major); comprehension, zoom-out, inventive-catalyst and implementation-readiness (minor); design (note).
- **Affected Scope:** §5.5 `partner_documents_missing`, §2.
- **Discrepancy Description:**
  - Section keys (`business`, `pan`), doc types (`logo`, `gst_certificate`) and `pending_uploads` share one flat array, in no stated order.
  - §2 says "the business section marks [the logo] required", but a missing logo would surface as `logo`.
  - `PARTNER_SECTION_KEYS` cannot tell the three kinds apart.
- **Rationale & Recommendation:**
  - Either prefix document entries (`doc:id_proof`, `doc:pending_uploads`), or fix the vocabulary and order: sections first, then doc types in §5.1 order, then `pending_uploads`.
  - Export the constants from core (`PARTNER_PENDING_UPLOADS_KEY`, `PARTNER_INCOMPLETE_DOC_KEYS`).
  - Add a Vitest test that the sets do not overlap.
  - Reword the §2 logo sentence.

#### T4-R15 Deploy gap between T4 and T5, and existing T3 applications - Severity: Major

- **Reviewer Lens:** implementation-readiness.
- **Affected Scope:** §7 ("No app depends on T4 until T5").
- **Discrepancy Description:**
  - Once T4 lands, every T3 application in `draft` or `needs_changes` can no longer submit, because no upload UI exists until T5.
  - Applications already submitted or approved have zero documents. If one is later sent back to `needs_changes`, it is stuck.
- **Rationale & Recommendation:**
  - State the expected legacy state per environment.
  - Ship T4 to staging together with T5, or keep onboarding closed there until T5.
  - Say how pre-T4 applications that are sent back are handled.

#### T4-R16 The e2e purge breaks on the new `on delete restrict` foreign key - Severity: Major

- **Reviewer Lens:** zoom-out.
- **Affected Scope:** §5.3 (`application_id ... on delete restrict`), §6.
- **Discrepancy Description:** `apps/web/e2e-auth/local-db.ts:74-82` deletes `partner_applications` directly. Once any e2e user has a document row, that delete fails. Step 0 i means the objects themselves cannot be removed with SQL.
- **Rationale & Recommendation:**
  - List local-db.ts in §6. It should delete `partner_documents` for the doomed applications first; this is local only.
  - Leftover local objects are accepted as orphans.

#### T4-R17 The storage-cost bound holds per application, not per user - Severity: Major

- **Reviewer Lens:** design.
- **Affected Scope:** §5.8, G4, §5.5 caps.
- **Discrepancy Description:**
  - The caps are 30 rows per application and 20 rows per user per hour.
  - With 3 creates per 24 h (T3-21), one account can produce about 90 rows a day: roughly 450 MB a day, or about 13.5 GB a month, that is never deleted.
  - §5.8's statement that "storage is bounded" understates this.
- **Rationale & Recommendation:**
  - Add a rolling per-user cap counted from rows across all of the user's applications, e.g. `partner_max_docs_per_user_30d` around 60, under a per-user advisory lock.
  - State the real worst case per user per month in §5.8.
  - Add a monitoring note for total bucket bytes. This is additive to the fixed caps.

#### T4-R18 The server actions `startUpload` and `finalizeUpload` have no owner or file location - Severity: Major

- **Reviewer Lens:** codebase-details.
- **Affected Scope:** §5.7, §6, §0.
- **Discrepancy Description:**
  - §5.7 specifies the actions, their zod checks, the discard path and the user message.
  - §6 lists no `apps/partner` file, and apps/partner has no actions directory yet.
  - §0 gives "screens" to T5, so it is unclear who ships the actions and their tests.
- **Rationale & Recommendation:**
  - Either list the action files as Create in §6, or move the actions to T5 with an explicit contract.
  - Name where the zod schema lives (`packages/core/src/partner/schemas.ts`).
  - Put EN and HI copy in `apps/partner/src/i18n/messages/{en,hi}.json`.

#### T4-R19 Other specs that T4 makes stale - Severity: Major

- **Reviewer Lens:** codebase-details; inventive-catalyst covered the setting name.
- **Affected Scope:** §0, §4 non-goals, §6.
- **Discrepancy Description:**
  - T3-26 (partner-t3-applications.md line 128) says the production gate needs "the file verifier and scanner (T4)". T4 moves them to the admin task.
  - partner-onboarding.md F4 (lines 117-124) still gives `{application_id}/{doc_type}/...` as the path, which contradicts the fixed PO-23.
  - partner-onboarding.md:496 uses a different setting name and visibility.
- **Rationale & Recommendation:** List both spec files as Modify in §6. Correct T3-26, and mark F4 and line 496 as superseded by T4. Cross-task rule 7 requires this.

#### T4-R20 Observability: a failed file check looks like a user discard, and refusals leave no trace - Severity: Major

- **Reviewer Lens:** codebase-details.
- **Affected Scope:** §5.5 discard, §5.7, §9 PO-49.
- **Discrepancy Description:**
  - The UX signature failure routes through discard, which writes the same `partner_document.deleted {doc_type}` as a user discard.
  - The database cannot record refused calls (T3-C2): `upload_missing`, `upload_expired`, the caps, `invalid_file`, a Storage 400 on `createSignedUploadUrl`, and uploads that never arrive.
- **Rationale & Recommendation:**
  - Add a closed `reason` (`user` | `signature_mismatch`) to the discard audit payload. It contains no PII.
  - The server actions log `partner.document_start`, `partner.document_finalize` and `partner.document_discard` with outcome = error key, doc_type and `currentRequestId()`, through the `createLogger` allow-list. Never log the name or the path.

#### T4-R21 A retried finalize after success reports "upload expired" - Severity: Major

- **Reviewer Lens:** comprehension.
- **Affected Scope:** §5.5 finalize, §8 Finalize ("a second finalize gives `upload_expired`").
- **Discrepancy Description:** A network retry or double click tells the user their uploaded file has expired. T3 made submit idempotent for the same reason (migration lines 872-874).
- **Rationale & Recommendation:**
  - If the row belongs to the caller, is live and is already `uploaded`, return success with no second audit row.
  - Change the §8 case to "a second finalize is a no-op".

#### T4-R22 The client cannot see staleness or how much cap is left - Severity: Major

- **Reviewer Lens:** comprehension.
- **Affected Scope:** §1, §5.3, §5.6.
- **Discrepancy Description:** A stale row still reads `pending_check`, and the window and caps are non-public settings. Without hard-coding the settings in TypeScript, T5 cannot:
  - render the documents checklist;
  - explain a `pending_uploads` block;
  - warn before a cap is reached.
- **Rationale & Recommendation:**
  - Add an authenticated read function (e.g. `my_partner_documents(p_application)`) that returns:
    - each live row with a derived `effective_state`;
    - the missing doc types;
    - the remaining room under each cap.
  - The alternative is to make the window and per-type settings public. That changes the public-set assertion in `03_patient_profiles.test.sql:194-198`, which contradicts §5.6. See C6.

#### T4-R23 `original_name` can bring back ID numbers and names - Severity: Major

- **Reviewer Lens:** comprehension (major); design, structural and zoom-out (minor).
- **Affected Scope:** §2, §5.3 (line 141).
- **Discrepancy Description:**
  - File names such as `PAN_ABCDE1234F.pdf`, an Aadhaar number or a person's name get stored in clear, readable by the owner and by `service_role`, and later by admin.
  - That undercuts §2 (no ID-number field) and T3-5 (PAN is unreadable by every role).
  - Only `audit_log` is tested for this.
- **Rationale & Recommendation:** Options are listed in C5.
  - Preferred: don't store it, and display "doc type label + upload time".
  - Otherwise, during cleaning, redact PAN-shaped, GSTIN-shaped and long digit runs (10 or more digits). Mark the column as personal data in its comment and in rls-matrix.md, and add a test.

#### T4-R27 `partner_doc_type_rule`: return type undefined, and it cannot decide the authorisation-letter condition - Severity: Major

- **Reviewer Lens:** codebase-details (major); structural (minor).
- **Affected Scope:** §5.1, §5.5 (line 188).
- **Discrepancy Description:**
  - The function returns a "required flag, MIME list, or null", but takes only `(partner_type, text)`.
  - Whether `authorisation_letter` is required depends on `type_details.applicant_is_owner`.
  - A missing or null `applicant_is_owner` is a valid draft state, and its behaviour is unstated.
- **Rationale & Recommendation:**
  - Define the return type, e.g. `jsonb {required, mimes, max_live}` or OUT parameters.
  - Either pass `type_details` in, or let `required` mean "unconditional" and apply the condition only in `partner_documents_missing`.
  - Missing or null means "not yet required"; submit already fails on `type_details` in that case.

### Minor

| ID     | Finding (short)                                                                                                                                                                                   | Section        | Reviewers                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------- |
| T4-R24 | finalize error keys are ambiguous. §8 expects `upload_expired` "after submit", while start and discard use `not_editable`. The not-owner and not-editable keys for discard are unstated.          | §5.5, §8       | structural, comprehension, zoom-out, codebase-details             |
| T4-R25 | `declared_size` is stored but never compared with `metadata.size`.                                                                                                                                | §5.3, §5.5     | structural, comprehension, inventive-catalyst, zoom-out, design   |
| T4-R26 | The Step 0 c consequence text says 2 h is "larger than the pending window", but 2 h < 3 h. The real late-arrival bound is about 3 h + 2 h, because a link can be minted until the row goes stale. | §3 row c, §5.8 | structural, zoom-out                                              |
| T4-R28 | The SQL and TypeScript doc-type literals are kept in step only by convention.                                                                                                                     | §5.1           | structural                                                        |
| T4-R29 | A future verifier has no column to write "verified/rejected" to.                                                                                                                                  | §5.3, §5.9     | structural                                                        |
| T4-R30 | `partner_document_retention_days` has no reader.                                                                                                                                                  | §5.6           | structural, comprehension, inventive-catalyst, zoom-out, design   |
| T4-R31 | Storage RLS tests exercise the helper, not the policy attached to `storage.objects`. No test covers late objects or the absence of UPDATE/DELETE policies.                                        | §8             | structural, inventive-catalyst                                    |
| T4-R32 | The policy helpers are exposed as PostgREST RPCs.                                                                                                                                                 | §5.4           | structural, inventive-catalyst                                    |
| T4-R33 | M1 is a separate migration just for the enum.                                                                                                                                                     | §6             | structural, comprehension (contradicted by zoom-out, C1)          |
| T4-R34 | Cap comparison operators are ambiguous, and the per-type cap is hard-coded "≤ 3" in §5.5 although §5.6 has a setting.                                                                             | §5.5, §5.6, §8 | implementation-readiness, comprehension, design, codebase-details |
| T4-R35 | The bucket insert is not idempotent. Step 0 d was measured locally only, and TUS/S3 upload paths were not measured.                                                                               | §5.2, §3       | implementation-readiness, design                                  |
| T4-R36 | Policy names are not given (SOP §8 rule 6). The spec doesn't say "create or replace, same signature, re-issue revoke and comment", or list a revoke/grant line per function.                      | §5.4, §5.5, §6 | implementation-readiness, codebase-details                        |
| T4-R37 | `storage.test.ts:15-17` asserts `PRIVATE_BUCKETS` is `[]`, and the `storage.ts` header says "no bucket exists".                                                                                   | §6             | implementation-readiness, codebase-details                        |
| T4-R38 | The UX magic check doesn't say it compares against `declared_mime`. finalizeUpload's handling of each finalize error is undefined, and so is the kill-switch behaviour of finalize and discard.   | §5.7           | comprehension, implementation-readiness                           |
| T4-R39 | Run `detectFileType` in the browser before `start`, so a bad file costs no row. The server check stays.                                                                                           | §5.7           | inventive-catalyst, zoom-out                                      |
| T4-R40 | Make start idempotent with a per-file `p_client_key` (unique per application). It is a dedupe hint only; finalize still trusts only `storage.objects`.                                            | §5.5           | inventive-catalyst                                                |
| T4-R41 | A `pending_uploads` block can last up to 3 h with no stated way out.                                                                                                                              | §5.5, G5       | comprehension                                                     |
| T4-R42 | Helper placement contradicts itself: `detectFileType` is in db (§5.7) and in core (§6). `createPartnerUploadUrl` is a partner-named wrapper.                                                      | §5.7, §6       | zoom-out, comprehension                                           |
| T4-R43 | `partner_document_readable` could be an inline `exists` on the owner-RLS table.                                                                                                                   | §5.4           | zoom-out (see C4)                                                 |
| T4-R44 | SOP §7 table rules are missing: a `set_updated_at` trigger, and an FK index (the partial index can't serve the restrict check for soft-deleted rows).                                             | §5.3           | codebase-details, comprehension                                   |
| T4-R45 | The audit subject is not specified. 07's payload-key allow-list (line 354) covers only `partner_application.%`.                                                                                   | §5.5, §8       | codebase-details                                                  |
| T4-R46 | The bucket must be defined only in the migration, never also under `[storage.buckets.*]` in config.toml. The global 50 MiB limit is not the binding one.                                          | §5.2           | comprehension, codebase-details                                   |
| T4-R47 | The logo can have up to 3 live rows, which makes Q1's "copy at approval" ambiguous. Null or partial `storage.objects.metadata` has no rule.                                                       | §5.1, §5.5, Q1 | design                                                            |
| T4-R48 | There is no read-only diagnostic for counting orphan objects.                                                                                                                                     | §5.8           | codebase-details                                                  |

Fixes for the minor findings:

- **R24:**
  - not owner: `not_found`;
  - application not editable: `not_editable`;
  - row not pending, deleted or stale: `upload_expired`.

  Apply the same to discard.

- **R25:** finalize requires `metadata.size = declared_size` (the client knows the final size after re-encoding), or drop the column. See C10.
- **R26:**
  - Reword the consequence, and state that finalize's staleness check, not the link lifetime, is the guard.
  - Optionally shorten the INSERT-policy window for minting links to about 10 minutes. This doesn't touch the fixed 3 h submit rule.
- **R28:**
  - Add a pgTAP test of the complete `partner_doc_type_rule` output against one literal table that Vitest mirrors.
  - Add a note on how to add a new doc type.
- **R29:** Record that the admin task adds a separate `verification_state` column. The fixed three-state enum stays.
- **R30:** Drop it until a retention job exists (T3-9 "drop speculative"), or mark it as a reserved placeholder.
- **R31:**
  - Insert into `storage.objects` under `set local role authenticated` with claims, for one allowed case and one denied case.
  - Assert there is no UPDATE or DELETE policy.
  - Test both late-object cases: after discard, and behind a stale live row.
- **R32:**
  - Add tests that user B gets false for A's paths from both helpers.
  - Add a "policy helper, not an API" comment.
- **R33:** Merge M1 into M2, or state that the split follows convention on purpose.
- **R34:**
  - Write "count before insert `>= cap` raises", as in §8.
  - Read the setting.
- **R35:**
  - Use `on conflict (id) do update set public=false, file_size_limit, allowed_mime_types`.
  - Repeat Step 0 d on staging.
  - Add Step 0 rows for TUS and S3 uploads, or disable S3 on hosted projects.
- **R36:**
  - Name the policies, e.g. `objects_insert_partner_documents_own_pending` and `objects_select_partner_documents_own`.
  - State the replacement rule.
  - List a revoke/grant line for every function.
- **R37:** List both edits in §6.
- **R38:**
  - The UX check requires `detectFileType(head) === declared_mime`, with a Vitest case for a mismatch.
  - Give one action per error key.
  - finalize checks the kill switch; discard does not.
- **R39:** Add it as a T5 note.
- **R40:** Optional.
- **R41:** T5 lists live pending rows with a "Cancel this upload" action that calls discard, and adds copy for `pending_uploads`.
- **R42:**
  - Put `detectFileType` in core only.
  - Add one generic `createSignedUploadUrl(client, bucket, path)` next to `createSignedFileUrl`, reusing `PRIVATE_BUCKETS` and `PRIVATE_PATH`.
- **R43:** Optional. Keep the helper if SOP consistency matters; see C4.
- **R44:**
  - Add the trigger.
  - Add a plain `(application_id)` index, or make the composite index non-partial.
- **R45:**
  - `subject_type = 'partner_document'`, with `subject_id` = the document id.
  - Extend the allow-list to `partner_document.%` with keys {`doc_type`, `request_id`}.
- **R46:** Add one sentence to §5.2.
- **R47:**
  - Add a per-type max to `partner_doc_type_rule` (logo = 1).
  - Null metadata, or a missing size or mimetype, gives `upload_missing`.
- **R48:**
  - Document a read-only query (objects with no `uploaded` row) for on-call.
  - It takes no action, which is consistent with the fixed "orphans: no action now".

---

## Contradictions between reviewers

| #   | Topic                                 | Positions                                                                                                                                                                                                                             | Synthesizer note                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | M1 as a separate enum migration (R33) | structural and comprehension: merge it, since `create type` and its use can share a transaction. zoom-out: the split matches project convention (`..._patient_profile_enums.sql`, `..._partner_enums.sql`).                           | Keep the split for convention, and fix the §7 wording ("M2 uses the enum" is not the real reason).                                                                                                                                                                                       |
| C2  | How to fix test 08 (R01)              | Most: an exact allow-list of the two helpers. codebase-details and zoom-out (alternative): scope assertion 3 to `public.partner_*` tables only.                                                                                       | The allow-list is stricter, because a third helper then needs a deliberate test edit. Do both: keep a T3-6 assertion for public tables, and add the allow-list for storage.                                                                                                              |
| C3  | Replacement semantics (R09)           | inventive-catalyst, implementation-readiness and design (option 1): a live `needs_replacement` row blocks submit. comprehension and design (option 2): `p_replaces uuid`. zoom-out: no automatic replacement, the applicant discards. | Owner decision. The blocking key is additive to the fixed "at least one uploaded per required type" rule, and `p_replaces` composes with it.                                                                                                                                             |
| C4  | Two storage helpers vs one (R43)      | zoom-out: the SELECT helper is unnecessary. Every other reviewer keeps both.                                                                                                                                                          | Low stakes. Keeping it costs one function and keeps the policies symmetric.                                                                                                                                                                                                              |
| C5  | `original_name` (R23)                 | zoom-out and comprehension: drop it. design: drop or redact. structural: keep, with a PII column comment.                                                                                                                             | Safest is to drop it. If kept, redaction and the comment are both needed.                                                                                                                                                                                                                |
| C6  | Staleness visibility (R22)            | comprehension: an authenticated read function, or make settings public. Every other reviewer keeps the settings non-public (§5.6, test 03).                                                                                           | Prefer the read function. Making the settings public changes test 03 and §5.6.                                                                                                                                                                                                           |
| C7  | Stale rows (R12)                      | inventive-catalyst: lazy sweep that soft-deletes stale rows. zoom-out and implementation-readiness lean towards simplicity (one helper, or `pending_expires_at`).                                                                     | The helper is uncontroversial. The sweep is optional.                                                                                                                                                                                                                                    |
| C8  | Lifetime-cap recovery (R11)           | structural, design and implementation-readiness suggest counting the total per `review_round`, or a per-round allowance. zoom-out and inventive-catalyst keep the fixed rule and add recovery and waste reduction.                    | **Per-round counting would change the owner-fixed rule** ("caps count total rows per application including discarded ones"). Only adopt it with the owner's explicit approval. The non-conflicting route is to size the cap, add client-side pre-checks, and document operator recovery. |
| C9  | Allowed review-target states (R07)    | inventive-catalyst and comprehension: `uploaded` only. structural, zoom-out and implementation-readiness: `uploaded` or `needs_replacement`.                                                                                          | `uploaded` only is simpler. Re-flagging an already flagged row adds nothing.                                                                                                                                                                                                             |
| C10 | `declared_size` (R25)                 | Most: compare it in finalize. zoom-out: drop the column and keep only the start argument check.                                                                                                                                       | Either is fine. Comparing it catches a file swapped between start and upload.                                                                                                                                                                                                            |
| C11 | Hourly cap key (R11)                  | zoom-out, inventive-catalyst, design and codebase-details: reuse `rate_limited`. comprehension: a new `upload_rate_limited` key, or a DETAIL on `too_many_files`.                                                                     | Reusing `rate_limited` keeps one meaning for window caps and adds no key.                                                                                                                                                                                                                |
| C12 | Severity spread                       | R01: design rated major, everyone else blocker. R03: from blocker down to minor. R05: from blocker (inventive-catalyst) down to minor (comprehension).                                                                                | This report keeps the highest reported severity. The underlying facts were checked against the repo.                                                                                                                                                                                     |

---

## Findings table

| id     | severity | section              | finding                                                                                                                 | proposed fix                                                                                                           | reviewers                                                                |
| ------ | -------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| T4-R01 | Blocker  | §5.4, §8, §9, §6     | Storage helpers make test 08 assertion 3 (zero `partner_%` policy helpers) fail.                                        | Modify 08: an exact allow-list of the two helpers plus `ok(exists)`; keep T3-6 for public tables; list 08 in §6.       | all seven                                                                |
| T4-R02 | Blocker  | §5.5, §6, §8         | Test 07 breaks: exact `incomplete` arrays (lines 233, 249), A's submit/resubmit (255, 292), and the cascade after them. | Modify 07: postgres fixture of `uploaded` rows, update arrays, relabel line 280, fix the plan count.                   | structural, comprehension, impl-readiness, zoom-out, design, codebase    |
| T4-R03 | Blocker  | §5.6                 | `partner_max_docs_per_application` was not created by T3.                                                               | M2 inserts all keys (not public); pgTAP checks they exist; one setting name.                                           | all seven                                                                |
| T4-R04 | Blocker  | §5.5, §6             | New error keys must go in the closed `PARTNER_ERROR` in `config.ts`, or they parse as `unknown`.                        | Modify config.ts, index.ts and partner.test.ts.                                                                        | codebase                                                                 |
| T4-R05 | Blocker  | §7                   | Restoring the T3 hooks re-opens submit with no documents; the INSERT policy stays live; clients get 42501.              | Kill switch first; add the onboarding check to finalize and the upload helper; never restore the empty `missing` body. | inventive, structural, impl-readiness, design, comprehension             |
| T4-R06 | Major    | §5.5, §8             | An unguarded `p_key::uuid` raises 22P02 instead of `invalid_item` (07:280).                                             | uuid regex or text compare; false on bad input; test it.                                                               | all seven                                                                |
| T4-R07 | Major    | §5.5 trigger         | Review can flag pending or stale rows.                                                                                  | Targets must be live and `uploaded`; the trigger filters too; comment the cross-table write.                           | structural, comprehension, inventive, zoom-out, design, impl-readiness   |
| T4-R08 | Major    | §5.5 start, G6       | The per-type cap counts `needs_replacement` rows and blocks replacement.                                                | Count only pending (non-stale) and uploaded rows; test 3 + 1 flagged.                                                  | comprehension, inventive, impl-readiness, design, zoom-out, codebase     |
| T4-R09 | Major    | G6, G7, §5.5         | A flagged document can be ignored; finalize deletes every flagged row of the type.                                      | Blocking `replace:<type>` key and/or `p_replaces uuid`; tests.                                                         | comprehension, inventive, impl-readiness, design, zoom-out               |
| T4-R10 | Major    | §5.7, §9 PO-43       | The 16-byte read has no mechanism; `download()` pulls up to 5 MB.                                                       | Signed URL plus `Range: bytes=0-15` fetch with an abort; Step 0 (j); Vitest.                                           | all seven                                                                |
| T4-R11 | Major    | §5.5, §5.6           | One `too_many_files` for three caps; the 30-row total dead-ends with no recovery.                                       | `rate_limited` for the hourly cap; distinct key or DETAIL; size the caps; client pre-check; document recovery.         | all seven                                                                |
| T4-R12 | Major    | §1, §5.4, §5.5, §5.8 | The stale predicate is duplicated about six times and is retroactive.                                                   | One stable helper or `pending_expires_at`; optional lazy sweep.                                                        | structural, inventive, impl-readiness                                    |
| T4-R13 | Major    | §5.5                 | Lock order unstated; finalize, review and discard can deadlock.                                                         | Application first, then document, everywhere; caps under the application lock.                                         | structural, impl-readiness, zoom-out, design, codebase                   |
| T4-R14 | Major    | §5.5, §2             | `incomplete` mixes section, doc and status keys, in no stated order.                                                    | Prefix or fixed order; core constants; no-overlap test; fix the §2 logo text.                                          | structural, codebase, comprehension, zoom-out, inventive, impl-readiness |
| T4-R15 | Major    | §7                   | Between T4 and T5, drafts can't submit; legacy applications have no documents.                                          | State per-environment handling; deploy with T5 or keep onboarding closed.                                              | impl-readiness                                                           |
| T4-R16 | Major    | §5.3, §6             | The e2e purge (`local-db.ts:74-82`) fails on the restrict FK.                                                           | Delete `partner_documents` first; list the file in §6.                                                                 | zoom-out                                                                 |
| T4-R17 | Major    | §5.8, G4             | Storage is bounded per application, not per user (about 13.5 GB per account per month).                                 | Per-user rolling cap with an advisory lock; state the bound; bucket-size monitoring.                                   | design                                                                   |
| T4-R18 | Major    | §5.7, §6             | The server actions have no file, owner or i18n location.                                                                | List them in §6 or move them to T5 with a contract; schema in core; en/hi messages.                                    | codebase                                                                 |
| T4-R19 | Major    | §0, §4, §6           | T3-26 and partner-onboarding.md F4 and line 496 become stale.                                                           | Modify both specs and mark them superseded.                                                                            | codebase, inventive                                                      |
| T4-R20 | Major    | §5.5, §5.7           | A failed check is indistinguishable from a user discard; refusals are not logged.                                       | Discard `reason`; action logs with error key, doc_type and request_id.                                                 | codebase                                                                 |
| T4-R21 | Major    | §5.5, §8             | A retried finalize after success says "upload expired".                                                                 | Idempotent success for an already uploaded row, with no second audit.                                                  | comprehension                                                            |
| T4-R22 | Major    | §1, §5.6             | The client can't see staleness or remaining cap room.                                                                   | `my_partner_documents` read function with `effective_state` and caps left.                                             | comprehension                                                            |
| T4-R23 | Major    | §2, §5.3             | `original_name` can store PAN or Aadhaar numbers and names.                                                             | Drop it, or redact plus a PII comment plus a test.                                                                     | comprehension, design, structural, zoom-out                              |
| T4-R27 | Major    | §5.1, §5.5           | `partner_doc_type_rule` has no return type and can't express the authorisation-letter condition.                        | Define the return type; apply the condition in `missing`; null means not required.                                     | codebase, structural                                                     |
| T4-R24 | Minor    | §5.5, §8             | finalize and discard error keys are ambiguous (`upload_expired` vs `not_editable`).                                     | Give the key for each check.                                                                                           | structural, comprehension, zoom-out, codebase                            |
| T4-R25 | Minor    | §5.3, §5.5           | `declared_size` is never compared.                                                                                      | Compare it in finalize, or drop the column.                                                                            | structural, comprehension, inventive, zoom-out, design                   |
| T4-R26 | Minor    | §3 c, §5.8           | The Step 0 c consequence text is wrong (2 h < 3 h); the real bound is about 5 h.                                        | Reword; optionally a shorter window for minting links.                                                                 | structural, zoom-out                                                     |
| T4-R28 | Minor    | §5.1                 | Doc-type literal parity is kept by convention only.                                                                     | Full-table pgTAP test mirrored in Vitest; "adding a doc type" note.                                                    | structural                                                               |
| T4-R29 | Minor    | §5.3, §5.9           | No column for a future verifier to write to.                                                                            | Record a separate `verification_state` column for the admin task.                                                      | structural                                                               |
| T4-R30 | Minor    | §5.6                 | The retention setting has no reader.                                                                                    | Drop it, or mark it reserved.                                                                                          | structural, comprehension, inventive, zoom-out, design                   |
| T4-R31 | Minor    | §8                   | Storage tests hit the helper, not the policy.                                                                           | Direct inserts under `authenticated`; no UPDATE/DELETE policy check; late-object cases.                                | structural, inventive                                                    |
| T4-R32 | Minor    | §5.4                 | The helpers are exposed as RPCs.                                                                                        | Cross-user false tests; "not an API" comment.                                                                          | structural, inventive                                                    |
| T4-R33 | Minor    | §6                   | Separate M1 migration.                                                                                                  | Keep it for convention and fix the stated reason (C1).                                                                 | structural, comprehension, zoom-out                                      |
| T4-R34 | Minor    | §5.5, §5.6           | Cap operators are ambiguous; the per-type cap is hard-coded.                                                            | `count >= cap` before insert; read the setting.                                                                        | impl-readiness, comprehension, design, codebase                          |
| T4-R35 | Minor    | §5.2, §3             | Bucket insert is not idempotent; hosted, TUS and S3 behaviour unmeasured.                                               | `on conflict do update`; Step 0 on staging; TUS and S3 rows.                                                           | impl-readiness, design                                                   |
| T4-R36 | Minor    | §5.4, §5.5           | Policy names, replace rule and revoke/grant lines are missing.                                                          | Name them and list them, as in T3 §6.11.                                                                               | impl-readiness, codebase                                                 |
| T4-R37 | Minor    | §6                   | `storage.test.ts` expects an empty bucket list.                                                                         | Update the test and the header comment.                                                                                | impl-readiness, codebase                                                 |
| T4-R38 | Minor    | §5.7                 | The UX check doesn't compare with `declared_mime`; per-error handling and kill-switch behaviour unstated.               | Compare; one action per key; finalize checks the switch.                                                               | comprehension, impl-readiness                                            |
| T4-R39 | Minor    | §5.7                 | A bad file costs a row before any check runs.                                                                           | Browser `detectFileType` before start (T5).                                                                            | inventive, zoom-out                                                      |
| T4-R40 | Minor    | §5.5                 | Retries of start create duplicate rows.                                                                                 | Optional `p_client_key` dedupe.                                                                                        | inventive                                                                |
| T4-R41 | Minor    | §5.5, G5             | A pending upload blocks submit for up to 3 h with no way out stated.                                                    | A "Cancel this upload" action calls discard, plus copy.                                                                | comprehension                                                            |
| T4-R42 | Minor    | §5.7, §6             | `detectFileType` location contradicts itself; partner-named wrapper.                                                    | Core only; generic `createSignedUploadUrl`.                                                                            | zoom-out, comprehension                                                  |
| T4-R43 | Minor    | §5.4                 | The SELECT helper may be unnecessary.                                                                                   | Optional inline `exists` (C4).                                                                                         | zoom-out                                                                 |
| T4-R44 | Minor    | §5.3                 | No `set_updated_at` trigger; the FK index is partial.                                                                   | Add the trigger and a plain FK index.                                                                                  | codebase, comprehension                                                  |
| T4-R45 | Minor    | §5.5, §8             | Audit subject unspecified; the 07 allow-list doesn't cover documents.                                                   | `subject_type = 'partner_document'`; extend the allow-list.                                                            | codebase                                                                 |
| T4-R46 | Minor    | §5.2                 | config.toml interaction is unstated.                                                                                    | Bucket defined only in the migration.                                                                                  | comprehension, codebase                                                  |
| T4-R47 | Minor    | §5.1, §5.5           | Logo can have 3 live rows; null metadata has no rule.                                                                   | Per-type max (logo = 1); null metadata gives `upload_missing`.                                                         | design                                                                   |
| T4-R48 | Minor    | §5.8                 | Orphans can't be measured.                                                                                              | A documented read-only diagnostic query.                                                                               | codebase                                                                 |

**Totals:** 5 blocker, 19 major, 24 minor (48 findings after deduplication). Ids R24 and R27 sit out of numeric order because the findings were grouped by severity after numbering.
