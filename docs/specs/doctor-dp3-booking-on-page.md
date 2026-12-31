# DP3: choose a visit time on the doctor page, with a 5-minute hold

- **Status:** rev 2 (2026-12-30), two goldfish reviews applied. **§9 is the build contract and wins over §4-§7.** Scope and decisions approved by the owner 2026-12-30.
- **Built** 2026-12-30, locally. As built: the sheet and panel say "Cancel up to 2 hours before" from the configured notice; a day without times shows only "Next available"; dates read "Wed 30 Dec" in the booking flow.
- **Depends on:** C5a/C5b (timings, fees, slots), C7a/C7b-1 (booking, move), BP0a (locks, booking switch), UI-P1 (booking steps), DP2 (doctor page).
- **Reference images:** `docs/design/doctor-profile/{desktop,sheet,sheet-no-slots,sheet-slot-taken}.png`. Visual direction only.

## 1. Problem

The doctor page shows a fee and a next time but no dates or times. A patient chooses them on `/book/...`, and nothing keeps the chosen time while they check their details: the first person to confirm gets it. The free-times read also cannot say whether a day without times is fully booked or simply not a working day.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | A hold lasts 5 minutes (setting). It starts when a **signed-in** patient reaches the check step of `/book`. A signed-out visitor's time is remembered in the address, not held. D7's 10 minutes stays for online payment. |
| D2 | Holds live in their own table, `slot_holds` (docs/SUPABASE.md §10), one per account, with no patient name, phone or profile. Rows are deleted, not archived. An appointment row is still written only at confirm. Online consultations keep their own plan (OC-D15). |
| D3 | "Closed" covers a day off, leave and clinic closures. The page never says the doctor is on leave. |
| D4 | Only free times are shown. Taken times are not drawn crossed out: that would show how busy a doctor is. |
| D5 | The check step states that the patient's name and phone number go to the clinic. No separate consent record. |
| D6 | Cancellation words come from `patient_cancel_notice_minutes`. Never "free cancellation". |
| D7 | No text says an SMS or email was sent. |

## 3. Non-goals

Online consultation booking (shown disabled, "Coming soon"); payment; notifications beyond today's; holds while **moving** a visit (the old visit is kept until the move succeeds); an exclusion constraint (the guard trigger under the doctor lock already refuses overlaps, tested in `booking-concurrency.spec.ts` R4; `btree_gist` belongs to OC1a).

## 4. Database

Two migrations, additive, compatible with the deployed apps.

### 4.1 `dp3a_slot_holds`

`slot_holds`: `account_id uuid primary key` → `auth.users` on delete cascade; `doctor_id` → `partners`, `link_id` → `clinic_doctor_links` (both on delete cascade); `starts_at`, `ends_at` (`ends_at > starts_at`); `buffer_minutes` 0-60; `expires_at`; `created_at`. Index `(doctor_id, starts_at)` and `(expires_at)`. RLS on, every privilege revoked from every API role, no policies.

Settings: `booking_hold_minutes` = 5 (read clamped to 1-30), `booking_holds_per_hour` = 30.

**A hold is live while `expires_at > clock_timestamp()`.** Expiry needs no job: an expired row blocks nobody. This is safe because every write that depends on it runs under the doctor lock and re-checks (4.3).

| Function | Who | What |
|---|---|---|
| `hold_clinic_slot(p_clinic_reference text, p_doctor_reference text, p_starts_at timestamptz) → jsonb {starts_at, ends_at, expires_at}` | authenticated | See 4.2 |
| `release_my_slot_hold() → void` | authenticated | Deletes the caller's hold, if any |
| `my_slot_hold() → jsonb` or null | authenticated | The caller's live hold: `{clinic_reference, doctor_reference, starts_at, ends_at, expires_at}` |
| `slot_holds_cleanup() → integer` | service_role | Deletes rows expired for over an hour. Called by the daily `auth-cleanup` cron. Housekeeping only |

### 4.2 `hold_clinic_slot`

Same order of locks as booking: account advisory lock (`appointment_account:<uid>`), then `partner_lock(doctor)`.
1. `not_authenticated`; `booking_closed` when the switch is off; `not_found` unless the caller has a profile they can book for (`actable_profile_ids('book')`) and the pair has a link; `invalid_field:starts_at` outside now to the horizon.
2. A live hold on the same link and start is returned unchanged (no extension).
3. `rate_limited` through `rate_limit_hit` with key sha-256 of `slot_hold:<uid>`, one hour, `booking_holds_per_hour`. **A refusal raises, which rolls back its own count; that is fine, the limit still holds.** `limit_reached` when the account already has `patient_max_upcoming` upcoming visits.
4. Lock the doctor. `not_bookable` unless `appointment_bookable(link)` and a valid fee exists. `slot_taken` unless the start is in `doctor_free_slots` for that day.
5. Upsert the row (one per account, so choosing another time frees the first), `expires_at = clock_timestamp() + hold minutes`. Not audited: nothing was booked.

