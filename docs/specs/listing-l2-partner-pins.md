# L2: Partners place their map pin; staff confirm; later moves by request; real map on Home

Status: rev 1 (2026-12-10), owner decisions L2-1..L2-4 (§9). Builds on L1/L1.1-L1.3
(docs/specs/listing-l1-public-directory.md), T3 (applications), P1 (shop records), P2 (alerts), P3.
Restores Product Context D9 ("the shop places its map pin and an admin confirms it against the address"),
which L-2 had replaced by staff-only pins; staff suggestion from the address stays as a fallback.
Migrations on the remote are never edited; re-created functions start from their latest bodies.

## 1. Goals
1. **Registration:** shops and clinics place their pin on a map (pre-placed from their address, dragged to
   the door) before they can submit (L2-1). Independent doctors never place one.
2. **Review:** staff see the partner's pin next to the address on the application and confirm or move it;
   approval of a shop or clinic needs a confirmed pin (L2-2). On approval the confirmed pin goes straight to
   the listing, so the partner is on the patient map as soon as it is listed.
3. **Later moves:** an approved shop or clinic asks to move its pin (new position + reason); staff approve or
   reject with a reason; the old pin stays live until approval (L2-3).
4. **Home:** the "Medical shops near you" block shows the real Google map with listed, pinned shops near the
   saved place instead of the placeholder drawing (L2-4).

## 2. Data
### 2.1 `partner_applications` (additive columns)
- `location_lat`, `location_lng double precision` (both or neither, India box 6.0-37.6 / 68.0-97.5, never
  for independent doctors): the partner's pin. Owner-writable while editable (column grant added to the
  existing T3 update grant; the existing update policy applies).
- `location_confirmed_at timestamptz`, `location_confirmed_by uuid → staff_members` (indexed): set by staff
  (§3.2); cleared whenever the pin or the address changes (validation trigger, see §2.3).
### 2.2 `partner_location_requests` (new; RLS on, no policies, no grants)
`id uuid pk`, `application_id → partner_applications` (indexed), `partner_type`, `lat`, `lng` (India box),
`address_key text` (the address the partner saw), `reason text` (1-500), `status` (`pending`, `approved`,
`rejected`, `withdrawn`), `requested_by → auth.users`, `decided_by → staff_members` (indexed),
`decided_at`, `decision_reason` (1-500, required for rejected), `created_at`, `updated_at`. At most one
pending request per application (partial unique index). No delete (reject_mutation).
### 2.3 Re-created (latest bodies)
- `partner_applications_validate()` (P3 body): the location pair rules and India box; doctors cannot have a
  pin; changing the pin or any address column clears `location_confirmed_*`; gate (§3.2).
- `partner_missing_sections(uuid)` (T3 body): shops and clinics with no pin miss `location`.
- `partner_listing_ensure(uuid)` (L1 body): a new listing row of a shop or clinic whose application pin is
  confirmed starts with that pin, state `confirmed`, address key from `partner_listing_address`.
- `admin_partner_application(uuid)` (latest body): adds `location {lat, lng, confirmed_at, confirmed_by}`.
- `admin_listing_counts()` and `admin_listings(...)`: `location_requests` count and view (pending).
- Notice kinds `location_approved`, `location_rejected` (shops only; P1 notifications need a shop record).

## 3. Rules
### 3.1 Partner (owner)
- Registration (draft / needs_changes): save the pin with the section save (direct update, as T3).
- `request_location_change(p_application uuid, p_lat, p_lng, p_reason, p_address_key) returns uuid`
  (authenticated): owner only, application approved, shop or clinic, not suspended, India box, reason 1-500,
  address key equals the current listing address key (`stale_request`), no other pending request
  (`already_pending`), rate limit 5 a day per application (`rate_limited`). `withdraw_location_request(p_id)`.
- `my_location_requests(p_application uuid) returns jsonb`: the owner's current pin (listing, public data)
  and the latest 5 requests with status and decision reason.
