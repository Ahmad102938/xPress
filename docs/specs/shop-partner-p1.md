# P1: Shop partner registration, profile upkeep and completion

* **Author:** Ahmad102938 (drafted with Claude Code)
* **Date:** 2026-12-07 (rev 2, after the first independent review; see §22)
* **Status:** Approved by the product owner on 2026-12-08, with every recommendation in §19.2 accepted
  (D1–D17, U1–U8, including the D12 local reset and M8 for D5). Build in progress (§21).
* **Builds on:** T3 applications, T4 documents, A1 staff foundation, A2 review queues, partner portal Seed 1
  (`docs/specs/partner-t3-applications.md`, `partner-t4-documents.md`, `admin-foundation.md`,
  `admin-a2-review-queues.md`, `partner-portal-seed1.md`).

## Terms

| Term | Meaning in this document |
|---|---|
| **HCQ** | HCQ Care Private Limited, the business that runs A-CureXpress. HCQ staff use the admin app. |
| **Shop owner** | The signed-in user who applied for the shop and owns its shop record. |
| **Product owner** | The project lead who approves this spec and answers the open decisions (§19.2). |
| **Database owner role** | The Postgres role that runs migrations. Used only for recovery SQL. |
| **Shop record** | One row in `partners` plus its `shop_profiles` row: HCQ's record of an approved shop. In the partner app its id is the **workspace id** in `/w/<id>/...` URLs. |
| **Seed 1** | The current partner portal screens (`docs/specs/partner-portal-seed1.md`). They show sample data outside production and empty states in production, and their forms do not save. |
| **The P1 brief** | The product owner's request for this phase, dated 2026-12-07, with product decisions P-1 to P-18. It was given in the session and is not stored in the repository; §3 restates each decision. |
| **Later phase** | Any phase after P1 (P2 to P6). What they cover is listed only in §2.2. |
| **D25, F7** | Product Context decision D25 (staff may download partner files before a malware scanner exists, under conditions) and the scanner feature F7. |
| **Effective state** | One value per shop record combining the profile state with the application status (§7.1). |
| **Change request** | A shop owner's proposal to change a reviewed field; HCQ staff approve or reject it (§7.2). |
| **pgTAP, Vitest, Playwright** | The database, unit and browser test tools already in the repository. |

Decision ids: **P-n** are the brief's product decisions; **D-n** and **U-n** in this document are open
decisions (§19.2). Product Context decisions are written "Product Context D25". Migration ids **M1–M7** are
this phase's (§12).

### Brief sections and where they are

| Brief section | Here |
|---|---|
| Summary | §1 |
| Scope, with one Excluded list | §2 |
| Product decisions | §3 |
| Current-state facts | §4 |
| Data model | §6 |
| State machines | §7 |
| Functions | §8 |
| Policies and grants | §9 |
| Settings | §10 |
| Backfill | §11 |
| Migrations, deploy sequence, rollback | §12 |
| Admin changes | §13 |
| Partner changes | §14 |
| Journeys 1–16 | §15 |
| Regression plan | §16 |
| Test plan | §17 |
| UI preservation, with a UI changes table | §18 |
| Risks and open decisions | §19 |
| Identifier appendix | §20 |
| Build tasks P1-T1 to P1-T4 | §21 |

(§5 Approaches is an extra section.)

## Related documents

| Document | Why it matters here |
|---|---|
| `docs/ACureXpress_Product_Context.md` | Hard rules; D1 (shop licence fields, expiry re-check), D2, D9 (configurable checklist, renewal reminders), D25 (staff file access before malware scanning) |
| `docs/SUPABASE.md` | §7 table rules, §8 RLS, §9 append-only, §11 private files (path convention `<owner_id>/<uuid>.<ext>`) |
| `docs/rls-matrix.md` | Updated by P1-T1 |
| `partner-t3-applications.md` | `partner_applications`, `review_partner_application`, PAN/GSTIN write-only, `session_is_recent` |
| `partner-t4-documents.md` | `partner_documents`, bucket `partner-documents`, finalise checks |
| `admin-foundation.md`, `admin-a2-review-queues.md` | `has_permission`, staff caps, audited file open, queue pages |
| `partner-portal-seed1.md` | Portal routes, guard, `PartnerPortalData`, sample and empty sources |

---

## 1. Summary

Today an approved shop lands in a partner portal that shows sample data (outside production) or empty
states (production). Nothing the shop owner enters is saved, and HCQ has no record of the shop beyond its
application.

P1 gives every approved shop a **shop record** and lets the shop owner keep the shop's business profile
complete and current:

1. When HCQ approves a shop application, the shop record is created in the same step. If creating the
   record fails, the approval does not go through. Shops approved before P1 get their record from a
   one-off catch-up step that can safely be run again. Each record gets a reference such as `SHP-7KX2M9`
   (`SHP-` plus 6 letters and digits).
2. The shop owner keeps up to date: display name, shop photo (a logo or a photo of the shop front),
   short description, primary and alternate phone, business email; the verified address; weekly opening
   hours with breaks, special days (dates with different hours, such as festivals) and temporary
   closures; and licence details with renewals.
3. Description, alternate phone, business email and all opening hours save at once and are recorded in
   the audit log. Display name, photo, primary phone, address and licence details need HCQ approval: the
   shop owner sends a **change request**, and HCQ staff approve or reject it.
4. A **checklist** shows what is missing. When the required steps are done, the shop owner can press
   "Submit profile for review". Staff then approve the profile, ask for changes (with a reason), or pause
   it (with a reason). While paused, the shop owner can still edit but cannot submit; staff can resume
   it. "Approved" means HCQ has reviewed the profile. It does not make the shop visible to anyone.
5. Staff get a Shops area in the admin app: profiles, change requests, and a shop page with its history
   from the audit log. Shop owners get in-app notifications when staff decide something.

**What P1 touches that already exists.** In the database, P1 adds new tables, functions and settings. It
also adds two things to existing objects: a trigger on `partner_applications` that creates the shop record
when a shop is approved (if that step fails, the approval fails), and three file-access rules on the
existing private document storage. No existing column, value, policy or function body changes, except the
optional audit-viewer change in decision D5. In the apps, some existing Seed 1 shop wording changes
(§14.6), and a few existing partner and admin files change as listed in §18.3 and §21.

## 2. Scope

### 2.1 In scope

The ten items of the P1 brief: (1) shop record created on approval; (2) business profile; (3) address with
change requests; (4) opening hours; (5) licence tracking with renewals; (6) checklist and profile review;
(7) rules for which edits need HCQ approval; (8) admin pages to manage shops, with audit history;
(9) in-app notifications; (10) real saved data, instead of sample or empty data, on the shop pages of these
items (§14.1).

### 2.2 Excluded

This is the complete list of excluded subjects. Nothing in it gets a column, table, enum value, setting,
route or UI stub in P1, and the rest of this document refers to it instead of naming them.

- **Excluded subjects (all later phases):** anything about medicines (ownership, catalogue, stock or stock
  indicators, availability, prescriptions, dispensing, order handling or coordination, fulfilment, pickup
  points, dispatch, delivery or logistics partners); services offered by a shop; earnings, payouts,
  settlements, tax details, bank details; customer requests or any patient-facing interaction with a
  shop; public listing, public map, search pages for patients, SEO pages, map coordinates, latitude and
  longitude, "location confirmed", geocoding, map providers, PostGIS; ratings and reviews; chains and
  organisation views; staff accounts for a shop; closing, handing over or deleting a shop; erasure;
  expiry automation jobs; email sending; phone OTP.
- **Seed 1 content on in-scope shop pages that P1 hides for real shops** (labelled L1–L5 so later sections
  can refer to them; it stays exactly as it is for sample workspaces and for clinic and doctor
  workspaces):
  - **L1** the dashboard state banner component `ListingBanner` and its `portal.listing*` and
    `portal.status.listing.*` strings (replaced on real shop dashboards by the profile state banner, §14.3);
  - **L2** the profile form's "Services" and "Stock information setting" sections, the map placeholder and
    the "Patient view" preview card;
  - **L3** the shop dashboard's request KPIs, recent customer requests card and earnings snapshot card,
    and the view-model fields behind them: `ShopDashboardVM.kpis`, `ShopDashboardVM.recentRequests`,
    `ShopDashboardVM.earnings`, `ShellSummary.counts`, `ShopProfileVM.services`, `ShopProfileVM.stockMode`,
    `ShopProfileVM.addressConfirmed`;
  - **L4** the checklist steps `services`, `stock` and `payout`;
  - **L5** Seed 1 shop strings that imply patient visibility; §14.6 rewords them and keeps their keys
    (including `portal.shop.hours.previewListing`, `portal.shop.dashboard.liveNote`,
    `portal.restricted.title`, `portal.checklist.address.label`, `portal.shop.profile.descriptionHint`).
- **Seed 1 pages that stay exactly as Seed 1 left them** (sample data outside production, empty state in
  production), for real shops too: `shop/requests`, `shop/services`, `earnings`, `settings`, `help`.
- **(Technical; for engineers.) Existing names that contain an excluded word and are not changed:** the
  Postgres schema `public`, the grant target `PUBLIC`, the `app_settings.is_public` column, the Supabase role
  `service_role`, the consent type `partner_listing`, the application column `requested_capabilities` values,
  the existing `PartnerPortalData` method and type names (`getServices`, `getRequests`, `getEarnings`,
  `ListingState`, the fields `ShellSummary.listing` and `ShopDashboardVM.listing`, `ShopServicesVM`, `EarningsSnapshot`, `NotificationKind` values), the component
  `ListingBanner`, the route segments above, the L1–L5 keys and fields, and SQL `order by`. The
  forbidden-copy test's allow-list (§17.3) is this bullet.
- **(Technical.) Forbidden-copy patterns** used by the §17.3 test, case-insensitive with word boundaries.
  English: `medicine`, `stock`, `inventory`, `dispens`, `deliver`, `pickup`, `dispatch`, `fulfil`, `order`,
  `patients? (can|will) (see|find)`, `visible to`, `listed`, `listing`, `map`, `earning`, `payout`,
  `settlement`. Hindi: `दवा`, `दवाई`, `स्टॉक`, `डिलीवरी`, `ऑर्डर`, `मरीज़ों को दिख`, `सूची में`.

### 2.3 Wording rule

No code, English or Hindi string, or part of this spec may say or imply that a shop sells, stores,
dispenses, delivers or lists medicines, or that a shop is visible to patients. The profile is business
information held by HCQ. §14.6 lists the Seed 1 shop strings that break this rule and how they change; an
automated test that fails if any in-scope app text contains a banned word (§17.3) enforces it.

---

## 3. Product decisions (from the brief; not re-opened)

P-1 to P-18 apply as written. Where this spec interprets a decision, the interpretation is flagged and
listed in §19.2.

| Id | Summary | Where |
|---|---|---|
| P-1 | Record on approval, atomic; several shops per user; backfill | §6.2, §8.1, §11. **Flag: D1** (P1 keeps one live application per user) |
| P-2 | `SHP-` + 6 characters, unambiguous alphabet, random, unique, retry | §6.2, §8.0 `partner_new_reference` |
| P-3 | Shop workspace id = shop record id; old application-id URL redirects only for own shops | §14.2 |
| P-4 | India only; local times in Asia/Kolkata; no time zone columns | §6.4, §8.4 |
| P-5 | Intervals per weekday, special days, temporary closure, one open/closed function | §6.4, §8.3, §8.4 |
| P-6 | Live fields vs reviewed fields; change requests; pending cap | §6.5, §7.2, §8.3, §8.5 |
| P-7 | Address read-only; change request with reason and optional proof file | §6.5, §8.3, §8.5 |
| P-8 | `last_verified_at`; "Verified" with date only when set, else "Registered partner" | §6.2, §8.0 `partner_verified_on`. **Flag: D2** |
| P-9 | Licence details, computed status, renewal by change request | §6.3, §8.3, §8.5 |
| P-10 | Profile states and one effective-state function | §7.1, §8.0 |
| P-11 | Checklist; required steps from `app_settings` | §8.0 `shop_checklist`, §10 |
| P-12 | In-app notifications; licence due soon computed on read | §6.7, §8.7 |
| P-13 | Photo and renewal files reuse the T4 mechanism; scanner gate unchanged | §6.6. **Flag: D4, D17** |
| P-14 | Phone stored and shown; "Verify" shown as Soon | §14.3 |
| P-15 | No hard deletes; FKs restrict; account deletion behaviour | §6, §6.9. **Flag: D3** |
| P-16 | Admin Shops area, existing permission keys, queue counts additive | §8.6, §13. **Flag: D15** |
| P-17 | Real source for in-scope shop methods only; Seed 1 UI kept | §14 |
| P-18 | All new strings in `en` and `hi` | §14.6, §13.5 |

---

## 4. Current state (checked in the repository on 2026-12-07)

Line references are to files in `supabase/migrations/`.

1. **Git.** T1–T5, A1, A2 (its migrations 1–3) and their tests are committed in `cf80051`. Uncommitted in
   the working tree: A2 rev 4 (`20261201090300_partner_review_applicant.sql`,
   `12_partner_applicant.test.sql`), the whole partner portal Seed 1 (`apps/partner/src/portal`,
   `features/{shop,clinic,doctor,shared,portal-shell}`, `app/[locale]/(portal)`), the shared error-feedback
   kit (`packages/ui/src/feedback`) and many edits to admin and partner files. P1 builds on the working
   tree as it stands.
2. **Applications** (`20261127090300`). `partner_applications` holds the details the shop submitted:
   `business_name`, `description` (≤500), `business_mobile` (`^\+91[6-9]\d{9}$`), `business_email`,
   `contact_name`, `contact_designation`, `website`, address (`address_line1`, `address_line2`, `landmark`,
   `city`, `state_code`, `pincode`), `pan`/`gstin` (write-only to every API role; `pan_last4`, `gstin_last4`
   readable), `type_details` jsonb for shops: `shop_kind`, `owner_name`, `drug_licence_number`,
   `drug_licence_issuing_authority`, `drug_licence_expiry` (ISO date), `pharmacist_name`,
   `pharmacist_registration_number`. A unique partial index allows exactly **one non-rejected application
   per user** (`partner_applications_one_active_idx`). Validation is a trigger (errcode `22023`) that raises
   `invalid_field:<column>` without echoing values; it checks trimmed lengths but stores values as given.
   There are no CHECK constraints on that table, so no failing-row detail can leak.
3. **Approval path.** `review_partner_application(uuid, partner_application_status, text, jsonb, text)`
   (current body: `20261201090200`) checks `partner.<type>.decide` before taking the row lock, takes the
   transition from `partner_allowed_transitions` (`approved → suspended`; `suspended → approved` is the
   restore; `suspended → rejected` is allowed), writes `partner_decisions`, audit
   `partner_application.status_changed`, and on `approved` grants the user-wide `partner` role; on
   `suspended` it revokes it. Tests that call it: `07`, `09`, `10`, `11` (`12` inserts approved rows
   directly).
4. **Identity.** `has_role` (partner needs no aal2), `has_permission(text)` (staff session + active role),
   `my_partner_state()` (definer; gate JSON with one application: the active one, else the latest
   rejected), `session_is_recent()` (database recent sign-in check, `app_settings.recent_auth_minutes`,
   default 15).
5. **Seed 1 guard.** `apps/partner/src/portal/guard.ts`: `loadWorkspace(id)` (a `react.cache` keyed by id)
   accepts only `id === my_partner_state().application.id` with status approved, not withdrawn, and the
   partner role; `listWorkspaces()` builds the switcher list from the same application id; `resolve.ts`
   `approvedWorkspaces` and `resolveLanding` do the same. The workspace id is the application id;
   `reference` is the first 8 characters of that id, upper-cased. The guard has no access to the request
   path.
6. **Audit.** `audit_log(actor_id, action ~ '^[a-z_]+\.[a-z_]+$', subject_type, subject_id, metadata)`,
   append-only. Indexes: `actor_id`, `created_at`, `audit_log_actor_action_created_idx (actor_id, action,
   created_at)`, `audit_log_created_id_idx (created_at desc, id desc)`, `audit_log_subject_created_idx
   (subject_id, created_at desc)` (the last three from `20261127090800`). `write_audit` adds `request_id`.
   `admin_audit_page` shows only `staff.%`, `partner_application.%`, `partner_document.%`;
   `audit_metadata_visible` keeps only the keys `roles, role, via, from, to, round, items, withdrawn, fields,
   doc_type, replaced, request_id`. `admin_queue_counts()` returns `(partner_type, status, count,
   oldest_submitted_at)`; its only app caller is `apps/admin/src/features/staff/data.ts` (dashboard).
