# UI-R2: clinic dashboard and clinic profile redesign

Status: **approved by the owner** (2026-12-27); built T1 to T4 (see §13). UI only. Staged T1 to T4; stop and report after each.

Reference: the doctor pages already redesigned:
- the doctor dashboard (D2, `features/dashboard/doctor-dashboard.tsx`, `doctor-home.tsx`);
- the doctor "My profile" (UI-R1, `docs/specs/partner-ui-r1-doctor-profile.md`).

## 1. Intent

A clinic owner or admin should see the same calm, compact design the doctor sees.

- **The dashboard is a quick overview (owner, 2026-12-27).** On landing, you get a quick idea of everything happening today and of anything that needs you. The detail is one click away, through the card's link or the sidebar. Nothing is managed in full on the dashboard.
- **The profile works like the doctor's profile.** Status first, then the editable public profile beside a live preview of what patients see, then the details HCQ checks.

## 2. Goals

- The clinic dashboard is built from the **same parts as the doctor dashboard** (owner's choice A). The parts take a `side` ("doctor" or "clinic"), so both dashboards look and behave the same from now on.
- The clinic profile uses the UI-R1 parts:
  - `StatusStrip`, `ContentGrid`, a live preview;
  - a table of reviewed details with request dialogs;
  - `FileDrop`, `LeaveGuard`, and one Save at a time.
- Phone first: one column at 375 px, no sideways scroll, 44 px targets, Hindi wraps.
- Fix one wrong sentence (see §7.1).

## 3. Non-goals and anti-goals

- No new data, RPC, column, setting, route, server action or rule. Every value shown already comes from an existing loader (§4).
- No new feature on the dashboard (no check-in buttons on the dashboard, no doctor filter, no charts beyond the existing 7-day bars). Actions stay on their own pages.
- Sample (non-production) clinic workspaces keep their current pages: `features/clinic/dashboard.tsx` and `features/clinic/profile-form.tsx`.
- No fabricated numbers. A failed read shows that card's error, never a zero.
- **Anti-goal:** the doctor dashboard must not change in look or behaviour. The shared parts are re-tested on the doctor side (unit tests and journeys D2, C7c).

## 4. Data (all existing)

| Need | Loader (already used today) |
|---|---|
| Visits (today, next 7 days, last 30, cancelled) | `loaders.upcoming / past / cancelled` (`loadAppointmentList`; `doctorName` is on every row) |
| Counts, schedule, week, next visit | `scheduleFor`, `nextVisit`, `summariseVisits`, `sameDayLastWeek` (summary.ts) |
| What needs you | `needsYou()` (summary.ts, clinic) |
| Doctors (active, waiting for you, with HCQ) | `loaders.doctors` → `summariseDoctors` |
| Opening hours today | `loaders.hours` → `todayHours` |
| Profile, review, licence, pause state, changes | `loadClinicProfile` |
| Team | `loaders.team` → `summariseTeam` |
| Statements | `loaders.statements` |
| Updates | `loaders.notices` |
| Patient directory | `myListingStatus` (listed, reasons, onMap) |
| Online booking open | `bookingOpen()` (BP0a) |
| Logo | `loadClinicLogoPreviews` (S-UI1c route) |
| Public page link | `${NEXT_PUBLIC_PATIENT_URL}/clinics/<CLN ref>` only when listed (same pattern as the doctor and shop pages) |

## 5. Approaches (owner picked A)

- **A. Shared parts (chosen).** The doctor dashboard's parts take a side. One design, no drift. Cost: the doctor code changes, so it is re-tested.
- B. A separate copy for clinics: no doctor risk, but two copies that drift.
- C. Restyle only the current clinic cards: quickest, but keeps the uneven layout.

## 6. Dashboard (T1)

### 6.1 Layout (same grid as the doctor's)

```
1280+                                                    375
┌────────────────────────────────────────────────┐      ┌──────────────────┐
│ [27] Good afternoon, Snapshot                  │      │ [27] Good aftern…│
│ DEC  Sunday, 27 Dec · Open 9 AM–6 PM · 3 doctors│      │ Sun, 27 Dec      │
│ Next: 4:30 PM · R. Kumar with Dr Mehta  [See →]│      │ Next: 4:30 PM …  │
│                     [Listed / Not visible] [CLN-…]    │ [See appts →]    │
└────────────────────────────────────────────────┘      ├──────────────────┤
 [Visits today] [Arrived] [Completed] [No-show]          │ 2 × 2 counts     │
┌───────────────────────────────┐ ┌──────────────┐       ├──────────────────┤
│ Today's schedule  [Today|Tmrw]│ │ Needs you (n)│       │ Needs you        │
│ 4:30 PM R. Kumar · Dr Mehta ₹500│ ├──────────────┤     │ Today's schedule │
│ …                             │ │ Next 7 days  │       │ Next 7 days      │
│                               │ ├──────────────┤       │ Your doctors     │
│                               │ │ Your doctors │       │ Updates          │
│                               │ ├──────────────┤       │ Visit fees       │
│        See all appointments → │ │ Updates      │       │ Finish setup     │
└───────────────────────────────┘ └──────────────┘       └──────────────────┘
┌──────────────────────┐ ┌───────────────────────┐
│ Visit fees this week │ │ Finish your setup     │  (setup only until complete)
└──────────────────────┘ └───────────────────────┘
```

### 6.2 Parts (shared, with `side`)

| Part | Doctor today | Clinic |
|---|---|---|
| Hero | date page, greeting, clinics count, online note, next visit, verification chip, DOC ref | Same frame. The greeting uses the user's first name. The line reads: date · opening hours today (`todayHours`: "Open 9 AM–6 PM" / "Closed today") · "N doctors". Next visit: time, patient, doctor. Chips: directory ("Listed" or "Not visible to patients") and the CLN reference. The online note only appears when booking is closed. |
| Stats | 4 counts, comparison with the same weekday last week | Identical (side-agnostic). |
| Schedule | Today/Tomorrow; agenda on phones, hour calendar on wide screens; rows say patient · time · clinic | Rows say patient · time · **doctor**; links go to the clinic appointment page. Several doctors at once just list one after another. |
| Needs attention | `doctorNeeds` | `needsYou()` items in the same style, each linking to its page. The card is hidden when nothing needs you. |
| Next 7 days | bars | Identical. |
| Your clinics / **Your doctors** | linked clinics | Counts (active, waiting for you, with HCQ), up to 3 doctor rows (name, speciality, fee or the reason they're not active), "Manage" → Doctors. Empty: "No doctors linked yet. Invite a doctor from Doctors." |
| Updates | notices | Identical, clinic notices. |
| Visit fees this week | completed visits' fees | The same sum for the clinic's visits, with the latest statement line when one exists, and "See earnings". The clinic wording is "collected at the clinic"; nothing says money moves through A-CureXpress. |
| Finish your setup | doctor items | The clinic's unfinished items: hours, profile review, licence, team, and the directory with its reasons as small text. Gone once everything is done. Team size moves here as a line only while the team is one person (§11 D3). |

- The current clinic cards (`cards.tsx`: NeedsYouCard, TodayCard, DoctorsCard, SetupCard, MoneyCard, UpdatesCard) are replaced on the clinic dashboard. Each is deleted only once nothing imports it.
- Each part streams in its own `Suspense` with its own error; the layout is the same as the doctor's.

## 7. Profile (T2 structure, T3 states and dialogs)

### 7.1 Fix: "Your clinic is listed"

`LifecycleCard` says "Your clinic is listed. Patients see your timings and can call you…" whenever HCQ's booking switch is closed, **even when the clinic is not in the directory**. The sentence will follow `myListingStatus`:
- **listed:** keep the sentence;
- **not listed:** "Patients cannot find your clinic yet. See Patient directory for what is left."

### 7.2 Layout

```
1280+
Clinic profile                                        intro line
┌ Bookings ──────┬ HCQ review ─────┬ Patient directory ┬ Licence ──────────┐
│ ● Open         │ ◌ Draft · 2 of 4│ ⚠ Not visible      │ ◌ Not recorded    │
│ [Pause bookings]│ [Submit for    │ 2 reasons (list)   │ No. —, expires —  │
│                │  review] (off)  │ [Open public page] │ [Update licence]  │
└────────────────┴─────────────────┴────────────────────┴───────────────────┘
┌ About your clinic (7) ─────────────┐ ┌ How patients see your clinic (5) ─┐
│ Short description  0/1000          │ │ [logo] Snapshot Clinic            │
│ Clinic email                       │ │ 12 Snapshot Road, Bhopal          │
│ Appointment instructions  0/1000   │ │ Open today 9 AM–6 PM              │
│ Facilities   [chip][chip][chip]…   │ │ description / "No description yet"│
│ Accessibility [chip][chip]…        │ │ Facilities chips                  │
│ ─────────────────────────────────  │ │ Doctors here: name · speciality ₹ │
│ note            [Discard] [Save]   │ │ (no Book button)                  │
└────────────────────────────────────┘ ├ Location on the map ──────────────┤
                                       │ address, pin state, [Move my pin] │
                                       └───────────────────────────────────┘
┌ Registered details ─────────────────────────────────────────────────────┐
│ Detail   Current value               Status               Action        │
│ Logo     [img] / No logo yet          No change pending   [Upload new]  │
│ Name     Snapshot Clinic              Under review · date [Withdraw]    │
│ Phone    —                            No change pending   [Request…]    │
│ Address  12 Snapshot Road…            No change pending   [Request…]    │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Below 1024 px:** the strip is 2 × 2, the preview is a collapsed "Show the preview" disclosure, and the map card follows the form.
- **Below 768 px:** the table rows stack.

### 7.3 Parts

- **Bookings cell:**
  - the `LifecycleCard` logic, unchanged: Pause/Resume, and HCQ's pause or closure with its reason;
  - the text follows §7.1.
- **HCQ review cell:**
  - the state chip (draft, in review, changes requested with HCQ's reason, approved, paused);
  - "N of 4 ready" and the missing items as short linked lines (description, hours → Schedule, location → the map card, licence → the licence dialog);
  - "Submit for HCQ review", which keeps its existing action and disabled rules.
- **Patient directory cell:** Listed or Not visible, the server's reasons, and "Open public page" only when listed.
- **Licence cell:**
  - number, authority, "Expires on" or "No expiry", and "Checked by HCQ on" or "Not verified by HCQ yet";
  - the status tone comes from the database's `licence.status` (valid, due soon in amber, expired in red);
  - "Update licence details" opens the existing licence form in a dialog.
- **About your clinic:**
  - the same `ClinicProfileEditor` fields, validation and save;
  - facilities and accessibility become toggle chips: native checkboxes styled as chips, same values;
  - `LeaveGuard`, and one Save at a time.
- **Preview:**
  - live from the form, plus name, logo, address, today's hours (`todayHours`), and linked active doctors with fees (`summariseDoctors` rows);
  - no Book button, no ratings;
  - empty fallbacks: "No description yet"; "No doctors here yet"; hours not set: "Opening hours not set".
- **Map card:** `LocationPanel` unchanged, restyled to the panel look.
- **Registered details table:** Logo, Name, Phone and Address rows, built on `RegisteredDetails`' existing forms and actions:
  - each form moves into a 520 px dialog with the current value panel;
  - Address keeps its structured fields;
  - Logo uses `FileDrop` (JPEG/PNG up to 2 MB, as today);
  - Withdraw keeps its confirm dialog;
  - the public reference moves to the page header (the strip and the header must not repeat it).

  The licence lives in its own strip cell, so it is not a table row.
- **Roles:** what an admin or staff member may do is unchanged; the components keep their existing role checks.

## 8. States

- **Loading:** skeletons in each page's layout.
- **Errors:** each dashboard part has its own error; the profile has an error page with "Could not load your clinic profile".
- **Unsaved changes:**
  - the sticky bar only while the form's buttons are off screen;
  - leave guard;
  - "Changes saved." toast.
- **Request dialogs:**
  - focus starts on the first field;
  - the first field to fix takes focus after a failed send;
  - focus returns to the row's button on close;
  - the dialog stays open while sending.
- **Pending, rejected and withdrawn variants** follow the doctor credentials table.

## 9. Strings

- New keys only where the clinic says something the doctor version does not: hero line, directory chip, doctors card, preview, strip cells, §7.1 sentence, error title. English and Hindi, same keys; Hindi is a first pass, marked TODO-review.
- Shared parts keep their keys; clinic variants get sibling keys under `portal.doctorHome` (renamed only if it reads badly: see §11 D4).

## 10. Tests

- **Units:**
  - each shared part on both sides (doctor output unchanged; clinic shows doctor names, hours line, directory chip);
  - `needsYou` in the new card;
  - doctors card (counts, empty);
  - fees on the clinic side;
  - the setup card hides when complete;
  - the §7.1 sentence follows `listed`;
  - the strip variants (pause states, review states, licence tones);
  - the live preview and its fallbacks;
  - the table states and dialogs (focus, errors, FileDrop);
  - one Save at a time, the leave guard, and the token guard extended to the clinic folders.
- **Journeys:**
  - the existing clinic journeys (C2a, C2b-*, C10a, D1, C7c) updated to the new markup;
  - one new clinic dashboard journey: real visits appear in counts and schedule, and links reach the detail pages.
- **UI-R1 axe/overflow check:** add the clinic doctors, schedule and team pages; dashboard and profile are already in it.
- **Gate:** lint, typecheck, unit tests, build, then e2e (separately), and the full partner journeys. Before/after captures at 375, 768 and 1280 in en and hi.

## 11. Decisions (my calls; tell me if any is wrong)

- **D1:** the doctor dashboard keeps exactly its current look; only its code becomes shared.
- **D2:** the clinic schedule lists every doctor's visits together, each row naming the doctor. A doctor filter is out of scope.
- **D3:** team size is not a dashboard card. The setup card mentions "Invite your team" only while the clinic has one member; Team stays in the sidebar.
- **D4:** shared message keys stay where they are (`portal.doctorHome.*`), with clinic siblings. A rename to a neutral namespace would touch every doctor string for no visible gain.
- **D5:** the preview shows linked doctors with their fees, because patients see them on the clinic page. It shows no Book button and nothing about online booking.

## 12. Stages (stop and report after each)

- **T1:** the dashboard: shared parts with `side`, the clinic layout, the doctor dashboard unchanged; tests and journeys for both dashboards.
- **T2:** profile structure: header, strip (with the §7.1 fix), form beside the live preview, map card, registered-details table; skeleton and error page.
- **T3:** profile states and dialogs: request and licence dialogs, logo `FileDrop`, toggle chips, leave guard, one Save at a time.
- **T4:** quality: remaining tests, axe and overflow across the clinic pages, docs (CLAUDE.md partner line, §13 as built), final captures and report.

## 13. As built

**T1, dashboard (2026-12-27).**
- **Shared parts:** every part in `features/dashboard/doctor-home.tsx` takes `side` (default `"doctor"`). `PartnerDashboard` in `doctor-dashboard.tsx` is the one layout. `RealDoctorDashboard` and `RealClinicDashboard` (`dashboard.tsx`) only pass the side, so the doctor dashboard has the same markup, words and links as before; the before and after captures match.
- **Clinic side:**
  - **Hero:** the greeting has no "Dr.". The line reads date · today's hours (`todayHours`, left out when the hours read fails) · "N doctors" · "Online booking not open yet" only while `booking_open()` is off. The next visit names the doctor. Chips:
    - the directory chip ("Visible to patients" / "Not visible to patients", none if the listing read fails);
    - "Registered partner" (never Verified);
    - the CLN reference;
    - the team role for clinic admins and front desk.
  - **Stats and schedule:** visit rows show the doctor's name and link to `/clinic/appointments/...`.
  - **Needs attention:** the D1 `needsYou` list in the doctor card style. "All set" shows only when setup is also finished, so it never sits above open setup items.
  - **Your doctors:** `summariseDoctors` with speciality · fee · 7-day visits, linking to Doctors (fixes go to Schedule).
  - **Visit fees this week:** the note is the latest weekly statement and its status when one exists, otherwise a plain line pointing to Earnings.
  - **Updates:** notices plus HCQ's decisions on the clinic's change requests (`doctorUpdates` takes a structural `UpdateChange`).
  - **Finish your setup:** clinic items (HCQ review, changes with HCQ, licence, hours, a one-person team, directory reasons), shown with the same view as the doctor's and hidden when nothing is open.
- **Removed:** the D1 clinic cards in `cards.tsx` (NeedsYou, Today, Doctors, Setup, Money, Updates), now unused. `CardError` and `ist` stay. The sample clinic dashboard is unchanged. Shops keep the identity header.
- **Strings:** new en and hi keys under `portal.doctorHome`: `greetingClinic.*`, `doctorsCount`, `listed`, `notListed`, `doctors.*`, `fees.noteClinic`, `updates.hcqKinds.{phone,licence,address,logo,other}`, `setup.{hoursNotSet,inviteTeam,viewClinicProfile}`.
- **Tests:**
  - Journeys updated: landing (clinic hero without "Dr.", Registered partner), C1 (directory item in setup, no "All set"), D1 (hero, attention, schedule row names the doctor, Your doctors, invite team, fees note, updates, widths 320-1536, Hindi heading).
  - Full partner journeys: 52 passed, 3 capture tests skipped. Partner units 441; lint, typecheck, build and e2e (13) pass.
  - Captures: `~/acurexpress-ui-snapshots/ui-r2/t1`.
- **Open:** on phones the hero hides its chips, as the doctor's does, so a clinic admin's role shows only from 640 px. The workspace card in the menu still names the clinic and reference.

**T2, profile structure (2026-12-27).**
- **Page:** header with the "Ref. CLN-…" chip (the reference is no longer repeated in the table), then `ClinicStatusStrip` (`clinic-team/status-strip.tsx`), then `ClinicProfileEditor` (form, 7 columns) beside `ClinicPreview` (`clinic-team/preview.tsx`) and the map card (5 columns), then `RegisteredDetails` as a table. New `loading.tsx` (`ClinicProfileSkeleton`) and `error.tsx` (`clinicProfile.loadError`).
- **Strip:**
  - Bookings keeps the C10a pause and resume logic, with the §7.1 fix: while booking is closed, the text follows `my_listing_status` ("Patients cannot find your clinic yet…" when not listed).
  - HCQ review keeps the C2b-3b submit and its rules, plus "N of 4 ready" and each open step linked to where it is done (form, Schedule, map card, licence cell).
  - Patient directory shows the server's reasons, and "Open public page" only when listed.
  - Licence shows the database status tone and opens the existing licence form in a dialog (`LicenceAction`).
- **Form:** one "About your clinic" panel, with the same fields, validation and save, inline Save and Discard (the sticky bar hides while they are on screen), and `LeaveGuard`.
- **Preview:** live description and facility chips, plus name, logo, address, today's hours ("Opening hours not set" when no open day) and linked doctors with fees. There is no Book button. Below 1024 px it is a disclosure.
- **Table:** Logo, Name, Phone and Address, with columns Current value, Status (under review since a date, plus what was asked, or no change pending, plus the last rejection reason) and Action. Name, phone and address open the unchanged C2b-2 and C2b-3a forms in dialogs (the address dialog is 640 px for the map). Withdraw keeps its confirmation. The logo keeps its upload button.
- **Moved from T3 into T2:** the request dialogs and the leave guard. **Left for T3:**
  - the logo `FileDrop` in a dialog;
  - toggle chips for facilities;
  - dialog polish (button row, focus on the first field, a "sending" state);
  - one Save at a time;
  - the empty, error and pending states.
- **Now unused, kept until the owner agrees to delete:** `clinic-team/lifecycle-card.tsx` and `clinic-team/profile-review.tsx`.
- **Tests:**
  - Journeys updated: C1 (the §7.1 sentence, strip directory, header reference), C2a (inline Save), C2b-2 and C2b-3a (dialogs, "Asked: …"), C2b-3b ("HCQ review", "N of 4 ready"), C2b-3c (under review).
  - Full partner journeys: 52 passed, 3 capture tests skipped. Units 441; lint, typecheck, build and e2e (13) pass.
  - Captures: `~/acurexpress-ui-snapshots/ui-r2/t2`.

**T3, profile states and dialogs (2026-12-27).**
- **Deleted** (owner OK): `clinic-team/lifecycle-card.tsx` and `profile-review.tsx`.
- **Logo:** "Upload a new logo" opens a dialog: the current logo, a `FileDrop` (JPEG or PNG up to 2 MB) and Send to HCQ. The upload, finalize and request flow is unchanged.
- **Dialogs:**
  - focus starts on the first field;
  - Cancel and Send sit in a bottom row; Send shows "Sending…" ("Uploading…" for the logo);
  - while a form sends, the dialog cannot close (Escape, outside click, ×), and both buttons are off. This is one send at a time, through `BusyContext` in `registered-details.tsx`.
  - The "HCQ checks this" hint appears once, in the dialog description.
- **Facilities and accessibility:** toggle chips. Each is a native checkbox inside a pill, so the tick shows the choice, not colour alone. Same values and save.
- **Tests:**
  - New `clinic-team/profile.test.tsx` (7): the §7.1 sentence both ways, the public link only when listed, "N of 4 ready" with Submit off, licence status, a pending row with Withdraw, dialog focus and staying open while sending, and the preview following the form.
  - Journey C2b-3c uses the logo dialog, with axe while it is open.
  - Partner units 448; full journeys 52 passed, 3 capture tests skipped; lint, typecheck, build and e2e (13) pass.
  - Captures: `~/acurexpress-ui-snapshots/ui-r2/t3`.

**T4, quality (2026-12-27).** Done after C11 (owner order), so the profile now also has the C11 tag fields and the Clinic photos panel.
- **Axe and sideways scroll:** the UI-R1 check (`e2e-journeys/ui-r1-snapshots.spec.ts`) now also covers the clinic Doctors, Schedule, Team and Appointments pages, at 375 and 1280 px in en and hi. All pass.
- **Token guard:** `portal-shell/tokens.test.ts` now also scans `clinic-team` and `dashboard` (no raw colours found).
- **Dashboard tests:** the shared parts are async server components that read their own data, so they are covered by the journeys rather than units. D1 checks a real visit in the counts and the schedule and follows its link to `/clinic/appointments/<reference>`; D2 checks the doctor dashboard is unchanged. The `summary.ts` rules have their unit tests.
- **Copy fix found in the captures:** the accessibility tag field had the facilities example ("Physiotherapy room"); it now has its own (`custom.placeholderAccessibility`, "For example: Braille signs").
- **Captures:** `~/acurexpress-ui-snapshots/ui-r2/t4` (every shell page, 375, 768 and 1280 px, en and hi).

