# Goldfish Review Report (FINAL)

**Target:** `docs/specs/listing-l1-public-directory.md` (rev 1, lines 1-203)

**Verdict: NOT READY.** All three reviewers say so independently.

The data model itself is sound: a staff-state table, with visibility worked out at read time and no sync triggers. The problems are elsewhere:

- The CSP premise is wrong for public pages.
- The data and API contract is unspecified.
- The creation and backfill mechanics would lose partners.
- The admin reads are missing.
- Several product-rule, privacy and abuse gaps remain.

Once the blockers below are fixed and the owner decisions are answered, a rev 2 should reach "ready with changes".

## Reviewer Status

| Reviewer                       | Status    |
| ------------------------------ | --------- |
| `egm-implementation-readiness` | completed |
| `egm-design`                   | completed |
| `egm-codebase-details`         | completed |

Severity breakdown: 5 Blockers, 14 Majors, 14 Minors.

## Blockers

### B1. The §7 CSP plan does not work on public pages, and the host list is incomplete. Severity: Blocker

- **Lens:** all three. The synthesizer checked this in the code.
- **Scope:** §7 (lines 141-148), §10 (line 176).
- **Problem:**
  - Nonce and strict-dynamic exist only for the private route class (`packages/db/src/security/csp.ts:46-49`; `apps/web/src/proxy.ts:51-71`; `apps/web/src/security/route-class.ts:10-16`).
  - `/shops`, `/clinics`, `/doctors` and their detail pages are public. They get `script-src 'self' 'unsafe-inline'` with no nonce, so a "nonced loader" cannot exist and `maps.googleapis.com` is blocked.
  - `style-src 'unsafe-inline'` is already global (`csp.ts:60`), so the §10 CSP risk is moot.
  - `default-src 'self'` blocks Maps' blob workers.
  - `frame-src` is `'none'` (`csp.ts:65`).
  - Nothing implements "only on pages that show a map", because the CSP is chosen per route class.
  - The existing `buildCsp` option `google` means accounts.google.com in form-action. Do not reuse that name.
- **Fix:**
  - Add a "directory/map" route class in `packages/db/src/security/route-class.ts` and the web proxy. These pages render per request, so give them the nonce + strict-dynamic level.
  - Add an opt-in `maps?: boolean` option to `buildCsp` with the full host set from Google's current Maps CSP guide (verify it):
    - script-src: `https://maps.googleapis.com`
    - img-src: `https://*.googleapis.com`, `https://*.gstatic.com`, `https://*.google.com`, `https://*.ggpht.com`, `https://*.googleusercontent.com`, data:, blob:
    - connect-src: `https://*.googleapis.com`, `https://*.google.com`, `https://*.gstatic.com`
    - style-src: `https://fonts.googleapis.com`
    - font-src: `https://fonts.gstatic.com`
    - worker-src: `blob:`
    - frame-src: as the guide requires
  - Do the same in `adminCsp` for `/listings/*` (`apps/admin/src/proxy.ts:34-41`).
  - Keep the exact-string assertions at `csp.test.ts:35-36` valid (the option is opt-in), and add new cases there and in `e2e/security-headers.spec.ts`.
  - Delete the §10 CSP risk.

### B2. The data contract is undefined, and some fields do not exist. Severity: Blocker

- **Lens:** implementation-readiness, codebase-details.
- **Scope:** §3, §4.1, §4.2.
- **Problem:**
  - No source column is given for each public field. For example, the name could be `shop_profiles.display_name` or the application `business_name`, while a doctor's name is `type_details.full_name`. The phone source is not given either.
  - "Locality" exists in no table. The closest fields are `address_line2` and `landmark`.
  - The indexes on `lower(city)` and pincode name columns that `partner_listings` lacks.
  - The JSON shapes, the `p_after` cursor schema, the sort key, the `p_limit` bounds, the input limits and the error codes are all missing.
  - Doctor `years_experience`, `consult_mode`, `languages` and clinic specialities are optional (`partner_applications.sql:132-135`).
