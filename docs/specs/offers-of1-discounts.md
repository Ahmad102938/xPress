# OF1: offers and discounts, controlled by HCQ

Status: rev 2 (2026-12-31), two reviews applied (money design, codebase fit), approved by the owner 2026-12-31 (local build only; every push to xPress is asked separately). **§10 is the build contract and wins over §2 to §8.**

Owner decisions (2026-12-31): (1) HCQ pays for every discount at first; (2) the platform fee is charged on the full fee; (3) one offer per booking; (4) on a no-show the use is lost and HCQ pays nothing; (5) Super Admin only, and a second person approves large budgets; (6) clinic visits first, ready for online consultations, never prescription medicines. Not in scope: membership, wallet credits, clinic-funded offers, combining offers, messages to patients.

## 1. Goal

HCQ creates coupon codes and automatic offers in admin. A patient sees the price before and after the offer, books at that price, pays the smaller amount at the clinic, and the weekly statement repays the clinic.

## 2. How the money works

`appointments.fee_paise` stays the doctor's full fee and never changes. The discount is a separate row. What the clinic collects is `fee - discount`.

| Example, 10 % platform fee | No offer | ₹100 offer |
|---|---|---|
| Fee | ₹500 | ₹500 |
| Clinic collects from the patient | ₹500 | ₹400 |
| Platform fee, on the full fee | ₹50 | ₹50 |
| HCQ owes the clinic for the offer | ₹0 | ₹100 |
| Net | clinic pays HCQ ₹50 | HCQ pays clinic ₹50 |

- Amounts are integer paise. A percentage discount is rounded **down to a whole rupee**, because the clinic takes cash.
- A discount is never more than `offer_max_share_bps` of the fee (setting, 5000 = 50 %).
- The doctor's earnings page keeps showing the full fee: the clinic is made whole, so the doctor loses nothing.

## 3. Rules

**An offer** has: an internal name; a title and one line for patients (en, hi); kind `code` (4 to 20 letters and digits, stored upper case, unique for ever) or `automatic`; value (paise off, or basis points off with a maximum in paise); start and end; minimum fee; first visit only (yes/no); targets (any of: clinics, doctors, specialities, cities; none = everywhere); total uses; uses per account; budget; shown on the site (yes/no). Dates, total uses, uses per account and budget are always required, so no offer is open-ended. Conditions and symptoms are never a target (health data).

**States:** draft → (waiting for approval) → active ↔ paused → ended. "Scheduled", "live", "finished" and "used up" are worked out from dates and limits, not stored.
- Only a draft can be edited. After it is activated its terms are frozen: HCQ can pause, resume or end it, or copy it into a new draft. A patient's price can therefore always be explained later.
- A budget above `offer_approval_budget_paise` (setting, 1000000 = ₹10,000) needs a different Super Admin to approve. With only one Super Admin, such an offer cannot start.

**Who can use it:** the account that books. "First visit" means that account has no visit that is confirmed, checked in, completed or missed. An owner, member or doctor of that clinic cannot use an offer there, so HCQ is not billed by a partner's own bookings.

**Uses:** every visit with the offer that is not cancelled counts as a use and against the budget, so a cancelled visit gives both back by itself and a no-show does not. Nothing is stored twice.

**Moving a visit** keeps its offer and its discount, even if the offer has ended, up to the share limit of the new fee. It is not a new use.

**Best offer:** an automatic offer is applied by itself, the largest discount first, then the earliest end, then id. Entering a code replaces it.

**Clinics take part by choice.** A clinic that accepts an offer receives less at the desk and is repaid with its weekly statement, so the clinic owner first turns on "Accept HCQ offers" (default off; each change audited). Offers never apply at a clinic that has not. Turning it off affects new bookings only.

## 4. Database

All tables: RLS on, every privilege revoked, reached only through security-definer functions.

