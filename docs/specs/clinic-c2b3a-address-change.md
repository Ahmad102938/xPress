# C2b-3a: clinic address change reviewed with its map pin

Status: rev 2 (2026-12-11), review applied (§4); built and tested locally; migration pushed to xPress (2026-12-11, owner approved). C2b-3 is split: **C2b-3a** (this: postal address change with the pin),
**C2b-3b** (HCQ review of the whole clinic profile before listing), **C2b-3c** (logo change, file upload).
**Dropped:** switching clinic workspaces to the record id and filling `partner_listings.partner_id` for
clinics (technical decision: clinic membership, the map card and the listing all key on the application id;
the switch would touch listing and shop code that treats a non-null `partner_id` as a shop, for no user
benefit).

## 1. Goal
A clinic owner or clinic admin asks to change the clinic's postal address and places the new map pin with it.
HCQ approves or rejects address and pin together, so the clinic never shows a pin that does not match its
address and never drops off the map because of the change.

## 2. Design
- `clinic_change_requests.kind` gains `address`; `proposed` = `{line1, line2, landmark, city, state_code,
  pincode, lat, lng}` (normalised: trimmed, empty optional parts null, lat/lng 6 decimals).
- Rules (same as the application's): line1 3-120, line2 and landmark ≤ 120, city 2-60, state code in the
  application list, pincode `^[1-9][0-9]{5}$`; the pin is required and inside India's box (lat 6.0-37.6, lng
  68.0-97.5). `no_change` when the address parts are unchanged (a pin move alone uses L2 "Move my pin").
- The clinic's address source stays its application (every reader already uses it). **Approval** (one
  transaction, under the partner lock): update the application's address and `location_lat/lng`, set
  `location_confirmed_at/by` to now / the deciding staff member; then set the listing pin to the new point,
  `pin_state = 'confirmed'`, `pin_address_key` = the new address key, `pin_set_at/by`. Any pending L2 pin-move
  request of this clinic is rejected with the reason "Replaced by an approved address change". Audit
  `clinic_profile.change_approved` (`fields: ["address"]`).
- Clinics only; `request_clinic_change`, `clinic_change_value`, `clinic_current_value` and
  `admin_decide_clinic_change` are replaced from their C2b-2 bodies with an `address` branch.
- Partner UI: Profile → address row → "Request an address change": address fields + the existing pin
  picker; pending/rejected shown like the other kinds. Admin UI: proposed vs current address, the proposed
  pin's coordinates and an "Open the pin in Google Maps" link; the approve dialog says the pin is confirmed too.

## 3. Tests
pgTAP `26_c2b3a_clinic_address.test.sql`: request rules (missing pin, outside India, bad pincode/state,
no_change), approve updates application address, listing pin confirmed and `partner_listing_pin_current`
true, directory row shows the new city/pincode, pending pin move rejected, reject leaves everything
unchanged; journeys: partner requests (fields + pin), admin approves.

## 4. Review decisions (rev 2)
- **Pin picker:** "Place pin from my address" would look up the *old* application address, so it is hidden in
  this form (`suggestFromAddress={false}`); the clinic uses its device location or places the pin on the map.
- **Applicant section audit:** the staff update of the application's address would be logged as an applicant
  edit; the trigger function now skips while `app.clinic_staff_change` is set for that transaction (the
  decision writes its own audit row). Tested.
- **Staff confirmation:** set with `clock_timestamp()` after the address update, so the validate trigger's
  "address changed, clear the confirmation" rule never wipes it.
- **no_change** compares the six address parts only; a pin difference alone is a Move my pin request (L2).
- **Profile read:** `my_clinic_profile` adds `address_parts` and `pin` to pre-fill the form.
- Missing pin raises `invalid_field:lat`.

## 5. Build notes
pgTAP 26 files / 1,484 tests (17 new); partner journeys 35 (1 new: new address + pin, approved, pin current);
admin journey covers approving address and pin; smoke and web directory unchanged and passing.