### 4.3 `dp3b_slots_respect_holds` (create or replace)

- `doctor_free_slots`: also leaves out times overlapping a **live hold of another account** (`h.account_id is distinct from (select auth.uid())`), using the same buffered ranges as visits. Service-role reads have no `auth.uid()`, so they leave out every held time.
- `appointments_guard`: under its existing doctor lock, refuses (`slot_taken`) an active visit that overlaps another account's live hold (compared with `booked_by`).
- `appointment_book_internal`: unchanged checks; after the insert, and on the double-click return, deletes the caller's hold. A patient whose hold expired can still confirm if the time is free; otherwise `slot_taken`.
- `directory_free_slots`: adds `days: [{date, state}]` for each requested day. `open`: at least one free time. `full`: times remain that could be booked by the notice rule, and all are taken. `over`: the day had times but none is left to book by the notice rule (today, late). `closed`: no times that day. Existing keys are unchanged, so deployed apps ignore it. A held time counts as taken.

The other callers of `doctor_free_slots` (`directory_similar_doctors`) need no change.

## 5. Web

### 5.1 Shared parts (`features/appointments/booking/`)

One set used by the doctor page and `/book`: `VisitTypeSwitch`, `ClinicSelect`, `DayStrip`, `SlotGroups`, `NoTimes`. DP2's own switch and select move here.

- **DayStrip:** 7 days, with Earlier and Later buttons over the 14 days the database allows; never before today. Under the date only the number of free times; Full, Closed or No more today as words. The screen-reader label is complete ("Wednesday 30 December, 8 free times"). A day without times can be selected on both pages, to see why.
- **SlotGroups:** Morning, Afternoon, Evening. Six times each, then "Show more times". A chosen time is always shown.
- **NoTimes:** what the day's state means, and "Next available: Mon 4 Jan, 9:00 AM", which selects that day and time. Without any later time: a line saying so.
- Colours follow the images: a selected day or time has a blue border and tint, plus a check icon or bold text so it is not colour alone.

### 5.2 Doctor page

- Desktop: the panel holds switch, clinic, fee, strip, times and one button. Phones: "Book visit" opens a sheet with the same component. A clinic's own "Book a visit" on phones opens the sheet on that clinic.
- The first day with a free time is selected; no time is. The button says "Choose a time" (pressing it says so and moves focus to the times), then "Book Wed 30 Dec, 3:30 PM".
- Changing clinic updates fee, days and times, and clears the time.
- Book calls a server action, `checkVisitTime` (public, visitor limit, uncached `getFreeSlots`). Free: go to `/book/<clinic>/<doctor>?date&time`. Signed out: the sign-in panel opens there and returns to that address (existing behaviour). Taken: the amber message "3:30 PM was just booked. Choose another time.", fresh times, the day kept, the time cleared, nothing chosen for them. The visit-type switch stays visible in every state.
- Data for every bookable clinic is read once on the server (14 days, cached 60 s as today). `checkVisitTime` returns the fresh days so the panel updates without a reload.

### 5.3 `/book`

- Reads 14 days and `my_slot_hold()`. A live hold for this pair is added to that day's times, because the public read leaves it out.
- Arriving with a valid time opens step 2 (who). A time that is gone shows the amber message on step 1.
- Continue from step 2 calls `holdVisitTime`; step 3 opens only when the hold succeeds. It shows "Held for you until 3:42 PM". When it ends: "The hold has ended. You can still confirm if the time is free."
- Going back to change the time releases the hold. Leaving the page does not; it expires.
- Step 3 adds the D5 line. Confirm is unchanged. Moving a visit skips the hold.
- The confirmation (reference, address, directions) and both lists already exist.

## 6. Errors

Existing keys only: `slot_taken`, `not_bookable`, `booking_closed`, `limit_reached`, `rate_limited`, `not_found`, `busy`. `ERROR_PLAN` already has a way forward for each.

## 7. Tests

| What | Where |
|---|---|
| Hold: grants, deny by default, one per account, same time not extended, other account blocked in reads and at booking, own booking consumes it, expired hold blocks nobody, late confirm works when free and is refused when taken, limits, suspended doctor, closed switch | pgTAP 49 |
| `days` states: open, full, over, closed by weekday, leave and closure alike | pgTAP 49 |
| One doctor, two clinics, overlapping times: a visit or hold at one takes the time away at the other | pgTAP 49 |
| Two patients racing to hold the same last time: exactly one | `booking-concurrency.spec.ts` |
| Strip, groups, no times, taken, button wording | Vitest |
| Signed-out Book returns to the same time; hold expiry; doctor suspended between choosing and confirming; phone sheet; axe | `e2e-auth/doctor-booking.spec.ts` |