- `offers`: the fields in §3, `reference` (`OFR-` + 6), `applies_to` (`clinic_visit` only for now), `funded_by` (`hcq` only for now), state, `created_by`, `approved_by`, timestamps. A trigger freezes the terms after draft; no deletes.
- `offer_targets` (`offer_id`, `kind`, `value`): clinic and doctor ids, speciality, city.
- `offer_uses` (`appointment_id` primary key, `offer_id`, `account_id`, `discount_paise`): one per visit, never updated or deleted.
- `offer_holds` (`account_id` primary key, `offer_id`, `link_id`, `starts_at`, `discount_paise`, `expires_at`): standing rule §10.1 for limited offers. Taken when the offer is applied at the check step, expires with the visit hold, counts against uses and budget, confirmed in the booking transaction. The daily `auth-cleanup` job removes old ones.
- `clinic_profiles.accepts_offers` (default false).
- `settlement_statements.offers_paise` and `settlement_items.offer_paise` (default 0).
- Settings: `offers_open` (0), `offer_max_share_bps`, `offer_approval_budget_paise`.
- Permission `offers.manage` (super_admin).

**Patient functions**
- `visit_offers(clinic, doctor, starts_at)`: the automatic offer that applies, with the price lines.
- `apply_visit_offer(clinic, doctor, starts_at, code or null)`: checks every rule, takes the hold, returns `{fee, discount, to_pay, title, expires_at}`. Refusals are returned, not raised, so attempts are counted: `not_valid` (unknown, ended, paused, not here: one answer, so codes cannot be probed), `min_fee`, `first_visit_only`, `already_used`, `used_up`, `rate_limited` (10 an hour per account). `remove_visit_offer()` drops the hold.
- `book_clinic_visit(profile, clinic, doctor, starts_at, expected_fee, offer reference or null, expected_discount)`: a **new name**, not a new overload. It takes the account lock, returns an existing booking unchanged on a double click, calls `appointment_book_internal`, then locks the offer row, checks it again (or uses the live hold), and writes `offer_uses`. Any difference raises `offer_changed` and the whole booking rolls back, so nobody books at a price they did not see. Lock order: account, doctor, offer.
- `book_clinic_appointment` stays as it is for app versions already deployed, and never applies an offer. `reschedule_my_appointment` carries the use to the new visit.

**Reads that change:** the patient's list and detail, the clinic's and doctor's list and detail gain `discount_paise` and `to_pay_paise`; the clinic also sees "HCQ pays". `directory_offers()` (service role, cached 60 s) lists live offers marked "shown on the site".

**Statements:** `offers_paise` = discounts of completed visits. Net = platform fee − offers. Net ≥ 0: `due_to = 'hcq'`; below 0: `due_to = 'partner'`, amount = the difference. The guard trigger covers the new column. A zero statement is settled with the reference `NIL`. Statements already issued do not change.

**Audit:** `offer.created, .updated, .submitted, .approved, .activated, .paused, .resumed, .ended, .used`, `clinic.offers_accepted, .offers_declined`. Reference and ids only.

## 5. Screens

- **Admin `/offers`:** list by state; form with a live example ("a ₹500 visit becomes ₹400"); approve, pause, resume, end, copy; per offer: uses, amount promised, amount owed for completed visits, by clinic. The on/off switch for all offers, like the booking switch. Settlements show offers, net and direction, also in the CSV.
- **Web:** at the booking check step: the automatic offer or "Have a code?", then fee, offer and **Pay at the clinic**. The confirmation, My Appointments and the visit page show the same three lines. Live offers marked for the site appear on Home and, where they apply, as one line on the doctor page. No countdowns, no struck-through invented prices, no "only 3 left".
- **Partner:** the visit page says **"Collect ₹400"** and "HCQ pays ₹100 (offer)". Clinic settings has "Accept HCQ offers" with what it means. Earnings shows offers and the direction of the money.

## 6. Safety

- Flag `offers` in `packages/core` (default false) and the database switch `offers_open`; both must be on, checked in the database functions. Turning the switch off stops new uses; booked prices stay.
- Fraud: partner's own bookings are refused; uses per account, total uses and budget always apply; the report by clinic shows unusual use. Known gap: one person with several accounts can use a first-visit offer again; the limits cap the loss.
- Rollout: database → admin → partner → web, then the switch. An older partner app would show the full fee, so the switch stays off until all three are deployed.

## 7. Tests

pgTAP: price maths and rounding, every refusal, limits under two parallel bookings, cancel gives back, no-show does not, move keeps, frozen terms, second approver, own booking refused, clinic opt-in, statement in both directions and zero, roles and grants. Unit tests for parsing and price lines. Browser tests: admin creates an offer, the clinic accepts, the patient books with it, the clinic sees "Collect", the statement nets it.