### 3.2 Staff
- `admin_confirm_application_location(p_application, p_lat, p_lng)` (authenticated): `partner.<type>.decide`,
  not own, application submitted or under_review, shop or clinic, India box; stores the (possibly moved)
  pin and confirms it. Audit `partner_application.location_confirmed` (no coordinates).
- **Approval gate:** a shop or clinic moving to `approved` from `submitted`/`under_review` needs a confirmed
  pin when it has one (`location_unconfirmed`); applications submitted before L2 without a pin are not
  blocked (staff pin them in Listings as today). Restores from suspended are not gated.
- `admin_decide_location_request(p_id, p_decision, p_reason)`: `partner.<type>.decide`, not own, pending
  only (`invalid_transition`), staff reason rules for reject; approve sets the listing pin (state
  `confirmed`, current address key) and marks the request approved; reject records the reason. Lock order:
  partners row (shops), then listing, then request. Cap: `staff_listing_actions_per_hour` (actions
  `listing.location_approved` / `listing.location_rejected`). Shops get notices.
- Listings (L1 §5): suggest/confirm stays for partners without a usable pin.
### 3.3 Visibility
Unchanged (L1 §2): only the listing pin is public, only when confirmed and current.

## 4. Apps
### 4.1 Partner
- Onboarding: a "Map location" step for shops and clinics (after the address): a Google map pre-centred on
  the geocoded address (server action, the partner's own address only, `GOOGLE_MAPS_SERVER_KEY`, cached as
  §16.1 of L1), a draggable marker, "Use this location"; without the browser key a short note and
  latitude/longitude fields are not offered (the step then shows "Map unavailable: HCQ will place your pin"
  and is not required). Review page lists it.
- Approved shops: the profile page's address section gets "Map location" (current pin, pending request,
  "Move my pin" → map + reason → request; withdraw). Approved clinics: the same card on `/onboarding/status`.
- Strings en/hi; P1 copy test allows `portal.shop.location.*`.
### 4.2 Admin
- Application page: a "Map location" card (partner's pin on a map beside the address, "Confirm location",
  drag to adjust) for shops and clinics; Approve lists "Confirm the map location first" when needed.
- Listings: "Location requests" tab (pending) and a request detail (old pin, new pin, reason, Approve /
  Reject with reason); dashboard card count.
### 4.3 Web
- Home "Medical shops near you": a real map of listed, pinned shops for the saved place (rows from
  `/api/directory`, `nearest` when none at the PIN), list links, fallback to the current illustration when
  the map cannot load or there are no pins. CSP: Home (`/` public and the signed-in rewrite) gets the Maps
  hosts (public level: host allow-list; signed-in: nonce + strict-dynamic + hosts).

## 5. Migrations
- **M1** `20261210160000_l2_enums.sql`: notice kinds.
- **M2** `20261210160100_l2_location.sql`: columns, grant, `partner_location_requests`, re-created
  functions (§2.3), new functions (§3), grants.

## 6. Tests
pgTAP `21_partner_pins`: pin rules (pair, box, doctors), confirm clears on move/address change, submit
requires pin (shop/clinic), approval gate, legacy without pin not blocked, listing starts confirmed,
requests (one pending, stale, rate limit, owner only, approve moves the public pin, reject keeps the old
one, withdraw), staff permission/own/cap, grants. Partner and admin unit + journeys; web unit for the Home
map; existing suites green.

## 7. Risks
Partners may drag pins carelessly: staff confirmation is the control. Google cost: geocoding only of a
partner's own address on demand (cached), map loads on the pages that show one.