7. **Settings and staff helpers.** `app_settings(key, int_value, text_value, is_public)`. Existing keys P1
   reuses: `recent_auth_minutes`, `partner_max_uploads_per_hour` (20), `partner_max_uploads_per_day` (60),
   `partner_max_live_docs_per_type` (3), `staff_reason_min_chars` (10), `staff_document_opens_per_hour`
   (120), `partner_view_audit_minutes` (60). Existing helpers P1 reuses: `ist_today()`, `staff_setting(key,
   default)`, `staff_require`, `staff_reason_ok(text)` (trimmed length between `staff_reason_min_chars` and
   **500**; callers raise `reason_required`), `staff_action_cap(actions text[], setting, default)` (counts the
   caller's own audit rows with those actions in the last hour under the per-staff lock; raises
   `rate_limited`), `partner_permission_key(type, verb)`, `partner_doc_type_mimes(type, doc_type)`,
   `partner_onboarding_open()`, `reject_mutation`, `set_updated_at`, `write_audit`.
8. **Files** (`20261127090500`, `20261201090100`). Bucket `partner-documents` (private, 5 MB, PDF/JPEG/PNG).
   `partner_documents` rows belong to an application; uploads are allowed only while the application is
   draft or needs_changes, so they cannot carry files after approval. Up to 3 live documents per type can
   exist. Shop applications must have `logo`, `drug_licence`, `shop_registration` and `name_board_photo`
   documents before submit. Staff open a file through `admin_open_partner_document` (audited; the storage
   policy needs that audit row from the last 2 minutes). `packages/db/src/storage.ts` accepts only paths
   `<uuid>/<uuid>.<ext>` (`PRIVATE_PATH`) in `createPartnerUploadUrl`, `createSignedFileUrl` and
   `readFileHead`. Malware scanning (F7) does not exist; Product Context D25 (waiver W1) lets staff
   download partner documents under stated conditions.
9. **Account deletion** (`20261124092149`). `request_account_deletion()` records intent only; HCQ support
   acts manually. It is called only from the patient site. `partner_applications.owner_user_id`,
   `partner_documents.owner_user_id`, `partner_review_notes.author_id`, `staff_members.user_id` and
   `account_deletion_requests.account_id` are `on delete restrict`, so deleting the auth user of an
   applicant already fails today. `profiles` and `user_roles` cascade; `consents.user_id` is set null.
10. **Notifications.** No notification table, queue or email outbox exists. Auth emails only.
11. **Admin app.** `/queues/[type]` (one generic page for all three types, with `QueueTabs` view tabs) and
    `/queues/[type]/[id]` (A2); nav in `apps/admin/src/config/nav.ts` (items gated by permission,
    highlight by `isCurrentPath`); staff permission keys `dashboard.view`, `partner.shop.read`,
    `partner.shop.decide` (and clinic, doctor, staff, audit, settings keys). Pages call `supabase.rpc(...)`
    from server code with the staff session.
12. **Partner app.** `PartnerPortalData` (`apps/partner/src/portal/data/types.ts`) has one implementation
    per environment: `sampleData` when `isSampleEnv()`, else `emptyData`. The sample strip is rendered by
    the shell for every page in sample mode. Forms call `notConnected()` instead of saving
    (`usePortalForm`, which also freezes its base values on mount). The profile form caps the description
    at 300 characters; the hours editor offers times 00:00–23:30, numbers weekdays 0 (Monday) to 6, and
    allows a break that starts at opening time. Errors from the database are parsed by
    `parsePartnerError` (`packages/core/src/partner/config.ts`) by message text.
13. **Test baseline (2026-12-07, before any change).** Lint, typecheck and unit tests: 20/20 turbo tasks,
    1,096 unit tests passing (core 287, db 98, ui 27, partner 162, admin 140, web 382). pgTAP: 759 run,
    3 failing plus 7 not run in `02_identity` (planned 766); all three are count checks disturbed by rows
    left in the local database by earlier e2e runs (§16.1). Smoke e2e: partner 13, admin 10, web 121,
    all passing. Partner journeys 14/14, admin journeys 20/20, web sign-in e2e 56/56.

---

## 5. Approaches considered

**Where the record is created.**
(a) Replace `review_partner_application` (same signature) so it inserts the record when a shop is approved.
(b) An `AFTER UPDATE OF status` trigger on `partner_applications` that creates the record when a shop row
becomes `approved`.
**Chosen: (b).** The review function has three revisions and four test files behind it; (b) leaves its
body untouched, still runs inside the reviewer's transaction (atomic), and covers the restore
(`suspended → approved`) idempotently. Rejected (a) because every change to that function risks the three
partner types at once. Cost of (b): the coupling is less visible, so the trigger has a comment pointing to
this spec, `review_partner_application` gets a comment pointing to the trigger, and the risk is listed in
§19.1. The trigger inserts one record and calls no other trigger.

**Membership.**
(a) A membership table with only `owner` rows now. (b) No table; one helper `is_partner_member(partner_id,
role)` whose P1 body compares `owner_user_id`.
**Chosen: (b)** (D6). Rejected (a) because each row would duplicate `owner_user_id` and could drift from it.
A later phase replaces the helper body and adds a table without rewriting any function.