## 8. Phases

OF1a database · OF1b admin and partner · OF1c website. Each is tested and shown before the next.

## 9. Open for HCQ

Whether medical advertising and professional-conduct rules allow discounts on doctors' fees; GST on HCQ-funded discounts; the partner agreement wording for repaying clinics; the two setting values in §2 and §3; patient-facing offer terms.

## 10. Review decisions (rev 2)

### 10.1 Money

- **One price function**, used everywhere: `discount = floor(min(value, maximum, share limit of the fee) / 100) * 100` paise. Fixed values and maximums must be whole rupees. A result of 0 means no offer and no use. Always `0 < discount < fee`.
- **A visit nobody marks is not repaid.** The clinic has 7 days (the existing outcome window). Its dashboard and visit page warn: "N offer visits not marked. ₹X will not be repaid after <date>". The statement records the unmarked offer amount.
- **Corrections.** Inside the window the clinic may change completed ↔ no-show (new, audited). After a statement is issued, staff add an append-only `settlement_adjustments` row (visit, signed paise, reason) that goes into the clinic's next statement, even in a week without visits. Before issue, staff can leave an offer visit out of the repayment, with a reason the clinic sees.
- **HCQ paying a clinic needs two people** (rule G18): one Super Admin records date and bank reference, a different one confirms. The clinic sees "Paid by HCQ" only after that. Bank details stay outside the app, as in C8a.
- A zero statement is settled at issue by the issuer (`NIL`, today).

### 10.2 Offers

- **Per-clinic limit:** every offer also needs a maximum budget per clinic, checked under the same lock. This caps invented visits, which uses per account cannot.
- **Second approval** is needed when this offer's budget plus the unspent budget of all running offers without a second approval is above the setting. The approver is neither the creator nor anyone who edited the draft. The two settings change only by migration.
- **States with a way out:** waiting → draft (withdrawn, or rejected with a reason); draft → discarded. A code is reserved at activation, not in a draft; a copy starts with an empty code.
- **Best price wins:** if the automatic offer is better than the code, it stays and the page says so. A refused or removed code brings the automatic offer back. Every answer carries the resulting price lines.
- **Own bookings refused** by a new helper: the clinic's owner, its active members, and the owner of every doctor with an active link there.
- **Clinic opt-in** is owner-only (`clinic_member_access` with `owner`), not part of the profile save, and resets to off when ownership changes. Audit: `clinic_profile.offers_accepted`, `clinic_profile.offers_declined`.

### 10.3 Booking

- **No `offer_holds` table.** `slot_holds` gains nullable `offer_id` and `discount_paise`: one row per account, expiring and cleaned up as today. Without a live visit hold the price is shown but nothing is reserved. A hold reserves only count and budget.
- **Limits:** 10 wrong codes an hour per account; 3 reservations an hour per account and offer, after which booking decides. Changing the time never costs an attempt.
- **`book_clinic_visit` order:** sign-in and profile checks; account lock; return an existing booking with its stored price; eligibility (before the new visit exists, so "first visit" is judged correctly); read the hold; `appointment_book_internal` with `p_idempotent = false`; lock the one offer row (`for no key update`); re-check switch, state, dates, opt-in, limits and budget without the caller's own hold; write `offer_uses`. A pause or the switch therefore stops at once.
- **At most one offer row is locked per transaction**, always after the doctor. Apply, pause, end and approve take the same lock.
- **Moving:** new discount = the smaller of the old discount and the new share limit; nothing else is re-checked. New function `move_my_visit(id, starts_at, expected_fee, expected_discount)`; the deployed `reschedule_my_appointment` refuses with `fee_changed` when the discount would shrink. `offer_uses.account_id` is dropped: uses count by `appointments.booked_by`, and a moved visit keeps the account that first used the offer in `offer_uses.used_by`, without a foreign key.
- Every booking and move answer returns `fee_paise`, `discount_paise`, `to_pay_paise`.

### 10.4 Functions not named above

