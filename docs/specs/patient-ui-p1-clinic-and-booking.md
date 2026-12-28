# UI-P1: patient clinic page and booking flow redesign

Status: **approved by the owner 2026-12-28** (every recommendation in §16 accepted). **Built 2026-12-28 (T1 to T5)**, uncommitted until the owner commits; see §18 for what differs from this plan. UI only: no schema, migration, RLS, grant, RPC, server action, validation, rate limit, cache lifetime or booking rule changes.
Built on BP0a (`booking-bp0a.md`), which is built and committed (`features/booking/open.ts`).
Reference: seven screens given in chat (clinic desktop and mobile, clinic variants, booking desktop and mobile, success, review). `<REF_PATH>` was not filled in, and 0a/0b (today's page) were not among them; today's page was read from the code. The screens are a direction, never a source of data or claims.

## 1. Goals

- Clinic page: doctors and "Book a visit" come first; hours, address and directions are always easy to reach.
- Booking: three clear steps, one primary button at a time, and an error message that always offers a way forward.
- Confirmation: a page that survives a refresh and shows only what is true.
- At most one Google map per clinic page view, and none on first paint.

## 2. Non-goals

- No change to the doctor page, shop page, directory lists, home, appointments pages, sign-in, footer, or the partner and admin apps.
- No ratings, offers, insurance, online payment, video, walk-in queue, wait times, reminders or holds.
- No new dependency, env variable or cache rule. CSP and route class change only if D6 is approved.

## 3. What exists today

| Part                                           | File                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Clinic, shop and doctor page (one shared file) | `apps/web/src/features/directory/components/details-page.tsx`                                      |
| Clinic's doctors; doctor's clinics             | `.../places.tsx` (`ClinicDoctors`, `DoctorPlaces`)                                                 |
| Hours, photos and dialog, map                  | `.../week-hours.tsx`, `photo-gallery.tsx`, `directory-map.tsx`                                     |
| Cached reads (60 s) and visitor limit          | `features/directory/server.ts` (`cachedEntry`, `cachedPlaces`, `directoryGate`)                    |
| Booking page and form                          | `app/[locale]/(patient)/book/[clinic]/[doctor]/page.tsx`, `features/appointments/booking-form.tsx` |
| Actions                                        | `features/appointments/actions.ts` (book, reschedule, cancel)                                      |
| Confirmation                                   | None. A short in-place message inside the form, lost on refresh                                    |
| Appointment page                               | `features/appointments/appointment-detail.tsx`                                                     |
| Copy                                           | `directory.*`, `booking.*`, `appointments.*` in `en.json`, `hi.json`                               |

- **Cache.** The page renders per request; its data is cached for 60 s. "Booking is open" is read per request.
- **Reschedule.** `/book/...?change=<id>` uses the same form to move a visit. It must keep working and gets the new layout.
- **Maps today:** clinic page with a pin: 1 load on every view, straight after the page starts. Without a pin: 0. Booking pages: 0. The "Get directions" link is free.
- **Colour guard.** Web has none (partner and admin do). T1 adds one, limited to the new files.
- **Uncommitted work by others:** `patient-home/sections/{collapsible-card,complete-profile,home-sections}.tsx` and `en.json`/`hi.json`. Only the two message files overlap. UI-P1 adds keys there and never rewrites the files.

## 4. Data mapping

### 4.1 Available and used

| Element                                              | Source                                                                                             | Fallback                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Name, phone, address                                 | `entry.name`, `phone`, `address`                                                                   | No phone: no Call button                                    |
| Logo                                                 | `entry.logo`                                                                                       | Initials tile                                               |
| Photos (0 to 8, up to 1600 px, up to 2 MB each)      | `entry.photos`                                                                                     | Blue band with the logo tile, no name in it                 |
| Specialities, description, facilities, accessibility | `entry.*`, including the clinic's own tags (C11)                                                   | Hidden when empty. Own tags get a neutral check icon        |
| Instructions                                         | `entry.appointment_instructions`                                                                   | Hidden                                                      |
| Open or closed                                       | `entry.open_now` (the database decides)                                                            | No hours: "Call the clinic to check timings"                |
| "Closes at", next opening                            | Computed from `hours`, `special_days`, `closure` in IST; shown only when it agrees with `open_now` | Status without a time                                       |
| Doctor name, badge, speciality, fee, week, bookable  | `places.doctors[]` (at most 100)                                                                   | No fee: "Fee not listed". No week: "Timings not listed yet" |
| Booking doctor details                               | `cachedEntry(doctor)`, already loaded                                                              | Line hidden                                                 |
| Slots, fee, notice period                            | `getFreeSlots` (7 days; its minimum notice is already applied)                                     | Empty state                                                 |
| Profiles                                             | `loadProfileContext().active`                                                                      | n/a                                                         |
| Add a family member                                  | Existing flow at `/account#family`                                                                 | n/a                                                         |
| Confirmation                                         | `loadAppointmentDetail` (own session, the same access rule as the appointment page)                | "Unavailable" card                                          |
| Patient phone                                        | Profile `contactPhone`, else the account phone (the database's own rule)                           | Line hidden                                                 |
| Terms, privacy                                       | `/terms`, `/privacy`                                                                               | Both are still "Coming soon" pages (D8)                     |

Doctor names are shown exactly as registered, on every page. The app never adds "Dr.".

### 4.2 In the reference, but not in the data

| Element                                                                | Finding                                                                                                            | Proposal                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| "Licence verified" chip                                                | No such field for clinics (only shops have a licence date)                                                         | Leave out (D1)                                      |
| Qualification, experience, languages on the clinic page's doctor cards | Not in the clinic's doctor list, but public on each doctor's page                                                  | D2                                                  |
| "On leave today"                                                       | Leave is private by decision (C6 spec)                                                                             | Leave out                                           |
| "Not taking visits right now"                                          | A doctor whose visits are off is not in the list at all                                                            | Leave out                                           |
| Clinic paused                                                          | A paused clinic is not listed, so the page says "This listing isn't available" without giving the reason           | Restyle that page only; no "paused" variant         |
| Why a doctor is not bookable                                           | Only yes or no is public                                                                                           | "Not taking bookings here right now" and Call       |
| Which visit conflicts                                                  | The action returns only a code. The visit list has the patient's name but no profile id, so a match could be wrong | Explain, and link to My appointments                |
| New fee after `fee_changed`                                            | Not returned                                                                                                       | Reload the page data, then show the old and new fee |
| "Arrive 10 minutes early", "What to bring"                             | Invented                                                                                                           | Leave out                                           |

**"Next timings" can be wrong.** The weekly timetable does not know about leave, and leave is private. "Next timings: today 10 AM" could be false for a doctor on leave. The label will be **"Usual timings"**, next to "Today", "Tomorrow" or a weekday. It skips days when the clinic is publicly closed. Real free times appear only on the booking page.

## 5. Visual language

| Need                              | Use                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Page background #F3F6FC           | Existing `--page-bg-partner`, applied only inside these two pages                                                      |
| Border, card, radius, shadow      | Existing `--line` (#E2E8F0; the brief's #E3E8EF looks the same), `--panel`, `--card-radius`, `--card-shadow`           |
| Tints                             | Existing `tint-blue`, `tint-teal`, `tint-green`, `tint-amber`                                                          |
| Text on tints and page background | `body`, `green-ink`, `warning-ink`, `ink`. `muted` fails 4.5:1 on the page background, and teal is never used for text |
| Type                              | H1 32/40 (26/32 on phones), section 20/28, card 16/24, body 15/24, caption 13/18, tabular numerals                     |

- **No new colour tokens.** The header already uses these tokens, so **no header change is planned**. This also protects every other page.
- **Badges stay as they are.** The reference shows a green "Verified" pill and an icon on "Registered Doctor". The product rule (Product Context §25, CLAUDE.md) is a white pill with a blue shield, and a plain grey outline without an icon. The existing `VerifiedBadge` and `RegisteredBadge` are used.

## 6. Clinic page

Order: breadcrumb and Back to results; hero; identity card; section tabs; Doctors; About; Photos; Location. Right column: Visit this clinic; Opening hours; trust and emergency notes.

| Width | Layout                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1440  | 1200 px content, 12 columns: 8 main, 4 right (sticky below the tabs)                                                                                                |
| 1024  | Same two columns with narrower cards                                                                                                                                |
| 768   | One column: Doctors, Visit, Hours, About, Photos, Location. Doctor facts in three blocks                                                                            |
| 375   | Swipeable photos with a counter, full-width See doctors, Call and Directions side by side, scrolling tabs, stacked doctor cards, Hours accordion, bottom action bar |

- **Photo layouts:** 1 = full width; 2 = halves; 3 = one large, two small; 4 = one large, three small; 5 to 8 = one large, four small, and "View all N photos".
- **Photos use a plain `<img>` with a fixed shape, not optimised `next/image`.** Next's image cache keeps a copy for at least 4 hours by default. A photo HCQ hides must stop showing within about a minute (C11).
- **Back to results** keeps today's link to `/clinics`; it does not restore the search.
- **More than 4 doctors:** show 4, then "Show all N doctors". Speciality filters appear above 3 doctors when there are at least two specialities.
- **Map:** the existing map component inside a small lazy wrapper that starts it near the viewport. No pin: address and directions, no map.
- **Section tabs:** normal links with `aria-current`; empty sections are left out.
- **Phone bars:** the site's bottom menu is already fixed there (D3).

### Doctor card by data

| Condition                            | Shown                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------- |
| Booking open and `bookable`          | Book a visit, View profile, "Pay at the clinic"                             |
| Booking not open                     | Call the clinic to book, "Booking is not open yet", View profile            |
| Booking open, not `bookable`         | Call the clinic to book, "Not taking bookings here right now", View profile |
| No week                              | "Timings not listed yet"; no Book button, even if `bookable`                |
| Clinic closure in force or announced | D4                                                                          |

### Page states

Default; no photos; closed now; closing within 60 minutes; closure now or later; booking closed; 6 or more doctors; no doctors ("This clinic has not listed any doctors yet."); doctor list failed to load (section says so; today it silently disappears); loading; not available; directory unavailable; too many requests.

## 7. Booking flow

**Order of checks (kept):** flag, reference format, sign-in, visitor limit, database.

**Signed out.** Today the page redirects to `/login` and drops the query. It will show a "Sign in to book" card with the doctor and clinic. The chosen day and time travel in `next` as `?date=2026-12-29&time=10:00`: validated, IST, no personal data. Signed-out visitors do not see free times today, and that stays. So this mainly helps when a session ends midway or a link is reopened. "Finish sign-up" and "confirm it's you" keep today's redirect.

**Steps:** 1 day and time; 2 who; 3 review. A finished step collapses to a summary with Edit.

- **Days:** 7 days with counts from the real slots; empty days are disabled. Morning is before 12:00, Afternoon 12:00 to 16:59, Evening from 17:00 (IST).
- **Primary button:** on desktop the summary card holds "Continue"; at step 3 only the review card has "Confirm booking". On phones it is always in the bottom bar.
- **Reschedule:** step 2 shows the fixed patient; the button says "Move my visit".
- **Who:** self is preselected as today. "Add a family member" links to `/account#family`. That page has no way back to the booking, so the link warns that the person must return to choose again.
- **Cancel rule:** from `cancel_notice_minutes` (120 today), which covers both cancelling and changing.
- **Reservation wording:** "Your time is reserved only when you confirm."

### Errors

"Refresh" means reloading the page's own data; no new endpoint.

| Code from the action                                         | Shown                                                           | Way forward                                    |
| ------------------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------- |
| `booking_closed`                                             | Full notice: "Booking is not open yet"                          | Call the clinic                                |
| `not_bookable`, `not_found`                                  | Full notice: "This doctor isn't taking bookings here right now" | Call the clinic, other doctors                 |
| `slot_taken`                                                 | Amber: "That time was just taken"                               | Refresh; keep the day; choose again            |
| `fee_changed`                                                | Old and new fee                                                 | "Confirm at ₹X". Nothing is sent until pressed |
| `already_booked`                                             | "{name} already has a visit with this doctor that day"          | My appointments; choose another day            |
| `overlaps_own`                                               | "{name} already has a visit at that time"                       | My appointments; choose another time           |
| `limit_reached`, `rate_limited`                              | Upcoming limit, or too many in a short time                     | My appointments                                |
| `too_late`, `already_decided`, `no_change` (reschedule only) | Today's wording                                                 | Call, My appointments, or another time         |
| `invalid_input`                                              | "Please check your choice"                                      | Try again                                      |
| `busy` (deadlock, lock, timeout; already retried once)       | "Many people are booking right now"                             | Try again                                      |
| `unavailable`                                                | "Something went wrong"                                          | Refresh, then try again                        |

Three codes in the brief never reach the page:

- `not_authenticated` arrives as `unavailable`. The refresh then shows the sign-in card, with the time kept.
- `reference_unavailable` arrives as `unavailable`.
- `invalid_field` arrives as `invalid_input`.

**Double submit:** the button is disabled with a spinner. The database already returns the same booking for a repeated request, so the person still lands on the confirmation.

**Other states:** no slots in 7 days (with Call); loading; booking data unavailable; visitor limit.

## 8. Confirmation

After success the page moves to the same route with `?booked=<appointment id>` (D5). The server reads that visit with the person's own session. It shows the confirmation only when the visit's status is `confirmed` and it matches the clinic and doctor in the URL. Otherwise it goes to the appointment page or "not found".

Content: check and "Your visit is booked" (or "moved"); reference; status "Booked" (the existing word); doctor; clinic and address; date and time in IST; patient and phone; "Pay ₹X at the clinic"; Get directions; Call clinic; View my appointments; "Reschedule or cancel" (only when the server allows it); "Instructions from the clinic" when present.

## 9. Components

| Reuse                                                                                                                                                                                           | New (all in `apps/web`)                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`, `Dialog`, `VerifiedBadge`, `RegisteredBadge`, `ProfileAvatar`, `StatusBadge`, `CopyReference`, `ClinicLogo` (gains a size), `DirectoryMap`, `directionsUrl`, `telHref`, `bookingOpen` | `clinic-page.tsx`, `clinic-hero`, `identity-card`, `section-nav`, `clinic-doctor-card`, `doctor-list`, `day-dots`, `hours-card`, `visit-card`, `lazy-map`, `photo-lightbox`, `action-bar` |
|                                                                                                                                                                                                 | `booking-steps`, `day-strip`, `slot-groups`, `visit-summary`, `booking-notice`, `sign-in-card`, `confirmation`                                                                            |
|                                                                                                                                                                                                 | Pure helpers: `clinic-time.ts` (12-hour format, open state, usual timings), `slots.ts`, `booking-state.ts`                                                                                |

`details-page.tsx` sends clinics to the new page; **shops and doctors keep their current code**. `DoctorPlaces` is not touched. The dialog part of `photo-gallery.tsx` becomes the lightbox (only clinics use it).

## 10. Copy

Reworded keys are used only by these pages. Hindi is first-pass (TODO-review).

| Key                                         | English                                                                                        | Hindi                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `directory.clinic.backToResults`            | Back to results                                                                                | परिणामों पर वापस                                                  |
| `directory.clinic.seeDoctors`               | See doctors                                                                                    | डॉक्टर देखें                                                         |
| `directory.clinic.copyAddress` / `copied`   | Copy address / Address copied                                                                  | पता कॉपी करें / पता कॉपी हो गया                                    |
| `directory.clinic.openUntil`                | Open now, closes {time}                                                                        | अभी खुला, {time} पर बंद                                            |
| `directory.clinic.closesSoon`               | Closes soon, at {time}                                                                         | जल्द बंद होगा, {time} पर                                           |
| `directory.clinic.opensNext`                | Closed now, opens {day} {time}                                                                 | अभी बंद, {day} {time} पर खुलेगा                                     |
| `directory.clinic.usualTimings`             | Usual timings                                                                                  | सामान्य समय                                                       |
| `directory.clinic.notOpen`                  | Booking is not open yet                                                                        | बुकिंग अभी शुरू नहीं हुई है                                             |
| `directory.clinic.notTaking`                | Not taking bookings here right now                                                             | अभी यहाँ बुकिंग नहीं ले रहे हैं                                          |
| `directory.clinic.callToBook`               | Call the clinic to book                                                                        | बुकिंग के लिए क्लिनिक को फ़ोन करें                                      |
| `directory.clinic.showAll`                  | Show all {count} doctors                                                                       | सभी {count} डॉक्टर दिखाएँ                                          |
| `directory.clinic.noDoctors`                | This clinic has not listed any doctors yet.                                                    | इस क्लिनिक ने अभी कोई डॉक्टर सूचीबद्ध नहीं किया है।                     |
| `directory.clinic.trust`                    | Doctors marked A-CureXpress Verified have had their registration and documents checked by HCQ. | A-CureXpress Verified वाले डॉक्टरों के पंजीकरण और दस्तावेज़ HCQ ने जाँचे हैं। |
| `directory.gallery.viewAll`                 | View all {count} photos                                                                        | सभी {count} फ़ोटो देखें                                              |
| `booking.title`                             | Book a clinic visit                                                                            | क्लिनिक मुलाक़ात बुक करें                                              |
| `booking.reserved`                          | Your time is reserved only when you confirm.                                                   | पुष्टि करने पर ही आपका समय तय होता है।                               |
| `booking.morning` / `afternoon` / `evening` | Morning / Afternoon / Evening                                                                  | सुबह / दोपहर / शाम                                                |
| `booking.slotCount`                         | {count, plural, one {# time} other {# times}}                                                  | {count} समय                                                      |
| `booking.signInTitle`                       | Sign in to book                                                                                | बुक करने के लिए साइन इन करें                                          |
| `booking.cancelRule`                        | You can cancel or change the time until {hours} hours before the visit.                        | मुलाक़ात से {hours} घंटे पहले तक आप इसे रद्द कर सकते हैं या समय बदल सकते हैं।  |
| `booking.feeChanged`                        | The fee changed from {old} to {new}.                                                           | फ़ीस {old} से बदलकर {new} हो गई है।                                 |
| `booking.confirmAt`                         | Confirm at {fee}                                                                               | {fee} पर पुष्टि करें                                                 |
| `booking.instructions`                      | Instructions from the clinic                                                                   | क्लिनिक के निर्देश                                                   |
| `booking.payPanel`                          | Pay {fee} at the clinic                                                                        | क्लिनिक पर {fee} का भुगतान करें                                      |

The search box needs no change: it mentions medicines only when medicine sales are switched on, and they are off.

## 11. Performance

|                              | Before                             | After                                                   |
| ---------------------------- | ---------------------------------- | ------------------------------------------------------- |
| Map loads, clinic with a pin | 1 on every view                    | 0 at first; 1 only if the visitor scrolls near Location |
| Photos at first paint        | None required; thumbnails are lazy | Phone 1; desktop up to 5, first one prioritised         |
| Data reads                   | Entry, places, booking switch      | Same (plus doctor entries if D2 = A)                    |

A photo can be up to 2 MB (typically 200 to 500 KB), and there is no small version. Five on a desktop hero is heavier than today. Real thumbnails need a separate project. T1 records the JavaScript size of both routes and T5 compares it.

## 12. Tests

**Baseline, unit, run 2026-12-28 on Node 22 with today's working tree (all pass):**

| web | partner | core | admin | db  | ui  | config |
| --- | ------- | ---- | ----- | --- | --- | ------ |
| 485 | 468     | 319  | 274   | 125 | 27  | 6      |

These are higher than the brief's "last known" numbers and are the floor from now on. **Browser tests, counted but not run:** web 121, partner 13, admin 10, web signed-in suite 83. T1 runs them before the first edit.

**Coverage today:** directory helpers, parsing, gallery and `bookingOpen` have unit tests. The booking form, the actions' error mapping, `ClinicDoctors` and the clinic page have **no unit tests**; only the signed-in browser suite covers them.

**Tests that will change, because the markup changes:** in `e2e-auth/directory.spec.ts`, the clinic details, clinic doctors and "a patient books a visit" tests; in `photo-gallery.test.tsx`, the tile selectors. The booking-open tests for the doctor page must pass **unchanged**.

**New tests:**

- **Pure helpers:** slot groups at 11:59, 12:00, 16:59 and 17:00; 12-hour times in both languages; open, closing soon, closed, special day, closure, midnight; usual timings today, tomorrow, after closing, none.
- **Components:** doctor card table; day dots text; photo layouts 0 to 6; lightbox keys and focus; bottom bar rule; lazy map (no script before scrolling).
- **Booking:** every step; every row of the error table; fee re-confirm; slot refresh; double submit; signed-out card and kept time; reschedule.
- **Confirmation:** content; never shown for a visit that is not confirmed or belongs to someone else.
- **Guards and browser:** key parity, colour guard, axe on both pages and the dialogs, happy path, flag off, switch off.

"On leave" cannot be tested on the clinic page, because the data is private.

## 13. Regression and screenshots

- Before and after at 375, 768 and 1280 in English and Hindi: clinic page, each booking step, confirmation. Unchanged pages (doctor, shop, clinic list, home, appointments, sign-in) are compared the same way; any difference is reported.
- Taken on the local database with synthetic data, stored outside the repo.
- Unchanged: route paths, actions, loaders, RPC names, cache life.

## 14. Deviations from the reference

The corrections (a) to (l) in the brief are all applied. Further deviations: badges (§5); "Usual timings" (§4.2); no "Licence verified", leave, visits-off or paused variants (§4.2); plain images (§6); status word "Booked" (§8); "times" instead of "slots"; at most 8 photos, not 12.

## 15. Risks

| Risk                                                     | Handling                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| Shop or doctor page changes by accident                  | Separate clinic component; screenshot comparison               |
| Reschedule breaks                                        | Kept in the same flow, with its own tests                      |
| Too many sticky layers on a phone (header, tabs, bars)   | D3; checked at 375 × 667                                       |
| Open status differs from the database for up to a minute | The database value wins; the time is hidden when they disagree |
| Refresh after an error loses choices                     | Day and time live in the URL; the profile stays in the form    |

## 16. Decisions (owner accepted every recommendation, 2026-12-28)

| ID     | Question                                                                                                                                                                                                                                                 | Recommendation                                                                                                                                                                      |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1** | "Licence verified" on clinics                                                                                                                                                                                                                            | Leave it out. Every listed clinic has had its registration certificate verified by HCQ, so a line saying that is possible later, with HCQ's approved wording                        |
| **D2** | Qualification, experience and languages on clinic doctor cards. **A:** also read each doctor's public entry through the existing cached loader, only for clinics with up to 12 doctors. **B:** leave out. **C:** add them to the database function later | **A.** No database change, but up to 12 more cached reads per clinic per minute                                                                                                     |
| **D3** | Phones already have the site's bottom menu. **A:** hide it on the clinic and booking pages, where the action bar takes its place. **B:** stack both (about 120 px)                                                                                       | **A**, as in the reference. The clinic menu returns when the action bar hides                                                                                                       |
| **D4** | Book button when the clinic has a temporary closure. The doctor page hides it for any closure, even a future one; the clinic page ignores closures                                                                                                       | On the clinic page, hide it only while an open-ended closure is in force. Otherwise show it with the closure note; free times already skip closed days. The doctor page stays as is |
| **D5** | Confirmation. **A:** same route with `?booked=<id>`, survives a refresh. **B:** in-place message, lost on refresh                                                                                                                                        | **A.** The id is random and only its owner can open it, like `/appointments/<id>`                                                                                                   |
| **D6** | `/book` is not in the web app's list of private pages, although it shows patient names. It misses the strict no-store and no-index headers and the stricter script policy that `/appointments` has                                                       | **Add it**, as its own small change in T3 with a header test. This is outside "UI only", so it needs your yes                                                                       |
| **D7** | Where to keep the reference images                                                                                                                                                                                                                       | `docs/designs/patient-ui-p1/`, as for UI-R1, if you send the files                                                                                                                  |
| **D8** | Review step links to Terms and Privacy, which are still "Coming soon"                                                                                                                                                                                    | Link them, but do not write "By booking you agree" until HCQ's legal text is published                                                                                              |

## 17. Stages

| Stage | Work                                                                                                     | Main files                                                           |
| ----- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| T1    | Full baseline run and "before" screenshots; helpers and shared pieces; colour guard. No page changes yet | New files, messages                                                  |
| T2    | Clinic page, all states and widths                                                                       | `details-page.tsx` (clinic branch), new components, bottom menu (D3) |
| T3    | Booking steps, summary, errors, signed-out card, reschedule; D6 if approved                              | Booking page and form                                                |
| T4    | Confirmation and its links                                                                               | Booking page, confirmation                                           |
| T5    | Remaining tests, axe, size comparison, "after" screenshots, docs                                         | Tests, `CLAUDE.md`                                                   |

Each stage ends with lint, types, unit and browser tests, a report, and a stop for the owner's OK. Nothing is committed by Claude.

## 18. As built (2026-12-28)

**Differences from the plan above**

- **Clinic page:** the lower "All photos" section shows only with more than 5 photos (up to 5 are all in the hero). The section tabs stick from tablet width up, not on phones. The clinic page has no phone action bar: it covered the bottom menu partway down and the owner asked for one steady menu (2026-12-28), so D3 now applies only to the booking steps. The bottom menu's tabs follow the person: someone signed in has the same tabs on public pages. A clinic whose doctor list cannot be read now says so.
- **Phone layout pass (owner, 2026-12-28):** fee and timings sit in one tinted panel; facilities and accessibility are chips; the address shows under the name and in "Visit this clinic" (in Location only without a map); the emergency line is an amber box and the Verified note a blue one under the doctors.
- **Smaller sizes on phones (owner, 2026-12-28):** below `md` the clinic page uses 13 to 14 px body text, 17 px section titles, 12 px gaps and one row of actions; the old sizes return from `md`. On a doctor card the badge sits beside the name and reads "Verified" or "Registered" (`compact` badges; full wording for screen readers, from `md`, and on the doctor's own page).
- **Same pass on the other patient pages (owner, 2026-12-28):** both Homes, the directory lists, the doctor and shop pages, the booking steps and the shared title row of the private pages. Below `md`: 20 px page titles, 16 px section titles, 12 to 14 px gaps. The Home listing cards drop the empty picture tile and the Home banner its two benefit chips; the search form is two fields side by side; a list card's call button reads "Call" (the number from `md`). At every width a doctor list card puts the initials, name and badge together with the facts on one line.
- **Same pass on the whole application (owner, 2026-12-28):** the remaining patient pages, the partner app and the admin app follow the same phone scale. In partner and admin the type sizes step down in one place, a `width < 48rem` block at the end of each `src/styles/globals.css` (13 px is the smallest text size); spacing uses compact classes with the old value back at `md:`. Phone tables show two facts per row, filters two per row, label and value lists two columns. The partner bottom menu says "Bookings" where "Appointments" did not fit; the page title and side menu keep "Appointments".
- **Header on phones (owner, 2026-12-28, whole site):** it slides away on the way down and comes back on the first scroll up (`components/layout/header-frame.tsx`); always shown at the top and while its search box has focus. From tablet width it stays.
- **Moving a visit, signed out:** the person returns to My appointments after sign-in, not to a new booking form. A visit's id never travels in `?next=`.
- **Confirmation:** it is shown only for a visit that is `confirmed`, still ahead, and named by the address. The person's other visits open on their own page. A visit that does not exist and someone else's give the same words. No patient phone: `my_appointment_detail` does not return one.
- **Radios in a form:** the steps are one `<form>`. While the page streams in, a hidden second copy of the radios exists for a moment, and React throws error 90 on an early tap unless each copy has its own form. The old page had the same fault.
- **Language switch (separate fix, owner OK):** a plain link with a full page load. A client-side visit to `/en` made Next treat every one-word address as the Home route and request `/account` without end.
- **`e2e/patient-only.spec.ts` (owner OK):** the not-found check waits for the page, because the first visit to an unknown address streams it with a 200.

**JavaScript, first load, compressed**

| Page                       | Before           | After  |
| -------------------------- | ---------------- | ------ |
| Clinic                     | 256 KB           | 263 KB |
| Booking                    | 256 KB           | 265 KB |
| Doctor, shop               | 256 KB           | 255 KB |
| Home, account, appointment | 267, 263, 256 KB | Same   |

**Map loads:** clinic with a pin, 0 at first and 1 near Location (before: 1 on every view). Booking and confirmation: 0.

**Follow-up (owner OK, 2026-12-28):** the directions links on the list cards and the Home map now have a spoken name that starts with their visible text (WCAG 2.5.3).

**Open:** Hindi copy is first-pass (TODO-review).