**How shop owners and staff read.**
(a) Owner reads through RLS policies on each table (the brief's recommended direction). (b) Owner and staff
reads only through definer functions that check access once at the top; no table privilege for any API
role.
**Chosen: (b)** (D16). Every owner page needs values the shop owner must not read directly (the
application status for the effective state, settings, other users' audit), so the read functions would be
definer functions anyway; keeping table policies as well would create a second, unused path that tests
must keep in step. (b) matches `my_partner_state()` (T3) and every staff read (A1/A2). RLS is still enabled
on every table, with no policies, so direct access is denied and tested.

**Opening hours storage.**
(a) One row per interval, retired and re-inserted on each save. (b) One append-only row per save holding
the week as validated jsonb.
**Chosen: (b).** Rejected (a): every save would leave up to 21 dead rows that nothing reads and need a
growth cap. With (b) nothing is updated or deleted (P-15), a save adds one row, and the current week is the
latest row. The single writer validates the jsonb (P-5 rules); a trigger re-checks the shape.

**Shop files.**
(a) Add post-approval files to `partner_documents`. (b) A new `shop_files` table in the same bucket.
**Chosen: (b).** Rejected (a): the T4 upload policy allows uploads only while the application is draft or
needs_changes, and changing RLS on existing tables is not allowed. (b) reuses the bucket, size and type
limits, upload caps and the audited staff open.

**Shop queue counts.**
(a) Add rows to `admin_queue_counts()` output. (b) A new `admin_shop_counts()` beside it.
**Chosen: (b)** (D15): (a) changes what an existing function returns to its existing caller.

---

## 6. Data model

All objects are new and live in the default schema. Rules for every new table:

- RLS enabled in the creating migration, **no policies**; `revoke all ... from PUBLIC, anon, authenticated,
  service_role`; no table privilege for any API role (§9).
- **No CHECK constraints.** A CHECK failure's detail ("Failing row contains ...") shows the whole row, and
  every P1 table holds user or staff text or sits next to it. Each table instead has one BEFORE INSERT OR
  UPDATE trigger `<table>_validate` that raises `invalid_field:<column>` (errcode `22023`, as
  `partner_applications_validate` does) with no value. Rules written below as "rule" are enforced there.
- Every foreign key is `on delete restrict` (P-15). Columns holding an actor are opaque uuids without a
  foreign key, like `audit_log.actor_id`.
- `created_at` default `now()`; `updated_at` with `set_updated_at` only on tables that are updated.
  Append-only tables get `reject_mutation` for UPDATE and DELETE.

### 6.1 Enums (M1)

| Enum | Values | Meaning |
|---|---|---|
| `partner_profile_state` | `draft`, `in_review`, `changes_requested`, `approved`, `paused` | Profile review state (§7.1) |
| `partner_effective_state` | the five above plus `suspended` | Output of `partner_effective_state()`; `suspended` = the application is not `approved` |
| `shop_licence_kind` | `drug_licence`, `shop_registration` | Licences tracked per shop |
| `shop_change_kind` | `display_name`, `primary_phone`, `logo`, `address`, `drug_licence`, `shop_registration` | Fields that need review |
| `shop_change_status` | `pending`, `approved`, `rejected`, `withdrawn` | Change request state (§7.2) |
| `shop_file_purpose` | `logo`, `licence`, `address_proof` | Why a shop file exists |
| `partner_notification_kind` | `profile_approved`, `profile_changes_requested`, `profile_paused`, `profile_resumed`, `change_approved`, `change_rejected` | In-app notification events |

`shop_files.state` reuses the existing T4 enum `partner_document_state` (`pending_check`, `uploaded`;
P1 never writes `needs_replacement`). No value is added to any existing enum.

### 6.2 `partners` and `partner_record_events` (M2)

**`partners`**: one shop record per approved partner business. P1 creates only shops; clinics and doctors
can use it in their phases.

| Column | Type | Rule |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()`; the shop's workspace id |
| `partner_type` | `partner_type` not null | equals the application's type |
| `application_id` | uuid not null unique | FK `partner_applications(id)` |
| `owner_user_id` | uuid not null | FK `auth.users(id)` |
| `reference` | text not null unique | rule `^[A-Z]{3}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$` (no 0, O, 1, I, L) |
| `profile_state` | `partner_profile_state` not null default `draft` | changed only by §7.1 functions |
| `state_before_pause` | `partner_profile_state` null | rule: set exactly when `profile_state = 'paused'`, never `paused` itself |
| `state_reason` | text null | latest staff reason shown to the shop owner (changes requested, paused); ≤500 |
| `state_changed_at` | timestamptz not null default now() | sort key for admin lists |
| `submitted_at` | timestamptz null | last submit by the shop owner |
| `last_verified_at` | timestamptz null | P-8; shown only through `partner_verified_on` (§8.0) |
| `created_at`, `updated_at` | timestamptz | |

The validate trigger also rejects any UPDATE that changes `id`, `partner_type`, `application_id`,
`owner_user_id` or `reference` (`invalid_field:<column>`). Indexes: `owner_user_id`; `(profile_state,
state_changed_at, id)`.

**`partner_record_events`** (append-only): the reason-bearing history of profile decisions. Columns `id`,
`partner_id` FK, `kind` text (rule: `state_changed` or `reverified`), `from_state`, `to_state`
(`partner_profile_state`, null for `reverified`), `actor_id` uuid, `reason` text null (≤500; required where
§7.1 says so), `created_at`. Index `(partner_id, created_at desc)`.

### 6.3 Shop profile and licences (M3)

**`shop_profiles`**: one row per shop record, PK `partner_id` (FK `partners`).

| Column | Rule on UPDATE (§8.1 explains INSERT) |
|---|---|
| `display_name` text not null | 2–120 characters after trimming |
| `description` text null | ≤500 |
| `primary_phone` text not null | `^\+91[6-9]\d{9}$` |
| `alternate_phone` text null | same pattern |
| `business_email` text null | ≤254, same pattern as `partner_applications_validate` |
| `logo_file_id` uuid null | FK `shop_files`; purpose `logo`, same shop |
| `address_line1` text not null | 3–120 |
| `address_line2`, `landmark` text null | ≤120 |
| `city` text not null | 2–60 |
| `state_code` text not null | one of the 36 codes in `partner_applications_validate` |
| `pincode` text not null | `^[1-9]\d{5}$` |
| `created_at`, `updated_at` | |

The INSERT path (only `partner_create_shop_record`) normalises values and skips these rules (§8.1). Index
`(lower(display_name) text_pattern_ops)` for admin search.

**`shop_licences`**: `id`, `partner_id` FK, `kind shop_licence_kind`, `number` (3–60, null),
`issuing_authority` (2–120, null), `issued_on` date null (≤ today), `expires_on` date null (after
`issued_on` when both are set), `last_verified_at` timestamptz null, `source_document_id` uuid null (FK
`partner_documents`: the application scan), `current_file_id` uuid null (FK `shop_files`: the latest
approved renewal scan), `created_at`, `updated_at`. Unique `(partner_id, kind)`; index `(expires_on,
partner_id)` for the admin expiry views.

Licence status is never stored (§8.0 `shop_licence_status`).

### 6.4 Opening hours (M3)

Times are local times of day in Asia/Kolkata (P-4), strings `HH:MM` on a 30-minute grid, `opens` inclusive,
`closes` exclusive, `24:00` allowed as a close only. An interval never crosses midnight (P-5: close after
open); a shop open past midnight enters two intervals (Friday 20:00–24:00, Saturday 00:00–02:00). A
special day replaces the whole date, including any after-midnight interval of that date.

**`shop_hours_versions`** (append-only): `id`, `partner_id` FK, `week` jsonb, `created_by` uuid,
`created_at`. The current week is the row with the latest `(created_at, id)`; index `(partner_id,
created_at desc, id desc)`. `week` shape (rule, checked by the validate trigger and by the writer):

```json
{"1": [["09:00","13:00"], ["16:00","21:00"]], "2": [...], "3": [], "4": [], "5": [], "6": [], "7": []}
```

Keys `"1"`–`"7"` (ISO weekday, 1 = Monday) all present; each value an array of at most
`shop_max_intervals_per_day` intervals; each interval two valid times with open < close; intervals sorted
and not overlapping (`next.open >= prev.close`). An empty array = closed that weekday. A shop with no row
has no hours (checklist step not done; open state `closed`).

**`shop_special_days`**: `id`, `partner_id` FK, `on_date` date, `label` text (1–60), `closed` boolean,
`intervals` jsonb (same interval rules as one weekday; empty when `closed`, 1..max when not),
`created_by`, `created_at`, `removed_at` timestamptz null, `removed_by` uuid null. A save of an existing
day marks the old row removed and inserts a new one; nothing else is updated. Unique partial
`(partner_id, on_date) where removed_at is null`; index `(partner_id, on_date) where removed_at is null`.

**`shop_temporary_closures`**: `id`, `partner_id` FK, `starts_on` date, `ends_on` date null (null = until
the shop owner reopens), `note` (≤200, null), `created_by`, `created_at`, `ended_at` timestamptz null,
`ended_by` uuid null. Rule: `ends_on` null or ≥ `starts_on`. A closure is **current or scheduled** when
`ended_at is null and (ends_on is null or ends_on >= ist_today())`; the writers keep at most one such row
per shop (checked under the partner lock; a lapsed row with `ended_at` null is past and ignored).

### 6.5 Change requests (M3)

**`shop_change_requests`**

| Column | Type | Rule |
|---|---|---|
| `id` | uuid PK | |
| `partner_id` | uuid not null | FK `partners` |
| `kind` | `shop_change_kind` not null | |
| `proposed` | jsonb not null | shape per kind (below) |
| `previous` | jsonb null | the replaced values, written at approval |
| `file_id` | uuid null | FK `shop_files`; required for `logo`, `drug_licence`, `shop_registration`; optional for `address`; none otherwise |
| `owner_reason` | text not null | 1–500 |
| `status` | `shop_change_status` not null default `pending` | |
| `created_by` | uuid not null | |
| `decided_by`, `decided_at` | uuid, timestamptz | set on approve or reject |
| `decision_reason` | text null | ≤500; required for `rejected` |
| `withdrawn_at` | timestamptz null | |
| `created_at`, `updated_at` | | |

Rules: `pending` exactly when `decided_at` and `withdrawn_at` are both null; `withdrawn` needs
`withdrawn_at`; `rejected` needs `decision_reason`. A second trigger `shop_change_requests_freeze` rejects
any UPDATE of a row whose stored status is not `pending` (`invalid_transition`). Unique partial
`(partner_id, kind) where status = 'pending'` (one open request per field). Indexes `(status, created_at,
id)`, `(partner_id, created_at desc)`, `(status, decided_at desc, id) where status <> 'pending'`.

`proposed` shapes (all keys present; extra keys rejected):

| Kind | Shape | Notes |
|---|---|---|
| `display_name` | `{display_name}` | §6.3 rule |
| `primary_phone` | `{primary_phone}` | §6.3 rule |
| `logo` | `{}` | the file is the value |
| `address` | `{address_line1, address_line2, landmark, city, state_code, pincode}` | §6.3 rules; null for optional lines |
| `drug_licence` | `{number, issuing_authority, issued_on, expires_on}` | `number`, `issuing_authority`, `expires_on` required; `expires_on > ist_today()` |
| `shop_registration` | `{number, issuing_authority, issued_on, expires_on}` | each may be null ("not recorded"); if `expires_on` is set it must be after today |

The panel pre-fills every key with the current value, so a request states the full new set; null means
"not recorded".

### 6.6 Shop files (M3)

**`shop_files`**: like `partner_documents`, but owned by a shop record: `id`, `partner_id` FK,
`owner_user_id` FK `auth.users`, `purpose shop_file_purpose`, `storage_path` text unique
(`<owner_user_id>/<id>.<ext>`, the existing `docs/SUPABASE.md` §11 convention accepted by
`packages/db/src/storage.ts`), `declared_mime` (`logo`: JPEG or PNG; `licence`, `address_proof`: PDF, JPEG or
PNG, the same lists `partner_doc_type_mimes` returns for shop `logo` and `drug_licence`), `declared_size`
(1–5,242,880), `size_bytes`, `object_version` text null, `state partner_document_state`,
`pending_expires_at`, `uploaded_at`, `source_document_id` uuid null (FK `partner_documents`; set only for the
carried-over application logo, §8.1), `deleted_at`, `created_at`, `updated_at`. Indexes `(partner_id,
purpose)`, `(owner_user_id, created_at)`. The client file name is never stored.

T4 paths and shop-file paths have the same shape, but each policy helper looks the path up in its own
table, and both ids are uuids, so a T4 helper never matches a shop file and a shop-file helper never
matches a T4 document. The one shared object, the carried-over logo, is readable by its owner under both
and by staff only after an audited open under either.

Storage: same private bucket `partner-documents`. Three new policies on `storage.objects`, each with
`bucket_id = 'partner-documents'` and a helper (§8.0):

- `shop_files_upload_own` (insert): `shop_file_upload_allowed(name)`.
- `shop_files_read_own` (select): `shop_file_readable(name)`.
- `shop_files_read_staff` (select): `shop_file_staff_readable(name)`.

`finalize_shop_file` checks the stored object's MIME type and size from `storage.objects` metadata, as T4
does, and stores `size_bytes` and the object's `version`. Anything that later relies on the file
(`shop_apply_change`, `admin_open_shop_file`) re-reads `storage.objects` and raises `stale_request` (apply)
or `invalid_file` (open) when the version or size changed. This closes the gap where a signed upload token
issued before finalising could replace the bytes afterwards. The malware-scanner gate is unchanged (D4).

### 6.7 Notifications (M4)

**`partner_notifications`**: `id`, `user_id` FK `auth.users`, `partner_id` FK `partners`, `kind
partner_notification_kind`, `params` jsonb (rule: an object of at most 512 bytes whose only key is
`change_kind`, a `shop_change_kind` value), `read_at` timestamptz null, `created_at`. Index `(user_id,
partner_id, created_at desc)`. Rows are never deleted. Reads return the latest 50.

The row holds no text: titles and bodies come from `en`/`hi` messages using `kind`, `params` and the
shop's display name read at render time. A later email outbox can read these rows without changing what a
row means.

### 6.8 Settings

All new settings are listed in §10 and inserted by M2.

### 6.9 References to users and account deletion (P-15, D3)

Today a deletion request only records intent, and deleting the auth user already fails because
`partner_applications.owner_user_id` is `on delete restrict`. P1 keeps that: every new reference to a user
is `on delete restrict` (`partners.owner_user_id`, `shop_files.owner_user_id`,
`partner_notifications.user_id`).

Proposed behaviour (D3): no change to `request_account_deletion` or the patient site. The shop record is
neither orphaned nor deleted. Staff see "Owner asked to delete their account" on the shop page
(`admin_shop_get.owner_deletion_requested`) and handle it under HCQ's retention rule, which is still a
`TODO_HCQ` placeholder in the product context. Ending a shop record belongs to a later phase (§2.2).

---

## 7. State machines

### 7.1 Profile state (`partners.profile_state`)

| From | To | Actor | Function | Reason | Notification |
|---|---|---|---|---|---|
| (none) | `draft` | reviewer (approval) or migration (backfill) | §8.1 | — | — |
| `draft`, `changes_requested` | `in_review` | shop owner | `submit_shop_profile` | — | — |
| `in_review` | `approved` | staff (`partner.shop.decide`) | `admin_decide_shop_profile('approve')` | optional | `profile_approved` |
| `in_review` | `changes_requested` | staff | `admin_decide_shop_profile('request_changes')` | required | `profile_changes_requested` |
| `draft`, `in_review`, `changes_requested`, `approved` | `paused` | staff | `admin_decide_shop_profile('pause')` | required | `profile_paused` |
| `paused` | `state_before_pause` | staff | `admin_decide_shop_profile('resume')` | required | `profile_resumed` |

Every other pair raises `invalid_transition`. Submit and approve both require every required checklist
step to be done (`checklist_incomplete`), so a licence that expired during review blocks approval. Approve
sets `last_verified_at = now()` (D2). Staff decisions need the effective state not to be `suspended`
(`not_editable`). Each change writes one `partner_record_events` row and one audit row
`shop.profile_state_changed` (`from`, `to`, `ref` = the event id). Edits by the shop owner never change the
state: an approved profile stays approved while change requests go through their own review.

**Effective state.** `partner_effective_state(p)` returns `suspended` when the application's status is not
`approved` (suspended, or rejected after suspension); otherwise the profile state. It is the only place the
two statuses are combined. For the shop owner a `suspended` record is the same as a missing one: owner
functions raise `not_found`, the guard returns not found, and the landing resolver skips it. The gate
already sends a user with no active approved application to `/onboarding/status` (no change to the gate).

**"Verified".** `partner_verified_on(p)` returns `last_verified_at` (as an IST date) only when `profile_state
= 'approved'`, else null. Every read returns this value, never the raw column, so every screen follows one
rule: "Verified on <date>" when not null, else "Registered partner".

### 7.2 Change request (`shop_change_requests.status`)

| From | To | Actor | Function | Reason |
|---|---|---|---|---|
| (none) | `pending` | shop owner | `request_shop_change` | owner reason required |
| `pending` | `approved` | staff | `admin_decide_shop_change('approve')` | optional |
| `pending` | `rejected` | staff | `admin_decide_shop_change('reject')` | required |
| `pending` | `withdrawn` | shop owner | `withdraw_shop_change` | the withdrawal is recorded (`withdrawn_at`, audit actor) |

Approved, rejected and withdrawn are final (`shop_change_requests_freeze`). A second decision raises
`already_decided` (the request row is locked and re-read after the partner lock). A paused profile still
accepts change requests and decisions; a suspended one accepts neither. Staff may approve a profile while
change requests are open; the requests continue on their own.

### 7.3 Licence status

Computed only (§8.0): `valid → due_soon → expired` as dates pass; an approved renewal moves it back. No job
runs. An expired licence does not pause the profile. Staff see a red "Licence expired" badge (icon and
text) on the shop list and page and can filter "Licence expired" and "Licence due soon" (§13.2). The shop
owner sees the licence status and the `documents` checklist step not done; when that step is required
(`shop_checklist_required_documents = 1`, the default) the shop owner cannot submit and staff cannot approve.

---

## 8. Functions

Rules for every function:

- `security definer`, `set search_path = ''`, fully qualified names.
- `revoke execute ... from PUBLIC, anon, authenticated, service_role`, then the grant in the "Grant"
  column. "auth" means authenticated. Internal functions have no grant.
- Errors are `raise exception '<key>' using errcode = 'P0001'`. They never include a value. Validate
  triggers use `22023` (§6). The apps parse both by message text (`parsePartnerError`).
- **Owner functions.** The access check comes first and takes no lock: signed in (`not_authenticated`);
  `is_partner_member(p, 'owner')` and effective state not `suspended`, else `not_found`. A missing id,
  another user's id and a suspended record all look the same.
  - Writes then take `partner_lock(p)`, re-read the state, and run their own checks.
  - Functions given a child id (`withdraw_shop_change`, `finalize_shop_file`, `discard_shop_file`) first
    look up the child's partner without a lock, run the access check, lock the partner, then lock and
    re-read the child.
- **Staff functions.**
  - Read functions check `has_permission(partner_permission_key(p.partner_type, 'read'))`.
  - Decision functions check `has_permission(partner_permission_key(p.partner_type, 'decide'))`.
  - A missing id, or one the caller may not see, raises `not_found`, as A2 does. List and count functions
    that take no id call `staff_require('partner.shop.read')` (`not_authorised`).
  - The permission check runs before any row lock, as in `review_partner_application`.

### 8.0 Helpers (all internal unless a grant is shown)

| Function | Grant | Migration | Behaviour |
|---|---|---|---|
| `is_partner_member(p_partner uuid, p_role text) returns boolean` stable | none | M2 | P1 body: `p_role = 'owner'` and the caller is `owner_user_id`. A later phase replaces the body. |
| `partner_new_reference(p_type partner_type) returns text` volatile | none | M2 | Prefix `SHP` for shops (`invalid_input` for other types in P1). Builds 6 characters from the bytes of `uuid_send(gen_random_uuid())`, skipping the fixed version and variant bytes. Rejection sampling: a byte ≥ 248 is skipped, otherwise `byte % 31` indexes the 31-character alphabet. If one uuid runs out of bytes, another is drawn. No extension needed. |
| `partner_insert_with_reference(...)` | none | M2 | Inserts a `partners` row, retrying up to 5 times on `unique_violation` of the reference; then raises `reference_unavailable`. With 10k shops among 887 million possible references, a retry is expected about once in 90,000 inserts. |
| `partner_lock(p_partner) returns partners` volatile | none | M2 | `select ... for update`. Every write locks the `partners` row before any other row. |
| `partner_effective_state(p_partner) returns partner_effective_state` stable | none | M2 | §7.1 |
| `partner_verified_on(p_partner) returns date` stable | none | M2 | §7.1 |
| `shop_licence_status(p_expires_on date) returns text` stable | none | M3 | `expired` when `expires_on <= ist_today()` (same boundary as the T3 submit check); `due_soon` when `expires_on <= ist_today() + shop_licence_reminder_days`; otherwise `valid`. Null expiry gives `valid`, and the UI says "No expiry date recorded". |
| `shop_checklist(p_partner) returns jsonb` stable | none | M5 | Array of `{key, done, required}` (key list below). `required` comes from `shop_checklist_required_<key>`. `address` is always required and always done. |
| `shop_owner_write_cap(p_partner)` volatile | none | M5 | Counts `audit_log` rows from the last hour with `subject_id = p_partner`, `actor_id = auth.uid()` and an action in the §8.3 owner-write set (served by `audit_log_subject_created_idx`). Raises `rate_limited` at `shop_owner_writes_per_hour`. Runs under the partner lock. |
| `shop_file_upload_allowed(p_name text) returns boolean` stable | auth (storage policy) | M3 | A `shop_files` row with this `storage_path` exists: owned by the caller, `pending_check`, not deleted, not expired, of a shop whose effective state is not `suspended`. `partner_onboarding_open()` is deliberately not checked: it closes new applications, not upkeep of approved shops. |
| `shop_file_readable(p_name text) returns boolean` stable | auth (storage policy) | M3 | A live row with this path owned by the caller. |
| `shop_file_staff_readable(p_name text) returns boolean` stable | auth (storage policy) | M6 | Uploaded, not deleted, the caller has `partner.shop.read`, and the caller wrote `shop_file.opened` for that file within the last 2 minutes (the A2 gate). |

**Checklist keys.**

| Key | Done when |
|---|---|
| `shop_profile` | `display_name` and `primary_phone` pass the §6.3 rules |
| `address` | always done (the verified address) |
| `hours` | the current week has at least one interval |
| `documents` | every licence row has a `source_document_id` or a `current_file_id`, and no licence is `expired` |
| `photo` | `logo_file_id` is set |

### 8.1 Creation and backfill (M7)

| Function | Grant | Behaviour |
|---|---|---|
| `partner_create_shop_record(p_application uuid, p_via text) returns uuid` | none | Idempotent: returns the existing record id if there is one. Requires a shop application with status `approved`, else raises `invalid_input` (a structural error). Inserts `partners` (state `draft`), `shop_profiles`, two `shop_licences` rows and, when the application has one, a `shop_files` logo row. Writes audit `shop.created` (`via` = `approval` or `backfill`). The actor is `auth.uid()`: the reviewer for an approval, null for the backfill. |
| trigger `partner_applications_create_shop` | — | AFTER UPDATE OF status on `partner_applications`, FOR EACH ROW, WHEN `new.status = 'approved' and new.partner_type = 'shop' and old.status is distinct from new.status`. Calls `partner_create_shop_record(new.id, 'approval')` inside the reviewer's transaction. |
| `partner_backfill_shop_records() returns integer` | none | Run by M7, and later only by the database owner role for recovery. Creates a record for every approved shop application that has none. Changes no application. Returns the count; a second run returns 0. |

**What is copied, and how.** The creator copies values the application already holds, which HCQ has
reviewed. It normalises each one: trim it, and in names and address lines collapse runs of whitespace. It
does not run the owner-write rules, because `shop_profiles_validate` checks UPDATE only. So creation never
fails on data. A copied value that would fail an owner-write rule leaves its checklist step not done
(`shop_profile`), and the shop owner fixes it with a change request. The trigger and the backfill follow
this same rule; only a structural error stops them.

| Target | Source |
|---|---|
| `display_name` | `business_name` |
| `description` | `description` (≤500 in both) |
| `primary_phone` | `business_mobile` |
| `business_email` | `business_email` |
| Address columns | the address columns |
| `drug_licence` row | `number` ← `type_details.drug_licence_number`; `issuing_authority` ← `type_details.drug_licence_issuing_authority`; `expires_on` ← `type_details.drug_licence_expiry` |
| `shop_registration` row | nothing (all null) |
| `source_document_id` for each licence | the application's live document of that type (`deleted_at` null, state `uploaded`), latest `uploaded_at`, ties broken by `id` desc |
| Shop photo (D17) | the application's live `logo` document, chosen the same way. A `shop_files` row (purpose `logo`, state `uploaded`, same `storage_path`, `source_document_id` set, `object_version` read from `storage.objects`) and `logo_file_id`. No bytes are copied. |

Nothing else is copied: no PAN, GSTIN, owner name, pharmacist data or contact person (D7).

Audit sequence inside one approval: `shop.created` is written by the trigger during the UPDATE, so it comes
before `partner_application.status_changed` and `role.granted`. Tests must not depend on the sequence of
these three rows.

### 8.2 Owner reads (M5; grant: auth)

Each returns one jsonb value (or a table) in the shape below. Dates are ISO `YYYY-MM-DD` in IST; timestamps
are ISO with offset. `?` means the value may be null. All keys are always present.

```ts
// my_partner_workspaces() returns table
{ workspace_id: uuid, partner_type: 'shop', application_id: uuid, display_name: text,
  reference: text, effective_state: partner_effective_state }      // includes suspended rows; callers skip them

// my_shop_shell(p_partner) -> jsonb
{ effective_state: string, display_name: string, reference: string, unread: number }  // unread excludes the computed licence item

// my_shop_dashboard(p_partner) -> jsonb
{ effective_state: string, state_reason?: string, verified_on?: date, submitted_at?: timestamp,
  checklist: { key: string, done: boolean, required: boolean }[],
  can_submit: boolean,
  today: { is_open: boolean, source: 'temporary_closure'|'special_day'|'weekly'|'none',
           intervals: [time, time][], closure?: { starts_on: date, ends_on?: date } },
  licences: Licence[],
  notifications: Notification[] }                                   // latest 3, computed licence item first when present

// my_shop_profile(p_partner) -> jsonb
{ effective_state: string, state_reason?: string, verified_on?: date, reference: string,
  display_name: string, description?: string, primary_phone: string, alternate_phone?: string,
  business_email?: string,
  logo?: { file_id: uuid, state: 'pending_check'|'uploaded' },
  address: { address_line1: string, address_line2?: string, landmark?: string, city: string,
             state_code: string, pincode: string },
  licences: Licence[],
  changes: { kind: shop_change_kind,
             open?: { id: uuid, proposed: object, created_at: timestamp, file?: { file_id: uuid } },
             last_decided?: { status: 'approved'|'rejected'|'withdrawn', decision_reason?: string,
                              decided_at: timestamp } }[],                   // one entry per kind, all six kinds
  gstin_last4?: string,
  agreement: { version?: string, signed_on?: date },               // the caller's own partner_agreement consent
  limits: { max_pending_changes: number } }

// my_shop_hours(p_partner) -> jsonb
{ effective_state: string,
  week?: { "1": [time,time][], ..., "7": [time,time][] },           // null when never saved
  special_days: { id: uuid, on_date: date, label: string, closed: boolean, intervals: [time,time][] }[],  // today onward, by date
  closure?: { id: uuid, starts_on: date, ends_on?: date, note?: string },   // the current or scheduled one
  open_now: { is_open: boolean, source: string },
  limits: { max_intervals_per_day: number, max_special_days: number, horizon_days: number } }

// my_partner_notifications(p_partner) returns table, latest 50
{ id?: uuid, kind: partner_notification_kind | 'licence_due', params: object,
  read_at?: timestamp, created_at: timestamp }    // one computed licence_due row (id null) when any licence is due_soon or expired

// shared shapes
Licence = { kind: shop_licence_kind, number?: string, issuing_authority?: string, issued_on?: date,
            expires_on?: date, status: 'valid'|'due_soon'|'expired', last_verified_on?: date,
            has_file: boolean, file_state?: 'pending_check'|'uploaded' }
Notification = { id?: uuid, kind: string, params: object, read_at?: timestamp, created_at: timestamp }
```

### 8.3 Owner writes (M5; grant: auth)

The access check and lock sequence are in the §8 intro. After them, every write in this table also:
- calls `shop_owner_write_cap` (except `mark_partner_notifications_read`);
- runs its own checks;
- writes;
- writes audit with field names only.

The set of owner-write audit actions counted by the cap: `shop.details_updated`, `shop.hours_saved`,
`shop.special_day_saved`, `shop.special_day_removed`, `shop.closure_set`, `shop.closure_ended`,
`shop_change.requested`, `shop_change.withdrawn`. File uploads are not counted here: the upload caps of
`start_shop_file` cover them (T1 build note).

| Function | Checks and limits | Audit |
|---|---|---|
| `update_shop_details(p_partner, p_description text, p_alternate_phone text, p_business_email text)` | Live fields (P-6). §6.3 rules; `''` or null clears an optional field. A call that changes nothing returns without writing or counting. | `shop.details_updated` `fields` |
| `save_shop_hours(p_partner, p_week jsonb, p_closure jsonb)` | Saves the sticky-bar part of the hours page in one transaction. `p_week`: the §6.4 shape, or null for no change. If the week equals the current one, no row is written. `p_closure`: null for no change; `{"on": false}` ends the current or scheduled closure; `{"on": true, "starts_on", "ends_on", "note"}` sets one (rules as `set_shop_closure`). | `shop.hours_saved` (`fields` = `week` and/or `closure`) |
| `save_shop_special_day(p_partner, p_id uuid, p_date date, p_label text, p_closed boolean, p_intervals jsonb)` | `p_id` null = new; otherwise the live row it replaces, which must belong to the shop. `ist_today() <= p_date <= ist_today() + shop_special_day_horizon_days`. Label 1–60. Closed means no intervals; open means 1 to max intervals (§6.4 rules). At most `shop_max_special_days` live days from today onward (`limit_reached`). Another live row on the same date raises `already_pending`. | `shop.special_day_saved`, `ref` = new row id |
| `remove_shop_special_day(p_partner, p_id)` | Live row of this shop. Sets `removed_at`, `removed_by`. | `shop.special_day_removed`, `ref` |
| `set_shop_closure(p_partner, p_starts_on date, p_ends_on date, p_note text)` | `p_starts_on >= ist_today()`, unless it equals the `starts_on` of the current closure being replaced (editing a closure that began earlier keeps its start). `p_ends_on` null or ≥ start. Note ≤200. Ends any current or scheduled row first (`ended_at`, `ended_by`). | `shop.closure_set`, `ref` |
| `end_shop_closure(p_partner)` | A current or scheduled row exists, else `not_found`. Sets `ended_at`, `ended_by`. | `shop.closure_ended`, `ref` |
| `start_shop_file(p_partner, p_purpose, p_mime, p_size) returns jsonb {id, storage_path, pending_expires_at}` | MIME allowed for the purpose (`invalid_file`); size 1 byte to 5 MB (`invalid_file`). Upload caps `partner_max_uploads_per_hour` and `partner_max_uploads_per_day`, counted over the caller's `shop_files` rows (`rate_limited`). At most 3 live pending files per purpose (`too_many_files`). | `shop_file.upload_started` `doc_type` |
| `finalize_shop_file(p_id)` | Caller's pending row, not expired (`upload_expired`). The object exists (`upload_missing`) with the declared MIME and a size within limits (`invalid_file`). Stores `size_bytes` and `object_version`. Idempotent once uploaded. | `shop_file.uploaded` `doc_type` |
| `discard_shop_file(p_id)` | Caller's row, not used by an open or approved request and not the current logo or licence file (`not_editable`). Sets `deleted_at`. Used when the app's 16-byte type check fails after finalising, and when a pending upload is abandoned. | `shop_file.discarded` `doc_type` |
| `request_shop_change(p_partner, p_kind, p_proposed jsonb, p_reason text, p_file uuid) returns uuid` | `session_is_recent()`, else `reauth_required`. `proposed` shape and values valid for the kind (`invalid_field:<key>`, `invalid_input`). Must differ from the current values (`no_change`). File rules (`file_required`, `invalid_file`): `logo` needs an uploaded `logo` file; licence kinds need an uploaded `licence` file; `address` may have an `address_proof` file. The file must belong to this shop and not be attached to another open request. Reason 1–500 (`reason_required`). Pending count below `shop_max_pending_changes` (`too_many_pending`). A second open request for the same kind gives `already_pending` (unique index, caught). | `shop_change.requested` `fields` = [kind], `ref` = request id |
| `withdraw_shop_change(p_id)` | Request of a shop the caller owns. Status `pending`, else `already_decided`. | `shop_change.withdrawn` `fields`, `ref` |
| `submit_shop_profile(p_partner)` | Effective state `draft` or `changes_requested`. `in_review` returns silently (no-op); any other state raises `invalid_transition`. Every required checklist step must be done, else `checklist_incomplete`, with DETAIL = comma-separated step keys (no values). | `shop.profile_state_changed` `from`, `to`, `ref` |
| `mark_partner_notifications_read(p_partner, p_ids uuid[] default null)` | Null marks all unread rows of this shop for the caller. The computed licence item has no id and is never marked. | none (not an audited event) |

The app reads `checklist_incomplete` DETAIL from the supabase-js error's `details` field and shows the
named steps.

### 8.4 Open or closed (`shop_open_state(p_partner, p_at timestamptz)`, M5, internal)

`local := p_at at time zone 'Asia/Kolkata'`, `d := local::date`, `t := local::time`. Precedence, first match
wins:

1. **Temporary closure.** A closure with `starts_on <= d`, `ends_on is null or ends_on >= d`, and
   `ended_at is null or ended_at > p_at` → closed, source `temporary_closure`.
2. **Special day.** A live special day on `d` → closed if `closed`; otherwise open if some interval has
   `opens <= t < closes`. Source `special_day`.
3. **Weekly.** Open if an interval of the week for `extract(isodow from d)` has `opens <= t < closes`.
   Source `weekly`. With no saved week the result is closed, source `none`.

Weekly and special-day answers use the current week (the latest version) and live special days, so a
question about a past instant is answered with today's configuration. Boundary cases covered by tests:
- exactly `opens` (open);
- exactly `closes` (closed);
- `23:59:59` with close `24:00` (open);
- `00:00` the next day (that day's rules);
- a break gap;
- a special day overriding the weekly hours, including the after-midnight interval of its date;
- a closure overriding a special day;
- an open-ended closure;
- a closure ended earlier the same day;
- the IST date change at 18:30 UTC.

### 8.5 Applying a change (`shop_apply_change(p_request)`, M5, internal)

Called only by `admin_decide_shop_change('approve')`, with the partner lock held. It:
1. Re-validates `proposed` against today's rules.
2. Re-checks the attached file: not deleted, and the same `object_version` and size.
3. Writes `previous` (the replaced values).
4. Updates `shop_profiles` or `shop_licences`:
   - `logo`: sets `logo_file_id`.
   - Licence kinds: sets the four fields, `current_file_id` and the licence's `last_verified_at`. It also
     sets `partners.last_verified_at` when `profile_state = 'approved'` (P-9).
   - `address`: the new address becomes the verified address.

A request whose file was deleted or changed, or whose values now fail validation, raises `stale_request`,
and nothing changes. Staff then reject it with a reason.

### 8.6 Staff reads and decisions (M6; grant: auth; permission in brackets)

| Function | Behaviour |
|---|---|
| `admin_shop_list(p_view text default 'in_review', p_search text default null, p_after jsonb default null, p_limit int default 25)` [`partner.shop.read`] | Views and sorting below. Limit 1–100. Each row: id, reference, display name, city, state code, effective state, worst licence status, open change-request count, `state_changed_at`, `verified_on`. Returns `{rows, next}`, where `next` is the keyset cursor or null. |
| `admin_shop_counts()` [`partner.shop.read`, else an empty result] | Table (`view_name`, `item_count`, `oldest_at`) for `profiles_in_review`, `changes_pending`, `licences_expired`, `licences_due_soon`. `admin_queue_counts` is not changed (D15). |
| `admin_shop_get(p_partner) returns jsonb` [`partner.shop.read`] | Everything in `my_shop_profile` and `my_shop_hours`, plus: application id and status; files (id, purpose, state, MIME, size, `uploaded_at`, carried-over flag); change requests (latest 50, with `proposed` and `previous`, decider shown as a staff display name); record events (latest 20, with reason); `owner_deletion_requested` (an open `account_deletion_requests` row exists; D3). Audits `shop.viewed` at most once per `partner_view_audit_minutes` per staff member and shop. Never returns `owner_user_id`, PAN or GSTIN (`gstin_last4` only). |
| `admin_shop_history(p_partner, p_before jsonb default null, p_limit int default 50)` [`partner.shop.read`] | Keyset page (`created_at desc, id desc`) of `audit_log` rows where either `subject_id = p_partner`, or `subject_type = 'shop_file'` and the subject is a file of this shop. `shop.viewed` rows are excluded. Each row: action, `created_at`, actor (staff display name, "Shop owner" or "System"), metadata through `audit_metadata_visible`, and a `reason` looked up through `metadata.ref` in `partner_record_events` or `shop_change_requests`. Uses the existing `audit_log_subject_created_idx`. |
| `admin_change_requests(p_status text default 'pending', p_kind shop_change_kind default null, p_after jsonb default null, p_limit int default 25)` [`partner.shop.read`] | `pending`: oldest first, on `(created_at, id)`. `decided`: approved, rejected or withdrawn, newest first, on `(coalesce(decided_at, withdrawn_at), id)`. Each row: id, shop id, reference, display name, kind, status, `created_at`, decided or withdrawn at. |
| `admin_decide_shop_profile(p_partner, p_decision text, p_reason text)` [`partner.shop.decide`] | §7.1. Reason: required ones go through `staff_reason_ok` (`reason_required`); optional ones are at most 500 (`invalid_input`). `own_record` when the caller is the shop owner. Writes the event, the audit row and the notification. |
| `admin_decide_shop_change(p_id, p_decision text, p_reason text)` [`partner.shop.decide`] | §7.2. Lock sequence: partner, then request. `approve` calls `shop_apply_change`. Audit `shop_change.approved` / `shop_change.rejected` (`fields`, `ref`). Notification `change_approved` / `change_rejected` (`params.change_kind`). `own_record` as above. |
| `admin_record_shop_reverification(p_partner, p_reason)` [`partner.shop.decide`] | Only when `profile_state = 'approved'` and the effective state is not `suspended` (`invalid_transition`). Reason through `staff_reason_ok`. `own_record`. Sets `last_verified_at = now()`; writes event `reverified`; audit `shop.reverified` (`ref`). |
| `admin_open_shop_file(p_file) returns (storage_path, declared_mime)` [`partner.shop.read`] | Uploaded, not deleted, object version and size unchanged (`invalid_file`). Cap: `staff_action_cap(array['partner_document.opened','shop_file.opened'], 'staff_document_opens_per_hour', 120)`. Shop opens therefore count A2 document opens too. A2's own check still counts only its own action. Writes audit `shop_file.opened` (subject `shop_file`, the file id) BEFORE returning, which unlocks the staff storage policy for 2 minutes. The admin server action type-checks the bytes and signs a 60-second download link, as for application documents (D4). |

**Caps on staff decisions.** All three decision functions call `staff_action_cap(array['shop.profile_state_changed','shop_change.approved','shop_change.rejected','shop.reverified'], 'staff_shop_decisions_per_hour', 120)`. It counts only the caller's own audit rows. `own_record` means a staff member is never also the actor of shop-owner rows for that shop.

**List views.** Every view except `suspended` excludes suspended records.

| View | Filter | Sort (keyset) |
|---|---|---|
| `in_review`, `changes_requested` | `profile_state` | `state_changed_at` ascending, `id` (oldest waiting first) |
| `paused`, `approved`, `draft` | `profile_state` | `state_changed_at` descending, `id` |
| `suspended` | effective state `suspended` | `state_changed_at` descending, `id` |
| `licence_expired`, `licence_due_soon` | any licence with that status | earliest `expires_on` ascending, `partner_id` |
| `all` | none (suspended included) | `state_changed_at` descending, `id` |

**Search.** Input of 2–60 characters after trimming.
- Input matching `^SHP-[A-Z2-9]{6}$` (case-insensitive) is an exact reference match.
- Anything else is a display-name prefix match: `lower(display_name) like lower(input) || '%'`, with `%`
  and `_` escaped, using the `text_pattern_ops` index.

No function lets staff change `owner_user_id`, act as the shop owner, change a reviewed field directly, or
grant any app role.

### 8.7 Notifications written

| Event | Kind | Written by |
|---|---|---|
| Profile approved / changes requested / paused / resumed | `profile_*` | `admin_decide_shop_profile` |
| Change request approved / rejected | `change_approved` / `change_rejected` | `admin_decide_shop_change` |
| Licence due soon or expired | computed on read (`licence_due`), never stored | `my_partner_notifications`, `my_shop_dashboard` |

Each stored row has `user_id` set to the shop's `owner_user_id`, which never changes in P1. `params` holds
enum values only.

### 8.8 Audit actions written by P1

- `shop.created`
- `shop.details_updated`
- `shop.hours_saved`
- `shop.special_day_saved`
- `shop.special_day_removed`
- `shop.closure_set`
- `shop.closure_ended`
- `shop.profile_state_changed`
- `shop.reverified`
- `shop.viewed`
- `shop_change.requested`
- `shop_change.withdrawn`
- `shop_change.approved`
- `shop_change.rejected`
- `shop_file.upload_started`
- `shop_file.uploaded`
- `shop_file.discarded`
- `shop_file.opened`

`subject_type` is `shop` with the partner id as subject, except `shop_file.*`, which use `shop_file` with
the file id as subject. Metadata keys are `via`, `from`, `to`, `fields` and `doc_type`, all already in the
viewer's allow-list. One new key, `ref`, holds an opaque uuid that points to the row holding the reason,
the special day or the closure. `audit_metadata_visible` keeps unknown keys with a null value, so the generic
viewer shows the key `ref` without its value, and only `admin_shop_history` reads it.

Reasons are not copied into `audit_log` (D14). A reason is free text that may hold personal data, and A2
already keeps reasons in `partner_decisions`. Reasons live in the append-only `partner_record_events` or in
`shop_change_requests`, which is frozen once decided. Audit rows hold field names, never field values.

### 8.9 Error keys

| Key | Raised by |
|---|---|
| `not_authenticated` | every owner function, when signed out |
| `not_found` | missing, foreign or suspended ids; `end_shop_closure` with no closure |
| `not_authorised` | staff list and count functions without permission |
| `invalid_input` | wrong shapes, unknown view or decision, an optional reason over 500 |
| `invalid_field:<name>` | validate triggers and value checks (name = column or `proposed` key; `week` and `intervals` for hours) |
| `not_editable` | staff decision on a suspended record; discarding a file in use |
| `invalid_transition` | §7.1 and §7.2 pairs not allowed; re-verification of a profile that is not approved; editing a decided request |
| `reason_required` | missing or short required reason (owner 1–500; staff via `staff_reason_ok`) |
| `reauth_required` | `request_shop_change` without a recent sign-in |
| `rate_limited` | `shop_owner_write_cap`, upload caps, staff caps |
| `limit_reached` | special-day count |
| `too_many_pending` | pending change-request cap |
| `already_pending` | second open request of a kind; second live special day on a date |
| `already_decided` | deciding or withdrawing a request that is final |
| `no_change` | a change request equal to the current values |
| `checklist_incomplete` | submit or approve with a required step not done |
| `own_record` | staff acting on their own shop |
| `stale_request` | approving a request whose file or values are no longer valid |
| `file_required`, `invalid_file`, `upload_expired`, `upload_missing`, `too_many_files` | file functions as in §8.3 and §8.6 |
| `reference_unavailable` | five reference collisions in a row |

New keys are added to `PARTNER_ERROR` in `packages/core/src/partner/config.ts`: `limit_reached`,
`too_many_pending`, `already_pending`, `already_decided`, `no_change`, `checklist_incomplete`,
`own_record`, `stale_request`, `file_required` and `reference_unavailable`. The admin app's error list gets
the staff keys. Each key has an `en` and a `hi` message in every app that can receive it, and none echoes
a value.

---

## 9. Policies and grants (summary for `docs/rls-matrix.md`)

| Table | anon | authenticated | service_role | Notes |
|---|---|---|---|---|
| `partners`, `partner_record_events`, `shop_profiles`, `shop_licences`, `shop_hours_versions`, `shop_special_days`, `shop_temporary_closures`, `shop_change_requests`, `shop_files`, `partner_notifications` | — | — | — | RLS on, no policies, no privileges (D16). All access goes through §8 functions. |
| `storage.objects` (existing) | — | 3 new policies (§6.6) | — | Insert and select for shop files only. |

Every function and its grant is in §8.0 to §8.6, and §20 lists them. pgTAP `08_function_grants` is a
catalogue test with `plan(3)`. Its first assertion automatically requires the three `shop_file_*` policy
helpers to be granted to authenticated. Its third assertion (exactly three `partner_%` policy helpers)
still holds, because no new policy helper starts with `partner_`. P1 adds new assertions to that file in
the form of an explicit function-to-grant table (§17.1) and updates its plan count.

---

## 10. Settings (all inserted by M2, `int_value`, `on conflict (key) do nothing`)

| Key | Default | Readable by signed-in users (`is_public`) | Used by |
|---|---|---|---|
| `shop_max_intervals_per_day` | 3 | yes | hours and special-day validation; also the client limit on breaks |
| `shop_max_special_days` | 60 | yes | live special days from today onward per shop |
| `shop_special_day_horizon_days` | 365 | yes | latest allowed special-day date |
| `shop_max_pending_changes` | 5 | yes | open change requests per shop |
| `shop_owner_writes_per_hour` | 60 | no | `shop_owner_write_cap` |
| `shop_licence_reminder_days` | 60 | yes | `due_soon` window |
| `shop_checklist_required_shop_profile` | 1 | yes | checklist |
| `shop_checklist_required_hours` | 1 | yes | checklist |
| `shop_checklist_required_documents` | 1 | yes | checklist |
| `shop_checklist_required_photo` | 0 | yes | checklist (the photo is recommended, not required) |
| `staff_shop_decisions_per_hour` | 120 | no | staff decision cap |

The `address` step has no setting: it is always required and always done (P-11).

---

## 11. Backfill

`partner_backfill_shop_records()` runs once at the end of M7, inside the migration transaction. It creates
records only for applications with `partner_type = 'shop'` and `status = 'approved'` that have no record,
following the §8.1 rules, so it never skips a row because of its data. It writes no application, document,
decision or role row. A suspended shop application gets its record when it is restored (by the trigger).
Running it again is safe and returns 0. On staging and production the migration's own run is the only
planned run; the function stays for recovery (journey 16).

---

## 12. Migrations, deploy sequence and rollback

These are files only: P1 applies nothing to any remote project. The deploy sequence below describes a
later deploy, done by whichever path the product owner chooses (D11). Each migration runs once, recorded
in the Supabase migration history. Only the settings inserts (`on conflict do nothing`) and the backfill
function are safe to run twice. Timestamps are placeholders.

| # | File | Contents | Rollback before any shop record exists | Rollback after records exist |
|---|---|---|---|---|
| M1 | `20261207120000_partner_record_enums.sql` | §6.1 enums | drop the types (after M2–M7 are rolled back) | keep |
| M2 | `20261207120100_partner_records.sql` | §10 settings, `partners`, `partner_record_events`, their triggers, the M2 helpers | drop the helpers, then the tables | keep tables and rows; revoke nothing (no grants) |
| M3 | `20261207120200_shop_profile_tables.sql` | shop tables of §6.3–6.6, triggers, the M3 helpers, the 3 storage policies | drop the storage policies first, then the helpers and tables | drop the 3 storage policies (blocks shop file access); keep tables |
| M4 | `20261207120300_partner_notifications.sql` | `partner_notifications` | drop the table | keep |
| M5 | `20261207120400_shop_owner_functions.sql` | §8.0 M5 helpers, §8.2–8.5 | drop the functions | `revoke execute` from authenticated (the shop pages show the load-error state) |
| M6 | `20261207120500_shop_staff_functions.sql` | `shop_file_staff_readable`, §8.6 | drop the functions | `revoke execute` from authenticated |
| M7 | `20261207120600_shop_record_on_approval.sql` | creator, trigger, backfill function, the backfill run | drop the trigger and functions | drop the trigger only; records stay (P-15) |
| M8 | `20261207120700_audit_viewer_shop_actions.sql` (only if D5 is approved) | `admin_audit_page` replaced with the same signature and return shape; the current body is quoted in the header | restore the quoted body | same |

Each rollback is a new migration. Nothing hard-deletes a row once shop records exist.

**Deploy sequence.** M1 → M7 (and M8) in one push, then the admin app, then the partner app.
- The apps tolerate the database being ahead: they do not call the new functions until they are deployed.
- The database being behind the apps is not allowed (migrate, then deploy; `docs/DEPLOYMENT.md`).
- P1 adds no index to an existing table.

**Expected load at 10k shops.** These are estimates, not measurements; P1-T1 records `explain analyze`
timings on 10k fixture shops in its report.
- Owner pages make one function call each, over primary-key and `partner_id` lookups.
- Admin lists are keyset pages over `(profile_state, state_changed_at, id)`, `(expires_on, partner_id)`
  and `(status, created_at, id)`.
- `admin_shop_counts` reads at most about 10k `partners` rows and 20k licence rows using indexes.
- Hours grow by one small row per save. `shop_owner_writes_per_hour` (60) bounds each shop at about
  1,440 audited owner writes, and therefore rows, per day. Real use is a few per week.

---

## 13. Admin app changes

### 13.1 Navigation

No new sidebar item.

- **Tab strip.** `/queues/shop` and the new pages share a tab strip **Applications | Profiles | Change
  requests** (`ShopsTabs`, built like `QueueTabs`).
  - On `/queues/shop`, `ShopsTabs` sits above the existing `QueueTabs`.
  - `apps/admin/src/app/(staff)/queues/[type]/page.tsx` renders it only when the type is `shop`.
  - The rest of that page, and the clinic and doctor queues, do not change.
- **Sidebar highlight.** The "Shops queue" sidebar item also highlights on `/shops` and `/shops/*`. This is
  a prefix rule added to `isCurrentPath` in `apps/admin/src/config/nav.ts` for that item, with a test (U8).

### 13.2 Pages (all: `requireStaff('partner.shop.read')`, English only, noindex)

| Route | Pattern copied | Content |
|---|---|---|
| `/shops` | `/queues/[type]` list | Filter chips for the §8.6 views, search, keyset "Show more". Rows: name, reference, city, effective state badge (icon and text), licence badge when due soon or expired, open change count, waiting age. |
| `/shops/changes` | same | Pending (default) and decided views, kind filter. A row opens the shop page at its change requests card. |
| `/shops/[id]` | `/queues/[type]/[id]` | **Header:** name, reference, effective state, licence badge, "Verified on" or "Registered partner".<br>**Cards:** profile; address; hours summary; licences; files (open = audited download with the "Not virus-scanned" label, as A2; logos are judged from the download, D4); change requests (proposed next to current, Approve or Reject with a reason dialog); checklist; history timeline (`admin_shop_history`, keyset).<br>**Decision panel:** needs `partner.shop.decide`; it is hidden otherwise, and the database refuses the call anyway. Actions: Approve profile, Request changes, Pause, Resume, Record re-verification. Reason fields use `staff_reason_min_chars`.<br>**Also:** a link to the application page, and the "Owner asked to delete their account" notice when set (D3). |
| `/` dashboard | existing cards | One new "Shops" card from `admin_shop_counts()` (in review, change requests, licences expired, due soon), shown only with `partner.shop.read`. `admin_queue_counts` stays as is. |

### 13.3 Server actions and errors

`apps/admin/src/features/shops/` (`data.ts`, `actions.ts`, `schema.ts`, `errors.ts`, `components/`), with
the same structure as `features/review`. Every action calls one function with the staff session. File
opens reuse the A2 server action pattern: type-check the first 16 bytes, then sign a 60-second link.

### 13.4 Audit viewer

`apps/admin/src/config/audit.ts` gains the P1 actions only if D5 is approved; it needs M8.

### 13.5 Strings

`shops.*` namespace in `apps/admin/src/i18n/messages/en.json`. The admin app is English only.

---

## 14. Partner app changes

### 14.1 Data source and translation to the Seed 1 view models

`getPartnerData()` keeps its signature. It returns a composite `PartnerPortalData` that chooses a source per
call:

| Workspace | Methods | Source |
|---|---|---|
| real shop (`!ws.sample && ws.type === 'shop'`) | `getShellSummary`, `getDashboard`, `getProfile`, `getHours`, `getDocuments`, `getNotifications` | `supabaseShopData` (one function call per method, user session) |
| real shop | every other method | the Seed 1 source for the environment (sample outside production, empty in production) |
| sample, clinic, doctor | all | unchanged Seed 1 behaviour |

**Sample-data marker.** The composite source records where each answer came from (`real`, `sample` or
`empty`) in a per-request recorder (`react.cache`). `PortalPage` reads that recorder to decide whether to
show the sample strip, so there is no second routing table that could drift.

**View-model changes.** These are additive only, and Seed 1 sample data keeps compiling:
- `ShopDashboardVM.profile?`
- `ShopProfileVM.real?`
- `HoursVM.limits?`
- `SpecialDay.id` is already present.
- `DocumentStatus` gains `due_soon`.
- `NotificationKind` gains `profile` and `licence`.
- `ChecklistItem` gains `required?: boolean`.

**Translation table.** This is the only place where database values become view-model values.

| View model field | From | Rule |
|---|---|---|
| `ShellSummary.unreadNotifications` | `my_shop_shell.unread` | as is |
| `ShellSummary.listing`, `ShellSummary.counts` | — | `null` and zeros for real shops (§2.2 L1, L3) |
| Shell business name | `my_partner_workspaces.display_name` | replaces `business_name` from the application, so an approved name change shows |
| `ChecklistItem.key` | `shop_profile` → `shopProfile`; `address` → `address`; `hours` → `hours`; `documents` → `documents`; `photo` → `photo` | camelCase, matching the existing `portal.checklist.*` keys; new keys `documents` and `photo` get strings and icons |
| `ChecklistItem.state` | `done` | `done` → `"done"`, else `"needs_setup"` |
| `ChecklistItem.required` | `required` | `false` shows the "Recommended" tag |
| `ChecklistItem.href` | key | `shopProfile` → `/shop/profile#basic`; `address` → `/shop/profile#address`; `hours` → `/shop/hours`; `documents` → `/documents`; `photo` → `/shop/profile#basic` |
| `ShopDashboardVM.profile` | dashboard | `{state: effective_state, reason: state_reason, verifiedOn: verified_on, canSubmit: can_submit}` |
| `ShopDashboardVM.listing` | — | `"not_visible"` (type filler; never rendered, because the profile banner replaces L1) |
| `ShopDashboardVM.today` | `today` | `open` ← `is_open`; `from`/`to` ← first `opens` and last `closes` of today's intervals (null when none); `temporarilyClosed` ← `source === 'temporary_closure'`. Breaks are not shown on the card, as in Seed 1. |
| L3 fields (§2.2) | — | `[]` / `null`; those blocks are hidden (D8) |
| `ShopDashboardVM.messages` | — | `[]`; the card shows `notifications` through the existing messages list item (kind `notice`, title and body built from i18n) |
| `ShopDashboardVM.documents`, `LicenceRow`, `DocumentRow` | `licences` | `kind` as is; `number`; `expiresOn`; `lastVerifiedOn`; `status`: `valid` → `verified` when `last_verified_on` is set, else `pending_review`; `due_soon` → `due_soon`; `expired` → `expired` |
| `LicenceRow` of kind `gstin` | `gstin_last4` | one read-only row `{kind:'gstin', number:'•••• ' + last4, status:'verified', expiresOn:null}` when present (D7) |
| `ShopProfileVM.name`, `description`, `primaryPhone`, `alternatePhone`, `email` | profile | as is; null → `""` |
| `ShopProfileVM.hasPhoto` | `logo` | `logo?.state === 'uploaded'` |
| `ShopProfileVM.primaryPhoneVerified` | — | `false` ("Verify" shown as Soon, P-14) |
| `ShopProfileVM.address` | `address` | `street` ← `address_line1`; `locality` ← `[address_line2, landmark]` joined with ", "; `city`; `state` ← the state name for `state_code` (existing state list); `pincode` |
| `ShopProfileVM.gstinRequired` | — | `false` (unchanged Seed 1 default) |
| `ShopProfileVM.completeness` | checklist | percentage of required steps done |
| `ShopProfileVM.real` | profile | `{reference, changes, limits, address: the raw columns}` for the change panels |
| `HoursVM.weekly[i]` | `week[String(i + 1)]` | Seed 1 day `i` (0 = Monday) ↔ ISO `i + 1`. Empty array → `open: false` with default times. Otherwise `open: true`, `from` ← first `opens`, `to` ← last `closes`, `breaks` ← the gaps between intervals. In the other direction, breaks are sorted and the day becomes the intervals `[from, b1.from], [b1.to, b2.from], …, [bn.to, to]`. |
| `HoursVM.specialDays[]` | `special_days` | `id`, `date` ← `on_date`, `note` ← `label`, `closed`, `from`/`to` ← its single interval (D9) |
| `HoursVM.temporarilyClosed` | `closure` | `on` ← present; `from` ← `starts_on`; `to` ← `ends_on` (null = "Until I reopen"); `note` |
| `DocumentsVM.rows` | `licences` | as `DocumentRow` above |
| `DocumentsVM.renewalDue` | `licences` | the earliest `due_soon` or `expired` licence `{kind, on: expires_on}`, else null |
| `DocumentsVM.agreement` | `agreement` | `{version, signedOn: signed_on}` |
| `NotificationItem` | notifications | `id` ← `id ?? 'licence_due'`; `kind` ← `profile` for `profile_*` and `change_*`, `licence` for `licence_due`; `title` and `body` ← i18n `portal.notifications.kinds.<db kind>.{title,body}` with `{shop}` = display name and `{field}` = the `change_kind` label; `at` ← `created_at`; `unread` ← `read_at == null` (the computed item is always unread); `today` ← same IST date |

### 14.2 Workspace id, guard and resolver (P-3)

- **Workspace list.** `guard.ts` loads `my_partner_workspaces()` once per request (`react.cache`).
  - `listWorkspaces()` and `resolve.ts` (`approvedWorkspaces`, `resolveLanding`) take shop workspaces from
    it, skipping rows whose effective state is `suspended`.
  - `LandingInput` gains `shopWorkspaces: {id, applicationId, name, reference}[]`.
  - Clinic and doctor workspaces keep application ids and today's code path.
- **Guard.** `loadWorkspace(id)` for a shop accepts `id` when it equals a returned `workspace_id` that is not
  suspended.
  - If `id` equals the `application_id` of one of the caller's non-suspended shop records, it redirects to
    `/w/<shop id>/shop`, the workspace home. The guard has no path, so the sub-path is not kept.
  - Anything else takes the existing `notFound()` path, so a foreign id, an unknown id and a suspended
    record look the same.
- **Reference.** For a shop workspace, `reference` is the `SHP-` reference.
- **Landing.** `/dashboard` sends a shop owner with one usable shop to `/w/<shop id>/shop`, and one with two
  or more to the existing workspace chooser page.
  - If an approved shop has no record yet (a deploy sequencing accident), the guard raises the existing
    `GateUnavailableError` ("try again" page), never sample data.

### 14.3 Pages and states

| Page | What changes for a real shop |
|---|---|
| `/w/[id]/shop` (dashboard) | **Banner:** the L1 banner is replaced by **ProfileStateBanner**, with the same layout and tokens and icon plus text. Its states:<br>• draft<br>• in review<br>• changes requested (shows the staff reason)<br>• approved ("Verified on <date>" when `verifiedOn` is set, else "Registered partner")<br>• paused (shows the staff reason and a "Contact partner support" link to the existing `help` page)<br>**Checklist:** shows the P1 steps; photo has a "Recommended" tag. A **Submit profile for review** button sits in the checklist card footer, disabled with a reason until the required steps are done.<br>**Cards:** the Today card shows the real state; its "Temporarily closed today" switch opens the existing `ConfirmDialog`, then calls `set_shop_closure(today, today)` (on) or `end_shop_closure` (off). The messages card shows the latest notifications. The documents card shows real licence rows.<br>**Hidden:** the L3 blocks; the grid closes up (D8). |
| `/w/[id]/shop/profile` | **Section A:** reference (`SHP-…`) and status badge (§7.1 rule). Display name and photo show the current value plus **Request change**, which opens `ChangeRequestPanel` (§14.4). A pending request shows "Waiting for HCQ review" with Withdraw. A rejected one shows the staff reason. Description is a live field (up to 500 characters, U7).<br>**Section B:** primary phone through Request change; alternate phone and email are live; "Verify" is shown as Soon (P-14).<br>**Section C:** the verified address, read-only, with **Request address change** (fields, reason, optional proof file).<br>**Section F:** licence rows with status, last verified date and expiry, plus **Upload renewed licence**.<br>**Hidden:** L2; the right column keeps only the help card.<br>Live fields save through the existing sticky save bar. |
| `/w/[id]/shop/hours` | **Sticky save bar:** saves the weekly table and the temporary closure with `save_shop_hours` (one call). The closure section gains an "Until I reopen" option (open-ended). The close-time list gains `24:00`, shown as "12:00 AM (midnight)", for closing times only. Two new client checks: a break cannot start at opening or end at closing time, and a day can have at most `max_intervals_per_day − 1` breaks.<br>**Special days:** saved or removed from their own dialog (`save_shop_special_day`, `remove_shop_special_day` with the existing `ConfirmDialog`), not by the sticky bar. They keep the Seed 1 single-interval editor (D9); the label becomes required.<br>All of this is U6. The Seed 1 preview card is reworded (§14.6). |
| `/w/[id]/documents` | Real licence rows (drug licence, shop registration) with status and the renewal action; GSTIN shown masked, read-only (D7); agreement version and date from the shop owner's consent. |
| `/w/[id]/notifications` | Real list; "Mark all as read" saves. |
| Shell | The bell count comes from `my_shop_shell`. The sample strip appears only when the page used sample data (§14.1 marker): for sample workspaces exactly as today, in the shell slot; for a real shop outside production, only on pages still on the Seed 1 source, rendered by `PortalPage` above the page header (U2). |

New states on these pages are built from existing components (`InlineAlert`, `Status`, `StatusBadge`,
`SidePanel`, `ConfirmDialog`, `EmptyState`, field errors, toasts):
- loading (existing `loading.tsx` skeleton);
- load error (existing `error.tsx`);
- validation (field errors from `invalid_field:<name>`);
- pending change;
- changes requested;
- paused;
- recent sign-in needed (link to the existing re-auth flow);
- expired licence;
- save success toast.

### 14.4 Server actions, forms and the change-request panel

- **Server actions.** `apps/partner/src/features/shop/actions.ts` (profile, hours, submit, change
  requests), `features/shop/file-actions.ts` (start, finalise, discard) and
  `features/notifications/actions.ts` (mark read).
  - There is one action per owner write in §8.3, and each calls exactly one function.
  - Each action parses its input with zod and calls the function with the user's session.
  - It returns `{ ok: true } | { ok: false; error: PartnerErrorKey | 'unknown'; field?: string; steps?: string[] }`
    and revalidates the page.
  - No action uses the server-only key.
- **`usePortalForm(initial, validate, options?)`.** The new third parameter is `{ onSave?: (values) =>
  Promise<ActionResult>; fieldNames?: Record<string, string> }`.
  - When `onSave` is absent, the form keeps calling `notConnected()`, so clinic, doctor and sample pages
    are unchanged.
  - When it is present: `pending` is true during the call; on success the base resets to the saved values
    (so `dirty` clears) and a success toast shows.
  - On `invalid_field`, `fieldNames` translates the database name to the form field (for example
    `alternate_phone` → `alternatePhone`), and the error appears on that field.
  - Other keys show the existing error toast with the key's message.
- **Profile form.** Display name and primary phone stop being inputs in the form and show as read-only
  values with Request change. The description limit becomes 500 (U7).
- **`ChangeRequestPanel`** (new; `features/shop/change-request-panel.tsx`; uses the existing `SidePanel`,
  fields and `FilePicker`).

  | Kind | Fields | File |
  |---|---|---|
  | `display_name` | display name | none |
  | `primary_phone` | phone | none |
  | `logo` | none | image, required |
  | `address` | the six address fields, pre-filled | proof, optional |
  | `drug_licence` | number, issuing authority, issue date, expiry date (required) | scan, required |
  | `shop_registration` | number, issuing authority, issue date, expiry date (all optional) | scan, required |

  Every kind also has a reason field (1–500). Submit sends the full `proposed` object.
- **Uploads.** These reuse the T4 client flow: `prepare-file`, a signed upload URL from
  `@acurexpress/db/storage`, then a 16-byte type check after finalising, which calls `discard_shop_file`
  on failure. Paths have the existing shape, so `packages/db/src/storage.ts` does not change.

### 14.5 Mobile

Every changed page must work at 375, 768 and 1280 px with no horizontal scroll. Side panels become
full-height sheets on mobile, as in Seed 1, and touch targets are at least 44 px.

### 14.6 Strings

New namespaces, in `en` and `hi`, with Hindi marked TODO-review:
- `portal.profileState.*`
- `portal.shop.changes.*`
- `portal.shop.licence.*`
- `portal.notifications.kinds.*`
- `portal.checklist.documents.*`
- `portal.checklist.photo.*`
- `portal.shop.errors.*`

Seed 1 shop strings that break §2.3 are reworded in both languages, and their keys stay. The table lists
the target wording for the keys known now. The P1-T3 builder writes the remaining strings and every Hindi
text. The product owner reviews them in the P1-T3 report: a table of key, old text and new text in `en`
and `hi`.

| Key | Seed 1 meaning | P1 wording (en) |
|---|---|---|
| `portal.dash.checklistSubtitle` (shop use) | steps so patients find you | a new shop-only key: "Complete these steps and submit your profile for HCQ review." (clinic and doctor keep theirs) |
| `portal.shop.profile.intro` | what patients see | "Your business details held by HCQ. Changes to locked items need HCQ review." |
| `portal.shop.profile.primaryPhoneHint` | shown to customers | "Main business number HCQ uses to reach you." |
| `portal.shop.profile.descriptionHint` | names an excluded subject (§2.2) | "A short description of your shop for HCQ." |
| `portal.checklist.address.label` | names an excluded location item (§2.2) | "Verified address" |
| `portal.shop.hours.intro` | so patients know | "Keep your opening hours up to date." |
| `portal.shop.hours.tempBody`, `tempNote`, `tempInfo`, `portal.shop.hours.previewListing`, `tip1`, `tip2` | patient-visibility wording | neutral wording about the shop's own hours ("Note (optional)", "Closed until you reopen", "Today's status") |
| `portal.shop.dashboard.liveNote`, `portal.restricted.title` | visibility wording | about the profile review state |
| `portal.documentsPage.intro` | visibility wording | "Keep your licence documents up to date." |

The P1-T3 forbidden-copy test (§17.3) must report no matches in the scanned namespaces before T3 is done.

---

## 15. Journeys

Each journey gives the actors, the functions, the tables, the audit, the notification and the failure
cases. When one of these does not apply, the journey says "none". Every journey is also an e2e or pgTAP
scenario; §17.4 links each journey to its tests.

1. **Approval creates the record; first sign-in.** A reviewer approves a shop application.
   - **Path:** `review_partner_application` → trigger → `partner_create_shop_record` → `partners`,
     `shop_profiles`, `shop_licences`, `shop_files` (logo).
   - **Audit:** `shop.created`, `partner_application.status_changed`, `role.granted`, in any sequence.
   - **Notification:** none.
   - **First sign-in:** the shop owner goes to `/dashboard`, then `/w/<shop id>/shop`. The checklist shows
     the profile, address, documents and photo steps done and the hours step not done.
   - **Failures:** a structural error rolls back the approval; clinic and doctor approvals create nothing;
     an untrimmed legacy `business_name` is normalised, not refused.
2. **Backfill.** M7 creates records for existing approved shops.
   - **Tables:** `partners` and its children.
   - **Audit:** `shop.created` with `via` = `backfill` and a null actor.
   - **Notification:** none.
   - **Checks:** a second run returns 0; suspended and rejected shops get none; the application rows are
     unchanged byte for byte (pgTAP compares an md5 of the rows).
   - **Failures:** none on data (§8.1).
3. **Completing the profile.**
   - **Live edits:** the shop owner edits description, alternate phone and email through
     `update_shop_details`. The change is live; audit `shop.details_updated`; no notification.
   - **Name request:** the shop owner requests a new display name through `request_shop_change`. It is
     pending and shows as "Waiting for HCQ review"; audit `shop_change.requested`.
   - **Failures:** an invalid phone (`invalid_field:alternate_phone`); a stale sign-in (`reauth_required`);
     a sixth open request (`too_many_pending`); the same field twice (`already_pending`); the 61st write in
     an hour (`rate_limited`).
4. **Hours.**
   - **Setup:** the shop owner sets Monday to Saturday 09:00–13:00 and 16:00–21:00 with Sunday closed;
     saves with `save_shop_hours`; adds a festival special day (closed) and one with 10:00–14:00
     (`save_shop_special_day`); turns on a closure from tomorrow with "Until I reopen"; then ends it.
   - **Tables:** `shop_hours_versions`, `shop_special_days`, `shop_temporary_closures`.
   - **Audit:** `shop.hours_saved`, `shop.special_day_saved`, `shop.closure_set`, `shop.closure_ended`.
   - **Notification:** none.
   - **Open/closed checks:** 08:59, 09:00, 12:59:59, 13:00, 16:00, 20:59, 21:00, Sunday noon, each special
     day, during the closure, 23:59:59 with a 24:00 close, and 00:00 the next day.
   - **Failures:** overlap; close before open; a break at opening time; a fourth interval; a special day
     beyond 365 days; the 61st special day (`limit_reached`); a second special day on the same date
     (`already_pending`).
5. **Profile review.**
   - **Path:** the shop owner submits (`submit_shop_profile`) → `in_review`. Staff request changes with a
     reason → `changes_requested`; notification `profile_changes_requested`; the banner shows the reason.
     The shop owner fixes it and resubmits. Staff approve → `approved`; `last_verified_at` set;
     notification `profile_approved`; banner "Verified on <date>".
   - **Tables:** `partners`, `partner_record_events`, `partner_notifications`.
   - **Audit:** `shop.profile_state_changed` with `ref`.
   - **Failures:** submit with hours missing (`checklist_incomplete`); approve after the licence expired
     during review (`checklist_incomplete`); staff approving a draft (`invalid_transition`); request changes
     without a reason (`reason_required`); two staff deciding at once (the second gets
     `invalid_transition`).
6. **Address change.** The shop owner submits a new address with a reason and a proof file → pending.
   - **Approved:** the address is replaced and `previous` is kept; notification `change_approved`; audit
     `shop_change.approved`.
   - **Rejected:** staff reject with a reason; notification `change_rejected`; the reason is shown.
   - **Withdrawn:** the shop owner withdraws (`withdrawn`, audit `shop_change.withdrawn`).
   - **Tables:** `shop_change_requests`, `shop_profiles`, `shop_files`.
   - **Failures:** an identical address (`no_change`); a decision after withdrawal (`already_decided`); an
     update to a decided row (`invalid_transition`).
7. **Name, primary phone, photo.** As journey 6 for each kind. The photo goes through `start_shop_file`,
   a signed upload, `finalize_shop_file`, the 16-byte check, then `request_shop_change('logo')`.
   - **Audit:** `shop_file.upload_started`, `shop_file.uploaded`, `shop_change.*`.
   - **Failures:** wrong MIME (`invalid_file`); a 6 MB file (`invalid_file`); finalising after the upload
     window expired (`upload_expired`); a file of another shop (`file_required`); a failed type check (the
     file is discarded); bytes replaced after finalising (`stale_request` at approval).
8. **Licence due soon, expired, renewed.**
   - **Due soon:** licence expiry set to today + 30 → `due_soon` (dashboard card, computed notification,
     admin badge and filter).
   - **Expired:** expiry today → `expired` → the documents step is not done → submit and approve are
     refused, and the staff list shows "Licence expired".
   - **Renewal:** the shop owner uploads a renewal with a new expiry → `request_shop_change('drug_licence')`
     → staff approve → the licence is updated, `last_verified_at` is set on the licence (and on the shop
     record if the profile is approved), and the status is `valid`.
   - **Tables:** `shop_licences`, `shop_change_requests`, `shop_files`.
   - **Audit:** `shop_change.approved`.
   - **Failures:** a renewal without an expiry (`invalid_field:expires_on`); an expiry in the past. A shop
     registration change with no expiry is accepted. No job runs.
9. **Pause and resume.**
   - **Pause:** staff pause with a reason. The shop owner sees the paused banner with the reason, can still
     edit hours and details and send change requests, and cannot submit. Notification `profile_paused`.
   - **Resume:** staff resume with a reason; the profile returns to its previous state; notification
     `profile_resumed`.
   - **Tables:** `partners`, `partner_record_events`.
   - **Audit:** `shop.profile_state_changed`.
   - **Failures:** resume when not paused (`invalid_transition`); pause without a reason (`reason_required`).
10. **Application suspended or restored.**
    - **Suspend:** staff suspend the application with the existing function; the role is revoked (existing
      behaviour); the effective state becomes `suspended`. The shop owner is sent to `/onboarding/status`
      (existing), and shop owner functions raise `not_found`. Staff still see the shop with a "Suspended"
      badge and cannot decide (`not_editable`).
    - **Restore:** the application is `approved` again; the trigger finds the existing record (no second
      record); the effective state returns to the profile state.
    - **Audit:** existing actions only.
    - **Notification:** none.
11. **Re-verification.** Staff record a re-verification with a reason on an approved shop
    (`admin_record_shop_reverification`).
    - **Result:** `last_verified_at` updated; event `reverified`; audit `shop.reverified` with `ref`. The
      history shows it with the reason.
    - **Notification:** none.
    - **Failures:** a profile that is not approved (`invalid_transition`); the staff member's own shop
      (`own_record`); no reason (`reason_required`); the 121st decision in an hour (`rate_limited`).
12. **A second shop record for one user (reachable today).** Shop A is approved, then suspended, then
    rejected.
    - **Path:** the user applies again and shop B is approved. The trigger creates a second record.
      `my_partner_workspaces()` returns both; A is `suspended`.
    - **Result:** `/dashboard` goes straight to B; `/w/<A's id>/shop` and A's application id are not found;
      A's owner functions raise `not_found`.
    - **Two usable records:** this is not reachable through the UI in P1 (D1). It is covered by pgTAP and
      resolver unit tests with fixture rows: the chooser page appears, each id reads only its own rows, and
      each legacy application id redirects to its own record.
    - **Notification:** none.
13. **Another user's shop.** User B calls every owner read and write with A's shop id.
    - **Result:** `not_found`, the same as for a random id, and no row lock is taken (pgTAP checks
      `pg_locks`). Direct table selects are denied. `/w/<A's shop id>/shop` and
      `/w/<A's application id>/shop` are not found.
    - **Audit:** none.
    - **Notification:** none.
14. **Account deletion by a shop owner.** The shop owner requests deletion on the patient site.
    - **Result:** the request is recorded (existing behaviour); the shop is unchanged; the admin shop page
      shows the notice (D3). A hard delete of the auth user fails on the restrict foreign keys (pgTAP).
    - **Audit:** existing.
    - **Notification:** none.
15. **Mobile and Hindi.** Every partner journey above, in `/hi` at 375 px.
    - **Checks:** no horizontal scroll, no clipped Hindi text, side panels and dialogs usable.
    - **Tables, audit, notification:** as in each journey.
16. **Recovery.**
    - **Stuck change request** (file deleted or changed, or values now invalid): approve raises
      `stale_request`; staff reject with a reason; the shop owner sends a new request.
    - **Wrong reviewed data:** staff ask for it through "Request changes" with a reason, and the shop owner
      sends a change request. Staff never edit reviewed fields directly (D13).
    - **Missing record for an approved shop:** the database owner role runs
      `select partner_backfill_shop_records()`.
    - **Profile in the wrong state:** staff use the normal transitions.
    - **Anything else:** a SQL fix by the database owner role with a matching audit row, written up in the
      task report.

---

## 16. Regression plan

### 16.1 Baseline and gates

Before P1-T1 starts, with the product owner's approval (D12):
1. Run `pnpm db:reset` (local only) to clear e2e leftovers.
2. `pnpm db:test` must show 766/766.
3. Record the full baseline: lint, typecheck, unit tests per workspace, pgTAP, smoke e2e per app, partner
   and admin journeys, and web sign-in e2e. §4 item 13 gives today's numbers.

After every task, run all suites again. No count may drop, and no new failure may appear. Pre-existing
failures are listed separately in every report.

### 16.2 Legacy behaviour tests (written first; they must pass before and after each migration)

New file `supabase/tests/13_p1_legacy.test.sql`, written and run green BEFORE M1 exists. It covers:
- the patient sign-up gate (`my_auth_state` for patient, partner-only and staff accounts);
- partner sign-up;
- application create, draft edit, submit, withdraw, the needs-changes round and resubmit;
- approve for shop, clinic and doctor (role granted, decision row, audit keys), with an exact list of the
  rows each writes. After M7, the shop case expects the new rows and the others are unchanged;
- reject;
- suspend (role revoked) and restore;
- document start, finalise and discard;
- staff invite accept and session;
- `admin_audit_page` paging and filters;
- `admin_queue_counts` output columns and values;
- the `rate_limit_hit` window;
- `md5(prosrc)` of `review_partner_application`, `admin_queue_counts`, `my_partner_state` and
  `admin_audit_page` (except where D5 is approved), equal to the values recorded at the start of T1.

### 16.3 Existing behaviour kept

- Clinic and doctor workspaces, sample workspaces and their pages are unchanged (resolver unit tests and
  the existing Seed 1 smoke and journeys).
- The existing smoke e2e, partner journeys, admin journeys and web sign-in e2e stay green.
- `apps/web` is not touched.

---

## 17. Test plan

### 17.1 pgTAP

**New files:**

| File | Covers |
|---|---|
| `14_partner_records.test.sql` | records, trigger, backfill, effective state, verified rule, reference |
| `15_shop_hours.test.sql` | hours, special days, closures, `shop_open_state` |
| `16_shop_changes.test.sql` | change requests, files, apply |
| `17_shop_staff.test.sql` | staff reads and decisions |

`08_function_grants.test.sql` gains an explicit function-to-grant table, with its plan updated.

**What they assert:**
- **Access.** Every new table is denied to anon, authenticated and service_role on direct select, insert,
  update and delete. Every owner function returns the caller's own data, gives `not_found` for another
  user's or a suspended id, and takes no row lock for a non-member (checked through `pg_locks` from a
  second connection, or `dblink` if it is already available locally; otherwise with a
  `lock_timeout`-based test).
- **Grants.** EXECUTE grants for every function in §20: granted ones to authenticated only; internal ones
  to no role.
- **Transitions.** Every illegal profile and change transition; a second concurrent decision; a double
  submit; the frozen decided request; immutable `partners` columns.
- **Limits** counted from existing rows: intervals per day, special days, horizon, pending changes, the
  owner write cap, upload caps, the staff decision cap and the shared open cap.
- **Recent sign-in.** `session_is_recent` is enforced on `request_shop_change`.
- **Open state.** The §8.4 cases.
- **Backfill.** It creates the right rows; a second run returns 0; applications are unchanged; legacy
  untrimmed values are normalised.
- **Trigger.** A shop approval creates exactly one record; a restore creates none; clinic and doctor
  approvals create none; a structural failure rolls back the approval.
- **Files.** The object-version check; the path shape accepted by the existing storage helpers; the
  storage policies (a shop owner cannot read another user's shop file; staff need the audit row).
- **Audit.** Rows for every decision and owner write; metadata keys within the allow-list plus `ref`; no
  values; the history join returns the right reason for two requests of the same kind decided in the same
  second.
- **Notifications.** Written per §8.7 and for no other event; `params` holds only `change_kind`.
- **Staff permission matrix.** `shop_reviewer` and `ops_admin` read and decide; `super_admin` reads and
  decides; `clinic_reviewer` and `doctor_reviewer` get `not_found` or `not_authorised`; a staff member
  acting on their own shop gets `own_record`. The roles that hold each permission key come from the A1
  seed; the test asserts the keys, not role names alone.
- **Error messages.** A sample of failing calls asserts that the message equals the key, with no value
  echoed. Validate triggers raise `22023`.

### 17.2 Vitest

- **Partner:**
  - the resolver with shop ids, legacy application ids (redirect only for own records), suspended records
    and two records;
  - guard paths;
  - the composite source chooses real, sample or empty per method and records the marker;
  - every row of the §14.1 translation table, including hours both ways (breaks ↔ intervals, 24:00, day
    index);
  - `hoursProblem` with the two new checks;
  - every shop form submits only through its server action (no client-side function call);
  - `usePortalForm` with `onSave` (pending, base reset, field-name translation) and without it (still
    `notConnected()`);
  - `ChangeRequestPanel` fields per kind;
  - translation from error key to message;
  - `en`/`hi` key parity (existing test).
- **Admin:**
  - shops schema parsing and error-key translation;
  - the `ShopsTabs` rendering rule (`/queues/shop` only);
  - the `nav.ts` prefix highlight;
  - decision dialog reason rules.
- **Core:** `parsePartnerError` with the new keys.

### 17.3 Copy and colour guards (partner and admin Vitest)

**Forbidden-copy test.** File: `apps/partner/src/test/shop-copy.test.ts`.
- **Scanned:** the values, not the keys, of `portal.shop.*`, `portal.checklist.*`, `portal.profileState.*`,
  `portal.notifications.kinds.*`, `portal.documentsPage.*`, `portal.dash.checklistSubtitleShop` and
  `portal.restricted.*`, in `en` and `hi`.
- **L5 keys:** they are scanned too. Their old wording is replaced (§14.6).
- **Patterns:** the forbidden-copy patterns bullet in §2.2 (English and Hindi).
- **Allow-list:** §2.2's technical bullet. The test fails on any match and prints the key, not the
  value.

**Colour guard.** Files: `apps/partner/src/test/colour-literals.test.ts` and
`apps/admin/src/test/colour-literals.test.ts`.
- **Baseline:** each reads a baseline JSON beside it (`colour-literals.baseline.json`). That file lists
  every hex, `rgb()` and `hsl()` literal per file under `src/`. It is generated by a one-off script at the
  start of P1-T2 (admin) and P1-T3 (partner), BEFORE any page change, and committed with the task.
- **Rule:** the test fails when any file has a literal that is not in its baseline.

### 17.4 Playwright, axe, and journey traceability

Axe runs on every changed page, with zero critical or serious violations. The existing smoke and journey
suites stay unchanged and green.

| Journey | pgTAP | Vitest | Playwright | Manual QA |
|---|---|---|---|---|
| 1 | 14 | resolver | J-P1 | yes |
| 2 | 14 | — | — | — |
| 3 | 16 | forms, panel | J-P2 | yes |
| 4 | 15 | hours translation | J-P3 | yes |
| 5 | 14, 17 | — | J-P4, J-A3 | yes |
| 6 | 16, 17 | panel | J-P5, J-A4 | yes |
| 7 | 16 | panel | J-P6 | yes |
| 8 | 14, 16 | translation | J-P7, J-A1 | yes |
| 9 | 14, 17 | — | J-P8, J-A3 | yes |
| 10 | 13, 14 | resolver | J-P9 | yes |
| 11 | 17 | — | J-A5 | yes |
| 12 | 14 | resolver | J-P10 | — |
| 13 | 14–17 | guard | J-P11 | — |
| 14 | 14 | — | — | yes |
| 15 | — | — | J-P1…J-P9 in `/hi` at 375 px | yes |
| 16 | 16, 14 | — | J-A6 (file open, stale request) | yes |

Partner journeys J-P1…J-P11 go in `apps/partner/e2e-journeys/shop.spec.ts`; admin journeys J-A1…J-A6 go in
`apps/admin/e2e-journeys/shops.spec.ts`. Both run on the local stack.

### 17.5 Manual QA matrix

The local stack is used, with synthetic users whose emails start `partner.qa.`. The existing journey purge
targets a different prefix, so these users survive it.

| User | Setup |
|---|---|
| Shop owner A | one shop, draft |
| Shop owner B | one shop, approved, licence due in 30 days |
| Shop owner C | paused |
| Shop owner D | application suspended |
| Staff S1 | `shop_reviewer` |
| Staff S2 | `clinic_reviewer` |
| Staff S3 | `super_admin` |

Each cell of {page × state × en/hi × 375/768/1280} is ticked in the task report.

---

## 18. UI preservation

The current partner and admin UI is the design standard. P1 changes data and states, not design.

### 18.1 Unchanged

- Tokens (`packages/ui/src/styles/tokens.css`), fonts, radii, shadows and spacing.
- Sidebars, bottom nav, More sheet, headers, cards, tables, tabs, forms, dialogs and toasts.
- Nav items and the route structure.
- No new colour, font or token.

New components (`ProfileStateBanner`, `ChangeRequestPanel`, `ShopsTabs`, admin shop cards) are built from
existing components and tokens, following the closest existing screen.

### 18.2 Process

1. **Before.** Before P1-T2 and P1-T3 change any page, Playwright captures every page in §14.3 and §13.2
   (and the unchanged clinic, doctor and sample pages as controls). Each is captured at 375, 768 and 1280
   px, in `en` and `hi` (admin `en` only), into `~/acurexpress-ui-snapshots/p1/before`. That folder is
   outside the repository and holds synthetic data only. The capture script is
   `apps/partner/e2e-journeys/snapshots.spec.ts` for the partner app and
   `apps/admin/e2e-journeys/snapshots.spec.ts` for the admin app; each is run with an env var for the
   output folder.
2. **After.** After each task the same set is captured into `after`.
3. **Compare.** Every visible difference is listed and justified in the task report against §18.3.
   Differences that are not explained are defects. Control pages must show no difference.

### 18.3 UI changes table (complete; anything not listed does not change)

| # | Surface | App | Before (Seed 1 / A2) | After (P1) | Why | Decision |
|---|---|---|---|---|---|---|
| 1 | Shop dashboard banner | partner | L1 banner | ProfileStateBanner (5 states) | P-10, wording rule | U1 |
| 2 | Shop dashboard checklist | partner | Seed 1 steps, no submit | P1 steps, Recommended tag, Submit button | P-10, P-11 | — |
| 3 | Shop dashboard L3 blocks | partner | shown | hidden for real shops | excluded (§2.2) | D8, U3 |
| 4 | Today card switch | partner | `notConnected()` | confirm, then saves the closure | P-5 | — |
| 5 | Profile Section A/B | partner | name and primary phone editable | read-only plus Request change; pending and rejected states | P-6 | U5 |
| 6 | Profile description | partner | limit 300 | limit 500 | matches the application | U7 |
| 7 | Profile L2 blocks | partner | shown | hidden for real shops | excluded (§2.2) | — |
| 8 | Address section | partner | Seed 1 fields | read-only verified address plus Request address change | P-7 | U5 |
| 9 | Licence rows | partner | sample rows | real rows plus Upload renewed licence | P-9 | U5 |
| 10 | Change request panel | partner | none | new `ChangeRequestPanel` in the existing `SidePanel` | P-6 | U5 |
| 11 | Hours: special days | partner | saved with the page | saved or removed from their dialog; label required | one save per unit | U6 |
| 12 | Hours: closure | partner | date range | date range or "Until I reopen" | P-5 | U6 |
| 13 | Hours: time list | partner | 00:00–23:30 | adds a 24:00 close option | P-5 | U6 |
| 14 | Hours: checks | partner | 4 problems | plus "break at edge" and "too many breaks" | P-5 | U6 |
| 15 | Notifications page | partner | sample | real list, mark read saves | P-12 | — |
| 16 | Documents page | partner | sample | real licences, masked GSTIN, agreement | P-9, D7 | — |
| 17 | Sample strip | partner | shell slot for every page in sample mode | the same for sample workspaces; for real shops outside production, only on sample-backed pages, above the page header | P-17 | U2 |
| 18 | Reworded strings | partner | §14.6 old text | §14.6 new text | wording rule | review in the T3 report |
| 19 | Shell business name | partner | application `business_name` | shop `display_name` | name changes show | — |
| 20 | Shops tab strip | admin | none | `ShopsTabs` on `/queues/shop` and `/shops*` | P-16 | U4 |
| 21 | `/shops`, `/shops/changes`, `/shops/[id]` | admin | none | new pages | P-16 | U4 |
| 22 | Dashboard Shops card | admin | none | new card | P-16 | U4 |
| 23 | Sidebar highlight | admin | "Shops queue" lit on `/queues/shop` only | also on `/shops*` | navigation clarity | U8 |
| 24 | Audit viewer actions | admin | three prefixes | plus `shop.%`, `shop_change.%`, `shop_file.%` | P-16 | D5 |

### 18.4 Accessibility

Accessibility must not get worse:
- Every new state has icon and text, never colour alone.
- Focus moves into panels and dialogs and returns when they close (the existing `return-focus`).
- Touch targets are at least 44 px.
- Axe reports zero critical or serious violations.

---

## 19. Risks and open decisions

### 19.1 Risks

| Risk | Mitigation |
|---|---|
| The trigger on `partner_applications` changes what an approval does | It fires only on shop → approved. The creator never fails on data (§8.1). Legacy tests prove that clinic, doctor and every other transition write exactly the same rows. A structural failure rolls back the approval (tested). Comments on the trigger and on `review_partner_application` point to each other. |
| New storage policies widen bucket access | The policies match only paths with a `shop_files` row. Tests: the owner of an application document cannot read another user's shop file, and the reverse; a staff read needs the audit row. |
| Bytes replaced after finalising | The object version and size are stored and re-checked at apply and at open (tested). |
| The guard change breaks clinic, doctor or sample workspaces | Resolver and guard unit tests for all three types and for samples. The Seed 1 journeys are unchanged. Control screenshots. |
| String rewording changes sample shop pages | Only the listed keys change, the after-screenshots are compared, and clinic and doctor keys are untouched. |
| Reasons are not in `audit_log` (D14) | `ref` gives a deterministic join (tested). Decided requests are frozen. The audit viewer still shows who did what and when. |
| Two staff decide at once | Partner lock plus a status re-check (tested). |
| Lock probing by another user | The access check runs before any lock (tested with `pg_locks`). |
| One live application per user (D1) | Documented. P1 functions decide access by membership and effective state, not by the user-wide role. Suspension revoking the user-wide role is what later work must change. |
| Open decisions change the build | §21: T1 starts only after §19.2 is answered and this spec is updated. |

### 19.2 Decisions (answered 2026-12-08: the product owner accepted every recommendation below)

| Id | Question | Recommendation |
|---|---|---|
| **D1** | The brief says one person may own several shops. Today a person can have only one application that is not rejected, and suspending that application locks the person out of the whole partner portal. Should P1 change either rule? | No. This defers that part of P-1 and needs your sign-off. Changing either rule changes how approval works today. P1 stores shops so that several per person can be added later. Allowing a second application, and suspending one shop at a time, need their own small spec. |
| **D2** | When should a shop first show "Verified on <date>": when HCQ approves the application, or when HCQ approves the shop profile? | When HCQ approves the profile. The date also updates when staff record a re-check, or approve a licence renewal while the profile is approved. "Verified" shows only while the profile is approved; otherwise the shop shows "Registered partner". |
| **D3** | What happens to a shop when its owner asks to delete their account? | Nothing changes in the deletion flow. The shop record is kept, and staff see "Owner asked to delete their account" on the shop page. The system still refuses to fully remove a person who owns a shop. Ending a shop record is a later phase. |
| **D4** | May staff download shop files (photo, licence renewals, address proof) before HCQ has a virus scanner? | Yes, under the rule already approved for application documents (Product Context D25): download only, the file type is checked on every open, each file is labelled "Not virus-scanned", and every open is logged. Staff judge a new photo from the download. If you say no, staff see only the file name, type and size until the scanner exists, and cannot judge photo or licence requests. |
| **D5** | Should the staff audit log page show the new shop actions? | Yes. It needs one change to an existing database function (M8). Its output stays the same; it only lets the shop actions through. Tests show the existing filters behave the same. |
| **D6** | Should P1 build a list of people allowed to manage each shop, or record only the single owner for now? | Only the owner now. The list can come in a later phase without reworking P1's access rules. |
| **D7** | Should the shop record copy the GSTIN, PAN, owner name, pharmacist name and pharmacist registration number from the application? | No. The documents page shows the GSTIN as "ending 1234", using the last four characters the system already stores. |
| **D8** | On a real shop's dashboard, what happens to the existing boxes that belong to later phases (§2.2 L3)? | Hide them, with no empty boxes. Sample shops keep them. |
| **D9** | The database allows a special day to have several opening periods, but the current screen edits only one. Should P1 extend the screen? | No. Keep the one-period editor in P1. |
| **D10** | P1 introduces rules for shop profile review and which edits need HCQ approval. Should the Product Context record them? | Yes. You add decision D26 to §22 of `docs/ACureXpress_Product_Context.md`; the proposed text is in the P1 report. This spec does not edit the Product Context. |
| **D11** | The brief says database changes reach staging and production only through GitHub Actions, but no such job exists, and `docs/SUPABASE.md` allows a manual push you approve. Which applies? | P1 changes no remote database either way. Building the GitHub job is separate work, and the decision is needed before P1 is deployed, not before it is built. |
| **D12** | May the developer reset the local development database before work starts? | Yes. It clears leftover test data that makes three database tests fail. It affects only the developer's machine and deletes only local test accounts. |
| **D13** | Should staff be able to correct a reviewed detail (name, phone, address, licence) directly? | Not in P1; the brief does not ask for it. Staff ask the shop owner through "Request changes", and the shop owner sends a change request. Adding it later is small. |
| **D14** | Should staff reasons be written into the audit log itself? | No. Reasons are free text that may hold personal data. They are kept in their own append-only or frozen rows, and every audit row points to its reason; the shop history shows both. This matches how application decisions work today. |
| **D15** | "Queue counts updated additively": add rows to the existing count function, or add a new one? | A new function, `admin_shop_counts`, beside the existing one, which stays exactly as it is, so the existing dashboard cannot break. |
| **D16** | The brief suggests shop owners read their data through table-level rules. P1 uses read functions only, with tables closed to direct access. Accept? | Yes. Each page needs data the shop owner must not read directly (application status, settings), so read functions are needed anyway, and one access path is easier to keep correct. Staff already work this way. |
| **D17** | The logo uploaded with the application: use it as the shop photo, or ask the shop owner to upload again? | Use it. HCQ already reviewed it, and the photo step starts as done. No file is copied. |
| **U1** | Profile banner wording and colours per state | Amber for draft and changes requested, blue for in review, green for approved, red for paused, each with an icon and text, using existing tokens. Screenshots are in the T3 report. |
| **U2** | Where the "Sample data" strip goes for a real shop outside production | Above the page header, on sample-backed pages only. |
| **U3** | Dashboard with the later-phase boxes hidden | The grid closes up (screenshots). |
| **U4** | Admin Shops pages, tab strip and dashboard card | Copy the A2 queue and detail layouts (screenshots). |
| **U5** | The new change-request side panel | Fields as in §14.4, inside the existing side panel. |
| **U6** | Hours page: special days save from their dialog; "Until I reopen"; a 24:00 close; two new checks | As in §14.3. |
| **U7** | Description limit 300 → 500 characters | Match the application's limit, so copied descriptions fit. |
| **U8** | "Shops queue" sidebar item highlighted on the new Shops pages | Yes. |

---

## 20. Identifier appendix

- **Tables:** `partners`, `partner_record_events`, `shop_profiles`, `shop_licences`, `shop_hours_versions`,
  `shop_special_days`, `shop_temporary_closures`, `shop_change_requests`, `shop_files`,
  `partner_notifications`.
- **Enums (new):** `partner_profile_state`, `partner_effective_state`, `shop_licence_kind`,
  `shop_change_kind`, `shop_change_status`, `shop_file_purpose`, `partner_notification_kind`.
- **Enum reused:** `partner_document_state`.
- **Functions granted to authenticated:**
  - Owner: `my_partner_workspaces`, `my_shop_shell`, `my_shop_dashboard`, `my_shop_profile`,
    `my_shop_hours`, `my_partner_notifications`, `mark_partner_notifications_read`, `update_shop_details`,
    `save_shop_hours`, `save_shop_special_day`, `remove_shop_special_day`, `set_shop_closure`,
    `end_shop_closure`, `start_shop_file`, `finalize_shop_file`, `discard_shop_file`,
    `request_shop_change`, `withdraw_shop_change`, `submit_shop_profile`.
  - Storage policy helpers: `shop_file_upload_allowed`, `shop_file_readable`, `shop_file_staff_readable`.
  - Staff: `admin_shop_list`, `admin_shop_counts`, `admin_shop_get`, `admin_shop_history`,
    `admin_change_requests`, `admin_decide_shop_profile`, `admin_decide_shop_change`,
    `admin_record_shop_reverification`, `admin_open_shop_file`.
- **Functions, internal (no grant):** `is_partner_member`, `partner_new_reference`,
  `partner_insert_with_reference`, `partner_lock`, `partner_effective_state`, `partner_verified_on`,
  `shop_licence_status`, `shop_checklist`, `shop_owner_write_cap`, `shop_open_state`, `shop_apply_change`,
  `partner_create_shop_record`, `partner_backfill_shop_records`.
- **Trigger functions:** `partners_validate`, `partner_record_events_validate`, `shop_profiles_validate`,
  `shop_licences_validate`, `shop_hours_versions_validate`, `shop_special_days_validate`,
  `shop_temporary_closures_validate`, `shop_change_requests_validate`, `shop_change_requests_freeze`,
  `shop_files_validate`, `partner_notifications_validate`, `partner_applications_create_shop` (on the
  existing table).
- **Storage policies:** `shop_files_upload_own`, `shop_files_read_own`, `shop_files_read_staff`.
- **Index on an existing table:** none.
- **Settings:** the 11 keys of §10.
- **Audit actions:** §8.8. **New audit metadata key:** `ref` (the viewer shows it with a null value). **Error keys:** §8.9.
- **Permissions:** none new; `partner.shop.read`, `partner.shop.decide` and `dashboard.view` are reused.
- **Routes:** admin `/shops`, `/shops/changes`, `/shops/[id]`; partner none new.

---

## 21. Build tasks

**Gate.** P1-T1 starts only after the product owner has approved this spec and answered §19.2, and the spec
has been updated with those answers. Each task ends with all suites green at or above the baseline and a
short report. The next task starts only after the product owner accepts the previous report. T2 and T3
both depend only on T1 and may run one after the other in either sequence, never at the same time in the
same working tree.

| Task | Contents | Depends on | Must pass before the next task |
|---|---|---|---|
| **P1-T1 Database** | D12 reset and baseline; `13_p1_legacy` written and green on the current schema; M1–M7 (M8 if D5); pgTAP 14–17 and the `08` additions; `pnpm db:types`; `PARTNER_ERROR` keys; `docs/rls-matrix.md`; load measurements | approval and answers | `db:test` all green; `supabase db lint` no new warnings; types compile in every workspace; legacy file unchanged and green |
| **P1-T2 Admin** | colour baseline and before-screenshots; `features/shops`, routes, tabs, dashboard card, nav highlight, audit config (if D5); unit tests; admin journeys J-A1…J-A6 | T1 | admin lint, typecheck, unit tests and build; smoke and journeys green; after-screenshots compared |
| **P1-T3 Partner** | colour baseline and before-screenshots; composite source, `supabaseShopData`, translation, guard and resolver, actions, forms, panel, page states, strings, copy and colour guards; partner journeys J-P1…J-P11 | T1 | partner lint, typecheck, unit tests and build; smoke and journeys green; after-screenshots compared; copy review table |
| **P1-T4 End-to-end and regression** | full definition of done from the repository root (`lint`, `typecheck`, `test`, `build`, `test:e2e`, journeys, web sign-in e2e, `db:test`); manual QA matrix; final UI comparison | T2, T3 | every count at or above the baseline; zero new failures; axe zero critical or serious |

### 21.1 Files per task

Paths are relative to the repository root. **C** = create, **M** = modify. Any file not listed is not
touched. `apps/web` is never touched.

**P1-T1**

| C/M | Path |
|---|---|
| C | `supabase/tests/13_p1_legacy.test.sql`, `14_partner_records.test.sql`, `15_shop_hours.test.sql`, `16_shop_changes.test.sql`, `17_shop_staff.test.sql` |
| M | `supabase/tests/08_function_grants.test.sql` |
| C | `supabase/migrations/20261207120000_partner_record_enums.sql` … `20261207120600_shop_record_on_approval.sql` (M1–M7) and, if D5, `20261207120700_audit_viewer_shop_actions.sql` |
| M | `packages/db/src/database.types.ts` (generated by `pnpm db:types`) |
| M | `packages/core/src/partner/config.ts` (`PARTNER_ERROR`), plus its test file |
| M | `docs/rls-matrix.md` |

**P1-T2**

| C/M | Path |
|---|---|
| C | `apps/admin/src/test/colour-literals.test.ts`, `apps/admin/src/test/colour-literals.baseline.json`, `apps/admin/e2e-journeys/snapshots.spec.ts`, `apps/admin/e2e-journeys/shops.spec.ts` |
| C | `apps/admin/src/features/shops/{data.ts, actions.ts, schema.ts, errors.ts}`, `components/{shops-tabs.tsx, shop-list.tsx, change-list.tsx, shop-header.tsx, shop-cards.tsx, change-requests-card.tsx, history-timeline.tsx, decision-panel.tsx, shops-card.tsx}` and their tests |
| C | `apps/admin/src/app/(staff)/shops/page.tsx`, `shops/changes/page.tsx`, `shops/[id]/page.tsx` (plus `loading.tsx` where the A2 pages have one) |
| M | `apps/admin/src/app/(staff)/queues/[type]/page.tsx` (render `ShopsTabs` for `shop` only) |
| M | `apps/admin/src/app/(staff)/page.tsx` (Shops card) |
| M | `apps/admin/src/config/nav.ts`, `nav.test.ts` (prefix highlight) |
| M | `apps/admin/src/config/audit.ts` (only if D5) |
| M | `apps/admin/src/i18n/messages/en.json` |

**P1-T3**

| C/M | Path |
|---|---|
| C | `apps/partner/src/test/shop-copy.test.ts`, `colour-literals.test.ts`, `colour-literals.baseline.json`, `apps/partner/e2e-journeys/snapshots.spec.ts`, `apps/partner/e2e-journeys/shop.spec.ts` |
| C | `apps/partner/src/portal/data/supabase-shop.ts`, `portal/data/composite.ts`, `portal/data/translate-shop.ts`, `portal/data/source-marker.ts`, and their tests |
| M | `apps/partner/src/portal/data/index.ts` (return the composite), `portal/data/types.ts` (additive fields) |
| M | `apps/partner/src/portal/guard.ts`, `portal/resolve.ts`, `portal/types.ts`, and their tests |
| C | `apps/partner/src/features/shop/actions.ts`, `file-actions.ts`, `change-request-panel.tsx`, `profile-state-banner.tsx`; `features/notifications/actions.ts`; tests |
| M | `apps/partner/src/features/shop/{dashboard.tsx, profile-form.tsx, hours-form.tsx, today-card.tsx, validation.ts}`, `forms.test.tsx` |
| M | `apps/partner/src/features/portal-shell/ui/{form.tsx, time.ts, hours.ts, hours.test.ts, weekday-hours-editor.tsx, setup-checklist.tsx}`, `features/portal-shell/portal-shell.tsx` and `PortalPage` (sample-strip marker) |
| M | the shop pages under `apps/partner/src/app/[locale]/(portal)/w/[id]/` (dashboard, profile, hours, documents, notifications) only where they pass the new props |
| M | `apps/partner/src/i18n/messages/en.json`, `hi.json` |

**P1-T4:** no new files except the report; fixes go to the files above.

---

## 22. Review log

| Round | Date | Result |
|---|---|---|
| 0 | 2026-12-07 | Rev 1 written after Step A (the read-only analysis of the repository). |
| 1 | 2026-12-07 | Independent review by eight fresh-context reviewers (zoom-out, inventive, comprehension, design, structural, style, implementation readiness, codebase details). Rev 1 was not ready: 8 blockers and about 45 distinct majors. Rev 2 applies every accepted finding (record in `egm-review-p1/consolidated_review_report.md`, a working folder that is not committed). Main changes: file path fixed; duplicate audit index removed; lock taken after the access check; owner reads through functions only; hours stored as append-only versions; staff correction removed; suspended records hidden; one rule for "Verified"; no CHECK constraints; reasons linked by `ref`; translation table, return shapes and a file list added; sections renumbered to the brief's sequence. New decisions D13–D17, U6–U8. |
| — | 2026-12-08 | Product owner approved rev 2 and accepted every §19.2 recommendation. Build started with P1-T1. |
| — | 2026-12-08 | P1-T1 build notes (database). (1) The owner-write cap counts no file actions (§8.3). (2) The viewer shows `ref` with a null value (§8.8). (3) P-15 is enforced by a delete-rejecting trigger on `partners`, `shop_profiles`, `shop_licences` and `shop_files`, as on the other P1 tables. (4) `created_at` on the ordered P1 tables (`partner_record_events`, `shop_hours_versions`, `shop_special_days`, `shop_temporary_closures`, `shop_change_requests`, `partner_notifications`) defaults to `clock_timestamp()`, so "latest" is exact even inside one transaction. (5) The existing pgTAP list of public settings (`03_patient_profiles`) now includes the nine public shop settings of §10. (6) The partner app's error list gets the eight owner-facing keys of §8.9; its label test exempts the staff-only `own_record` and `stale_request`. |
| — | 2026-12-08 | P1-T2 build notes (admin). (1) The account deletion notice reads "The shop partner asked to delete their account" because the admin catalogue test forbids the word "owner"; the history actor key is `partner`. (2) Extra files beyond §21.1, all inside `features/shops`: `decisions.ts` (which actions the panel offers per state, mirroring §7.1; the database still decides), `format.ts`, `detail.fixture.ts`, `shops.test.ts`, `components/shop-status.tsx` (status labels) and `components/files-card.tsx` (a client component, so it cannot live in the server `shop-cards.tsx`). No `loading.tsx`: the A2 pages have none. (3) `apps/admin/src/lib/log.ts` allows the shop error keys as log outcomes. (4) `apps/admin/e2e-journeys/helpers.ts`: the journey purge also removes P1 rows of `admin.e2e.*` users (guards paused inside the LOCAL transaction), because approvals now create shop records; plus shop fixtures. (5) The history timeline is keyed on its newest row so it refreshes after a decision. |
| — | 2026-12-08 | P1-T3 build notes (partner). (1) The partner app has no zod dependency, so the owner read and action schemas live in `packages/core/src/partner/shop.ts` (core already holds the partner zod schemas); no dependency changed. (2) The route segment is `[workspaceId]`, not `[id]`. (3) Extra files: `features/shop/result.ts` (action result and error mapping), `submit-profile.tsx`, `change-control.tsx`, `p1-forms.test.tsx`, `portal/data/composite.test.ts`, `translate-shop.test.ts`. Shared components gained opt-in props only: `ConfirmDialog.onConfirm`, `Switch` extra props (dialog trigger), `SetupChecklist.recommendedLabel/footer`, `TimePicker.midnightLabel`, `WeekdayHoursEditor.maxIntervals/midnightLabel`, `hoursProblem(day, {maxIntervals})`, `IdentityHeader.verifiedOn` ("Verified on <date>" as text, §7.1), `StickySaveBar.pending`; without them Seed 1 behaviour is unchanged. (4) Shop-file finalise rebuilds the object path `<owner>/<file id>.<ext>` from the session for the 16-byte check (no new database function). (5) Recent sign-in for change requests reuses the onboarding email re-verify in the panel. (6) Existing tests updated for shop records: `guard.test.ts`, `resolve.test.ts`, `data.test.ts` (behaviour-based), the Seed 1 "never reach a server action" guard (explicit P1 allow-list), `portal.spec.ts` (shop seed through the recovery backfill; workspace id is the record id) and one line of `journeys.spec.ts`; the journey purge removes P1 rows. (7) `descriptionTooLong` keeps its Seed 1 text (300); real shops use the new `descriptionTooLongReal` (500). (8) Rewording L5 keys also changed sample pages; resolved in T4 (separate real keys). |
| — | 2026-12-08 | P1-T4 (end-to-end and regression). Owner decisions: (a) local `db:reset` before the final run; (b) the §14.6 L5 keys keep their Seed 1 text for sample pages and real shops read new keys (`…Real`, `portal.checklist.verifiedAddress`), so control pages stay identical; the copy guard allow-lists the sample-only keys by exact key and scans the real ones. Results: root lint, typecheck, unit tests and build green; `db:test` 1088/1088 after the reset; `supabase db lint` no new warnings; e2e smoke admin 10, partner 13, web 121 (alone; 6 timeouts when the three app suites ran at once); journeys admin 27/27, partner 27/27; web sign-in e2e 56/56; axe zero critical or serious on every journey page. Final UI comparison: all 18 control captures identical; no capture wider than its viewport. Open: partner J-P2 failed once in 8 full runs ("unavailable" on a details save), not reproduced with server logs on; journeys leave append-only audit rows that make `11_partner_review` test 76 fail again until the next local reset. The manual QA matrix (§17.5) is for a person to tick; the automated journeys cover each cell's flow. |
| 2 | — | Optional re-review; not requested. |
