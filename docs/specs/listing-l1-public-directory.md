# L1: Public directory of shops, clinics and doctors, with maps

Status: rev 2 (2026-12-10). Rev 1 was reviewed by three Goldfish reviewers (not ready: 5 blockers, 14
majors, 14 minors; report `egm-review-l1/consolidated_review_report.md`, a working folder that is not
committed). Rev 2 applies all of them and the owner's answers L-1..L-11 (§14). The owner said "go
ahead" on 2026-12-10; this revision records the review fixes. Builds on T3/T4, P1, P2, P3. Product rules:
Product Context §5 Model B, §9, §13 (doctor badges), hard rule 6, §24. Migrations on the remote are never
edited; re-created functions start from their latest body.

## 1. Goal and scope

Patients find **real, approved** medical shops, clinics and independent doctors on acurexpress.com: by
PIN code or city (prefilled from the saved delivery location), on a Google map with a matching list, and
on a details page with Call and Get directions. Nothing is fabricated; empty states are honest.

Out of scope: booking, assistance requests, orders and stock, clinic/doctor self-service profiles (hours,
photos, rosters), shop photos (the logo is an unscanned private upload, M12), reviews, the "A-CureXpress
Verified" badge, partner-placed pins, sitemap, analytics events, a partner re-consent flow.

## 2. Who is listed (decided in the database, one internal function `partner_listing_visible`)

All of:
1. Application status is `approved` (suspended and rejected are not listed; there is no withdrawn status).
2. The owner's **latest** `partner_listing` consent row is granted, **any version** (L-5). A later
   withdrawal (granted = false) delists. Publishing new listing terms does not delist anyone.
3. The owner has no open account-deletion request.
4. Staff have not hidden the listing (§5.3).
5. Per type:
   - **Shop**: `partner_effective_state(partner_id) = 'approved'` (folds in the application state and
     pause). The drug licence is not expired (`shop_licence_status <> 'expired'`) and not rejected
     (P3 `rejected_at is null`) (L-6). Pending change requests do not delist; the public sees the
     applied (current) values.
   - **Clinic**: a live verified `clinic_registration_certificate` (P3) (developer's call, consistent
     with L-9).
   - **Doctor**: a live verified `medical_registration_certificate` (P3) (L-9). Doctors approved before
     P3 stay unlisted until staff verify that document.

**On the map** additionally: a pin in state `confirmed` whose address key matches the current address
(§4.3). Shops and clinics without one are still listed (directions by address). **Doctors are never on
the map and never show a street address.**

## 3. Public fields and their sources

Optional fields that are null are omitted, never guessed.

| Field | Shop | Clinic | Doctor |
|---|---|---|---|
| name | `shop_profiles.display_name` | `partner_applications.business_name` | `type_details.full_name` |
| phone | `shop_profiles.primary_phone` | `business_mobile` | none in L1 |
| address | `shop_profiles` address_line1, address_line2, landmark, city, state_code, pincode | same columns on the application | none |
| area line | address_line2, else landmark | same | city, or "Online consultation" for online-only |
| city, pincode | `shop_profiles` | application | city of the application (in-person doctors) |
| extra | open now and weekly hours (P1 `shop_open_state`, `shop_hours_json`), "Drug licence checked by HCQ on <date>" only when the licence is verified, valid and not rejected, "Medicine availability: confirm with the shop" | `type_details.specialities` | speciality, qualifications, years_experience, languages, consult_mode (only if given), label `registered` |
| map | confirmed pin | confirmed pin | never |

Wording: clinic addresses are "Address" (applicant-provided), never "verified address"; shop addresses
are the P1 reviewed address. The doctor label is rendered with the existing `RegisteredBadge` from a
`badge: "registered"` value in the payload; the Verified badge is never shown in L1. No owner names,
PAN, GSTIN, emails, registration numbers, document files, staff names or staff ids are ever returned.
Provider text is shown as entered (D16).

## 4. Database

### 4.1 Files
- **M1** `20261210120000_l1_listings.sql`: table, validation trigger, indexes, RLS, setting
  `staff_listing_actions_per_hour` (120), re-created `partner_new_reference(p_type)`.
- **M2** `20261210120100_l1_functions.sql`: helpers, public reads, staff functions, re-created trigger
  function and trigger, re-created `admin_audit_page` (latest body, `listing.*` added to its action
  prefixes), backfill.

