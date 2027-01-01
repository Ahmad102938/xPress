# Patient appointment detail (PA1)

Status: rev 2, approved by the owner 2026-12-27, built the same day. Goldfish review folded in: 2 blockers, 13 major and 16 nits, all addressed (§12). As built: the page passes `locale` into its server components (inside the Suspense boundary the request locale was not set, so Hindi rendered English); `CopyReference` and `ClinicLogo` are small client parts in `features/appointments/detail-client.tsx`.
Builds on:
- C7a (`clinic-c7a-at-clinic-booking.md`);
- C7b-1 and C7b-2 (reschedule, notices);
- C7c (`clinic-c7c-appointment-detail.md`), the partner detail and its history;
- the signed-in home (`signed-in-home.md` item 55);
- online consultation (`online-consultation.md`), later.

## 1. Why

A patient can't open a booking today:

- `/appointments/[id]` is still the placeholder from before booking existed. It always calls `notFound()`.
- The home "Up next" card sends Get directions, Change time and Details there. Get directions is the one the owner noticed.
- The cards on My appointments link nowhere.

The owner wants a proper booking page, like an order page on Flipkart or Apollo: the details, a timeline of events, and later the prescription and the bill in the same place.

## 2. Goals, non-goals, anti-goals

**Goals**

1. Each booking has a page at `/appointments/<id>`. It shows who the visit is for, the doctor, the clinic, the time, the fee, the status and the reference.
2. Get directions opens Google Maps aimed at the clinic, both on the home card and on the page.
3. A timeline shows, with times, what the database recorded. Steps still to come are marked "next". Nothing is ever marked done unless it was recorded.
4. Change time and Cancel appear exactly when the server allows them, and use the existing actions.
5. Every card on My appointments opens its page.

**Non-goals** (each comes in its own spec later; this page is where they will live):
- prescriptions (`onlinePrescribing` is off and there is no table);
- invoices and receipts (at-clinic visits are paid at the clinic; payments are not built);
- online visits, "Join call", calling the clinic, reviews and "book again".

**Anti-goals**
- Any empty or made-up "Prescription" or "Invoice" box, or placeholder code for one.
- Any booking data reaching someone who can't already see it in My appointments.
- Health data in logs or URLs, or anything sent to Google other than a pin or the clinic's address.
- A timeline step the database didn't record.

## 3. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Filter `my_appointments` in the app | No migration, but up to 3 RPCs, no history, no pin, and it breaks past the 100-row cap |
| **B (chosen)** | A new definer read, `my_appointment_detail(p_id uuid)` | One migration, functions only. It mirrors the partner `my_workspace_appointment` (C7c) for the patient |
| C | Read `appointments` and `audit_log` with RLS | `audit_log` is staff-only and deny-all, so this would mean opening it. Ruled out |

The owner chose B in chat on 2026-12-27.

**Linking a moved visit to the other time was dropped** (review blocker B1). The only link is the `request_id` in the audit metadata. `write_audit` overwrites it with the `x-request-id` header (`20261127090200_partner_shared_functions.sql:59-60`), and the web client always sends that header (`packages/db/src/server.ts:37`). So it can't be trusted. The timeline still says "Moved here from an earlier time" and "Moved to a new time", without a link. A real link would need a `rescheduled_from` column; that is a later owner decision (§11).

## 4. Database: `public.my_appointment_detail(p_id uuid) returns jsonb`

One migration that adds functions only. It changes no table, policy or grant on any table, and keeps every existing signature. `my_appointments` is not touched.

**Properties**
- `language plpgsql stable security definer set search_path = ''`.
- Execute is revoked from public, anon, authenticated and service_role, then granted to `authenticated`.
- It has a `comment on function` that names this spec.

**Checks, in order**
1. `auth.uid()` is null → `not_authenticated` (P0001). Anon can't call it at all: PostgREST returns 42501.
2. `p_id` is null → `invalid_input`.
3. There must be a visit with `a.id = p_id and a.patient_profile_id in (select public.actable_profile_ids('read'))`, the same rule as the list. Otherwise → `not_found`. Someone else's visit and a missing one can't be told apart.

