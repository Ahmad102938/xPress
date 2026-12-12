# C6: the clinic's doctors and a doctor's places on the patient site

Status: rev 2 (2026-12-12), review applied (§5 is the build contract and wins over §2-§4); built and tested locally; migration pushed to xPress 2026-12-12 (owner approved). Phase C6 of `docs/specs/clinic-discovery.md` ("public clinic page
with profile, map, hours, modes, roster and doctor cards; booking buttons hidden"). PC §3 (Model A: one clinic,
many doctors, each with their own speciality, schedule, fee and modes), Addendum B/C (membership does not verify;
Verified and Registered never look alike), hard rule "never fabricate" (only real, current data).

## 1. Goal
A patient opening a clinic page sees the doctors who see patients there: name, speciality, the Verified or
Registered badge, the fee at that clinic and the weekly timings there. A patient opening a doctor page sees
where the doctor consults: each clinic (link to its page) with fee and timings, and online with fee and timings.
Booking stays off ("Booking opens soon"); no next-slot claim until booking exists (C7).

Non-goals: booking, search by doctor at a clinic, ranking (Q-C5.5, later), roster on listing cards.

## 2. Data (no new tables)
- **`directory_places(p_reference text) returns jsonb`** (definer, `service_role` only, like `directory_entry`):
  - Unlisted or unknown reference (`partner_listing_reasons` not empty, or wrong type) → null.
  - **Clinic** → `{type: 'clinic', doctors: [...]}`: every link of the clinic that is **live**
    (`clinic_doctor_link_live`), whose visits are not switched off, whose doctor offers at-clinic visits and is
    itself **listed**; per doctor `{reference, name, speciality, verified (bool), fee_paise?, week?}` where
    `fee_paise` is the current fee at this link only when set and within the limits, and `week` the timings in
    effect today at this link (omitted when none). Ordered by name; at most 50.
  - **Doctor** → `{type: 'doctor', clinics: [...], online?}`: every live link with visits on, whose clinic is
    listed, and the doctor offers at-clinic: `{reference, name, city, fee_paise?, week?}`; `online` =
    `{fee_paise?, week?}` when the doctor offers online. Ordered by clinic name; at most 20.
  - `verified` uses `doctor_verification_current` (C3b-1), the same rule as the doctor's own badge.
- Web: `packages/db/src/directory.ts` adds `directoryPlacesSchema` and `getDirectoryPlaces(reference)`
  (null on failure, "missing" when null); the web caches it 60 s like the entry (`cachedPlaces`).

## 3. Web
- **Clinic page:** a "Doctors at this clinic" section after hours: one card per doctor (name as a link to
  `/doctors/<ref>`, speciality, `VerifiedBadge` or `RegisteredBadge`, "Fee ₹X" or nothing, weekly timings in a
  compact list, IST). Empty list → "Doctors will be listed here once they join this clinic." Section absent when
  the places read fails (the page still renders).
- **Doctor page:** a "Where to consult" section: each clinic (link to its page, city, fee, timings) and an
  "Online" block (fee, timings). Shown only when there is at least one place.
- Booking stays hidden; the existing "Booking opens soon" note remains.
- en + hi; amounts with `format.number(... currency INR, no decimals)`.

## 4. Tests
pgTAP `35_c6_places.test.sql`: clinic roster shows only live, visits-on, listed, at-clinic doctors; fee only
when within limits; timings in effect today; verified flag; doctor places (clinics and online); unlisted →
null; `service_role` only (anon/authenticated refused). Web unit: schema parses payloads with and without the
optional keys. Web directory journey: a clinic page shows its linked doctor with fee and timings; the doctor
page shows the clinic.

## 5. Review decisions (rev 2)
- **Migration** `20261212140000_c6_places.sql`; `directory_places` only (no existing body changes).
- **Truthful timings (blocker):** a clinic place's `week` is the doctor's timings in effect today **clipped to the
  clinic's current weekly hours** (`dsched_clip(week, shop_current_week(clinic))`); days left empty are dropped and
  `week` is omitted when nothing is left. A clinic place also carries `closure {starts_on, ends_on?}` when a
  temporary closure is current (the same rule as the clinic page); the web then shows "Temporarily closed"
  instead of the timings. Leave is private and never public.
- **Allowed fields only:** names from `partner_listing_name`; speciality `type_details ->> 'speciality'`; clinic
  `city` = the clinic application's city; `fee_paise` only when not null and within the limits; `week` in the
  shop week format without `slot_minutes`; `verified` a boolean from `doctor_verification_current`. Never link ids,
  states, switches, limits, phones, registration numbers, the doctor's city or staff fields.
  `jsonb_strip_nulls` on each item; reference regex as `directory_entry`.
- **Limits and order:** clinic roster up to `clinic_max_doctor_links` (100) plus `total`; doctor places up to 20;
  order `lower(name), reference`. `online` only when the doctor offers online **and** has an in-limit fee or a
  week.
- **Filters first:** link `state = 'active'`, visits on, mode offered, then listed, then the live check, then the
  limit; verified/fee/week computed for the kept rows only.
- **Web:** the places read runs inside `Details` after `directoryGate()` is "ok", in parallel with
  `cachedEntry`, counted once (not in `/api/directory`); rendered only for a real entry. `getDirectoryPlaces`
  returns null on any failure (including a database without the function), the section is then hidden; the
  60 s cache may keep a failure for a minute (accepted, as `cachedEntry`). The zod schema is non-strict with
  optional fields.
- **Tests added:** suspended clinic dropped from the doctor page; hidden or non-consenting doctor dropped from the
  roster; ended and pending links dropped; revoked verification → `verified: false`; timings outside clinic
  hours clipped; a closure shown; a shop reference → null; anon/authenticated refused.

## 6. Build notes
- `directory_places` is new; `directory_entry`/`directory_row` are unchanged, so older web builds are unaffected.
  The 08 grants test now lists 7 public directory reads.
- Web: `ClinicDoctors` and `DoctorPlaces` (`features/directory/components/places.tsx`); the places read runs in
  parallel with the entry after the single rate-limit count and is cached 60 s.
- The web directory journey seeds a second doctor ("rosterdoc", at-clinic only, address in another city so
  the PIN searches are unchanged) linked to the test clinic with timings and a ₹600 fee.
- Results: pgTAP 35 files / 1,767 tests (22 new); web directory 9 (1 new); partner journeys 42; admin journeys
  36; smoke partner 13, admin 10, web 121; lint, typecheck, unit clean (the known flaky `contact-actions` web
  unit test failed once, then passed).
- Web smoke runs on port 3100 by default; another local project was listening on 3100 and Playwright reused it
  (footer/home failures). Run with `E2E_PORT=3150` when 3100 is busy.
