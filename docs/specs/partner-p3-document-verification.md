# P3: Verify partner documents one by one

Status: rev 2, approved by the product owner on 2026-12-09. Build in progress. Rev 1 was reviewed by three Goldfish reviewers (verdict "not
ready": 2 blockers, 15 majors, 13 minors; report `egm-review-p3/consolidated_review_report.md`, a working
folder that is not committed). Rev 2 applies every blocker and major and the owner's answers V1-V9 (§10).
Builds on T3/T4 (applications, documents), A2 (review), P1 (shop records), P2 (escalation). Migrations on the
remote are never edited; re-created functions start from their **latest** body (P2 where P2 re-created them).

## 1. Problem (owner, 2026-12-09)

Staff can approve, reject or "ask for changes" on a whole application, but cannot record that a document
was checked. After approval a shop's licences have no verification date, so the partner portal shows
**Pending review**, and the only way to change that is a change request with a new upload.

## 2. Scope

1. **Every partner type, during application review:** staff verify each uploaded document, or reject one
   or several at once (each with its own reason). A reject sends the application back immediately (V1, V5);
   verified documents stay verified.
2. **Approval needs every live document verified** (V2, V6), behind a setting that ships **off** and is
   switched on after the new admin app is deployed (V9, §8).
3. **Editing the details behind a verified document resets its verification** (V7, §3.4).
4. **Shops:** licences created from verified documents start **Verified**. For shops approved before P3,
   staff verify or reject each licence on the shop page; a rejected licence flags the shop (partner sees
   "Needs update", staff get a view and a count), no automatic pause (V3, V8).
5. **Partners are told in-app** (V4): before approval on the registration status and documents pages; after
   approval through portal notices.

Out of scope: email/SMS, malware scanning (D25 stays), clinic and doctor records after approval (they do not
exist yet; this module verifies their documents at application stage).

### 2.1 Documents per type (all are verified, V6)
- **Shop:** `id_proof`, `logo`, `drug_licence`, `shop_registration`, `name_board_photo`, optional
  `gst_certificate`.
- **Clinic:** `id_proof`, `logo`, `clinic_registration_certificate`, `authorisation_letter`, optional
  `gst_certificate`.
- **Independent doctor:** `id_proof`, `logo`, `medical_registration_certificate`,
  `qualification_certificate`, optional `gst_certificate`.
(Source: `partner_doc_type_mimes`, T4 §5.1. Up to 3 live files per type; every live uploaded file counts.)

## 3. Rules

### 3.1 Verified documents
- New nullable column `partner_documents.verified_at`. Partners can read it through the existing own-row
  grant; who verified it is kept in the audit trail only (no staff id on the row).
- **Verified** (one definition, used by every read) = live (`deleted_at is null`), `review_state =
  'uploaded'`, `verified_at is not null`.
- Trigger `partner_documents_verified_rules` (BEFORE UPDATE): `verified_at` may change from null to a value
  only on a live `uploaded` row; may change from a value to null (the §3.4 reset only); may not change from
  one value to another. Existing writers (the review-item trigger that sets `needs_replacement`, finalize
  and discard soft deletes) never touch `verified_at` and keep working; `verified_at` simply stays on rows
  that later become `needs_replacement` or deleted, which are then not "verified" by the definition above.
- A replacement upload is a new row, unverified (T4 unchanged).

### 3.2 Staff functions during review (grant: authenticated)
Common checks, in this order: `not_authenticated`; `not_reviewer` (missing id, wrong type or no
`partner.<type>.decide`: the A2 rule, so ids cannot be probed); `own_application`; input rules; lock the
application row `for update`; application status `submitted` or `under_review` else `invalid_transition`.

- **`admin_verify_partner_document(p_id uuid) returns void`**: the document must be live and `uploaded`
  else `invalid_transition`. Sets `verified_at = now()` (no-op when already verified). Audit
  `partner_document.verified` (`doc_type`).