**No masking.** The caller can read this patient profile, and the list already shows them everything about the visit. The C7c deletion masking hides a departing patient from partners and doesn't apply here (review blocker B2). This is tested.

### 4.1 Returned keys

| Key | Type | Source / rule |
|---|---|---|
| `id`, `reference`, `patient_name`, `starts_at`, `ends_at`, `fee_paise`, `payment_mode`, `status`, `cancelled_side`, `cancel_code`, `can_cancel`, `can_reschedule` | as in `my_appointments` | The same expressions as the current `my_appointments` body (c7b1). pgTAP checks they are equal to the list element for the same visit. This is a deliberate copy: the list keeps its body, so the deployed app is unaffected. |
| `doctor` | `{reference, name, speciality}` | As in the list |
| `clinic` | `{reference, name, address, listed, logo}` | `reference`, `name` and `address` as in the list. `listed` is `cardinality(public.partner_listing_reasons(application_id)) = 0`, the directory's rule. `logo` is the logo cache key, `left(logo_file_id::text, 8)` when the file is intact, as in `directory_row` (s_ui1c:105-106), and only when `listed`; otherwise null. |
| `directions` | `{lat, lng}` or null | Present only when `listed` and `public.partner_listing_pin_current(application_id)`, read from `partner_listings`. This is the pin the directory shows. |
| `created_at` | timestamptz | When this row was created: booked, or moved here |
| `phase` | text | `ahead`: active and `ends_at > now()`. `awaiting`: active, ended, and the outcome window (`appointment_outcome_days`, as in `appointment_status_allowed` completed) still open. `unrecorded`: active and the window closed. `closed`: `completed`, `no_show` or `cancelled`. The database decides this; the app only shows it. |
| `history` | array of `{event, at, side}`, oldest first | Explained below. |