- **Fix:**
  - Add a field → source column table for each type, and a JSON example for each function.
  - Specify the cursor schema and a deterministic, non-paid sort (G11).
  - Say which table each index goes on, and define "locality" or drop it.
  - Omit null optional fields. Never infer consult mode.

### B3. Listing-row creation and backfill lose partners; the reference and audit mechanics are missing. Severity: Blocker

- **Lens:** all three.
- **Scope:** §4.1 (lines 64-68), §8.
- **Problem:**
  - The spec does pick the right latest bodies: `20261209130200_p3_functions.sql:313, 474, 554` and `20261207120100:151`. However:
    - `partner_create_shop_record` returns early when a partners row exists (`p3_functions.sql:490-493`). A shop that is suspended at migration time is skipped by an "approved only" backfill. On restore the early return skips the insert, so the shop is missing for good.
    - Inserting inside `partner_applications_validate` puts a side effect in a BEFORE INSERT OR UPDATE validator that fires on every draft save (`partner_applications.sql:434-436`), and the spec states no condition.
  - `partner_new_reference` rejects non-shop types (`20261207120100:164-166`).
  - `partner_insert_with_reference` retries only on `partners_reference_key`.
  - `13_p1_legacy.test.sql:60-69,112-119` counts every non-`shop%` audit row on the application or owner. Because the listing key is the application id, any `listing.*` audit at creation breaks the SHOP, CLIN and DOC assertions.
- **Fix:**
  - Shops: put `insert … on conflict (application_id) do nothing` before the early return.
  - Clinics and doctors: prefer the codebase-details option. Drop and re-create the existing trigger `partner_applications_create_shop` under the same name, AFTER, with WHEN `new.status='approved'` for all types, calling an idempotent creator. `13_p1_legacy:94-103` already excludes that name, so the pinned trigger list stays green.
  - Backfill every application with a partners row or status approved or suspended.
  - Give the new `partner_new_reference` body, a CLN-/DOC- retry helper that names the `partner_listings` reference constraint, and a rule that a later clinic or doctor partners row reuses the listing reference.
  - State "no audit row when a listing is created".
  - Add pgTAP cases for suspend → migrate → restore for all three types.

### B4. Admin reads, signatures, permissions and cost cap are missing. Severity: Blocker

- **Lens:** all three.
- **Scope:** §5, §8.
- **Problem:**
  - No function is defined for the Listings tabs, search and pagination, the single listing (address and pin), or the dashboard counts. `admin_queue_counts` is md5-pinned (`13_p1_legacy:78`).
  - The `admin_suggest_listing_pin` signature is not given.
  - The read permission for a list of mixed types is undefined (per-row `partner.<type>.read` via `partner_permission_key`).
  - There is no `NavKey` in `apps/admin/src/config/nav.ts`.
  - `own_record` is undefined for clinics and doctors.
  - No lock order is given (P1 locks the partners row first with `partner_lock`).
  - Geocoding runs before any DB call and "suggest" writes no audit row, so `staff_action_cap` (which counts audit rows, `partner_review_reads.sql:54-68`) can never cap Google spend.
- **Fix:**
  - Name every read and write function with signature, permission, grant and lock order.
  - Add a new counts function.
  - Add an audited `listing.pin_suggested` that is cap-checked in the DB before the Geocoding call.
  - Add the nav key, routes, feature folder (reuse the `apps/admin/src/features/shops` list, tabs and cursor pattern) and admin i18n keys.
  - Consider putting the shop pin card on the existing `/shops/[id]` page.

### B5. Doctors can be listed without a checked registration. Severity: Blocker

- **Lens:** design.
- **Scope:** §2.
- **Problem:**
  - Product Context §21 says an online-only doctor's "registration checked before listing", and hard rule 6 applies.
  - The P3 verified-documents gate covers only approvals after `20261209140000_p3_gate_on.sql`, and it is a setting that can go back to 0 (`p3_functions.sql:423-432`).
  - The backfill would publish doctors approved before P3 with an unverified medical registration.
- **Fix:** Add a DB listing condition for doctors: a live `medical_registration_certificate` with `verified_at` not null (consider the same for clinic registration), with pgTAP tests. The owner confirms the delisting effect (owner decision 3).

## Majors