### 4.2 `partner_listings` (RLS on, no policies, no grants: deny-all on purpose; reads go through functions)

| Column | Notes |
|---|---|
| `application_id uuid primary key` → partner_applications | |
| `partner_type partner_type not null` | |
| `partner_id uuid null` → partners (indexed) | shops |
| `reference text not null`, constraint `partner_listings_reference_key unique` | shops: the P1 `SHP-` reference; clinics `CLN-`, doctors `DOC-` |
| `lat`, `lng double precision` | both or neither; India box lat 6.0-37.6, lng 68.0-97.5 (same as web `isInIndia`); never for doctors |
| `pin_state text not null default 'none'` | `none`, `suggested`, `confirmed`; `none` ⇔ no coordinates |
| `pin_address_key text` | md5 of the normalised address the pin was set for |
| `pin_set_at timestamptz`, `pin_set_by uuid` → staff_members (indexed) | never public |
| `hidden_at`, `hidden_reason`, `hidden_by` (indexed) | all set or all null; reason 1-500, staff-only |
| `created_at`, `updated_at` | `set_updated_at` trigger |

Validation in a BEFORE trigger raising `invalid_field:<column>` (P1 convention). `partner_type` and
`application_id` never change. No delete (reject_mutation).

### 4.3 Creation, references, address key
- `partner_new_reference(p_type)` re-created: prefix `SHP-`, `CLN-`, `DOC-` by type (same alphabet and
  sampling).
- `partner_listing_ensure(p_application) returns void` (internal, idempotent): inserts the row with
  `on conflict (application_id) do nothing`. Shops take `partner_id` and `reference` from `partners`;
  clinics and doctors generate a reference, retrying up to 5 times on `partner_listings_reference_key`.
  **No audit row** (keeps the P1 legacy audit counts).
- The trigger function `partner_applications_create_shop()` is re-created: shops as today
  (`partner_create_shop_record(new.id, 'approval')`), then `partner_listing_ensure(new.id)` for every
  type. The trigger keeps its name and is replaced with `create or replace trigger` (no drop), firing
  `after update of status ... when (new.status = 'approved' and old.status is distinct from new.status)`
  for all types. The P1 legacy trigger list stays unchanged (it already names this trigger).
- Backfill: `partner_listing_ensure` for every application in status approved or suspended, and every
  application with a partners row, so a suspended-then-restored partner is never lost.
- `partner_listing_address(p_application) returns table(line text, city text, pincode text, key text)`
  (internal): the current address (shop_profiles for shops, the application for clinics), and `key` =
  md5 of the lower-cased, whitespace-normalised parts. A pin counts as confirmed only while
  `pin_address_key = key`; a changed address therefore drops the shop off the map until staff confirm
  again (no change to `shop_apply_change`).

### 4.4 Public reads (granted to `service_role` only; called by the web server, never by browsers, L-8)
Names start with `directory_` (outside the P1 grant-test prefixes).
- `directory_search(p_type partner_type, p_pincode text, p_city text, p_query text, p_open_now boolean,
  p_after jsonb, p_limit integer) returns jsonb`:
  - Place: a 6-digit PIN matches listings with that PIN first (rank 0), then the same first three digits
    (rank 1, same postal district); else a city matches by a normalised key (lower case, letters only)
    with a small alias table (gurgaon=gurugram, bombay=mumbai, calcutta=kolkata, bangalore=bengaluru,
    madras=chennai, mysore=mysuru, poona=pune, baroda=vadodara, trivandrum=thiruvananthapuram) (rank 0).
    Online-only doctors match every place (rank 2). At least one of PIN or city is required
    (`invalid_input`).
  - `p_query` (optional, 2-60 characters): name prefix, case-insensitive.
  - `p_open_now`: shops only (ignored for other types). A shop with no hours is never "open".
  - Order: rank, then lower(name), then reference. `p_after = {"rank": int, "name": text, "ref": text}`
    (strict shape, else `invalid_input`). `p_limit` 1-20 (default 20).
  - Returns `{"rows": [...], "next": cursor|null}`; each row: `reference`, `type`, `name`, `area`, `city`,
    `pincode` (shops/clinics), `phone` (shops/clinics), `lat`/`lng` (confirmed pin only), shops:
    `open_now`, `has_hours`; clinics: `specialities`; doctors: `speciality`, `qualifications`,
    `years_experience`, `languages`, `consult_mode`, `badge`.
