# BP0a: make clinic booking safe, then switch it on in development and staging

Status: **approved by the owner 2026-12-25 (revision 2 with the decisions in §11); revision 3 the same day: online
consultation is a core feature and its surfaces stay (OWN-8, §8.1)** · Date: 2026-12-25 ·
Author: Claude for Flucks.

Sources of truth: `docs/specs/clinic-doctor-booking-status.md` (the status report, "SR") and the code. Where they
differ, the code wins and the difference is listed in §4.4.

## 0. Plain words

| Term | Meaning here |
|---|---|
| HCQ | HCQ Care, the client; its staff use the admin app |
| Link | An HCQ-approved "this doctor works at this clinic" record (`clinic_doctor_links`) |
| Listing reasons | The server's list of why a clinic or doctor is hidden from patients (not approved, paused, closed, ...) |
| Flagging | Marking a future visit "may not go ahead" and sending an in-app notice; nothing is cancelled |
| Journeys | Browser tests that run against the local database |
| Prerendered | A page built once ahead of time, so it cannot show per-visitor or per-minute facts |
| Service role | The web server's database key, which bypasses row security; only used behind our own checks |
| 40P01 / 55P03 / 57014 | Database errors meaning: deadlock (two writers waited on each other) / a lock wait timed out / a statement timed out. All three mean "try again" |
| Stitch | The design tool used for screen references |

**What patients see, by environment switch:**

| Flag (`FLAG_CLINIC_BOOKING`) | Database switch (`clinic_booking_open`) | Patients see |
|---|---|---|
| off | either | No booking anywhere; `/book/...` is not found; neutral, truthful copy |
| on | off | No booking buttons or claims; `/book/...` says "Booking is not open yet" |
| on | on | "Book a visit" **only for doctors who can actually take bookings at that clinic**, always with "Pay at the clinic" |

## 1. Summary

Booking a clinic visit (pay at the clinic) is already built (phases C5 to C8a) and switched off. BP0a:

1. **Fixes what is unsafe:**
   - deadlocks between booking, reschedule, cancel and the staff and clinic actions;
   - booking audit rows hidden from the admin viewer, while keeping patients' identities out of it;
   - status windows hard-coded in two places.
2. **Makes every screen truthful:**
   - one "booking is open" check;
   - a per-doctor-per-clinic "can take bookings" fact;
   - "Pay at the clinic" on every booking surface;
   - no claim that online consultation or online payment works **today** (both are core features coming next;
     their surfaces stay, see OWN-8);
   - correct doctor labels and locations;
   - placeholder menus hidden from real accounts.
3. **Fixes two UI defects:** the clinic hours list and the partner header.
4. **Makes switch-on observable and repeatable:**
   - an admin view of "why is this doctor (not) bookable";
   - plain-language patient reasons;
   - a deadlock test harness;
   - an extended booking journey;
   - a manual smoke checklist;
   - owner-run switch-on steps.

Booking then goes live in **local development** at once and in **staging once the owner names the staging project
(OD-2)**. **Production stays closed** until the launch gate (§9).

## 2. Scope and non-goals

**In scope:** B1 to B10 of the owner's brief of 2026-12-25 (§6), plus two failures that existed before BP0a and are
fixed first (§4.1, OD-11).

**Non-goals (out of scope):**
- building online payment, holds and online consultations (they come next as the core module,
  `docs/specs/online-consultation.md`); BP0a keeps their entry points;