- **`admin_reject_partner_documents(p_application uuid, p_items jsonb) returns void`**: `p_items` = 1-30
  objects `{document_id, partner_note}` (note 1-500 after trimming, shown to the partner; else
  `invalid_item`); every document live, `uploaded`, of this application, no duplicates (else
  `invalid_item`). Calls the unchanged `review_partner_application(p_application, 'needs_changes', <first
  note>, <items as document review items>)`, which records the decision and the items, marks each document
  `needs_replacement` and moves the application to `needs_changes`. Then one audit
  `partner_document.rejected` per document (`doc_type`). The partner replaces those files and resubmits.
- **`admin_application_documents(p_application uuid) returns table (document_id uuid, doc_type text,
  verified boolean)`**: `partner.<type>.read`; the verification state of live documents. The admin page uses
  it to list unverified documents next to Approve (no rule in React; the database decides).

### 3.3 Approval gate (inside an existing trigger function)
- Setting `partner_require_verified_documents` (int, not public), inserted as **0** by this module (§8).
- `partner_applications_validate()` is re-created (same trigger, latest body plus this block): when
  `new.status = 'approved'` and `old.status in ('submitted', 'under_review')` and the setting is 1, raise
  `documents_unverified` with DETAIL = the doc types that have a live document which is not verified (a
  `needs_replacement` document counts as not verified). No new trigger, so the P1 legacy trigger list and
  the `review_partner_application` md5 stay unchanged. Restores from `suspended` are not gated.

### 3.4 Reset when the details change (V7)
In the same re-created `partner_applications_validate()`, on UPDATE while the status is `draft` or
`needs_changes`, when one of these fields changes, clear `verified_at` of the live documents of the mapped
type (audit `partner_document.verification_reset`, `doc_type`):

| Field (application) | Document type |
|---|---|
| `type_details.drug_licence_number`, `drug_licence_issuing_authority`, `drug_licence_expiry` | `drug_licence` |
| `type_details.clinic_registration_number` | `clinic_registration_certificate` |
| `type_details.medical_registration_number`, `state_medical_council` | `medical_registration_certificate` |
| `type_details.qualifications` | `qualification_certificate` |
| `gstin` | `gst_certificate` |

### 3.5 Shop licences (after approval)
- `partner_create_shop_record` (P1, re-created): a licence copied from a verified source document gets
  `last_verified_at = verified_at`.
- `shop_licences`: new `rejected_at`, `rejection_reason` (both set or both null, reason 1-500).
  `shop_licences_validate` (re-created): validates value columns **only when they change** (so verify/reject
  on legacy copied values never raises `invalid_field`), plus the rejection pair rule.
- **`admin_verify_shop_licence(p_partner uuid, p_kind shop_licence_kind) returns void`** and
  **`admin_reject_shop_licence(p_partner uuid, p_kind shop_licence_kind, p_reason text) returns void`**:
  the order of `admin_record_shop_reverification` (P1): `shop_staff_record(partner, 'decide')` (missing or
  not permitted → `not_found`), `own_record`, reason via `shop_required_reason` (staff minimum, reject only),
  `shop_staff_decisions_cap`, `partner_lock`, suspended → `not_editable`, the licence must have a file
  (source document or current file) else `file_required`.
  - verify: `last_verified_at = now()`, clears `rejected_*`; the record's `last_verified_at` too when the
    profile is approved (P1 rule); audit `shop.licence_verified` (`fields` = [kind]); notice
    `licence_verified` (`{change_kind: kind}`). Repeat = refresh of the date.
  - reject: sets `rejected_*`; event `licence_rejected` (reason) in `partner_record_events`; audit
    `shop.licence_rejected` (`fields`, `ref` = event); notice `licence_rejected` (`{change_kind: kind}`).
    Rejecting again replaces the reason.
  - An approved renewal (`shop_apply_change`, re-created) also clears `rejected_*`.
- Partner reads (`shop_licences_json`, re-created, additive keys): `needs_update` (boolean),
  `rejection_reason` (meant for the partner). Partner VM maps rejected → `needs_update`, otherwise P1.