- `directory_entry(p_reference text) returns jsonb`: a listed partner's details (§3 fields; shops add
  `hours` (P1 week), `special_days`, `closure`, `licence_checked_on`), or null for unknown, unlisted or
  hidden (indistinguishable).
- `directory_cities(p_type partner_type) returns table(city text, listings integer)`: cities with at least
  one listing, for the empty state (top 8 by count).
Inputs are length-checked (PIN `^[1-9][0-9]{5}$`, city 2-60, reference `^(SHP|CLN|DOC)-[A-Z2-9]{6}$`).

### 4.5 Staff functions (granted to `authenticated`)
Permission per row: `partner_permission_key(type, 'read' | 'decide')`. Own: the application's owner is
the caller → `own_record`. Lock order: the partners row first for shops (`partner_lock`), then the
listing row. Cap: `staff_action_cap` over `listing.pin_suggest_requested`, `listing.pin_suggested`,
`listing.pin_confirmed`, `listing.hidden`, `listing.shown` with `staff_listing_actions_per_hour`.
Audit metadata never holds coordinates or reasons (`{"type": <partner_type>}` only).
- `admin_listings(p_view text, p_search text, p_after jsonb, p_limit integer) returns jsonb`: views
  `pins` (listed-or-listable shops and clinics whose pin is not confirmed for the current address, not
  hidden), `hidden`, `all`; search: reference or name prefix; only types the caller may read; keyset on
  (created_at, application_id).
- `admin_listing_get(p_application uuid) returns jsonb`: reference, type, name, address and its key,
  pin (lat, lng, state, current = key matches), hidden (at, reason, by name), `listed` and the list of
  reasons it is not listed (`not_approved`, `no_consent`, `deletion_requested`, `hidden`, `shop_state`,
  `licence_expired`, `licence_rejected`, `registration_unverified`), `can_decide`, `is_self`.
- `admin_listing_counts() returns table(view_name text, item_count bigint)`: `pins`, `hidden` (types
  the caller may read).
- `admin_listing_pin_request(p_application uuid) returns jsonb`: decide permission, own, doctor →
  `invalid_input`, cap; writes audit `listing.pin_suggest_requested` **before** the app calls Google;
  returns the address line to geocode and its key.
- `admin_set_listing_pin(p_application uuid, p_lat double precision, p_lng double precision, p_state text,
  p_address_key text) returns void`: state `suggested` or `confirmed`; the key must equal the current
  address key (`stale_request` otherwise); suggest may replace any pin; confirm may be done without a
  suggestion (manual pin); audit `listing.pin_suggested` or `listing.pin_confirmed`.
- `admin_hide_listing(p_application uuid, p_reason text)` (staff reason rules) and
  `admin_show_listing(p_application uuid)`; audit `listing.hidden` / `listing.shown`.

## 5. Admin app

### 5.1 Listings
- Nav item **Listings** (any `partner.*.read`), routes `/listings` (tabs Pins to confirm, Hidden, All;
  search; paging like `/shops`) and `/listings/[reference]`.
- Listing page: name, type, address, listing status with reasons, a Google map with a draggable marker.
  **Suggest from address**: `admin_listing_pin_request` → server action calls the Geocoding API
  (`GOOGLE_MAPS_SERVER_KEY`, `region=in`, `components=country:IN`) → `admin_set_listing_pin(...,
  'suggested', key)`. Geocoding failure or no result: "Couldn't find this address. Place the pin on the
  map." **Confirm pin** stores the marker position as confirmed. Without the browser key the map shows
  "Map unavailable" and staff can still hide/show.
- **Hide / Show** with a reason dialog.
- Dashboard card "Listings": pins to confirm, hidden.
- Feature folder `features/listings` (schema, data, actions, errors, components), audit labels, en
  strings. CSP: `/listings` pages get the maps option.

## 6. Patient site (apps/web)

### 6.1 Pages and URLs
- `/shops` (only when flag `shopNetwork` is on; checked before any streaming, else 404), `/clinics`,
  `/doctors`; details `/shops/[reference]`, `/clinics/[reference]`, `/doctors/[reference]`. The stub
  entries for these three paths are removed from `config/stub-pages.ts`.