- front-desk booking creation;
- new notification channels;
- any change to booking rules (the new window settings keep today's values);
- the Verified-expiry rule (HCQ question, §9);
- medicines;
- doctor **search** matching clinic cities (OD-4);
- a clinic "Today" list (BP0b);
- automatic migration pushes from GitHub Actions (OD-1).

**Anti-goals:**
- a booking button shown where the database would refuse the booking;
- any wording claiming online payment or online consultation can be used **today**;
- removing or hiding online-consultation entry points (OWN-8);
- a behaviour change for existing bookings;
- a new colour, component family or dependency;
- patient identities or visit histories exposed to staff who do not need them.

## 3. Decisions

### 3.1 Owner decisions (2026-12-25, not re-opened)

| ID | Decision |
|---|---|
| OWN-1 | Live in development and staging now. Pay at the clinic only. No online payment, holds or online consultations **in BP0a** (they are the next module, OWN-8) |
| OWN-8 (revision 3, 2026-12-25) | Online consultation is the heart of the product (Product Context §1, §6, §7; G4 "online consults prepaid"; D15 video). Every consult surface stays or comes back: bottom tab Consult, hero online slide and Online chip, quick action, category tile, promo band, footer link, sitemap entry, how-it-works "Consult or visit" step, signed-in Consult button, online hint and banner, partner doctor "Consultations" menu and the partner landing lines. Only a sentence that says it works *now* is made "coming soon". The module is specified end to end in `docs/specs/online-consultation.md`. OD-3 is withdrawn |
| OWN-9 (revision 3, 2026-12-25) | **Payment wording:** secure online payment comes first everywhere; pay at the clinic is an option for in-person visits that **the clinic allows; a doctor may only narrow it** for their own visits at that clinic (owner, 2026-12-25; `docs/specs/online-consultation.md` OC-D8). General copy (trust strip, directory intros, partner pages) says "Pay securely online, or at the clinic where it allows". Copy about **one booking** says how that booking is paid; today every clinic booking is `pay_at_clinic`, so its form and confirmation say "Pay {fee} at the clinic". Never "no online payment" |
| OWN-2 | `FLAG_CLINIC_BOOKING=true` in local and staging (and in `.env.example`, development value `true`). `clinic_booking_open` is turned on through the audited admin switch. Production closed (flag false, setting 0) until §9 |
| OWN-3 (Q-D2) | Doctor labels: "Doctor · Online", "Doctor · At a clinic", "Doctor · Online and at a clinic"; missing = both; in all four shell places and on the workspaces page |
| OWN-4 (Q-D3) | Public doctor location = cities of their active linked clinics; registration city only when there are none, labelled "Registered address" |
| OWN-5 (Q-D4) | Hide placeholder menu items from real accounts; sample workspaces keep them; routes stay; direct URLs redirect or 404 |
| OWN-6 (Q-D5) | Status windows into `app_settings`, seeded with today's values |
| OWN-7 | The concurrency fix and the audit visibility fix are required |

**One owner decision conflicts with an earlier approved decision** and needs your confirmation (OD-12).
- OWN-7 / B4 asks for `appointment.%`, `clinic_lifecycle.%` and `consent.%` in the staff audit viewer.
- Spec C7a (`docs/specs/clinic-c7a-at-clinic-booking.md:117-120`) kept `appointment.*` out of the viewer on purpose,
  because patients are the actor ("the viewer says no patient events").
- The `audit.read` permission is described as "no patient events" (`supabase/migrations/20261127090600_staff_core.sql:174`).
- Today pgTAP pins that decision (`10_staff.test.sql:529,534`, `36_c7a_booking.test.sql:201-202`).
- §6 B4 gives a design that meets OWN-7 without exposing patients.

### 3.2 Technical choices (Claude's, each overridable)

| ID | Choice | In plain words | Rejected alternative |
|---|---|---|---|
| TC-1 | "Booking is open" = the app's flag **and** `booking_open()`, read **per request** (no cache) inside the per-request part of each page | Turning booking off takes effect on the next page load; tests are predictable | A 60 s cache: up to about 5 min of stale buttons (Next serves stale, then revalidates), and flaky tests (review C6) |
| TC-2 | Prerendered marketing lines are truthful in **both** states. Only interactive buttons depend on the check | The home page stays fast and never lies | Making the visitor Home per request |
| TC-3 | `partner_lock` takes `FOR NO KEY UPDATE` in place of `FOR UPDATE` (same signature). `appointments_guard` too | The doctor and clinic locks still queue writers, but no longer clash with the automatic foreign-key checks on inserts | Locking the clinic in every booking path: it serialises a whole clinic's bookings |
| TC-4 | One lock order: account lock → clinic row → doctor rows (ascending id) → appointment rows → notices and audit | Everyone queues in the same order, so nobody waits in a circle | — |
| TC-5 | **No `lock_timeout`.** 40P01, 55P03 and 57014 map to `busy`, with **one automatic retry** after a short random delay; "busy" shows only if the retry fails | A rare collision is retried silently | A 3 s `lock_timeout` on shared functions would roll back suspensions, clinic closures and deletion requests (review M1) and risks dropping `search_path` (M2) |
| TC-6 | The harness is a Playwright spec in the web auth suite: three `docker exec psql` sessions (two workers, one controller) through Node `child_process`; waits are detected by polling `pg_locks` | A real two-connection test, no new dependency, runs in CI | pgTAP (one connection) |
| TC-7 | Additive JSON keys only: `directory_row.clinic_cities` and `location`; `directory_places[].bookable`; `directory_free_slots.reason`; `appointment_partner_rows.can_*`; partner link `can_take_bookings` | Old app versions keep working | New functions per screen |

## 4. Current state (facts from the code)

### 4.1 Baseline tests (Step A, 2026-12-25, Node 22.21.0)

The shell's default Node is 20, and journeys need Node 22 (supabase-js needs the native WebSocket); CI uses
`.nvmrc` = 22. Docker Desktop was started for this run.

| Suite | Result |
|---|---|
| pgTAP, 43 files, 1,983 checks, on the existing local data | 3 failed: 02_identity #84, 03_patient_profiles #76, 32_c4_links #2 (journey leftovers) |
| pgTAP after `pnpm db:reset` | **1,983 / 1,983 pass** |
| Web auth journeys | **67 passed** |
| Partner journeys | **35 passed, 1 failed, 13 did not run** (serial file). See **F-1** |
| Admin journeys | **40 passed, 1 skipped** |
| Lint, typecheck | pass |
| Unit | config 6, core 302, db 110, ui 27, admin 235, partner 339, web 410/411. The one web failure (`contact-actions.test.tsx` "adds a phone after the code") timed out under load and **passes 10/10 alone**: a known flaky test |
| E2E | web 120 passed, 1 failed (see **F-2**); admin 10 passed; partner 13 passed |

**Failures found before BP0a** (outside its scope; fixed first if you agree, OD-11):

- **F-1:** partner journey `shop.spec.ts:147` (J-P4) times out.
  - **Cause:** today's uncommitted dashboard-fold work. At 100% the "Set up your shop" checklist folds closed, and
    "Submit profile for review" is inside the fold.
  - **Fix:** keep the checklist open (or Submit visible) while the profile is a draft.
- **F-2:** web e2e `home-experience.spec.ts:80` fails about 1 run in 3 with `MISSING_MESSAGE: common (hi)`. This
  was already committed.
  - **Cause:** the client component `features/directory/components/home-row.tsx` renders `SectionHeader`, which
    reads `common`, but `common` is not in `CLIENT_NAMESPACES` (`apps/web/src/app/[locale]/layout.tsx:30`).
  - **Fix:** add `"common"` there.
- **Partly stale list:** SR §S13 listed 02 #84, 11 #76 and 20 #49 as journey-sensitive. Today it was 02 #84, 03 #76
  and 32 #2.

**Agency brief:** not in the repo (no PDF in `docs/`). Addendum B and C are checked through the product-context
summaries only.

### 4.2 Current definitions BP0a changes

Paraphrases are marked; exact text is in the cited files. Migration short names: `c7a` =
`20261212150000_c7a_booking.sql`, `c7b1` = `20261212160000_c7b1_staff_reschedule.sql`, `c7b2` =
`20261212170100_c7b2_notices.sql`, `c8a` = `20261212180000_c8a_statements.sql`, `c10a` =
`20261212190100_c10a_lifecycle.sql`, `c4` = `20261212110000_c4_links.sql`.

**`partner_lock(p_partner uuid) returns public.partners`** (`20261207120100_partner_records.sql:213`), exact:
```sql
select * from public.partners where id = p_partner for update;
```
Every insert into a table with a foreign key to `partners` takes a `KEY SHARE` lock on the parent row, which
conflicts with `FOR UPDATE`. That covers `appointments.doctor_id` and `clinic_id` (c7a:23-24), `partner_notifications.partner_id`
(`20261207120300_partner_notifications.sql:8`) and the settlement tables.

**`appointments_guard()`** (c7a:65): when a row becomes active it runs `perform 1 from public.partners where id =
new.doctor_id for update;`, then raises `slot_taken` or `overlaps_own`.

**`reschedule_my_appointment(p_id uuid, p_new_starts_at timestamptz, p_expected_fee_paise integer) returns jsonb`**
(c7b1:408), with the lock lines exact:
```sql
perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
select * into v from public.appointments where id = p_id
  and patient_profile_id in (select public.actable_profile_ids('book')) for update;      -- appointment row
...
return public.appointment_book_internal(v.patient_profile_id, v_clinic, v_doctor, p_new_starts_at,
  p_expected_fee_paise, false, 'appointment.rescheduled', p_id);                          -- doctor row inside
```

**`appointment_book_internal(...) returns jsonb`** (latest c7b2:184), paraphrased: account advisory lock → limits
→ `partner_lock(v_link.doctor_id)` (c7b2:241) → bookable, fee and slot checks → insert (c7b2:269) →
`appointment_notify` → `write_audit`.

**`appointment_flag(p_where_link uuid, p_where_partner uuid, p_skip uuid) returns integer`** (c7b2:110),
paraphrased:
- `partner_lock` each distinct doctor of confirmed future visits matching link, clinic or doctor, ordered by id;
- then `update public.appointments set attention_at = now() where status = 'confirmed' ...`, a patient notice and
  a partner notice per row.

It covers confirmed visits only. A doctor with no visit yet is not locked.

**`clinic_flag_future(p_clinic uuid, p_skip uuid) returns integer`** (c10a:106), paraphrased: `partner_lock` the
doctors of the clinic's open links (sorted), then `appointment_flag(null, p_clinic, p_skip)`, which locks a
possibly wider sorted set.

**`account_deletion_flag_visits()`** (c10a:240), paraphrased: `partner_lock` every partner the deleting user owns,
in id order (clinics and doctors mixed), then `clinic_flag_future` or `appointment_flag`.

**`clinic_doctor_pair_lock(p_clinic, p_doctor)`** (c4:120-130), paraphrased: clinic, then doctor. It is used by
link request, respond, withdraw and end, by the admin link decide and end functions, by `set_doctor_fee`, by
`set_clinic_doctor_visits` (c5b:239,282) and by the schedule functions (c5a:392,532,580).

**`cancel_my_appointment(p_id uuid) returns void`** (c7b2:290) and **`appointment_transition(p_id uuid, p_status
text, p_code text, p_side text) returns void`** (c7b2:323) lock the appointment row, update it, then insert notices
(key-share on the clinic and doctor). The windows in `appointment_transition`, exact:

```sql
(p_status = 'checked_in' and v.status = 'confirmed' and now() >= v.starts_at - interval '60 minutes' and now() < v_day_end)
or (p_status = 'completed' and v.status in ('confirmed', 'checked_in') and now() >= v.starts_at and now() < v.starts_at + interval '7 days')
or (p_status = 'no_show' and v.status = 'confirmed' and now() >= v.starts_at and now() < v.starts_at + interval '7 days')
or (p_status = 'cancelled' and v.status = 'confirmed' and now() < v.starts_at)
```

The same rule is hard-coded again in the partner UI: `apps/partner/src/features/appointments/appointments-list.tsx:85-86,115-145`
(60 min and "started").

**`admin_audit_page(...)`** (c8a:383): the signature and return are in §6 B4. The action allow-list is repeated
in the input check and in the `where` clause. It covers `staff`, `partner_application`, `partner_document`,
`shop`, `shop_change`, `shop_file`, `listing`, `clinic_team`, `clinic_profile`, `doctor_profile`, `clinic_link`,
`doctor_schedule` and `settlement`. The app list `apps/admin/src/config/audit.ts` (`AUDIT_ACTIONS`) also lacks
`settlement.*` and `staff.setting_changed`.

**`directory_free_slots(p_clinic_reference text, p_doctor_reference text, p_from date, p_days integer) returns jsonb`**
(c7a:656): `{bookable:false, slots:[]}` when the setting is off, when the link is not bookable, or (in one branch)
when the fee or range is bad; otherwise `{bookable, fee_paise, cancel_notice_minutes, slots}`.

**`directory_places(p_reference text) returns jsonb`** (`20261212140000_c6_places.sql:71`): for a doctor, its
live listed clinics with fee, week, city and closure; for a clinic, its doctors. **There is no bookability field.**
So the web Book button (`apps/web/src/features/directory/components/places.tsx:95,169`) checks only the flag, a fee
and a week, while `appointment_bookable` also needs `doctor_profiles.booking_enabled`. That defaults to **false**
(`20261212090000_c3b1_doctor_verification.sql:12`).

**`directory_row(p_application uuid, p_detail boolean) returns jsonb`**
(`20261215120000_s_ui1c_shop_logo_everywhere.sql:37`), doctor branch, exact: `'city', case when (v_a.type_details
->> 'consult_mode') = 'online' then null else v_a.city end`.

**`my_appointments`** (c7b1:248), exact for the change button:
```sql
'can_reschedule', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice)
  and public.shop_setting('clinic_booking_open', 0) = 1 and public.appointment_bookable(a.link_id) ...
```

**Reading the switch:**
- `admin_clinic_booking_open()` (c7a:643) needs `settings.manage`. The `/clinics/appointments` page itself needs
  `partner.clinic.read`.
- `app_settings` grants select to `authenticated` (only `is_public` rows) and to `service_role`.
- The database functions read the setting internally.
- The admin app never reads `FLAG_CLINIC_BOOKING`; it only mentions it in a hint (`apps/admin/src/i18n/messages/en.json:1623`).

**Signed-in Home:** `realSource.upNext` always returns null (`apps/web/src/features/patient-home/sources/real.ts:14`).
So a patient with a booking still sees "Book a visit".

### 4.3 Lock inventory (latest definitions)

U = FOR UPDATE, NKU = FOR NO KEY UPDATE, KS = KEY SHARE (taken by a foreign-key check on insert or update).

| Function | Order today | Problem today |
|---|---|---|
| `appointment_book_internal` | account → doctor U → link, clinic and doctor KS (insert and notices) | Clinic KS after doctor U, against clinic U → doctor U (pair lock, lifecycle): **cycle** |
| `reschedule_my_appointment` | account → appointment U → doctor U → clinic KS | Appointment before doctor, against flagging (doctor → appointment): **cycle** |
| `cancel_my_appointment`; `appointment_transition` when cancelling | appointment U → clinic and doctor KS (notices) | Against flagging or clinic close (doctor or clinic U → appointment): **cycle** |
| Link, fee, visits and schedule functions | clinic U → doctor U → link U | (the other side of the first cycle) |
| `end_clinic_doctor_link` (partner and admin) | clinic → doctor → link → `appointment_flag` | — |
| `admin_clinic_lifecycle` close; deletion trigger | clinic U → link doctors U (sorted) → visit doctors U (sorted) → appointments → KS | A second sorted set can go below the first: **cycle** between two runs. The deletion trigger mixes clinic and doctor rows in id order: **cycle** against the pair lock |
| Suspension trigger (`partner_applications_flag_suspended`, c7b2:155) | application U → visit doctors U → appointments | A first booking for the doctor can commit unflagged (the doctor is not locked when there is no visit yet) |
| `admin_issue_settlements` | week advisory → clinic KS → appointments KS | — |
| Outside booking: `review_partner_application` vs `admin_verify_partner_document` (`20261210140000_l1_verify_sync.sql:5,68-70`) | application → partner, vs partner → application | **Cycle**, an existing staff-only risk, recorded in §10 |

### 4.4 Differences between the status report or other docs and the code

1. **Migration deploys.** The owner's brief says migrations reach the remote "only through GitHub Actions". No
   such job exists: `ci.yml` has a TODO, as does `docs/DEPLOYMENT.md` step 2. `docs/SUPABASE.md:13` and
   CLAUDE.md allow owner-approved manual pushes (OD-1).
2. **Journey leftovers:** SR §S13's list of journey-sensitive pgTAP numbers is partly stale (§4.1).
3. **Node:** the shell default is Node 20; the project and CI use 22.
4. **Flagged-visit copy:** "The clinic will contact you" (`appointments.updates.next.needs_attention`) is not
   guaranteed. The clinic may be the party that closed, and HCQ cannot see contact details (SR §S4).
5. **Change time after flagging:** after a flag, "Change time" disappears. `can_reschedule` needs
   `appointment_bookable`, which is false after a link end, clinic close, suspension or deletion request. Only
   cancel stays, until `patient_cancel_notice_minutes` (120) before the visit. The first draft of this spec said
   otherwise.
6. **"Pay at the clinic" is already shown** in `booking.intro`, `booking.payAtClinic` and
   `appointments.feePayAtClinic`. It is not yet on the doctor and clinic pages or on the confirmation.
7. **B4 vs C7a:** B4 reverses the C7a privacy decision (§3.1, OD-12).

## 5. Environments and switch-on

| Environment | Flag (web, partner, admin) | `clinic_booking_open` | Who sets it, how |
|---|---|---|---|
| Local | `true` (`.env.example` documents it; `apps/web/.env` already has it) | 1 | Claude or the developer: after each `pnpm db:reset`, run `pnpm db:booking-open` (OD-10). It is **local only**: it refuses unless the Supabase URL is 127.0.0.1 or localhost and the local container runs, with the same guards as `apps/web/e2e-auth/local-db.ts:20-27`. It updates the row directly and is **not audited** (it needs no staff session), which the command prints |
| CI | Set for the whole test server (`playwright.auth.config.ts:79`); BP0a also sets it in the partner and admin journey configs | Per test, then reset | Tests |
| Staging | `true` | 1 | **The owner**, in order: (1) answer OD-2; (2) apply the two migrations (dry run, then the approved push, i.e. check the list of files that would go out, then send exactly those); (3) set `FLAG_CLINIC_BOOKING=true` for the staging deployments of all three apps and redeploy them; (4) in admin `/clinics/appointments` press "Open booking" (audited `staff.setting_changed`); (5) run Appendix B. After any staging restore, repeat step 4 |
| Production | `false` | 0 | Untouched until §9. The admin "Open booking" button is **hidden and refused** while the admin app's own flag is false (B10.2), so production cannot be opened by one click |

**Rollback of switch-on:**
1. Close the admin switch. New bookings are refused at once. Buttons disappear on the next page load (TC-1).
2. Optionally, set the flags to false and redeploy.
3. Existing bookings stay, and patients can still cancel them (`cancel_my_appointment` ignores the switch).

## 6. Design per item

### B1. Truthful booking copy (en and hi)

**The checks.**

- **`bookingOpen()`:** `getFlags().clinicBooking && (await getBookingOpen())`.
  - Web: `apps/web/src/features/booking/open.ts`. `getBookingOpen` is a new export of
    `packages/db/src/directory.ts` (service role, no visitor limit: it reads one boolean and returns no listing
    data).
  - Partner: `apps/partner/src/features/booking/open.ts`, through the member's session.
  - Errors return `false` (fail closed). The read is never inside `"use cache"`.
  - It is called only inside the per-request (Suspense) part of the directory details pages, `/book`, the
    signed-in Home, and partner pages.
- **Per place:** `directory_places` rows gain `bookable` = `appointment_bookable(link)` and an in-limit fee
  (`directory_public_fee`), the same facts the booking itself checks. The web Book button and the pay line show
  only when `bookingOpen() && row.bookable`.
- **Per link (partner):** the link read (`my_clinic_doctor_links`, c4, used by both the clinic and the doctor side) gains
  `can_take_bookings` (same rule).
- **Schemas:** the zod schemas in `packages/db/src/directory.ts:57-68,281-286` gain the new keys as `.optional()`.

**Surfaces that depend on the check:**

| Surface | Open (and `bookable`) | Otherwise |
|---|---|---|
| Directory "Book a visit" (`places.tsx:95-101,169-174`) | Shown, with the new line `directory.payAtClinic` "Pay at the clinic for this visit." | Hidden; the place still shows fee and timings |
| `directory.bookingAtClinic`, `directory.doctors.introBooking`/`intro`, `directory.bookingSoon`, `directory.places.timesNote` | Booking variants | Neutral: "Find a doctor and their clinic timings. Call the clinic to book." |
| `/book/...` | As today | Flag off: 404 (as today). Flag on: the reason from `directory_free_slots.reason` (B10.3) |
| Confirmation (`booking.bookedBody`) | "Booking reference {reference}. Pay {fee} at the clinic." | — |
| Signed-in Home Up next (`home-sections.tsx:144-188`) | With an upcoming visit: show it (B1-H). Without one: "Book a visit" + "Book a clinic visit. Pay at the clinic." | Without a visit: "Find a doctor" → `/doctors`; with one: show it |
| Partner `portal.clinicLifecycle.openText` | "Patients can book your clinic. Pay at the clinic only. Pause bookings for a holiday; booked visits stay." | New `openTextClosed`: "Your clinic is listed. Patients see your timings and can call you. Online booking is not open yet." |
| Partner `portal.links.bookable`, `timings.feeHint`, `timings.slotsIntro`, `timings.feeOutside` | From `can_take_bookings`: "Patients can book this link." / "Patients see this fee when they book." | Today's "when booking opens" wording |

**B1-H:** `realSource.upNext` returns the first upcoming visit from `my_appointments('upcoming')`. That function
already exists and is used by `/appointments` (`features/appointments/data.ts`).

**Copy that becomes false once booking opens:**
- `appointments.empty` → "You have no appointments yet."
- `faq.items.q4.a` → "You will see the cancellation rule before you confirm. Change or cancel a visit from My
  appointments up to 2 hours before."
- `signedIn.noNotifications` → "No notifications yet."

**Online consultation: kept everywhere (OWN-8, revision 3).** Revision 2 removed these surfaces; that was wrong
for this product and is withdrawn. Today `/consult` is a "Coming soon" page; the online-consultation module
(`docs/specs/online-consultation.md`) replaces it.

| Surface | BP0a change |
|---|---|
| Public bottom tab `consult`, hero slide `online`, the "Online" chip in the doctors hero illustration, quick action `onlineConsult`, category `consultOnline`, promo `promos.consult`, footer link `consult`, the `/consult` sitemap entry, `howItWorks.book`/`consult` | **Unchanged** (kept) |
| Signed-in Home `consultCta`, `upNext.onlineHint`, `banner.consult` | **Unchanged** (kept); Up next gains the real next visit (B1-H) |
| `directory.onlineTitle`, `directory.home.onlineTitleDoctors`, the online fee and timings block (`places.tsx`) | Kept; the online item gets one line `directory.places.onlineNote` "Online consultation booking is coming soon." |
| `faq.items.q3.a` | "Online consultations are coming to A-CureXpress soon. Each doctor's profile shows whether they offer online, clinic visits or both." (the old answer said they can be booked now) |
| Hero doctors illustration button (a fake "Book") | Reads "View timings" (a clinic-booking truth fix, unrelated to consultation) |
| `whyTrust.paymentsTitle/paymentsBody` | **Unchanged**: "Secure payments" stays (owner, 2026-12-25: online payment is being built; the remote is an in-house dev environment with test users only). Revision 2's `paymentsEnabled` flag does not exist |
| `footer.disclaimerConsult` | Kept (OD-5) |
| Partner landing lines and the real doctor menu "Consultations" | **Unchanged** (kept) |

**Marketing lines made true in both states (TC-2):**
- `metadata.title`, `metadata.description`, `quickActions.clinicVisit.label`, `doctors.subtitle`,
  `clinics.subtitle`, `support.intro`, `hero.slides.doctors.*`, `howItWorks.*`, `patientHome.upNext.bookBody`:
  **unchanged** (revision 3: they describe the product, online consultation included).
- `appointments.updates.next.needs_attention`: "Please call the clinic before you go. You can also cancel it."

Hindi: every changed key gets a Hindi update marked TODO-review; key parity is enforced per workspace. Removed
components keep their keys until a later clean-up.

### B2. Doctor label and public location

**Label:**
- One source: `consultModeFrom(type_details)` in `apps/partner/src/portal/types.ts` → `"online" | "at_clinic" |
  "both"` (missing = both, matching `features/timings/data.ts:139`).
- `doctorMode` (sample only) is derived from it for samples. `doctorModeFrom` is kept as a wrapper, so its test at
  `portal/listing-status.test.ts:41-50` still passes.
- `Workspace` (`portal/types.ts:6`) gains `consultMode`. `ShellWorkspace` (`features/portal-shell/types.ts:4`) and
  `toShellWorkspace` (`portal-shell.tsx:37-47`) pass it on.
- One helper, `workspaceTypeLabel(t, ws)`, uses the keys `portal.doctorType.{online,at_clinic,both}`.
- It is used in `workspace-switcher.tsx:70,98`, `top-bar.tsx:67`, `bottom-nav.tsx:118`, `identity-header.tsx:36`
  and `app/[locale]/(portal)/workspaces/page.tsx:70,90`.

**Location:**
- `directory_row` (doctor branch) adds two keys. `city` is unchanged for deployed builds.
  - `clinic_cities`: distinct cities of the doctor's **live, listed** clinics (the `directory_places` filter),
    ordered, at most 3.
  - `location`: `"clinics"` | `"registered"` | `"online"`. The server decides; the components only render it.
- Web `listing-card.tsx:33,106`, `details-page.tsx:177-180` and `nearby-card.tsx` (which today shows no city)
  render:
  - "At clinics in {cities}" (with "· also online" when the mode is both);
  - "Registered address: {city}";
  - "Online consultation".
- **Note:** a doctor whose only clinic is paused or hidden shows "Registered address", because "active linked"
  means live and listed (OD-13).

### B3. Hide placeholder navigation for real accounts

- `NavItem` gains `sampleOnly?: true` and `realFallback?: string`:
  - `clinicServices` → `clinic/profile`;
  - `doctorFees` → `doctor/availability`, where fees are set;
  - `documents` (clinic and doctor only; shops keep it) → not found.
- `navFor(type, sample)` filters for the sidebar, `bottomItems` and `moreItems`. A unit test checks that a bottom
  key is never `sampleOnly`.
- **Enforced once** in `PortalPage`: for a real workspace, if `activeItem(type, segment)` is `sampleOnly`, redirect
  to `realFallback` or `notFound()`. Nothing is enforced in individual pages.
- A grep test checks that no real-account component links to those segments.
- **Dashboards** (OD-6): your instruction says hide any dashboard that is still a placeholder. The dashboard is the
  sign-in landing route and the only home of the real directory status card. Proposed:
  - keep the route and menu item;
  - **remove the placeholder panel** for real accounts;
  - show the status card plus one existing-style link "See appointments".

  The literal alternative: hide the item, redirect to Appointments, and move the status card to Profile.
- **Tests:** `nav.test.ts`; a partner journey in which a real clinic and doctor see no placeholder item, and the
  three URLs redirect or 404, including the `[...rest]` route.

### B4. Audit visibility (privacy-preserving)

`admin_audit_page`: `create or replace` with the same signature `(p_before_at timestamptz, p_before_id uuid,
p_limit integer, p_action text, p_actor uuid, p_from timestamptz, p_to timestamptz)` and the same return table,
permission, cursor and limit.

**Recommended design (OD-12):**
- The allow-list adds `appointment.%` and `clinic_lifecycle.%`.
- **`consent.%` is not added.** Those rows are patients' sign-up consents, not booking events. The C7a decision
  and pgTAP `10_staff:529,534` stay unchanged. Partner consents from C10b (`c10b:358`) can be added later with a
  subject filter if you want them.
- For rows whose actor is not a staff member and not a partner member (that is, a patient), `actor_id` is
  returned as null, and `p_actor` never matches them. Staff then see what happened to an appointment reference,
  never which patient did it or that patient's history.
- `audit-table.tsx:38` labels a null actor "Patient" and a partner actor "Partner"; it shows "Applicant" only for
  applications.
- The permission description (`staff_core.sql:174`, a new migration `comment on`) and the function comment become:
  "staff, partner and booking events; patient identities are not shown".
- `AUDIT_ACTIONS` adds:
  - `appointment.booked`, `rescheduled`, `cancelled`, `checked_in`, `completed`, `no_show`;
  - `clinic_lifecycle.paused`, `resumed`, `closed`, `reopened`;
  - plus the missing `settlement.issued`, `settlement.settled` and `staff.setting_changed`.

**Privacy check:**
- Metadata of these rows is `side` and `request_id` only (`c7a:367,401,477`, `c7b2:283-285,319,355`,
  `c10a:172-173,230-231`).
- `audit_metadata_visible` still masks unlisted keys.
- The subject is the appointment id, which is not personal on its own.

**Tests rewritten:**
- `36_c7a_booking.test.sql:201-202` ("appointment events stay out of the staff audit viewer") becomes: appointment
  rows are returned with `actor_id` null when the actor is a patient, and `p_actor` set to a patient id returns 0
  rows.
- `10_staff.test.sql:529` and `:534` stay as they are (consent still refused).
- New pgTAP checks that `clinic_lifecycle.*` rows are visible with their partner or staff actor.
- An admin journey checks `/audit?action=appointment.booked`.

If you instead want `consent.%` too (your original wording), `10_staff:529,534` flip, and the same actor masking
applies.

### B5. Concurrency

**Database (migration 1):**
1. `partner_lock` becomes `create or replace` with the same signature, `language sql`, `security definer`, `set
   search_path = ''`, and body `... for no key update;`.
   - The `appointments_guard` trigger function changes the same way.
   - Check: no code updates `partners.id`, `reference` or `application_id` (verified with a grep in T1 and pinned
     by a pgTAP test that the three columns are not updatable through any function).
   - Every caller is audited in T1 for reliance on "FOR UPDATE blocks child inserts". In the review none was found;
     the list goes in the PR.
2. `reschedule_my_appointment`:
   1. account lock;
   2. an **unlocked** read of `doctor_id`, keeping the `actable_profile_ids('book')` filter, so no lock is taken
      before the access check;
   3. `partner_lock(doctor)`;
   4. then `select ... for update` of the appointment, then the rest unchanged.

   This is safe because `doctor_id` cannot change (the guard refuses it, c7a:71-76), and the locked re-read
   re-checks everything.
3. `clinic_flag_future` locks **one** sorted set: the doctors of open links **and** the doctors of confirmed
   future visits at the clinic. The locks inside `appointment_flag` are then re-entrant.
4. `appointment_flag`: when `p_where_partner` is set, `partner_lock(p_where_partner)` comes first. That closes the
   suspension gap: a first booking either commits before the flag (and is flagged) or waits.
5. `account_deletion_flag_visits`: locks the user's clinics first (sorted), then the doctors (sorted).
6. **Cancel and status changes are unchanged.** With TC-3 their key-share locks no longer conflict, and the only
   remaining order (appointment, then notices) matches TC-4.

**Apps:**
- Web `toError` (`apps/web/src/features/appointments/actions.ts:11-50`): the `Rpc` error type gains `code`.
  `40P01`, `55P03` and `57014` → `busy`, with one retry after a random 100-400 ms delay. The retry helper is pure,
  takes `rpc` as an argument, and is unit-tested.
- Partner `fromDbError` (`apps/partner/src/features/shop/result.ts:12`): the same mapping, with a new
  `PartnerErrorKey` `busy` (`packages/core/src/partner/config.ts:240`) and the message `errors.busy` in the
  top-level partner `errors` namespace (en.json:300).
- Admin `features/clinics/actions.ts:148-153` (lifecycle): the same mapping.

**Harness** (`apps/web/e2e-auth/booking-concurrency.spec.ts`):
- **Guards:** local only, with the `localSql` guards.
- **Sessions:**
  - **controller C**, as postgres;
  - **worker A**, as postgres, because `partner_lock`, `end_clinic_doctor_link` internals and `appointment_flag`
    are revoked from API roles;
  - **worker B**, as `authenticated` with `request.jwt.claims` = `{sub, role, aal, session_id}`, built the way
    `apps/partner/e2e-journeys/helpers.ts:135-140` does.
- Each session runs `psql` through `spawn('docker', ['exec','-i',container,'psql',...])` with
  `PGAPPNAME=bp0a-A|B|C`.
- **Barrier:** C takes `pg_advisory_lock(42)`. A's script waits on it at the chosen point. C polls `pg_locks` and
  `pg_stat_activity` (with a 10 s timeout) until B is waiting on A's lock, then releases 42.
- **Fixtures:** one clinic, one doctor, one link, a week and a fee, all seeded through `localSql`. A patient
  account comes from the existing `signUpWithEmail` helpers or a direct `auth.users` insert, as the journeys do.
- **Cases** (each is a red-first expected failure before T1 where marked):

| Case | A | B | Before T1 | After T1 |
|---|---|---|---|---|
| R1 reschedule vs link end | ends the link the way `end_clinic_doctor_link` does (pair lock, state `ended`, flag), pausing after the doctor lock | `reschedule_my_appointment` | exactly one session gets 40P01 (red) | A commits; B is refused (`not_found`: the ended link is gone, or `not_bookable`); the visit stays at its old time, flagged |
| R2 booking vs visits switch | `set_clinic_doctor_visits(off)` (clinic → doctor), pausing after the clinic lock | `book_clinic_appointment` | 40P01 possible (red) | Both finish in some order; no deadlock; the booking either succeeds before the switch or is refused `not_bookable` |
| R3 patient cancel vs clinic close | `admin_clinic_lifecycle('close')`, pausing after the clinic lock | `cancel_my_appointment` | 40P01 possible (red) | Both finish; the visit ends cancelled (not flagged), or flagged and then cancelled |
| R4 two patients, last slot | `book_clinic_appointment` slot X, pausing inside the doctor lock | the same slot | One `slot_taken` (green) | The same |
| R5 cancel vs clinic status change | `set_clinic_appointment_status(cancelled)` | `cancel_my_appointment` | One `already_decided` or `invalid_transition` (green) | The same |
| R6 suspension vs first booking | suspend the doctor's application, pausing after the update | `book_clinic_appointment` for a doctor with no visits | A booking commits **unflagged** (red) | The booking is refused or flagged |

### B6. Status windows into settings

| Key | Seed | Clamp in `appointment_transition` | Replaces |
|---|---|---|---|
| `appointment_checkin_before_minutes` | 60 | 0-1440 | check-in opens 60 min before |
| `appointment_outcome_days` | 7 | 1 to `greatest(settlement_close_days, 8) - 1` | complete or no-show until start + 7 days |
| `appointment_partner_cancel_before_minutes` | 0 | ≥ 0 | a partner may cancel only before the start |

- **Seeding and missing values:** the rows are seeded with `on conflict do nothing` and `is_public` false. A null
  or missing value falls back to the default through `shop_setting(key, default)`. Values change only by
  migration.
- **Why the outcome clamp:** statements close after `greatest(settlement_close_days, 8)` days (c8a:127), so
  outcomes must end before a statement can be issued.
- **No second copy in the UI:** `appointment_partner_rows` gains `can_check_in`, `can_complete`, `can_no_show` and
  `can_cancel`, computed from the same rule. `appointments-list.tsx:85-86,115-145` uses them in place of its own
  60-minute and "started" checks. Old builds ignore the keys.
- **Tests:** pgTAP 36-38 stay green with the defaults (the guard for T1). New red-first pgTAP cases change each
  setting in a transaction, check that the window moves and the clamps hold, then roll back.

### B7. Journeys and CI

- **Web booking journey** (`apps/web/e2e-auth/directory.spec.ts:426-483`), extended:
  - book through the UI, as today;
  - check-in, complete and no-show need a visit whose start has passed, and booking refuses past times. So the
    journey **seeds past-dated visits with `localSql`**, the same pattern as `apps/admin/e2e-journeys/settlements.spec.ts:58-65`;
  - it then calls `set_clinic_appointment_status` and `set_doctor_appointment_status` as the clinic owner and the
    doctor, with claims set the way the partner helper does;
  - the patient sees each state;
  - a weekly statement is issued for a seeded past week, as a staff session created the same way as the partner
    helper (`aal2`, `staff_sessions`), and its counts are checked;
  - nothing depends on the real clock beyond "past" and "future" (TESTING.md §1.6).
- **Partner journey:**
  - the clinic owner sees a seeded booking under Appointments and marks check-in and complete in the UI;
  - the doctor sees it under "Clinic visits";
  - the B3 hidden-item checks run here too.
- **Admin journey:** `/audit` filtered to `appointment.booked`; the B10.2 status block and doctor panel.
- **Configs:** `FLAG_CLINIC_BOOKING=true` in `apps/partner/playwright.journeys.config.ts:36-51` and the admin
  journeys config.
- **CI** (`.github/workflows/ci.yml`): new jobs `journeys-partner` and `journeys-admin`, copied from `e2e-auth`
  (`ci.yml:112-131`): checkout, Node from `.nvmrc`, install, `db:start`, `db:reset`, `journeys-env.sh`, Playwright
  Chromium install, then run. pgTAP already runs in `database`, and the web auth journeys, including the new
  harness, run in `e2e-auth`.

### B8. Documentation

- **`CLAUDE.md`:**
  - partner row: one line each for C3 to C10 and BP0a;
  - flags: `clinicBooking` (default false; true in development and staging);
  - commands: `pnpm db:booking-open`;
  - Node 22 for local journeys.
- **`docs/DEPLOYMENT.md`:** a section "Clinic booking switch" with §5, the rollback and the gate (§9), plus a
  section "Clinic booking smoke test" (Appendix B) (OD-9).
- **`.env.example`** (root, web, partner, admin): `FLAG_CLINIC_BOOKING=true` with the comment "development and
  staging only; production false until the launch gate".
- **`packages/core/src/flags.ts`:** the comment is updated; the code default stays `false`.

### B9. UI defects

1. **Clinic hours:** `details-page.tsx:249` becomes a single-column `<dl className="mt-2 max-w-md text-sm">`, one
   row per day in Monday to Sunday order from `DAYS`, with the same row classes. A component test checks 7 rows
   in order.
2. **Partner header:**
   - In `sidebar.tsx:55-66` the bar gets `min-w-0`, the logo link `min-w-0 shrink`, the logo text `truncate`, and
     the pill `shrink-0`.
   - In `top-bar.tsx:84-86` the root crumb gets `truncate` below `lg`.
   - **The cause is not yet confirmed.** Browser screenshots before and after at 320, 375, 768, 1024 and 1280 px,
     en and hi, with the sidebar open and closed; the fix is adjusted to what they show.
   - A component test checks the classes.

### B10. Switch-on readiness

1. **Smoke checklist:** Appendix B, also placed in `docs/DEPLOYMENT.md` (OD-9).
2. **Admin clarity:**
   - `/clinics/appointments` shows a block **"Database switch: open/closed"**. It needs `settings.manage`, like
     today's switch; staff without it see "You can't see the switch".
   - Under it, for information: "This admin app's booking flag: on/off. Web and partner must be set the same."
   - `setBookingOpen` (`apps/admin/src/features/appointments/actions.ts:8-16`) **refuses `open: true` when the
     admin app's flag is false**, and the Open button is hidden. Closing is always allowed.
   - `/doctors/[id]` gets the panel "Can patients book this doctor?". It comes from the new
     `admin_doctor_booking_state(p_doctor uuid) returns jsonb`, a thin read over the same facts as booking:
     - `{ "global_open": bool, "booking_enabled": bool, "doctor_reasons": [..], "mode": "online|at_clinic|both", "places": [ { "clinic_reference", "clinic_name", "link_state", "clinic_reasons": [..], "visits_off": bool, "has_week": bool, "fee_paise": int|null, "bookable": bool, "first_block": "global_closed|doctor_switch_off|doctor_hidden|clinic_hidden|link_not_live|visits_off|mode|no_fee|no_week|null" } ] }`;
     - `bookable` = `appointment_bookable(link) and directory_public_fee(...) is not null`;
     - `first_block` follows the order in which the reasons are listed;
     - `security definer`, `search_path ''`, `staff_require('partner.doctor.read')`, revoked from all roles, then
       granted to `authenticated`. It is not audited: it reads switches, never patient data.
3. **Patient reasons:**
   - `directory_free_slots` adds `reason`, checked in this order:
     1. `closed` (the setting is off);
     2. `not_bookable` (link or bookability);
     3. `no_fee`;
     4. `bad_range`.
   - `/book/...` shows `booking.errors.booking_closed` for `closed` and `booking.notBookable` (+ "Call the
     clinic.") for `not_bookable` and `no_fee`. `bad_range` cannot come from `/book`, which always asks for 7 days.
   - Action errors already have plain messages; `busy` is added. Raw database text never reaches a page.
4. **What a patient sees when things change later:**
   - **Link ended, clinic closed, doctor suspended or owner deletion request:**
     - the visit is flagged;
     - the patient gets an in-app notice under My appointments → Updates;
     - **"Change time" disappears**;
     - **cancel stays until 2 hours before** (`patient_cancel_notice_minutes`).
   - **Clinic paused, or HCQ switches the doctor off:**
     - no flag and no notice;
     - the visit stays "Booked";
     - "Change time" disappears and cancel stays.
   - **No email or SMS** is sent in any case. This is a launch-gate item (§9).

## 7. Migrations, deploy order, rollback

| File | Contents |
|---|---|
| `20261225120000_bp0a_locks_and_windows.sql` | Settings rows; `partner_lock` and `appointments_guard` (no-key-update); `reschedule_my_appointment`, `clinic_flag_future`, `appointment_flag`, `account_deletion_flag_visits` (order); `appointment_transition` (settings and clamps); `appointment_partner_rows` (+`can_*`) |
| `20261225120100_bp0a_reads_and_audit.sql` | `admin_audit_page` (allow-list and actor masking) + comments; new `booking_open()` (`returns boolean language sql stable security definer set search_path = ''`, revoked from all roles, then granted to `authenticated` and `service_role`); `directory_free_slots` (+`reason`); `directory_places` (+`bookable`); `directory_row` (+`clinic_cities`, `location`); `my_clinic_doctor_links` (+`can_take_bookings`); new `admin_doctor_booking_state(uuid)` |

- **Unchanged:** every replaced function keeps its signature, return type, `search_path` and grants.
- **Naming:** neither new name starts with `directory_`, because pgTAP 08 pins exactly 8 `directory_%` names
  (`08_function_grants.test.sql:95-102`). A new block in 08 lists both functions and their grants.
- **Anon:** `booking_open()` is not granted to anon. pgTAP 36:203-204 requires no `%booking%` function for anon.
- **Order and types:** deploy the database (1, then 2) first, then the apps; then the owner switches staging on
  (§5). Run `pnpm db:types` after.
- **Rollback:**
  1. Close the switch.
  2. Redeploy the previous app builds if needed.
  3. Add a new migration restoring the previous bodies (§4.2 and the cited files) and **dropping** the two new
     functions.
  4. The settings rows may stay; the old bodies ignore them.

  Users then see the old behaviour: buttons follow only the flag, fee and week.

## 8. Tests, regression, UI

### 8.1 Tests by kind

**(a) Must pass before and after:**
- pgTAP 36, 37, 38 (book, reschedule, cancel, status windows with defaults, notices);
- pgTAP 40, 41 (lifecycle, owner transfer);
- pgTAP 20, 22, 24-31, 43 (listing reasons, `directory_row`);
- pgTAP 10, 13, 17, 32, 33 (audit paging), except the rewritten lines below;
- harness R4 and R5;
- all journeys;
- `nav.test.ts` (existing cases).

**(b) Red first, written in the same task before the change:**
- harness R1, R2, R3 and R6 (the expected failure is recorded in the test title, then flipped);
- pgTAP `44_bp0a.test.sql` with `todo` blocks for:
  - the window settings and clamps;
  - the `bookable`, `reason`, `clinic_cities`, `location` and `can_*` keys;
  - audit actor masking;
  - `booking_open` grants;
  - the doctor-state function;
  - lock modes (`pg_get_functiondef` contains `no key update`);
  - `proconfig` keeps `search_path`.
- These follow payments-and-mobile-rules §10.4.

**(c) Existing assertions that change (listed so nothing changes silently):**

| File:line | Today | After |
|---|---|---|
| `supabase/tests/36_c7a_booking.test.sql:201-202` | the audit page has no `appointment` | appointment rows visible with patient actor masked |
| `supabase/tests/08_function_grants.test.sql` (new block) | — | the two new functions |
| `apps/web/e2e-auth/directory.spec.ts:421-423` | Book link visible with the setting off | not visible (setting off); visible in the booking test |
| Consult-surface tests (`home-experience.spec.ts`, `home.spec.ts`, `patient-only.spec.ts`, `mobile-bottom-nav.test.tsx`, `hero-carousel.test.tsx`, `quick-actions.test.tsx`) | consult surfaces | **unchanged** (revision 3, OWN-8) |
| `apps/partner/e2e-journeys/portal.spec.ts:580` | link wording | `can_take_bookings` wording |

### 8.2 Coverage map

| Item | Tests | Task |
|---|---|---|
| B1 | `booking/open.test.ts` (web, partner); `booking-open.spec.ts` (auth e2e: flag on with setting off, and both on, incl. a doctor with `booking_enabled` false showing no button); home and patient-only e2e | T2 |
| B2 | label unit tests; shell component tests; `44_bp0a` location keys; card and details component tests; workspaces page test | T2 |
| B3 | `nav.test.ts`; `PortalPage` guard test; partner journey | T3 |
| B4 | `44_bp0a`; rewritten 36:201; admin journey `/audit` | T1 (database), T3 (`AUDIT_ACTIONS`, labels) |
| B5 | harness R1-R6; retry unit tests (web, partner, admin) | T1 (database, harness), T2 (app mapping) |
| B6 | `44_bp0a`; pgTAP 36-38; `appointments-list` component test using `can_*` | T1, T3 (UI) |
| B7 | extended journeys; CI jobs | T4 |
| B8 | docs review | T4 |
| B9 | hours component test; header classes test; screenshots | T3 |
| B10.2 | admin journey (block, refusal while the flag is off, doctor panel) | T3 |
| B10.3 | `44_bp0a` (`reason`); `booking-open.spec.ts` closed reason | T1 (database), **T2** (page) |
| F-1, F-2 | partner J-P4, web `home-experience` (3 runs) | T0 |

### 8.3 Regression watch

Every suite runs before and after each task: lint, typecheck, unit, e2e ×3, pgTAP, journeys ×3. Counts must not
drop, and there must be no new failures. These are watched by name:
- pgTAP 20, 22, 34, 36-41;
- `partner_listing_reasons`;
- `appointments_guard`;
- settlement statements;
- `admin_queue_counts`.

### 8.4 UI changes

Screenshots before and after each task at 320, 375, 768, 1024 and 1280 px, in en and hi. They are stored in the
scratchpad (outside the repo) and contain no secrets. Every visible difference is reported with a reason.

| Page | Change | Design reference |
|---|---|---|
| Web visitor Home | Consult surfaces and the "Secure payments" point unchanged (OWN-8); the illustration button reads "View timings" | Existing (Stitch export); copy only |
| Web signed-in Home | Up next shows the real visit; button wording by state | Existing |
| Web doctor and clinic details | Pay line; location wording; hours single column; buttons only where bookable | Existing text styles |
| Web `/book`, confirmation | Reasons; pay line | Existing |
| Partner shell and landing | Labels; header fix; hidden items; "Clinic visits"; landing copy | Existing |
| Partner real dashboards | Placeholder removed; status card + link | Existing components (no new layout) |
| Admin `/clinics/appointments`, `/doctors/[id]` | Status block; "Can patients book this doctor?" panel | **No design reference → Stitch** (uses existing card, table and badge) |

## 9. Production launch gate (documented; not acted on)

Production stays closed until **every** box is ticked:

| # | Condition | Verified by | Approver |
|---|---|---|---|
| 1 | pgTAP, all journeys and the harness green on `main` in CI | CI run link | Owner |
| 2 | Real legal texts and a real support contact (SR §S11 #10, #11) | Pages show no `TODO_HCQ` in production build | HCQ + owner |
| 3 | HCQ answered the booking questions, especially Verified expiry (Q-B17, Addendum B: expired doctors must not take bookings) and front-desk booking (Q-B13) | Written answers in `docs/specs/` | HCQ |
| 4 | Decision on launching with in-app notices only (Q-B18): today no email or SMS is sent for any booking event | Owner decision recorded | Owner |
| 5 | Hindi copy reviewed (TODO-review markers removed for booking keys) | Grep shows none | HCQ |
| 6 | OD-2 resolved, and production env flags confirmed | `docs/DEPLOYMENT.md` table | Owner |
| 7 | Production switch-on steps rehearsed on staging (§5) | Smoke checklist signed | Owner |

Until then staging may be open for testing **with test accounts only**. Staging should be access-protected and
`noindex` (Vercel deployment protection, if available, is the owner's setting).

## 10. Risks

| Risk | Effect | Cover |
|---|---|---|
| `NO KEY UPDATE` changes lock semantics | A caller that relied on blocking child inserts would no longer block | Caller audit in T1; harness; pgTAP 32-41 |
| Long functions re-created with drift | Silent behaviour change | Bodies copied from the latest migration; pgTAP 32-43; PR diff against the source |
| A "works today" claim about online consultation | Patients try to book what does not exist | `/consult` stays "Coming soon" until `online-consultation.md` ships; FAQ and online note say "coming soon" |
| Per-request switch read | One extra small query per booking page view | A boolean read; booking pages already render per request |
| Admin flag differs from web and partner | Misleading status | The block is labelled "Database switch"; the flag is shown as info; opening is refused when the admin flag is off |
| `clinic_cities` subquery per row | Slightly slower directory | At most 20 rows per call; the directory cache stays |
| Staging is actually production | Real patients book | Switch-on blocked until OD-2 |
| Application vs partner lock cycle (`review_partner_application` vs `admin_verify_partner_document`) | A rare staff-side deadlock, retried by hand | Not booking; recorded; follow-up after BP0a (staff-only, both are HCQ actions) |
| Cancelling while a flag runs | The patient may see "busy" once | Retry; the order is consistent |

## 11. Open decisions for the owner

**Answered 2026-12-25 by the owner:**
- **OD-2:** there is **one remote Supabase project** (the "main db"). It is the development environment and plays
  the staging role. **No production project exists yet**, and every user in it is a test user. BP0a migrations go
  there, with the usual dry run and approval, and booking is switched on there. The launch gate (§9) applies to
  the future production project.
- **OD-12:** the recommendation (a).
- **All other decisions:** the recommendation (column "Recommendation"). That means OD-1 (b), OD-3 (a) (**withdrawn in revision 3**, OWN-8), OD-4 (a),
  OD-5 keep, OD-6 (a), OD-9 (a), OD-10 (a), OD-11 (a), OD-13 (a).


| ID | Question | Options and consequences | Recommendation | Default |
|---|---|---|---|---|
| OD-1 | No Actions job pushes migrations | (a) add `migrate-staging` on merge (you add GitHub secrets) → automated; (b) manual approved pushes → as today | (b) now; (a) as a separate small task | (b) |
| OD-2 | Which remote project is staging? Is the project the migrations were pushed to staging or production? | (a) it is staging → switch-on proceeds there; (b) it is production → create a staging project first | Tell me which; record it in DEPLOYMENT | **Staging switch-on waits** |
| OD-3 | ~~Public bottom tab replacing Consult~~ **Withdrawn (revision 3):** the Consult tab stays | — | — | — |
| OD-4 | Doctor search still matches the registration city, while cards show clinic cities | (a) leave → small mismatch; (b) also match clinic cities (search change) | (a) now, (b) in BP0b | (a) |
| OD-5 | Keep the footer note about online consultations | keep (no claim) / remove | keep | keep |
| OD-6 | Real dashboards | (a) placeholder removed, status card + link → keeps the landing; (b) hide and redirect to Appointments, status card moves to Profile → literal reading of your instruction | (a) | (a) |
| OD-9 | Smoke checklist location (CLAUDE.md restricts new files in `docs/`) | (a) a section in `docs/DEPLOYMENT.md` + this spec; (b) a new file | (a) | (a) |
| OD-10 | `pnpm db:booking-open` for local development | (a) add it (local-only, unaudited, says so) → one step after reset; (b) do it by hand | (a) | (a) |
| OD-11 | Fix F-1 and F-2 first (T0) | (a) yes → green baseline; (b) leave → suites stay red | (a) | (a) |
| OD-12 | Audit viewer and patient events (conflicts with C7a) | (a) appointment + lifecycle, patient actors masked, no consent → meets OWN-7, keeps patients private; (b) your exact list incl. `consent.%`, masked → consent sign-ups visible as events; (c) unmasked → staff can list one patient's visit history | (a) | (a) |
| OD-13 | "Active linked clinics" = live and listed (a paused clinic is not shown) | (a) live and listed; (b) any active link | (a) | (a) |

Moved to the launch gate (HCQ questions, not owner decisions): Verified expiry (Q-B17), front-desk booking (Q-B13).

## 12. Task split (in order)

| Task | Contents | Depends on | Gate before the next |
|---|---|---|---|
| **T0** Pre-existing failures (if OD-11 a) | F-1 checklist; F-2 `common` namespace | Approval | Partner journeys and web e2e green (×3) |
| **T1** Database | Red-first: harness R1-R6, pgTAP 44 (todo). Then the two migrations, `db:types`, the zod `.optional()` keys | T0 | pgTAP all green after reset; harness all green; web auth journeys green; partner and admin journeys green |
| **T2** Booking-open check, copy, labels, errors | B1, B2, B5 app mapping and retry, B10.3 page reasons; en and hi | T1 | Unit; web e2e; auth journeys incl. `booking-open.spec.ts`; **partner journeys** |
| **T3** UI defects, hidden placeholders, admin clarity | B9, B3, B6 UI (`can_*`), B4 `AUDIT_ACTIONS` and labels, B10.2; screenshots | T2 | Partner and admin journeys; e2e ×3; axe |
| **T4** Journeys, CI, docs, local switch-on | B7, B8, Appendix B into DEPLOYMENT, `db:booking-open` | T3 | Every suite; a local switch-on and a full smoke run on local |

Staging switch-on: done by the owner (§5), after T4 and OD-2.

**Files per task** (repo-relative):

- **T0:**
  - `apps/partner/src/features/portal-shell/ui/setup-checklist.tsx`
  - `apps/partner/src/features/shop/dashboard.tsx`
  - `apps/web/src/app/[locale]/layout.tsx`
- **T1:**
  - `supabase/migrations/20261225120000_bp0a_locks_and_windows.sql`
  - `supabase/migrations/20261225120100_bp0a_reads_and_audit.sql`
  - `supabase/tests/44_bp0a.test.sql`
  - `supabase/tests/08_function_grants.test.sql`
  - `supabase/tests/36_c7a_booking.test.sql`
  - `apps/web/e2e-auth/booking-concurrency.spec.ts`
  - `packages/db/src/database.types.ts`
  - `packages/db/src/directory.ts`
- **T2:**
  - `apps/web/src/features/booking/open.ts` (+test)
  - `apps/partner/src/features/booking/open.ts` (+test)
  - `apps/web/src/features/appointments/actions.ts`
  - `apps/web/src/features/directory/components/{places,details-page,list-page,listing-card,nearby-card,home-row}.tsx`
  - `apps/web/src/app/[locale]/(patient)/book/[clinic]/[doctor]/page.tsx`
  - `apps/web/src/features/patient-home/{sources/real.ts,sections/home-sections.tsx}`
  - `apps/web/src/components/{home/*,layout/mobile-bottom-nav.tsx,footer/*}`
  - `apps/web/src/config/{hero-slides,footer-links}.ts`
  - `apps/web/src/app/[locale]/(public)/sitemap/page.tsx`
  - `apps/partner/src/portal/{types,guard}.ts`
  - `apps/partner/src/features/portal-shell/{workspace-switcher,top-bar,bottom-nav,identity-header,portal-shell,types}.tsx|ts`
  - `apps/partner/src/app/[locale]/(portal)/workspaces/page.tsx`
  - `apps/partner/src/features/shop/result.ts`
  - `packages/core/src/partner/config.ts`
  - `apps/partner/src/features/{links,timings,clinic-team}/*` (the copy sites)
  - `apps/admin/src/features/clinics/actions.ts`
  - en and hi message files in web, partner and admin
  - `apps/web/e2e-auth/booking-open.spec.ts`
  - the tests in §8.1(c)
- **T3:**
  - `apps/partner/src/portal/nav.ts`
  - `apps/partner/src/features/portal-shell/{portal-page,sidebar,top-bar}.tsx`
  - `apps/partner/src/features/appointments/appointments-list.tsx`
  - `apps/partner/src/app/[locale]/(portal)/w/[workspaceId]/{clinic,doctor}/page.tsx`
  - `apps/web/src/features/directory/components/details-page.tsx`
  - `apps/admin/src/config/audit.ts`
  - `apps/admin/src/features/audit/components/audit-table.tsx`
  - `apps/admin/src/features/appointments/{actions,booking-switch,data}.ts(x)`
  - `apps/admin/src/app/(staff)/clinics/appointments/page.tsx`
  - `apps/admin/src/app/(staff)/doctors/[id]/page.tsx`
  - admin journeys
- **T4:**
  - `apps/web/e2e-auth/directory.spec.ts`
  - `apps/partner/e2e-journeys/portal.spec.ts`
  - `apps/partner/playwright.journeys.config.ts`
  - `apps/admin/playwright.journeys.config.ts`
  - `.github/workflows/ci.yml`
  - `scripts/local-booking-open.sh`
  - root `package.json`
  - `CLAUDE.md`
  - `docs/DEPLOYMENT.md`
  - `docs/TESTING.md`
  - `.env.example` (root and three apps)
  - `packages/core/src/flags.ts`

## Appendix A. Identifiers

- **Settings:** `appointment_checkin_before_minutes` (60), `appointment_outcome_days` (7),
  `appointment_partner_cancel_before_minutes` (0).
- **New functions:** `booking_open()`, `admin_doctor_booking_state(uuid)`.
- **Replaced:**
  - `partner_lock`
  - `appointments_guard`
  - `reschedule_my_appointment`
  - `clinic_flag_future`
  - `appointment_flag`
  - `account_deletion_flag_visits`
  - `appointment_transition`
  - `appointment_partner_rows`
  - `admin_audit_page`
  - `directory_free_slots`
  - `directory_places`
  - `directory_row`
  - `my_clinic_doctor_links`
- **New JSON keys:** `directory_row.clinic_cities`, `directory_row.location`, `directory_places[].bookable`,
  `directory_free_slots.reason`, `appointment_partner_rows[].can_check_in|can_complete|can_no_show|can_cancel`,
  `can_take_bookings` on partner link rows.
- **App code:**
  - errors: app error `busy`; `PartnerErrorKey` `busy`;
  - partner: `NavItem.sampleOnly`, `NavItem.realFallback`, `navFor`, `consultModeFrom`, `workspaceTypeLabel`,
    `Workspace.consultMode`;
  - booking-open check: web `bookingOpen()`, partner `bookingOpen()`, `getBookingOpen()` (`@acurexpress/db/directory`).
- **Web message keys:**
  - `directory.payAtClinic`
  - `booking.errors.busy`
  - `patientHome.upNext.findCta`, `findBody`
  - `mobileNav.clinics`
  - `directory.location.{clinics,registered,online}`
  - the neutral variants `directory.doctors.introClosed`, `directory.bookingClosed`
- **Partner message keys:** `portal.doctorType.{online,at_clinic,both}`, `portal.clinicLifecycle.openTextClosed`,
  `errors.busy`, `portal.nav.doctorVisits`.
- **Admin message keys:** `appointments.state.{databaseOpen,databaseClosed,flagInfo,refusedFlagOff}`,
  `doctors.bookability.*` (one key per `first_block` value), `audit.actor.{patient,partner}`.
- **New CI jobs:** `journeys-partner`, `journeys-admin`.
- **Command:** `pnpm db:booking-open`.

## Appendix B. Booking smoke checklist (local or staging, by hand)

**Accounts:** a test patient, a test clinic owner and a test doctor, all synthetic, plus a staff Super Admin with
MFA.

**Times:** check-in opens 60 min before a visit; complete and no-show need its start time to have passed. Book one
visit about 70 min ahead, and wait.

1. **Set-up**
   1. HCQ approves the clinic and the doctor, verifies the doctor's registration certificate and approves the
      clinic profile.
   2. The clinic requests a link, the doctor accepts, and HCQ approves it.
   3. The clinic sets its hours and proposes the doctor's timings; the doctor accepts and sets the clinic fee.
   4. HCQ switches the doctor's bookings on.
   5. HCQ opens booking at `/clinics/appointments`. Check that the block says **Database switch: open**, and that
      the doctor panel says **patients can book** for that clinic.
2. **Book**
   1. As the patient, open the clinic page. "Book a visit" and "Pay at the clinic" show for this doctor only.
   2. Pick a time and confirm. You see a reference and "Pay ₹… at the clinic".
   3. The signed-in Home shows the visit under Up next.
3. **Both sides see it**
   1. The clinic sees it under Appointments, plus a "New booking" notice.
   2. The doctor sees it under "Consultations".
4. **Reschedule**
   1. The patient changes the time. The clinic gets a "moved" notice.
5. **Status changes**
   1. Within 60 min of the start, the clinic marks it **checked in**.
   2. After the start, the clinic marks it **completed**.
   3. A second visit, after its start, is marked **no-show**.
6. **Cancel**
   1. The patient cancels a third visit.
   2. The clinic cancels a fourth with a reason; the patient sees the update.
7. **Not bookable**
   1. HCQ switches the doctor's bookings off. The Book button disappears on reload, and the admin panel shows
      `doctor_switch_off`.
8. **Audit**
   1. In `/audit`, filter `appointment.booked`. The rows show, with the actor shown as "Patient" and no names or
      phones.
9. **Close**
   1. HCQ closes booking. On reload the buttons are gone, and `/book/...` says "Booking is not open yet".
   2. Existing visits can still be cancelled.

## Review log

| Date | Reviewers | Findings | Resolution |
|---|---|---|---|
| 2026-12-25 | Goldfish via EGM synthesizer: codebase-details ×2 (facts, concurrency), implementation-readiness, design, comprehension, zoom-out, structural/style, inventive-catalyst | 6 critical, 17 major, 19 minor; verdict "rework" | Critical findings re-checked against the code and all confirmed. **C1** foreign-key lock cycles → TC-3 (`NO KEY UPDATE`) and full inventory §4.3. **C2** harness assertions rewritten (R1-R6). **C3** audit vs C7a → actor masking, consent excluded, OD-12, tests listed. **C4** per-place `bookable` and `can_take_bookings`. **C5** "Change time" corrected. **C6** no cache, per-request read. **Majors:** lock_timeout dropped (M1, M2); suspension and deletion order (M3); harness detail (M4); red-first split (M5); seeded past visits (M6); missed surfaces added (M7); Up next (M8); `can_*` keys and clamps (M9); function definitions, grants, naming (M10); zod (M11); admin block and refusal (M12); owner-run staging steps (M13); unaudited local command (M14); dashboards trimmed, doctor panel thin (M15); changed tests and coverage map (M16); files per task (M17). **Minors** applied, including the retry, `PortalPage` enforcement, a single mode source, server-decided location, glossary, truth table, gate checklist and line references |