- `shop_checklist` (re-created): the `documents` step is not done while a licence is rejected.
- Staff: `admin_shop_get` licences gain `rejected_at`, `rejection_reason`, `document_id` (the carried-over
  application document, opened with the existing A2 `openDocument` action) and `file_id`;
  `admin_shop_list` view `licence_needs_update`; `admin_shop_counts` row `licences_needs_update`.
- `shop_staff_decisions_cap` (re-created from P2): adds `shop.licence_verified`, `shop.licence_rejected`.
- `partner_record_events_validate` (re-created from P2): accepts `licence_rejected` (from/to null, reason
  required).

## 4. Errors
`documents_unverified` (approve; DETAIL doc types), `invalid_item` (reject batch), `invalid_transition`,
`not_reviewer`, `own_application`, `file_required`, `not_editable`, `own_record`, `rate_limited`,
`reason_required`, `not_found`. Admin maps them in `features/review/errors.ts` and `features/shops/errors.ts`;
the partner app needs no new keys (partners do not call these functions).

## 5. Database files
- **M1** `20261209130000_p3_enums.sql`: notice kinds `licence_verified`, `licence_rejected`.
- **M2** `20261209130100_p3_data.sql`: `partner_documents.verified_at` + `partner_documents_verified_rules`;
  setting (0); `shop_licences.rejected_*`; re-created `shop_licences_validate`,
  `partner_record_events_validate` (from P2).
- **M3** `20261209130200_p3_functions.sql`: the five new functions (§3.2, §3.5); re-created
  `partner_applications_validate` (gate + reset), `partner_create_shop_record`, `shop_apply_change`,
  `shop_licences_json`, `shop_checklist`, `shop_staff_decisions_cap` (from P2), `admin_shop_get`,
  `admin_shop_list`, `admin_shop_counts` (from P2).
- **M4 (later, own approval)** `…_p3_gate_on.sql`: sets `partner_require_verified_documents = 1` once the
  new admin app is live.
- No new tables; RLS unchanged; `08_function_grants` gains a P3 block (5 functions, authenticated only);
  `docs/rls-matrix.md` updated; `pnpm db:types`.

## 6. Admin app
- Application page, Documents tab: per document **Verified** (icon + text) or **Verify** and a checkbox
  "Reject"; ticking opens a reason field; **Send back with rejected documents** submits the batch. Approve
  panel: when the setting is on and documents are unverified, Approve is replaced by "Verify every document
  first" plus the list from `admin_application_documents` (the database refuses anyway).
- Shop page Licences card: **Verify** / **Reject licence** (reason) per licence, "Verified on …" or "Needs
  update: …", **Open document** for carried-over licences. `/shops` view "Licence needs update", dashboard
  count.
- Files: `features/review/{actions.ts, schema.ts (optional keys), errors.ts}`,
  `features/review/components/{documents-card.tsx, decision-panel.tsx}`, `features/shops/{actions.ts,
  schema.ts (optional keys, enum values), errors.ts}`, `features/shops/components/{shop-cards.tsx,
  shops-card.tsx}`, `config/audit.ts`, `i18n/messages/en.json`.

## 7. Partner app
- Registration documents and status pages: each document shows **Verified**, **Waiting for HCQ to check**,
  or **Needs replacement: <reason>** (existing), icon + text; the page query also selects `verified_at`.
- Shop portal: licence rows **Verified** / **Needs update: <reason>** with "Upload renewed licence"; notices
  `licence_verified` ("Licence verified": "HCQ verified the <field> of <shop>.") and `licence_rejected`
  ("Licence needs an update": "HCQ asked for a renewed <field> for <shop>. Open Documents to see why.").
  Hindi first pass, listed for review.
- Files: `packages/core/src/partner/shop.ts` (optional `needs_update`, `rejection_reason`),
  `portal/data/{types.ts, translate-shop.ts}`, `features/documents/components/document-cards.tsx`, the
  onboarding status page, `i18n/messages/{en,hi}.json`.