- List URL: `?pin=462001` or `?city=Bhopal`, plus `&q=`, `&open=1` (shops), `&after=` (cursor). Without
  pin/city the page uses the saved delivery location (client) and replaces the URL; the server render
  shows the default (Bhopal 462001) until then.
- Layout: list first; on wide screens map beside the list; on phones a "List / Map" switch. Selecting a
  row highlights its marker and the reverse; markers have accessible titles; the list is the accessible
  primary view.
- States: loading skeleton, empty ("No <type> listed near <place> yet." plus up to 8 cities from
  `directory_cities`), error with retry ("The directory is unavailable right now."), map unavailable.
- Details: §3 fields, map (shops/clinics with a confirmed pin), Call (`tel:`), Get directions:
  `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>` or, without a pin, "Directions by
  address" with the URL-encoded address. Doctors: "Booking opens soon". Not listed → "This listing isn't
  available" content, `noindex`.
- Indexing: details pages indexable (canonical), list pages `noindex` (L-11 default).

### 6.2 Data path and freshness
- Server-only module `features/directory/server.ts` calls the `directory_*` functions with the
  service-role client inside `'use cache'` functions with `cacheLife` of 60 seconds (L-10): a hide,
  pause or suspension disappears within a minute.
- Rate limit per visitor (hashed IP via the existing `rate_limit_hit`): 120 directory requests a minute;
  over the limit → the error state (429 on the API route).
- `GET /api/directory?type=&pin=|city=&q=&open=&after=` for client fetches (Home rows, "load more"),
  same limits, `Cache-Control: public, max-age=60`.
- Without database env (the default smoke e2e run) pages render the error state (200, axe clean).

### 6.3 Location and distance (privacy)
- The place comes from the saved delivery location (city + PIN, already on the device). "Use my location"
  is the existing feature: it sends rounded coordinates once to `/api/geo/reverse` (Nominatim) to find
  the city; nothing is stored.
- **Distance**: "Sort by distance" asks the browser for the position (memory only, never sent to our
  servers or to Google), computes straight-line distance to confirmed pins and sorts the current results.
  The map is never centred on, and never marks, the visitor's position.
- Loading the Google map sends the visitor's IP and map requests to Google: Google becomes a data
  processor for visitors (privacy notice update, owner/HCQ item §13).

### 6.4 Home
- `doctors-row` and `clinics-row` (public Home) and the signed-in "Near you" section fetch
  `/api/directory` after load for the saved place; skeleton while loading; the row hides when there are
  no rows or on error. New cards `DirectoryDoctorCard` and `DirectoryPlaceCard` (no fee, slot, rating or
  Book button). Headings become "Doctors on A-CureXpress" and "Clinics near <city>" (en/hi); the sample
  note goes from those rows. `shop-map-teaser` keeps linking to `/shops` (comment updated).
- Web stays patient-only (no partner sign-up wording outside the footer band).

## 7. Partner app
The shop dashboard shows the listing state from `my_shop_dashboard` (re-created from P2, additive key
`listing: {listed, on_map}`): "Listed in the patient directory" (+ "Shown on the map" when pinned) or
"Not listed for patients yet". `shop-copy.test.ts` allows exactly these strings. Product Context D9
(partner places the pin) is superseded by L-2 in this module; the amendment is **proposed** to the project
lead in the report, not edited.

## 8. Google Maps

- Keys (owner, in git-ignored env files): `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` (Maps JavaScript API,
  HTTP-referrer restricted; a separate key for preview deployments recommended), `GOOGLE_MAPS_SERVER_KEY`
  (Geocoding API, API-restricted; read only by the admin server). Old placeholders
  `NEXT_PUBLIC_MAPS_PUBLIC_KEY` / `MAPS_SERVER_KEY` in `apps/web/.env.example` are replaced. turbo.json
  adds `GOOGLE_MAPS_SERVER_KEY` (NEXT_PUBLIC_* already passes). Both keys are optional (fallbacks).
- Loader: a client component injects `https://maps.googleapis.com/maps/api/js?key=…&v=weekly&loading=async
  &libraries=marker&language=<en|hi>&region=IN&callback=…` once, with the page nonce. Minimal local type
  declarations (no `@types/google.maps` dependency). Classic markers (no Map ID needed).