- Staff, all `offers.manage`: `admin_offers(tab, page)`, `admin_offer(id)` (with uses by clinic), `admin_save_offer`, `admin_submit_offer`, `admin_decide_offer(id, approve or reject, reason)`, `admin_set_offer_state(id, pause, resume, end or discard)`, `admin_copy_offer`, `admin_set_offers_open`. With `settings.manage`: `admin_exclude_offer_visit`, `admin_add_adjustment`, `admin_confirm_payout`.
- Partner: `set_clinic_offers(workspace, on)`; `my_clinic_profile` returns the value.
- Replaced: `my_appointments` and `my_appointment_detail` together, `appointment_partner_row`, the status function for corrections, `settlement_compute`, `admin_settlement_week` (returns `due_to`), `admin_issue_settlements`, `admin_settle_statement`, `settlement_statements_guard`, `settlement_statement_json`, `my_clinic_statement` (offer amount per visit), `admin_audit_page` (`offer.%`, patient hidden on `offer.used`), `reschedule_my_appointment`.

### 10.5 Screens that show a wrong amount unless changed

- **Partner:** `appointment-detail.tsx`, `doctor-home.tsx` rows and cards, `dashboard/summary.ts` ("Collected at the clinic"), `earnings-view.tsx`, `appointments/data.ts` (drops `due_to`), en and hi.
- **Admin:** settlements page, `data.ts` and CSV ("Clinics owe HCQ", "Fees collected").
- **Web:** `booking-form.tsx` (six places), `visit-summary.tsx`, `confirmation.tsx`, `appointment-list.tsx`, `appointment-detail.tsx`, the doctor page's `booking-panel.tsx`. `offer_changed` joins the booking errors with a way forward. A completed offer visit says "You paid ₹400 at the clinic" with a link to report a problem.
- The doctor's own earnings keep the full fee. Directory cards keep the doctor's fee.

### 10.6 Rollback and tests

- After the first offer booking, the partner app must not go back below the OF1b version, nor admin while an offer statement is unsettled. `docs/DEPLOYMENT.md` gets the query that lists affected upcoming visits.
- Tests that pin lists and are extended: `10_staff`, `13_p1_legacy`, `39_c8a_statements`, `45_c7c_appointment_detail`, `46_pa1_appointment_detail`, `packages/core/src/staff.test.ts`, admin nav, audit and settlements tests, `docs/rls-matrix.md`.

## 11. Built: database (2026-12-31, pushed to xPress the same day)

`20261231110000_of1a_offers.sql`, `20261231110100_of1b_offer_booking.sql`, `20261231110200_of1c_offer_statements.sql`; tests `52_of1_offers` and `53_of1_statements`. Where the build differs from §10, this section wins:

- **No `offer_targets` table.** The lists live on the offer (`clinics`, `doctors`, `specialities`, `cities`), so one trigger freezes them with the other terms. A visit must match every list that is not empty.
- **No `remove_visit_offer`.** `apply_visit_offer` without a code does it: the automatic offer comes back, or the full price.
- **Reservations:** the limit of three an hour counts per account, offer and visit time, so changing the time never costs an attempt.
- **Corrections** are the clinic's only (`appointment_correctable`, key `can_correct`); for the doctor an outcome stays final. `appointment_status_allowed` is unchanged.
- **The opt-in resets** through a trigger on the owner of the application, so every way of changing the owner is covered; `respond_clinic_owner_transfer` is unchanged.
- **`admin_set_offer_state`** also takes `withdraw`. Every staff change carries the version the person saw (`stale_request`).
- **Added:** `admin_settlement_visits(week, clinic)` (visits without patient names, for exclusions and adjustments) and `my_clinic_offers_unmarked(workspace)` (the dashboard warning).
- **Adjustments:** positive is in the clinic's favour; the total for one visit never exceeds its fee; only after its statement is issued.
- **Locks proven with real parallel connections:** ten patients, two uses left: two booked, eight got `offer_changed` and left no visit behind; a move and a pause at the same moment, no deadlock.
- `packages/db/src/middleware.ts` calls `rpc` as a method: `rpc.bind` over every function had reached TypeScript's depth limit.

## 12. Built: admin and partner (2026-12-31, OF1b)