- **M1. The privacy claim is false (§6, lines 113-116).**
  - Problem:
    - "Use my location" and the first-visit prompt send raw lat/lon to `/api/geo/reverse`, which forwards rounded coordinates to Nominatim (`location-provider.tsx:135,181-193`; `lib/geo.ts:81-94`).
    - `SavedLocation` has no coordinates.
    - Maps JS sends the visitor's IP to Google, and a map centred on the device would reveal the position to Google.
  - Fix:
    - Reword the claim, for example: "exact position stays on the device; the city lookup sends rounded coordinates to Nominatim via /api/geo/reverse; nothing stored".
    - Use a separate in-memory `navigator.geolocation` call for distance.
    - Forbid centring the map on, or marking, the device position.
    - Add Google to the D4 processor register and the privacy notice.
- **M2. These are the first anon-granted functions, with no abuse control (§4.2).**
  - Problem:
    - `08_function_grants.test.sql:59-62,76-90` asserts "never anon" for P1-P3, and its prefix regex at line 48 catches `shop_`/`partner_` names.
    - Anyone can page through every name, phone and address via PostgREST with the anon key. `p_after` has no shape check, and §10 does not mention scraping.
  - Fix, choose one:
    - (a) No anon grant. Only the Next server calls the RPCs, behind a per-IP limit (`rate_limit_hit` or Upstash per §24).
    - (b) Keep anon, but require a city or PIN, a query of at least 2 characters, `p_limit` of at most 20 in the DB, a strict cursor schema and a statement_timeout, and record the accepted scraping risk.
  - Either way, name the functions outside the P1 prefix regex and add an L1 block to `08_function_grants`.
- **M3. Visibility rules have errors and gaps (§2).**
  - Problem:
    - "withdrawn" is not an application status (`partner_enums.sql:14-15`).
    - Shops should use `partner_effective_state(partner_id) = 'approved'` (`partner_records.sql:225-237`) as the single source; it already folds in the application status.
    - It is not stated that pending change requests do not hide a shop, or that the public sees applied values.
    - An owner who asked for account deletion (`owner_deletion_requested`) is not covered.
  - Fix: correct and complete §2, and add a pgTAP case for each rule.
- **M4. Consent version bump empties the directory (§2 item 2).**
  - Problem: `has_current_consent` requires the current `legal_versions` version (`20261127090200:96-111`), still `draft-2026-11`. Publishing the final text delists every partner, and approved partners have no way to re-consent.
  - Fix: the owner decides the rule (owner decision 2); plan the re-consent or withdrawal flow.
- **M5. Licence line and expiry (§3).**
  - Problem: expiry does not change profile_state (`20261207120200:84-97`). The line must also exclude rejected or `needs_update` licences. "Verified" on shops, next to "Registered Doctor", risks implying company verification (hard rule 6).
  - Fix:
    - Reuse `shop_licences_json`, `shop_licence_status` and `shop_date_ist`.
    - Hide the shop or show "Licence expired" (owner decision 1).
    - Reword to "Drug licence checked on <date>".
- **M6. Clinic addresses are called "verified" but are applicant claims (§3, §5.1).**
  - Problem: `partner_applications.sql:253` says clinic addresses are "never shown to patients as verified", yet §5.1 and the pin page use "verified address" for clinics.
  - Fix: use "address" wording for clinics in both public and admin.
- **M7. Pin staleness, races and transitions (§4.1, §5.1).**
  - Problem: resetting the pin in `shop_apply_change` covers one write path only. A confirm that races an address change stores a pin for the old address. The transitions are undefined: can suggest overwrite a confirmed pin, can staff confirm without a suggest, do hidden listings appear in the queue?
  - Fix:
    - Store a `pin_address_fingerprint` and treat the pin as unconfirmed when it differs from the current address. This removes the `shop_apply_change` re-create.
    - Have `admin_confirm_listing_pin` take the fingerprint the staff member saw, raise `stale_request` on mismatch, and lock the partners row first.
    - Define the transitions.