- CSP: `buildCsp` gains an opt-in `maps` option adding Google's documented hosts: script-src
  `https://maps.googleapis.com`; img-src `https://*.googleapis.com https://*.gstatic.com
  https://*.google.com https://*.ggpht.com https://*.googleusercontent.com`; connect-src
  `https://*.googleapis.com https://*.google.com https://*.gstatic.com`; font-src
  `https://fonts.gstatic.com`; style-src `https://fonts.googleapis.com`; worker-src `blob:`. The web
  proxy gives the directory paths (`/shops`, `/clinics`, `/doctors` and below, any locale) a per-request
  nonce with strict-dynamic **and** the maps option; the admin proxy does the same for `/listings`.
  Other pages are unchanged.
- Confirmed pins are staff-placed data (staff check or move every pin), stored as coordinates.

## 9. Tests
- pgTAP `20_public_listings`: every §2 rule (one partner per rule), any-version consent and withdrawal,
  deletion request, expired and rejected licence, unverified registrations, doctors never return
  coordinates/address/phone, no private keys in payloads, PIN/district/city/alias matching, online-only
  doctors everywhere, open-now, cursor and limits, input errors, references (types, uniqueness, retry),
  ensure idempotent, suspend → restore keeps the listing, backfill, address-key staleness, pin rules
  (pair, India box, doctors, stale_request, own_record, permission, cap), hide/show, staff reads per type,
  grants (directory_* service_role only; staff functions authenticated only).
- `08_function_grants`: an L1 block. `13_p1_legacy`: unchanged and green.
- Web unit: directions URLs, distance (only with both positions), list/map selection sync, states,
  CSP `maps` option and route matching, i18n keys. Web smoke e2e edits: home rows (now hidden without a
  DB), patient-only and security-header expectations for the directory routes. Web local-DB e2e (the
  `e2e-auth` suite): search by PIN and city, details, hidden partner disappears (after cache), axe at
  360 px, Google script stubbed by route interception.
- Admin unit and journey: suggest (Geocoding mocked), confirm, stale key, hide/show, counts.
- Partner unit: dashboard listing line; copy test.

## 10. Risks
- Google cost: map loads only where a map is shown (list-first on phones); geocoding only on staff
  request and capped; budget alerts (owner).
- Address quality in tier-2/3 towns: staff confirmation is the control.
- Stale clinic/doctor data until their self-service profiles exist; staff can hide.
- Scraping: server-only access + per-IP limits + 20-row pages.

## 11. Release order
M1-M2 (additive; nothing reads the new table yet), then admin (pins), then web and partner. Until pins
are confirmed, shops and clinics show in lists only.

## 12. Alternatives considered
- Mappls / Ola Maps instead of Google: owner chose Google (L-1).
- Anonymous RPC access: rejected (scraping), L-8.
- PostGIS distance in the database: not needed; distance is computed on the device for privacy.
- Listing row created in the validation trigger: rejected (side effect on every draft save); the
  existing approval trigger is reused.
- Resetting pins in `shop_apply_change`: replaced by the address key (covers every write path).
- Per-request reads: replaced by a 60 s cache (L-10).
- List-only L1 without maps: rejected by the owner's request.

## 13. Items for the owner / HCQ (not code)
- Privacy notice and processor register: add Google Maps (visitor IP and map requests).
- Proposed amendment to Product Context D9: "In L1, HCQ staff set shop and clinic pins from the reviewed
  address (automatic suggestion, staff confirmation); partner-placed pins may come later."
- Google Cloud budget alerts; separate preview browser key.

## 14. Decisions (owner, 2026-12-10)

| # | Decision |
|---|---|
| L-1 | Google Maps (Maps JavaScript + Geocoding) |
| L-2 | Pins: automatic suggestion, staff confirm |
| L-3 | Doctor fields: standard set, no registration number (replaced for the doctor details page by DP-2, owner 2026-12-30, docs/specs/doctor-dp1-profile-details.md; list rows still carry none) |
| L-4 | Shops, clinics and doctors in one step |
| L-5 | Listing consent: any accepted version |
| L-6 | Expired drug licence hides the shop |
| L-7 | Online-only doctors in every city, marked "Online consultation" |
| L-8 | Directory reachable only through our server, rate-limited |
| L-9 | Doctors listed only with a verified medical registration |
| L-10 | Up to 60 seconds before hide/pause/suspend shows on the public site |
| L-11 | Home rows show real listings with honest headings; details indexable, lists noindex (default) |