## 8. Order and rollback

Database, then web. Partner and admin are unaffected. Old web with new database: books as today and respects others' holds. New web with old database: `days` is missing, so a day without times reads "No times"; a missing hold function is treated as "no hold" and the patient may continue. Rollback of web needs no database change.

## 9. Build contract (rev 2)

### 9.1 Database

- **Refusals of `hold_clinic_slot` are values, not exceptions:** `{"refused": "slot_taken"}` and so on for `rate_limited`, `limit_reached`, `not_bookable`, `slot_taken`. An exception would undo the attempt's own count, so refused attempts would be free. Only `not_authenticated`, `booking_closed`, `not_found` and `invalid_field:starts_at` raise (nothing was counted yet).
- **Two limits**, both counted before the doctor lock: `booking_holds_per_hour` = 30 per account, and `booking_holds_per_doctor_per_hour` = 6 per account and doctor. One account can therefore keep a doctor's time for at most 30 minutes in an hour. Many accounts together are not stopped by this; staff visibility of holds is left for later.
- `expires_at = least(clock_timestamp() + hold minutes, starts_at - doctor_slot_min_notice_minutes)`, so the page never promises a time the notice rule will refuse.
- **No release function.** Choosing another time replaces the hold (one row per account); otherwise it expires. A late release could have deleted a newer hold.
- Booking deletes the caller's hold only when link and start match. Moving a visit, or booking another doctor, leaves it alone.
- `hold_clinic_slot` also deletes that doctor's expired rows. The table comment states the retention (at most about a day, by the daily job).
- Index on every foreign key. `updated_at` is left out: a row is replaced, never edited.
- `days` states, in order: `open` (a free time) · `full` (times inside the notice rule and the horizon, all taken) · `over` (times that day, all before the notice rule) · `closed` (anything else).
- **Deviations from docs/SUPABASE.md §10 and payments-and-mobile-rules §10.1:** 5 minutes, not 10 (owner, D1); expiry by the clock under the doctor lock instead of a frequent sweep, so an expired hold never blocks; the daily job only tidies up.

### 9.2 Own hold

The public read leaves out every held time, the patient's own included. One helper, `withOwnHold(days, hold)`, puts it back and sets that day to `open`. `/book` and `checkVisitTime` (when signed in) both use it.

### 9.3 `checkVisitTime` result

| Result | The panel |
|---|---|
| `free` | goes on |
| `taken` + fresh days and fee | amber "3:30 PM was just taken. Choose another time."; day kept, time cleared ("taken", not "booked": it may only be held) |
| `changed` (fee differs) + fresh data | shows the new fee and says so; the time stays; pressing Book again goes on |
| `closed` / `not_bookable` | the panel's existing message and "See clinic contact details" |
| `limited` / `failed` / offline | "We could not check this time. Try again."; the choice stays, the button works again |

The button is busy while it runs. Signed in: go to `/book`. Signed out: `openPanel` with `next` = the `/book` address. Session not known yet, or unavailable: go to `/book`, which shows its own sign-in card.

### 9.4 Doctor page structure

A client provider `VisitProvider` holds clinic, day, time, fresh data and whether the sheet is open, so panel and sheet always agree. `OpenVisitSheet` is the button in the phone bar and in each clinic row (with its clinic). The sheet's content is mounted only while open. Panel and sheet each wrap their radios in their own `<form>`. Closing returns focus to the button that opened it.

### 9.5 `/book`

- "Try again" repeats the request that failed: the hold on step 2, the booking on step 3.
- A hold refused with `rate_limited`, or a database without the function, opens step 3 **without** the "Held" line: confirming needs no hold.
- Going back never releases. The same time again keeps the same hold and end time.
- When all 14 days are empty the existing full-page notice stays (call the clinic, other doctors). The doctor page shows the same words and the contact button instead of a strip.

### 9.6 Copy that becomes false

`reserved` ("Your time is reserved only when you confirm") is not shown beside the held line. `noTimes` says 14 days. `signInBody` no longer says times are shown only after sign-in.

### 9.7 Accessibility

"Show more times" moves focus to the first new time. Earlier and Later keep the selected day. "Next available" moves focus to the time it selected. The taken message uses the existing alert notice. The end of a hold is announced once through `role="status"`; there is no ticking countdown.

### 9.8 Existing tests that change

`booking-open.spec.ts` (Book is now a button; arriving with a time opens step 2), `directory.spec.ts` (choose a day that has times), `booking-form.test.tsx` (hold action mocked, step 3 is asynchronous), `parts.test.tsx` (panel and bar). Each keeps or strengthens what it checks.

## 10. Review log

2026-12-30, two fresh reviewers (design; readiness): 20 findings, all applied above except staff visibility of holds (later).