- **M8. City matching is brittle (§4.2, §6).**
  - Problem: the visitor's city is India Post's District or a Nominatim town (`geo.ts:41,50-55`), while the partner's city is free text. "Gurgaon" and "Gurugram" do not match, which gives a false empty state.
  - Fix: add a normalised city key, or match on the PIN's first 3 digits. Define the fallback order (PIN, then district, then city).
- **M9. Home rows have no data path and the card would fabricate fields (§6, lines 123-125).**
  - Problem:
    - "/" is prerendered and cacheable (`(public)/page.tsx:5`; `security-headers.spec.ts:26`), and the saved city is in localStorage only.
    - `DoctorCard` shows fee, next slot, rating and a Book CTA (`doctor-card.tsx:29-79`).
    - The headings "Verified doctors (near you)" (`en.json:160,184`) sit above Registered Doctor cards, against hard rule 6.
    - The signed-in `NearYouSection` (`features/patient-home/sections/home-sections.tsx:502-530`) still shows samples and is not addressed.
  - Fix:
    - Fetch on the client after hydration, with a skeleton, hidden when empty.
    - Add a card variant without the fabricated fields, and take the badge from the DB payload (`badge: 'registered'` → `DoctorBadge`).
    - Retitle the en/hi keys.
    - Cover `NearYouSection`.
- **M10. List page contract, flag-off and stubs (§6).**
  - Problem: missing URL params (`?city=&pin=&q=&open=&after=`), first-visit behaviour, and Suspense or loading boundaries under `cacheComponents`. With `shopNetwork` off, `/shops` and `/shops/[ref]` must 404 before streaming; a late `notFound()` returns 200 (`[...slug]/page.tsx:20-21`).
  - Fix: specify these, and remove the doctors, clinics and shops entries at `config/stub-pages.ts:17-20` (keep the `pages.*` title keys).
- **M11. "No caching" conflicts with the scale rule (§6, lines 127-128; Product Context §24 ISR/CDN).**
  - Problem: every request hits Postgres, `shop_open_state` runs per row, and `p_open_now` with keyset paging gives short pages.
  - Fix: use `'use cache'` with a short `cacheLife` (e.g. 60 s) and accept that window (owner decision 6), or add a signed revalidate webhook from admin.
- **M12. Shop photo cannot be served safely (§3).**
  - Problem: the logo is an unscanned upload in the private `partner-documents` bucket. Waiver W1/D25 covers staff only, there is no anon storage policy, and img-src is 'self' only.
  - Fix: defer the photo, or serve it via a same-origin route that re-encodes it (a new SUPABASE.md rule 9 exception). Never link the raw object.
- **M13. Audit and test plan (§8, §9).**
  - Audit problem: `listing.*` needs `admin_audit_page` re-created from `20261207120700` (output columns pinned) and `AUDIT_ACTIONS` extended in `apps/admin/src/config/audit.ts`. `audit_metadata_visible` is md5-pinned (`13_p1_legacy:82`), so no new metadata keys can become visible.
  - Test problem: "Existing suites unchanged" is false. The default web Playwright run has no DB env (`playwright.config.ts:24-27`), yet `patient-only.spec.ts:16-21` and `home.spec.ts:130-143` expect 200 and a clean axe run on these routes. These break:
    - `home.spec.ts:42-62,117-121`
    - `security-headers.spec.ts:90-93`
    - `e2e-auth/signed-in-home.spec.ts:20`
    - `home-sections.test.tsx:36-37`
  - Fix:
    - State the audit metadata for each action.
    - Define the no-DB behaviour (an error state with 200), or move these pages to the local-DB suite.
    - List the test edits.
    - Specify the seeding (avoid "partner" in names: `src/test/partner-free.ts:9-30`), the Maps JS stub (route intercept) and the pgTAP plan counts.
- **M14. Conflicts with earlier decisions, and no alternatives section.**
  - Problem:
    - D9 (Product Context §22, line 590) says the shop places its pin and an admin confirms. L-2 overrides it, and §22 has top precedence.
    - P1 §2.3 promised in the partner app, backed by a forbidden-copy test, that shops are not visible to patients. L1 makes them public with no partner notice or copy change.
    - The feature-spec standard requires an Alternatives section. Design and codebase-details rated this Blocker; it is ranked Major here because the owner already decided L-1 to L-4.
  - Fix:
    - Propose a D9 amendment for the lead to apply.
    - Add the partner-app notice and copy change to scope.
    - Add an Alternatives section: Mappls or Ola vs Google, list-only L1, PostGIS vs browser distance, anon RPC vs server-only, AFTER trigger vs validator side effect, reset vs fingerprint, per-request vs short TTL.