## 16. L1.1 addendum (2026-12-10, rev 2 after a quick review): nearest results, online doctors, verifying approved partners

Owner, 2026-12-10, after the first live look ("no clinic is showing"; xPress: 1 approved clinic with an
unverified registration certificate, 1 approved shop with a draft profile): L-12 "nearest" uses real
distance (Google); L-13 doctors: online consultation first, then nearest in-person. Approved "yss". A
quick implementation-readiness review (2 blockers, 7 majors) is applied below; developer calls marked.

### 16.1 Nearest listed shops and clinics (L-12)
- **Origin = the searched PIN code, never the device** (developer's call: PIN only, so geocoding keys are
  bounded to valid PINs; a city-only search gets no nearest section). The web server asks the Geocoding
  API `components=country:IN|postal_code:<pin>` (server key, never logged with the visitor's IP). A
  result counts only if its types include `postal_code` and it is not a `partial_match`.
- Cache: `'use cache'` with cacheLife `{ stale: 3600, revalidate: 604800, expire: 2592000 }` (at most 30
  days, Google's caching limit). Transport errors and `OVER_QUERY_LIMIT` / `REQUEST_DENIED` /
  `UNKNOWN_ERROR` / `ZERO_RESULTS` **throw** (never cached); the caller shows no nearest section. The
  default cache handler is per server instance; accepted (bounded by the PIN space and the per-IP limit).
- `directory_nearest(p_type partner_type, p_lat double precision, p_lng double precision, p_limit integer
  default 10) returns jsonb` (service_role only): listed shops or clinics with a confirmed, current pin
  (filtered on the pin before the listing rules), haversine distance `6371.0088 * 2 * asin(least(1,
  sqrt(...)))`, within **300 km** (developer's call), ordered by distance, name, reference; 1-10 rows,
  each the §3 list row plus `distance_km` (one decimal). Origin outside the India box (lat 6.0-37.6, lng
  68.0-97.5) or null: `invalid_input`. Doctors: `invalid_input`.
- When: the first page (`after` absent) of a shop or clinic search returned no rows and a PIN is known
  (from the URL, or the default 462001). The name and open-now filters do not apply to nearest (the
  heading says "Nearest listed clinics to <PIN>"). `/api/directory` adds `nearest` under the same
  conditions; the Home rows show "Nearest clinics" then instead of hiding.

### 16.2 Doctors: online consultation first (L-13)
- `directory_search` is re-created (same signature) **without rank 2**: online-only doctors no longer
  match every place; doctor searches return in-person / both doctors by place (ranks 0-1).
- New `directory_online_doctors(p_query text default null, p_limit integer default 20) returns jsonb`
  (service_role only): listed doctors with consult mode `online` or `both`, from anywhere, optional name
  prefix (2-60), ordered by name, reference; 1-20 rows, no paging in L1.1.
- `/doctors`: "Doctors near <place>" (the search) and "Available for online consultation" (this
  function, excluding references already shown in the first section). Each hides when empty; both empty →
  the §6.1 empty state. `/api/directory?type=independent_doctor` adds `online` (same list) on the first
  page; the Home doctors row shows near doctors, else online doctors ("Doctors available online").

### 16.3 Verifying documents of approved clinics and doctors
- `admin_verify_partner_document` re-created from its latest body: an application in status `approved`
  is accepted **only for clinic and independent-doctor applications** (shops keep the P3 licence flow, so
  `shop_licences.last_verified_at` never drifts). Audit metadata adds `"after_approval": true`. Reject
  stays limited to `submitted` / `under_review` (`invalid_transition` on approved, tested). The gate
  trigger is unaffected (it only fires on submitted/under_review → approved). No partner notice in L1.1;
  the listing appears within 60 s.
- Admin application page: separate `canVerify` (also approved clinic/doctor) and `canReject`
  (submitted/under_review only).

### 16.4 Fix (done)
- The list page's search box follows the URL (the form is keyed by place).

### 16.5 Files and tests
- **M3** `20261210130000_l1_nearest.sql`: `directory_nearest`, `directory_online_doctors` (+ grants),
  re-created `directory_search` (no rank 2) and `admin_verify_partner_document`.
- `@acurexpress/core`: `geocodeIndia(input: { pin: string } | { address: string }, key: string,
  fetchImpl?)` (no `process.env`); admin `geocodeAddress` wraps it with `{ address }`; the web wraps it
  with `{ pin }`. `GOOGLE_MAPS_SERVER_KEY` documented for the web too.
- `@acurexpress/db/directory`: `distance_km` in the row schema, `nearestDirectory`, `onlineDoctors`.
- Tests: pgTAP (nearest order/distance/radius/pin/doctors/limits, online doctors, search without rank 2,
  verify on approved clinic/doctor but not shop, reject refused on approved), `08_function_grants`, web
  unit (geocode parsing, nearest/online rendering), web local-DB journey, admin unit.

### 16.6 L1.2 (owner, 2026-12-10): one verification state for shop licence documents
- Owner: after verifying a licence on the shop record, the application still showed "Not verified yet" with
  no Verify button; "make sure things are consistent and admin can easily verify the docs".
- `admin_verify_partner_document` accepts documents of any approved application (shops too); verifying an
  approved shop's drug licence or shop registration document that is still the licence's file
  (`source_document_id`, no renewal file) also runs `admin_verify_shop_licence` (partner notified).
- `admin_verify_shop_licence` also marks that application document verified (audit, `after_approval`).
- Lock order: partners row, then application, then document. Reject stays review-only on applications;
  after approval a licence is rejected on the shop record (renewal).
- Backfill: licences already verified mark their source document verified (system audit rows).
- Migration `20261210140000_l1_verify_sync.sql`; pgTAP covers both directions.

### 16.7 L1.3 (owner, 2026-12-10): "why is it not showing?"
- New `admin_listing_status(p_application uuid) returns jsonb` (authenticated, `partner.<type>.read`;
  not_found otherwise): exists, reference, listed, reasons, on_map, pin_state, shop_state.
- Admin application and shop pages show a "Patient directory" card: listed / on the map, or each reason
  with who acts next (for a shop profile: draft → partner submits; in review → approve in Shop profiles).
- Migration `20261210150000_l1_listing_status.sql`.

## 15. Review log

| Round | Date | Result |
|---|---|---|
| 1 | 2026-12-10 | Three Goldfish reviewers: not ready (5 blockers, 14 majors). Rev 2 applies all of them and L-5..L-11. |
| — | 2026-12-10 | Owner approved ("go ahead"). Build started. |
| — | 2026-12-10 | L1.1 addendum §16 written and approved by the owner ("yss"). |
| — | 2026-12-10 | L1.1 quick review (implementation readiness: 2 blockers, 7 majors) applied as §16 rev 2. Built and verified locally: db:test 1279 (75 in `20_public_listings`); web unit 392, smoke 121, directory journeys 6 (test server runs with empty Google keys: no paid calls in tests); admin unit 202, journeys 32/33 (the intermittent `/audit` 360 px contrast check, cause not found); partner journeys 29; root lint, typecheck, test, build. Migration `20261210130000_l1_nearest.sql` not pushed. |
| — | 2026-12-10 | Built and verified locally (not committed, not pushed). Build notes: (1) the directory reads live in a server-only `@acurexpress/db/directory` entry (service role, use 6 in `admin.ts`, per-IP limit `directoryPerIp` 120/min); (2) directory sections render per request (`instant = false` + `connection()`, like the signed-in pages) so the nonce reaches every script; the shared layout's emergency-bar inline script is allowed by its SHA-256 hash on those pages; (3) the Google Maps loader is shared as `@acurexpress/ui/maps` (no npm dependency); (4) the signed-in "Near you" keeps its heading with real rows or an honest empty line (no layout jump); (5) staff read `admin_listing_get` by reference; (6) all three test purges delete `partner_listings` first. Checks: db:test 1266 (62 in `20_public_listings`); web unit 392, smoke 121, local-DB suite 62 (6 directory); admin unit 201, journeys 33 (J-A12); partner unit 233, journeys 29; root lint, typecheck, test, build. |