## 8. Rev 2: review fixes (quick implementation-readiness review: 2 blockers, 7 majors, 7 minors)
- **Required by setting:** `app_settings.partner_pin_required` (default 1). While 1, `partner_missing_sections`
  reports `location` for shops and clinics without a pin. Fallback without a working map: "Place pin from
  my address" (server geocode of the partner's own address, limit `partnerGeocodePerUser` 20/hour, never
  logged). Approval gate: a shop/clinic with a pin needs it confirmed (`location_unconfirmed`), checked
  after the P3 documents gate; applications without a pin are not blocked.
- **Confirmation columns:** only definer functions set `location_confirmed_*` (owners get no grant). The
  validate trigger clears confirmation when the pin or an address column changes **unless the same update
  sets a new `location_confirmed_at`** (the staff confirm writes pin + confirmation together).
- **Grants:** owners get SELECT and UPDATE on `location_lat`, `location_lng` and SELECT on
  `location_confirmed_at`; `PARTNER_APPLICATION_COLUMNS` and its SQL mirror test are updated.
- **`location` is a missing-key, not a review section:** staff never flag it; they move the pin when
  confirming. The partner app maps the missing key to the new step.
- **Listing row:** `partner_listing_ensure` inserts the row, then (only for a new row of a shop/clinic whose
  application pin is confirmed) reads the address key and sets the pin as `confirmed` with
  `pin_set_by = location_confirmed_by`. Restores copy nothing.
- **Requests:** `request_location_change` stores the address key the partner saw; approval requires it to
  equal the current key (`stale_request`). Lock order everywhere: partners (shops), listing, request.
  Partner actions audit `listing.location_requested` / `listing.location_withdrawn`; staff
  `listing.location_approved` / `listing.location_rejected`, counted by the re-created
  `partner_listing_cap()`. Notices `location_approved` / `location_rejected` with params `{}` (shops only;
  clinics see the result on `/onboarding/status`). `my_location_requests` also returns the address line and key.
- **Staff reads:** `admin_location_requests(p_after jsonb, p_limit int)` (pending, oldest first; rows:
  id, application_id, reference, type, name, created_at) and `admin_location_request_get(p_id)` (old pin,
  new pin, reason, address line and key, status, can_decide, is_self); `admin_listing_counts` adds
  `location_requests`. `admin_partner_application` adds a top-level `location {lat, lng, confirmed_at,
  confirmed_by_name}` (11_partner_review key-set test updated).
- **Partner app Google:** keys in `apps/partner/.env.example`; partner domain in the browser key's
  referrers; the partner proxy adds the Maps hosts only on `/onboarding*` and `/w/*/shop/profile`.
- **Staff confirm without a partner pin:** staff place it by hand on the map (legacy applications).
- Pin saves are not section-audited (the T3 section audit lists fixed columns); confirmations and requests
  are audited. M1 (enum values) is its own migration file (applied before M2 in order).
- §4.3 (Home map) is done; it shows pins only (no extra list links).

## 9. Decisions (owner, 2026-12-10)
| # | Decision |
|---|---|
| L2-1 | Pin required at registration for shops and clinics |
| L2-2 | Staff confirm the partner's pin during review |
| L2-3 | Later moves by a location change request (shops and clinics) |
| L2-4 | Real Google map on Home with listed shops |

## 10. Review log
| Round | Date | Result |
|---|---|---|
| — | 2026-12-10 | Rev 1 for a quick review. |
| 1 | 2026-12-10 | Quick review: 2 blockers, 7 majors, 7 minors; rev 2 (§8) applies them. Owner approved the scope (L2-1..L2-4). |
| — | 2026-12-10 | Built and verified locally (not committed, migrations not pushed). Build notes: partner functions accept the workspace id (application for clinics, shop record for shops); the partner site now sends geolocation=(self) (Permissions-Policy) for "Use my current location"; admin and partner journey servers run with empty Google keys. Checks: db:test 1327 (39 in `21_partner_pins`); unit: partner 233, admin 204, web 392, core 293; journeys: partner 29 (registration places a pin), admin 33; smoke web 121, admin 10, partner 13; root lint, typecheck, build. |