## Minors

1. Give exact migration names (e.g. `20261210120000_l1_listings.sql`, `20261210120100_l1_functions.sql`) and the source lines of each re-created body.
2. Add FK indexes on `partner_id` and `pin_confirmed_by` (SUPABASE.md:136). State that deny-all RLS is intentional (SUPABASE.md:313), and add the rls-matrix row.
3. Follow the P1 convention: BEFORE-trigger validation raising `invalid_field`, not CHECK constraints. Enforce "no coordinates for doctors" in the table. Share the `isInIndia` bounds (`geo.ts:23-25`) with SQL.
4. Reuse the existing DB helpers: `partner_permission_key`, `staff_reason_ok`, `staff_action_cap`, the `shop_staff_record` pattern, `partner_verified_on`.
5. Env:
   - `apps/web/.env.example:59-61` already has `NEXT_PUBLIC_MAPS_PUBLIC_KEY` and `MAPS_SERVER_KEY`. Rename or remove them.
   - turbo.json already covers `NEXT_PUBLIC_*`; add only `GOOGLE_MAPS_SERVER_KEY`, admin only.
   - Keys are optional in `env-check.ts`.
   - Restrict the server key by API (Vercel has no static IPs).
   - Use a separate browser key for previews (a `*.vercel.app` referrer is open to any Vercel site).
6. Specify the loader URL params (`v`, `libraries=marker`, `language`, `region=IN`, callback).
7. List the i18n keys for web and admin, en and hi.
8. Directions link: specify the URL encoding, and label the address fallback "Directions by address".
9. Define `p_open_now` for clinics and doctors (ignore it or reject it). A shop with no hours shows "Closed"; say so or show "Hours not listed".
10. Online-only doctors: §2 and §3 contradict each other on showing a city, and a city filter excludes them (owner decision 4).
11. Patient-only wording: no public label is specified for shops and clinics. Never reuse the "Registered partner" strings.
12. `shop-map-teaser.tsx` already links to `/shops`. Only its "No map SDK" comment needs updating.
13. Google Maps Platform terms may limit how long geocoded lat/lng can be stored. Confirm, and treat confirmed pins as staff-placed data or store the place_id.
14. Remove "only on map pages" from the §10 CSP risk (see B1).

## Owner decisions

1. **Anon access.** Grant the public reads to anon (scraping accepted, DB limits), or serve them server-only with per-IP rate limits.
2. **Listing consent.** Must it be the current version, or is any granted, unwithdrawn consent enough? Plus a re-consent or withdrawal flow for approved partners.
3. **Doctor listing gate.** Require a verified medical registration, which delists pre-P3 approvals until verified. Is approval enough, or is a separate "Activate" needed (§19/§20)? Hide on an expired registration?
4. **Online-only doctors.** Show a city or not, and how they appear in city search.
5. **Expired or rejected drug licence, and deletion-requested owners.** Hide them, or show "Licence expired"? And the wording "verified" vs "checked".
6. **Caching window.** Is about 60 s of staleness after hide, pause or suspend acceptable?
7. **Shop photo in L1.** Defer it, or serve it re-encoded.
8. **Home rows.** Client fetch or keep the samples. The new heading wording. The signed-in Near you section.
9. **Google as a data processor.** Add it to the D4 register and update the privacy notice. Accept the Maps terms on storing coordinates.
10. **Map-page CSP.** Accept the Google hosts on the public directory pages.
11. **D9 amendment and partner notice.** Amend D9 for L-2 (propose it in Product Context §22; do not edit silently), and add partner-app copy and notice that shops become public (revisits P1 §2.3).
12. **Already open in the spec.** The `@types/google.maps` devDependency, and indexability of list vs details pages.