## 8. Release order
1. Push M1-M3 (gate off): nothing changes for the deployed apps (new columns and keys are additive;
   deployed apps ignore them; the deployed admin keeps approving as today).
2. Deploy the admin and partner apps (schemas accept the new keys as optional; Verify buttons appear).
3. Push M4 to switch the gate on (separate owner approval).
Rollback: a new migration setting the gate to 0, then restoring earlier function bodies if needed.

## 9. Tests
- **pgTAP `19_document_verification`:** verify (state rules, repeat no-op, wrong type → `not_reviewer`, own
  application, closed statuses); batch reject (1 and 3 documents, bad items, documents of another
  application, sends back with review items and `needs_replacement`); replacement upload unverified; gate off
  then on (DETAIL lists types; restore not gated); reset on each mapped field; carry-over sets
  `last_verified_at`; licence verify/reject, rejection cleared by a renewal and by verify; checklist; legacy
  copied values do not raise; partner reads show `needs_update` and the reason but no staff id; notices;
  cap; grants.
- **Existing tests that change (gate on):** `07_partner_applications.test.sql` verifies its documents before
  approving (as the table owner); the partner journey helper `review()` verifies live documents before an
  `approved` decision (`verifyDocuments()`); P1 legacy file unchanged and green.
- **Admin unit and journeys** J-A9 (verify all five shop documents, approve, the shop's licences show
  Verified), J-A10 (reject two documents in one batch; partner replaces; verify; approve), J-A11 (verify and
  reject a licence on an existing shop; "Licence needs update" view).
- **Partner unit and journey** J-P13 (document states before approval, licence notices after).

## 10. Decisions (owner, 2026-12-09)

| # | Decision |
|---|---|
| V1 | Rejecting documents sends the application back at once |
| V2 | Approval requires every live document verified |
| V3 | Existing shops: staff verify or reject each licence |
| V4 | Partners are told in-app only |
| V5 | Several documents can be rejected in one step, each with its own reason |
| V6 | Every document type is verified (not only licences) |
| V7 | Editing the details behind a verified document resets its verification |
| V8 | A rejected licence flags the shop and is tracked; no automatic pause |
| V9 | The gate ships off and is switched on after the admin app is deployed (default chosen by the developer) |

## 11. Alternatives considered
- A new trigger on `partner_applications` for the gate: rejected, it breaks the P1 legacy trigger list.
- A `verified` value in `partner_document_state`: rejected, many existing functions test `review_state =
  'uploaded'` and would treat verified documents as missing.
- Approve verifies everything: rejected by the owner (V2).

## 12. Review log

| Round | Date | Result |
|---|---|---|
| 1 | 2026-12-09 | Three Goldfish reviewers: not ready (2 blockers, 15 majors). Rev 2 applies them and V5-V9. |
| — | 2026-12-09 | Owner approved rev 2. Build started. |
| — | 2026-12-09 | M1-M3 pushed to xPress, then M4 `20261209140000_p3_gate_on.sql` (owner: no live site yet, so no deploy to wait for). `19_document_verification` now expects the gate on after M4; the admin journey restores the earlier value. |
| — | 2026-12-09 | Built and verified locally (not committed, not pushed). Build notes: (1) one more staff read, `admin_documents_gate_on()`, tells the admin page whether the gate is on (the database still enforces it); internal helpers `partner_document_reviewable`, `shop_licence_decidable`, `shop_licences_staff_json`. (2) The per-document reject control is a toggle button ("Reject: <document>", `aria-pressed`), not a checkbox, so it never shares a name with the decision checklist. (3) Partner notices `licence_verified` / `licence_rejected` are filed under licence notices. (4) `07_partner_applications` and the partner journey `review()` helper verify documents before approving, so both stay green when M4 switches the gate on. Checks: db:test 1202 (incl. 63 in `19_document_verification`; the suite also passes with the gate on, except 19's gate-off checks); admin unit 194, journeys 32; partner unit 230+, journeys 29; root lint, typecheck, test, build; smoke web 121, admin 10, partner 13. |