- **Admin:** `features/offers` and `/offers`, `/offers/new`, `/offers/[id]` (`offers.manage`); the switch refuses to open while `FLAG_OFFERS` is off, closing always works. The start and approve dialogs repeat the saved terms, so an unsaved edit is never started unseen. `/settlements` shows platform fee, offers, corrections and who pays; a payment to a clinic is recorded by one person and confirmed by another. `/settlements/visits?week=&clinic=` lists visits without patients, to leave an offer out (before issue) or add a correction (after issue). The CSV has separate "Clinic owes HCQ" and "HCQ owes clinic" columns.
- **Partner:** the visit page shows fee, HCQ offer and the amount to collect whenever a visit has a discount, whatever the flag says. A clinic's dashboard counts what patients pay; a doctor's keeps the full fee. The clinic can correct completed and no-show into each other. `features/offers`: "HCQ offers" on the clinic profile (owner only, shown with `FLAG_OFFERS`). `/w/<id>/earnings/<statement>` lists a statement visit by visit with HCQ's reasons. The dashboard warns about offer visits still to be marked.
- **Tests:** `offers.spec.ts` and `settlements.spec.ts` (admin), C7a, C8a and OF1 in `portal.spec.ts` (partner), unit tests in each `features/offers`.

## 13. Built: website (2026-12-31, OF1c)

- **One price:** `features/offers/price.ts` reads what the database worked out and refuses lines that do not add up (then only the fee shows). `PriceLines` draws fee, HCQ offer and "Pay at the clinic" at the check step, in "Your visit", on the confirmation and on the visit page; My appointments says it in one line. They show whenever a visit has a discount, whatever the flag says.
- **Check step** (`offer-block.tsx`): `visit_offers` gives the first price; when the time is held, `apply_visit_offer` holds the offer with it. A code in use is applied again after a change of time. Refusals are said beside the field, and the price stays. No answer about an offer never stops a booking.
- **Booking** goes through `book_clinic_visit` only with an offer, otherwise through `book_clinic_appointment` as before. On `offer_changed` nothing is booked: the page asks for the price again, the button becomes "Confirm at ₹…", and "Book without the offer" is always a way on.
- **Moving** a visit with an offer uses `move_my_visit`. The page works out the kept discount with `keptDiscount` (`packages/core/src/offers.ts`), which repeats `offer_max_share_bps` (50 %): **a migration that changes that setting must change `OFFER_MAX_SHARE_BPS` too**, or such a move is refused with `offer_changed`.
- **Where offers are shown:** Home (signed in and out) loads `/api/directory/offers` after the page opens; the doctor page has one line per clinic where an offer applies (in the booking panel and sheet; on phones also in the clinic list). The fee there stays the doctor's fee, because whether a person can use an offer is only known when they book. The list is cached for 60 s; booking always asks again.
- A completed visit with an offer says "You paid ₹… at the clinic" and links to `/support`.
- **Tests:** `e2e-auth/offers.spec.ts` (Home, doctor page, codes, booking, list, move while offers are off, an offer stopped before confirming), `offers.test.tsx`, `offer-actions.test.ts`, and cases in the booking form, confirmation, detail and doctor model tests.

## 14. Built: easier offer form (2027-01-01, admin only, no database change)

- **One button:** "Create offer" (always in reach at the bottom of the form) saves the draft, then asks before starting it, so what is confirmed is what was saved. Cancelling keeps the draft. "Save as draft" only saves. The separate "Start offer" button above the form is gone. This replaces the start step in §12.
- **Where it works:** "All clinics and all doctors", or "Only the ones I choose" with searchable lists of cities, doctor specialities, clinics and doctors (clinics and doctors can also be filtered by city and speciality). Emptying every list while "Only the ones I choose" is on is refused, so an offer never widens by accident.
- **The lists** come from the existing `admin_clinic_list`, `admin_doctor_list` and `admin_link_list` (approved partners, no closed clinics; 200 at most, then "Search every one"). They need the clinic and doctor read permissions next to `offers.manage`; only Super Admin has all three today.
- **"Today this covers…"** (`offerReach` in `targets.ts`) is a guide counted from active links; it does not check opt-in. The database decides for every visit.

## 15. Patient wording and the Home card (owner, 2027-01-01)

Patients are never told who funds an offer ("HCQ pays it" is gone from the patient site; clinics and doctors still see it). The Home card is a promotion: the saving in large type, a code that copies, and "Book a visit". It says "Up to ₹X off" when the lowest allowed fee would not give the full amount (`features/offers/saving.ts`). Conditions and the end date stay on the card, and the §5 ban on countdowns, struck-through prices and "only a few left" stands.