**How `history` is built.** It reads `audit_log` rows with `subject_type = 'appointment'`, `subject_id = a.id`, and `action` in `booked`, `rescheduled`, `checked_in`, `completed`, `no_show` and `cancelled`. This is the C7c allow-list, copied on purpose.
- `event`: the part of the action after the dot.
- `at`: `created_at` (the patient's own visit, so the full time is shown).
- `side`: `metadata->>'side'` when it is `patient`, `clinic`, `doctor` or `hcq`; otherwise null.
- A visit with `cancel_code = 'rescheduled'` gets an extra `{event: 'moved_away', at: status_changed_at, side: cancelled_side}`, built from the row as in C7c.
- It never includes actor ids, request ids or other metadata.

### 4.2 pgTAP (`supabase/tests/pa1_appointment_detail.test.sql`)

**Allow**
- The booking account reads its visit.
- A family member with `read` access reads it and gets `can_reschedule = false` when they can't `book`.

**Deny**
- Another account → `not_found`.
- A random UUID → `not_found`.
- Null → `invalid_input`.
- Anon → 42501.
- Authenticated with no uid claim → `not_authenticated`.

**Shape and rules**
- The shared keys equal the `my_appointments('upcoming')` element.
- An unlisted clinic gives `listed = false`, `logo = null` and `directions = null`.
- A listed clinic with a confirmed pin gives `directions`, and a pin that is not current gives null.
- History is oldest first and allow-listed. A non-allow-listed action on the same subject is not returned. The output never has `request_id` or actor keys.
- A moved-away visit ends with `moved_away`. The new visit starts with `rescheduled`.
- An `hcq` side passes through, and an unknown side becomes null.
- `phase` is right in all four states (time-travel with set `starts_at` values).
- While the booking account is being deleted, the history is unchanged (no masking).
- Grants as listed above.

**Rollback:** roll the web app back first, then a new migration that drops the function.

## 5. Web app

### 5.1 Data: `features/appointments/data.ts`

- `parseAppointmentDetail(raw): PatientAppointmentDetail | null` is pure. It drops unknown events and sides, gives `null` for a bad pin or logo, and accepts only known `phase` values; anything else makes the row unusable, so it returns null.
- `loadAppointmentDetail(supabase, id)` returns `PatientAppointmentDetail | "not_found" | null`:
  - `error.message` `not_found` or `invalid_input` gives `"not_found"`;
  - a busy code is retried once through the existing `withOneRetry`;
  - every other error, including a function missing before the migration, and any unparsable row gives `null`. That means "unavailable" (fail closed). Raw text never reaches the page.

### 5.2 Timeline: `features/appointments/timeline.ts`

`timelineSteps(detail)` is pure and uses no clock, because the database's `phase` already decided the time. It returns `{key, at?, state: "done" | "next" | "note"}[]`.

**Done steps**, one per history item. These labels are under `appointments.detail.events.*`:

| History item | Label |
|---|---|
| `booked` | "Booked" |
| `rescheduled` | "Moved here from an earlier time" |
| `checked_in` | "Arrived at the clinic" |
| `completed` | "Visit completed" |
| `no_show` | "Marked as not attended" |
| `moved_away` | "Moved to a new time" |
| `cancelled`, side `patient` | "Cancelled from a patient account" |
| `cancelled`, side `clinic` | "Cancelled by the clinic" |
| `cancelled`, side `doctor` | "Cancelled by the doctor" |
| `cancelled`, side `hcq` | "Cancelled by A-CureXpress" |
| `cancelled`, unknown side | "Cancelled" |

The patient label isn't "You cancelled", because any family account with access counts as the patient side (review M4). No cancel reason is shown: those texts exist only in the partner app.

**Steps after the history, by `phase`:**

| `phase` | Status | Steps added |
|---|---|---|
| `ahead` | `confirmed` | "Arrive at the clinic" (next), then "Visit with the doctor" (next) |
| `ahead` | `checked_in` | "Visit with the doctor" (next) |
| `awaiting` | | "The clinic hasn't recorded this visit yet" (note) |
| `unrecorded` | | "No outcome was recorded for this visit" (note) |
| `closed` | | none |

### 5.3 Page: `app/[locale]/(patient)/appointments/[id]/page.tsx`

The order is kept: `requirePatient()` first (the `next` link never carries the id), then the UUID check, then the load. `"not_found"` uses the existing `not-found.tsx`. `null` shows a card with the text `appointments.detail.unavailable` and a "Try again" link to the same URL (`appointments.detail.retry`). The page renders per request, like the rest of `(patient)`.

Layout is mobile first, one column at 360 px. On `lg` it has a main column (header and timeline) and a side column (doctor and booking).

```
← My appointments
┌──────────────────────────────────────────────┐
│ [✓ Booked]   APT-83AK9ER4 [copy]             │  badge: icon + text
│ Sun, 27 Dec 2026 · 11:00 AM                  │
│ [logo] Clinic01                              │
│        Hell0 …, Jamui, 811314                │
│ [Get directions ↗]  [Change time]  [Cancel]  │
└──────────────────────────────────────────────┘
┌ Doctor ─────────────┐ ┌ Booking ─────────────┐
│ Masum Ahmad Raza    │ │ For     MD Masum Ahmad│
│ Heard               │ │ Fee     ₹500, at clinic│
│                     │ │ Booked  26 Dec, 9:14 PM│
└─────────────────────┘ └──────────────────────┘
┌ Timeline ────────────────────────────────────┐
│ ● Booked                 26 Dec, 9:14 PM     │
│ ○ Arrive at the clinic   next                │
│ ○ Visit with the doctor  next                │
└──────────────────────────────────────────────┘
```

**Badge**
- The badge text is `appointments.status.<status>`, or `movedStatus` when `cancel_code = 'rescheduled'`. These are the list's own strings.
- When `phase` is `awaiting` or `unrecorded` and the status is still `confirmed`, the badge reads "Visit time passed" (new key). It never says "upcoming". An arrival keeps "Arrived" (as built: a recorded fact is not hidden).

**Logo**
- The logo shows only when `clinic.logo` is non-null. It uses `/api/directory/logo/<CLN->?v=<logo>`, the existing same-origin route.
- Otherwise, or if the image fails to load, the clinic's initials show.

**Get directions**
- It shows when `phase = 'ahead'` and a URL can be built: the pin first, then the address, using `directionsUrl` imported from `features/directory/links.ts`, which stays where it is.
- It is an `<a target="_blank" rel="noopener noreferrer">` with screen-reader text "(opens Google Maps)".

**Change time**
- It shows when `can_reschedule` AND the app flag `clinicBooking` is on (`features/booking/open.ts`).
- It goes to `/book/<CLN>/<DOC>?change=<id>`, as the list does.

**Cancel**
- It shows when `can_cancel`. It uses the list's confirm dialog, moved into `features/appointments/cancel-button.tsx` and used by both.
- After a successful cancel it calls `router.refresh()`, so the page shows the new status and timeline.

**Cards**
- Doctor: name and speciality only. A "View profile" link is out of scope.
- Booking: who the visit is for, "₹500, pay at the clinic", and `created_at`. That line is labelled "Booked", or "Moved here" when history starts with `rescheduled`.
- The reference with a copy button sits in the header.

**Timeline markup**: an `<ol>`. Each step has an icon plus text, never colour alone, and screen-reader text for its state ("done", "next").

### 5.4 Links into the page

- **My appointments:** each card's time line becomes a link to `/appointments/<id>`. Change time and Cancel are only on that page; a card offers View details, Get directions and, for a completed visit, its review (owner, 2027-01-01). The doctor's and the clinic's names, here and on every patient page, open their own pages through `ProfileLink` (`features/directory/components/profile-link.tsx`); a clinic known to be out of the directory stays plain text.
- **Home "Up next":**
  - `upNextFrom` adds two optional fields to `UpNext`, built from the list row:
    - `directionsHref`: `directionsUrl({ address: clinic.address })`;
    - `changeHref`: the `/book/...?change=` link, only when `canReschedule`.
  - The list has no pin, so the home card goes by address and the page by pin. This is accepted.
  - The Get directions button becomes the same new-tab `<a>` when `directionsHref` is set; otherwise it links to the page.
  - "Change time" uses `changeHref` and hides without it, also hidden when the `clinicBooking` flag is off.
  - "Details" links to the page.

### 5.5 Strings

All new keys go under `appointments.detail.*`, in `en` and `hi`. The Hindi is a first pass, marked TODO-review. The unit test enforces matching keys.
- back link;
- card titles: `doctor`, `booking`, `timeline`;
- `for`, `fee`, `booked`, `movedHere`;
- `copy`, `copied`;
- `directions`, `opensMaps`;
- `passed`;
- `unavailable`, `retry`;
- `next`;
- `events.*`: booked, rescheduled, checked_in, completed, no_show, moved_away, cancelled_patient, cancelled_clinic, cancelled_doctor, cancelled_hcq, cancelled;
- `steps.*`: arrive, visit, awaiting, unrecorded.

## 6. Privacy and security

- The read uses the user's own session, through a definer function with the list's access rule. It adds no new reader.
- Only the pin or the clinic's address goes to Google, in a link the patient opens.
- **CSP: no change.** The logo is same-origin, and the Maps link is a normal navigation.
- Logs: only the existing `[db] rpc:my_appointment_detail <ms>` timing, with no record ids or values.
- Known and not changed here: `can_cancel` doesn't check `book` capability. That matches the list today; `cancel_my_appointment` enforces its own rule.

## 7. Files

- New: `supabase/migrations/<ts>_pa1_appointment_detail.sql`, `supabase/tests/pa1_appointment_detail.test.sql`.
- Web:
  - `features/appointments/{data.ts, timeline.ts (new), cancel-button.tsx (new), appointment-detail.tsx (new), appointment-list.tsx}`;
  - `app/[locale]/(patient)/appointments/[id]/page.tsx`;
  - `features/patient-home/{contract.ts, sources/real.ts, sections/home-sections.tsx}`;
  - `i18n/messages/{en,hi}.json`;
  - tests next to each.
- `packages/db/src/database.types.ts` via `pnpm db:types`.
- Docs: this spec, and a CLAUDE.md line in the web layout list.

## 8. Phases and acceptance

1. **Home links (no database change):** `directionsHref`, `changeHref` and Details.
   - **Done when:** the home Get directions href starts with `https://www.google.com/maps/dir/`.
2. **Database:** migration plus pgTAP.
   - **Done when:** `pnpm db:reset && pnpm db:test` passes, and the types are regenerated.
3. **Page:** data, timeline, page and list links.
   - **Done when:** the unit tests and journeys in §9 pass, and lint, typecheck, tests and build pass for the web app.

## 9. Tests

**Vitest**
- `parseAppointmentDetail`: good row, unknown event and side, bad pin, bad phase.
- `loadAppointmentDetail` error mapping.
- `timelineSteps` for every row of §5.2.
- `upNextFrom`: `directionsHref` and `changeHref`.
- Page component: badge text, actions hidden when not allowed, no logo `<img>` when `logo` is null, Directions is a new-tab link.

**Journey** (web `e2e-auth`, local stack, `profile-contacts`-style helpers)
- Book a visit. The home Get directions has a Maps href. Details opens the page, which shows the clinic, doctor, reference and "Booked".
- Check the visit in through SQL, reload, and see "Arrived at the clinic".
- Cancel from the page: the timeline gains the cancelled step.
- A second account opening the URL sees "not found".
- Axe passes with no overflow at 360 px and 1280 px.
- `/hi/appointments/<id>` renders in Hindi.

## 10. Rollout and risks

- **Order:** database, then the web app. An older web app never calls the function, and the new app shows "unavailable" if the function is missing. Partner and admin are untouched. The remote push needs the owner's approval after a dry run.

| Risk | Mitigation |
|---|---|
| The history copy drifts from C7c's allow-list | Comment both functions; the pgTAP allow-list test |
| The shared keys drift from `my_appointments` | pgTAP equality test |
| Leaks to another account | One access rule, the deny tests, the same not-found for both cases |
| A wrong "done" step | Steps come only from history; the database decides the phase |
| The Maps link is blocked or offline | It is a plain link, and the address stays visible as text |

## 11. Open items (owner)

1. Linking moved visits both ways needs a `rescheduled_from` column on `appointments`. This is a later decision.
2. Calling the clinic needs a public clinic phone. Not in PA1.
3. Prescriptions and bills get their own specs. This page is where they will live.

## 12. Review record

The goldfish review (design, codebase-details, implementation-readiness, zoom-out) on rev 1 found 2 blockers, 13 major and 16 nits. All were addressed:

| Finding | Fixed in |
|---|---|
| B1: the moved-visit link can't be trusted | dropped (§3, §11) |
| B2: deletion rule | no masking (§4) |
| M1: the shared-helper contradiction | a deliberate copy plus an equality test |
| M2, M3: listed, logo and pin rules | §4.1 |
| M4: cancel side labels | §5.2 |
| M5: a moved visit has no "Booked" | the Booking card label |
| M6: states | `phase` |
| M7: cancel-reason and string keys | §5.5 |
| M8: the home card | §5.4 |
| M9: error mapping | §5.1, §5.3 |
| M10: the key table | §4.1 |
| M11: files, phases | §7, §8 |
| M12: tests | §4.2, §9 |
| M13: risks | §10 |
| N1 | CSP stated |
| N2 | no placeholder |
| N3 | `directionsUrl` stays |
| N4 | deliberate copy |
| N6 | phase 1 first |
| N7 | renamed |
| N8 | directions only while `ahead` |
| N9 | flag gate |
| N10 | noted |
| N11 | refresh |
| N12 | accepted |
| N13 | logs |
| N15 | rollback |
| N16 | approval recorded |
