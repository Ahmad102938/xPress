# Clinic, doctor and booking: current status and booking readiness (read-only report)

> **Correction (owner, 2026-12-25):** online consultation is the core of the product, not the last phase. The
> "Consult online" entry points are **not** defects to remove (rows 2 and 5 of the copy table, BP0a revision 2):
> they stay, and only sentences claiming it works today become "coming soon". BP4/C9 is replaced by
> `docs/specs/online-consultation.md` (phases OC0–OC9, right after BP0a).

Status: **revision 2, after Goldfish review** · Date: 2026-12-25 · Author: Claude for Flucks (the development
partner) · Scope: facts from the code at `main` (fb41184) plus the uncommitted working tree. Nothing in this
report changes code, data, configuration or any remote environment.

## 0. How to read this

**Status words.**
- **Real:** reads or writes the real database for real accounts.
- **Real, switched off:** built and real, but closed by a flag or setting today.
- **Empty:** real, but nothing to show until data exists.
- **Sample:** fixture data, shown only in sample workspaces (spec C1: real accounts never see samples).
- **Placeholder:** a "coming soon" panel (`ModulePlaceholder` / `DashboardPlaceholder`).
- **Missing:** not built.

**Sources, in order of trust:**
1. Code and migrations.
2. Specs (`docs/specs/*`).
3. The product context, "PC" (`docs/ACureXpress_Product_Context.md`).
4. "Project notes": Claude's own working notes from earlier sessions. They are never evidence on their own and
   are marked where used.

Where a document disagrees with the code, the code is reported as fact and the difference is listed in §A.

**Codes used in this report.**

| Prefix | Meaning | Lives in |
|---|---|---|
| D0 to D25 | Dev-team decisions | PC §22 |
| G1 to G20 | Open points sent to HCQ, each with a working default | PC §23 |
| Q-X*, Q-C* | Clinic-plan questions; "List 1" = owner, "List 2" = HCQ | `docs/specs/clinic-discovery.md` §6 |
| C1 to C10, L1, L2, P1, T3 | Earlier build phases | Each has a spec in `docs/specs/` |
| E1 to E22 | Decisions the code made | §S14 of this report |
| Q-0, Q-B*, Q-D* | New questions | Questions section of this report |
| BP0a to BP5 | Proposed booking phases | R4 |

**Terms.**
- *SECURITY DEFINER* function: runs with the database owner's rights and checks the caller itself.
- *Advisory lock*: a named database lock.
- *AAL2*: signed in with a second factor.
- *bps*: basis points (1000 bps = 10 %).
- *Stitch*: the design tool used for screen references.
- *Goldfish review*: fresh-context reviewers that check a document against the code.

**What was not read or run.**
- **The agency brief** (v1.0 and Addendum) is not in the repo. PC §2 to §21 summarise it section by section:
  | Brief section | PC section |
  |---|---|
  | §02 | §3 |
  | §03 | §4 |
  | §04 | §5 |
  | §05 | §6 |
  | §06 | §7 |
  | §09 | §10 |
  | §10 | §11 |
  | §14 | §15 |
  | §15 | §16 |
  | §19 | §21 |
  | Addendum B | §19 |
  | Addendum C | §20 |

  This report checks against those summaries only (Q-0).
- **pgTAP and journeys:** the database tests (pgTAP) and the journey tests were not run, because Docker is not
  running here (§S13).
- **The remote database** was not read.

**The answer in four lines.**
1. The clinic-visit side of booking is **built and committed, and switched off**:
   - the slot engine;
   - booking with payment at the clinic;
   - check-in, complete and no-show;
   - patient reschedule and cancel;
   - in-app notices;
   - weekly statements.

   This is phases C5 to C8a.
2. Its database and journey tests exist but **were not run in this review**, and no CI test books a visit.
3. Missing:
   - online consultations;
   - any online payment, refunds and holds;
   - email, SMS and push messages, and reminders;
   - front-desk booking.
4. **Verdict: not ready to switch on.** Before switching on:
   - pgTAP and the journeys must be green;
   - the BP0a fixes in R4 must be done;
   - HCQ must answer Q-B1 to Q-B5, Q-B10, Q-B13 and Q-B14;
   - the legal texts and the support contact must exist.

---

## S1. Git and delivery state

| Phase | Short name | Migration(s) | Commit |
|---|---|---|---|
| L1, L1.1-L1.3, L2 | Directory and pins | `20261210*` | 7773789 and earlier |
| C1 | Truthful workspace | `20261211120000` | 2243026 (2026-12-12) |
| C2a | Clinic record and team | `20261211130000` | 2243026 |
| C2b-1 to C2b-3c | Hours, changes, address, review, logo | `20261211140000`-`180000` | 2243026 |
| C3a, C3b-1, C3b-2 | Doctor record, verification, credential changes | `20261211190000`, `20261212090000`, `20261212100000/100100` | 2243026 |
| C4 | Clinic-doctor links | `20261212110000` | 2243026 |
| C5a, C5b | Timings; fees, visit switch, slots | `20261212120000`, `20261212130000` | 2243026 |
| C6 | Public places | `20261212140000` | 2243026 |
| C7a | At-clinic booking | `20261212150000` | fb41184 (2026-12-21) |
| C7b-1 | Clinic Staff and reschedule | `20261212160000` | fb41184 |
| C7b-2 | Booking notices and flagging | `20261212170000/170100` | fb41184 |
| C8a | Weekly statements | `20261212180000` | fb41184 |
| C10a, C10b | Pause, close, offboarding; ownership transfer | `20261212190000/190100`, `20261213090000/090100` | fb41184 |
| C8b | Online payments | none | **Missing** (waits for the gateway) |
| C9 | Online consultations | none | **Missing** (blocked on HCQ: video vendor, telemedicine consent; Q-C9.1, Q-C9.2) |

- **Migrations:** all 67 are tracked in git; none exists only in the working tree. A later migration,
  `20261215120000_s_ui1c_shop_logo_everywhere.sql`, redefines `directory_row`.
- **Remote state:** project notes say every clinic migration up to `20261213090100` was pushed to the remote.
  **Not verified.**
- **Working tree:** 66 uncommitted paths. They hold the 2026-12-25 UX, performance, security and image-upload
  work, plus the untracked `docs/specs/payments-and-mobile-rules.md`. Two of them touch clinic or doctor screens:
  - the admin application page logo;
  - the setup-checklist fold, which reaches only **sample** clinic and doctor dashboards (§S9).
- **Doc drift:**
  - The `CLAUDE.md` partner row stops at C2a and S-UI1.
  - Its flag list omits `clinicBooking`.
  - `FLAG_CLINIC_BOOKING` is in no `.env.example`.

## S2. Data model

**Status:** Real. **Risks:** identity facts live in application JSON; patient snapshots are kept forever.

**Access model.**
- All tables below enable RLS when they are created.
- Every client role has the table grants revoked. That makes the two read policies (`appointments_select_own`,
  `patient_notifications_select_own`) inert in practice.
- Three tables also have explicit "no direct read" policies: `settlement_statements`, `settlement_items` and
  `clinic_owner_transfers`.
- Every read and write goes through SECURITY DEFINER functions that check the caller.
- Most tables have a `*_no_delete` trigger, so history is changed by state, never deleted.

| Table (migration) | Purpose | Key columns and constraints | Written by |
|---|---|---|---|
| `partner_applications` (`20261127090300`) | The application. **Doctor and clinic identity facts live here** | `partner_type` (shop, clinic, independent_doctor), `status`, address (`city`, `pincode`...). `type_details` JSON: doctor = name, qualifications, speciality, registration number, council, experience, `consult_mode` (online, at_clinic, both), languages; clinic = registration number, owner/admin name, `applicant_is_owner`, specialities | Applicant; HCQ review; later changes via reviewed requests |
| `partners` (`20261207120100`, C10a) | Approved record | `reference` (CLN-/DOC-/SHP-), `profile_state`, `paused_at/paused_side/pause_reason`, `closed_at/close_reason` | Created on approval; pause by clinic or HCQ; close by HCQ |
| `partner_listings` (`20261210120000`) | Directory row and map pin | `reference`, `lat/lng`, `pin_state`, `hidden_at` | HCQ staff |
| `clinic_profiles` (C2a, C2b-2) | Clinic public profile | description, email, `facilities[]`/`accessibility[]` (fixed lists), `appointment_instructions`, `display_name`, `main_phone`, `licence_*` | Owner/admin; name, phone and licence through reviewed `clinic_change_requests` |
| `partner_members` (C2a, C7b-1, C10b) | Clinic team, one login per person | `role`: owner, clinic_admin, clinic_staff. `status`: invited, active, declined, cancelled, removed, left, transferred. One **active** owner | Owner/admin invite; ownership through HCQ |
| `doctor_profiles` (C3a, C3b-1) | Doctor bio and booking switch | `biography` (≤1500; may not say "verified"/"a-curexpress"), `languages[]` (1-10), `years_experience` 0-70, `booking_enabled` | Doctor; `booking_enabled` by HCQ |
| `doctor_verifications` (C3b-1) | "A-CureXpress Verified" record | agreement version and date, `valid_until`, fixed `checks`, `verified_by`, `revoked_*` (reason required) | HCQ staff |
| `doctor_change_requests` (C3b-2) | Reviewed credential and **mode** changes | One pending per kind | Doctor requests; HCQ decides |
| `clinic_doctor_links` (C4) | Doctor works at clinic | `state`: pending_party, pending_hcq, active, declined, withdrawn, rejected, ended, expired. `requested_side`, `ended_side`. One open link per pair | §S4 |
| `doctor_schedule_versions` (C5a) | Weekly timings, versioned | `link_id` null = **online**, else per clinic. `week` JSON (≤4 intervals per day). `slot_minutes` 10-60, step 5. `effective_from`. `state`: proposed, active, declined, withdrawn, superseded | Online: doctor saves directly. Clinic: **clinic proposes, doctor accepts** (§S5) |
| `doctor_leave` (C5a) | Whole-day leave | `starts_on..ends_on`, under 90 days | Doctor |
| `doctor_fees` (C5b) | Fee per place, append-only | `link_id` null = online; `amount_paise` > 0, whole rupees; HCQ limits are settings | **Doctor only** |
| `clinic_link_switches` (C5b) | Clinic switches visits off for one doctor | `visits_off` | Clinic owner/admin |
| Clinic hours: `shop_hours_versions`, `shop_special_days`, `shop_temporary_closures` (P1, reused by C2b-1) | Weekly hours, special days, temporary closure | The latest weekly version applies to **every future day** (no effective date) | Clinic owner/admin |
| `appointments` (C7a, C7b-2) | A booking | `reference` APT-XXXXXXXX. `patient_profile_id`, `booked_by`. Snapshot `patient_name`, `patient_phone`. `doctor_id`, **`clinic_id` and `link_id` NOT NULL**. `starts_at`/`ends_at` (timestamptz), `buffer_minutes`, `fee_paise`, `fee_id`. `payment_mode` = pay_at_clinic only. `status`: confirmed, checked_in, completed, no_show, cancelled. `cancelled_side`, `cancel_code`, `attention_at`. Trigger `appointments_guard` (§S12) | Patient (book, reschedule, cancel); clinic and doctor (status) |
| `patient_notifications` (C7b-2) | In-app notices to patients | `kind`: cancelled_by_clinic, cancelled_by_doctor, needs_attention | System |
| `partner_notifications` (P1, C7b-2 kinds) | In-app notices to partners | Appointment kinds: booked, cancelled, moved, attention | System |
| `settlement_statements`, `settlement_items` (C8a) | Weekly statement **per clinic** for pay-at-clinic visits | `week_start` (Monday), `collection` = clinic only, visits, unmarked, no-shows, `fees_paise`, `fee_bps`, platform fee, `amount_due_paise`, `due_to` (always written as hcq), `status` issued → settled with `bank_reference`. One item per appointment | HCQ staff |
| `clinic_owner_transfers` (C10b) | Ownership change | One open per clinic | HCQ proposes; new owner accepts |

**Booking settings.** These are rows in `app_settings`, read by `shop_setting()`. Every seeded value is a
placeholder:

| Setting | Value |
|---|---|
| `clinic_booking_open` | 0 |
| `booking_horizon_days` | 14 |
| `doctor_slot_minutes_default` | 15 |
| `doctor_slot_buffer_minutes` | 0 |
| `doctor_slot_min_notice_minutes` | 60 |
| `doctor_slot_max_days` | 14 |
| `patient_bookings_per_hour` | 10 |
| `patient_max_upcoming` | 6 |
| `patient_cancel_notice_minutes` | 120 |
| `appointment_phone_days` | 7 |
| `platform_fee_bps` | 1000 |
| `settlement_close_days` | 8 (the code uses at least 8) |
| `doctor_fee_min_paise` / `doctor_fee_max_paise` | 10000 / 500000 |
| `clinic_max_doctor_links` | 100 |
| `doctor_max_clinic_links` | 10 |
| `doctor_verification_months` | 12 |

**Relationships:**

```
partner_applications 1──1 partners (clinic | doctor | shop) 1──1 partner_listings
partners(clinic) 1──1 clinic_profiles;  1──* partner_members ──* auth.users;  1──* shop_hours_* (clinic hours)
partners(doctor) 1──1 doctor_profiles;  1──* doctor_verifications, doctor_change_requests, doctor_leave
partners(clinic) *──* partners(doctor)  through  clinic_doctor_links
clinic_doctor_links 1──* doctor_schedule_versions, doctor_fees;  1──0..1 clinic_link_switches
partners(doctor) 1──* doctor_schedule_versions / doctor_fees with link_id NULL  (= online)
appointments *──1 patient_profiles, partners(doctor), partners(clinic), clinic_doctor_links, doctor_fees
appointments 1──* patient_notifications;  settlement_statements 1──* settlement_items 1──1 appointments
```

## S3. Doctor model

**Status:** Real for clinic visits. Online is stored but cannot be booked. **Risks:** a wrong label and a
misleading city.

- **One type for every doctor.** All doctors are `partner_type = 'independent_doctor'`.
  - "Online-only" versus "clinic-linked" is the doctor's `consult_mode`: online, at_clinic, or both. A missing
    value counts as both (`dsched_mode_ok`, `20261212120000_c5a_doctor_timings.sql`).
  - Live links also decide where the doctor can be booked.
  - A mode change is a reviewed request (`doctor_change_requests`, kind `consult_mode`).
- **Why the sidebar says "Independent".**
  - The label is `portal.types.doctor` = "Independent doctor".
  - Where it shows:
    - the sidebar workspace switcher (`features/portal-shell/workspace-switcher.tsx:70,98`);
    - the mobile top bar (`top-bar.tsx:67`);
    - the bottom nav (`bottom-nav.tsx:118`).

    **None of these ever adds a mode.**
  - The dashboard header (`identity-header.tsx:36`) and the workspaces page add `· <mode>` when `ws.doctorMode` is set.
  - For real workspaces, `ws.doctorMode` comes from `doctorModeFrom` (`portal/guard.ts:120`, `portal/types.ts:44-47`).
    It returns `online_only` only for `consult_mode = 'online'`, and `null` for at_clinic, both or a missing value.
  - A C1 comment (`types.ts:41-42`) says those modes would wait for clinic links (C4). That was never revisited.
  - **Result:** a doctor offering "Online and at a clinic" reads "Independent doctor" everywhere.
- **Modes.** At-clinic visits are **Real, switched off**. Online is **Missing as a booking**.
  - The mode, the online week and the online fee are all stored.
  - But `appointments.clinic_id` and `link_id` are NOT NULL, and `payment_mode` allows only pay_at_clinic.
  - Audio, video and chat sub-modes (PC §6) are Missing.
- **Fees.**
  - One fee per place: per clinic link, plus one for online.
  - Set by the **doctor only** (`set_doctor_fee`), within HCQ limits.
  - Clinics cannot set or add to a fee.
  - There is no duration-based or follow-up fee.
- **Languages:** `doctor_profiles.languages`, editable by the doctor.
- **Location on the public page.**
  - `directory_entry` delegates to `directory_row`. The current version is in
    `20261215120000_s_ui1c_shop_logo_everywhere.sql:140`.
  - `directory_row` returns the doctor's **own registration-address city** (`partner_applications.city`), or null
    when the mode is online.
  - `details-page.tsx:177-180` prints `<city> · also online` when the mode is both.
  - So "Rayagada · also online" means: this doctor registered with a Rayagada address and offers both modes.
  - It is **not** where they consult. Their clinics (here, Jamui) appear under "Where to consult"
    (`directory_places`, C6).
  - Patients may read the registration city as the practice location (Q-D3).

## S4. Clinic-doctor link

**Status:** Real. **Risks:** future visits are kept, but nobody can see enough to contact the patient (below).

| Step | Who | Function (C4 unless noted) | Result |
|---|---|---|---|
| Request | Clinic owner/admin **or** the doctor | `request_clinic_doctor_link`, `request_doctor_clinic_link` | `pending_party`. The doctor must be approved with a verified registration certificate (`link_doctor_ready`). A clinic-side request must also match the doctor's registration number; failed lookups are capped per day |
| Accept or decline | The **other** side only | `respond_clinic_doctor_link` | `pending_hcq` or `declined` |
| Withdraw | The requesting side, while `pending_party` or `pending_hcq` | `withdraw_clinic_doctor_link` | `withdrawn` |
| Approve or reject | HCQ staff (`partner.clinic.decide`), reason on reject | `admin_decide_clinic_doctor_link` | `active` or `rejected` |
| End | Clinic, doctor or HCQ | `end_clinic_doctor_link`, `admin_end_clinic_doctor_link` (replaced in C7b-2) | `ended` |
| Expire | Automatic, checked lazily after 30 days pending | `clinic_doctor_links_expire` | `expired` |

A new request after a decline or reject waits a 30-day cool-down.

**When a link ends:**
- Nothing is deleted. Schedules, fees and switches stay as history.
- The link stops producing slots.
- **Confirmed** future visits on it are flagged (`appointment_flag_for_link` → `attention_at`). Checked-in visits
  are not flagged.
- The patient gets a `needs_attention` in-app notice, and the clinic gets a partner notice.
- **Nothing is cancelled.** That matches D6 and the G17 default.
- **Gap:** HCQ staff cannot see the patient's name or phone. `admin_appointment_list` (C7b-2:417-445) returns
  neither. So "HCQ contacts the patient" is not possible today.

**Other events that flag future visits:**
- an application is suspended (C7b-2:155-173);
- an owner asks to delete their account (C10a:240-263);
- a clinic is closed (`clinic_flag_future`);
- the clinic narrows its hours.

**Events that do not flag:**
- HCQ switches a doctor's bookings off (`admin_set_doctor_booking`). Visits stay, with no notice.
- A clinic pause. It only makes `can_reschedule` false, through `appointment_bookable` (C7b-1:276-278).
- HCQ approves a credential change. That switches `booking_enabled` off (C3b-2:722-727), with no notice either.

**Team page and roles:**
- The clinic Team page (`/w/<id>/clinic/team`) lists clinic **staff** (`partner_members`). Doctors are **not**
  team members; they appear on the **Doctors** page through links.
- Owner and clinic admin: profile, hours, team, links, schedules, visit switch, appointments.
- Clinic staff (front desk): appointments only, from yesterday to 13 days ahead.
  - Can mark checked-in, completed, no-show or cancelled (`set_clinic_appointment_status`, C7b-1).
  - **Cannot create or block bookings.**
- The owner changes only through HCQ (C10b).

## S5. Schedules and availability

**Status:** Real. **Risks:** changing clinic hours takes effect immediately; there are no slot holds.

- **Clinic hours:** stored in the reused shop tables. The latest weekly version applies to every future day.
  - Narrowing hours removes slots at once and flags affected visits (C7a:199-210).
  - "Open now" uses `shop_open_state`.
- **Doctor at a clinic:** the **clinic owner or admin proposes** (`propose_doctor_schedule`, C5a:526,551). This
  matches Q-C5.1 default (b).
  - The **doctor accepts or declines** (`respond_doctor_schedule`).
  - Only the clinic can withdraw a proposal.
  - The doctor cannot propose clinic timings.
  - A proposal outside the clinic's hours is refused (`dsched_outside` → `outside_clinic_hours`).
- **Doctor online:** saved directly by the doctor (`save_doctor_online_schedule`). This is Real data, but nothing
  books against it. The public page shows "Timings not listed yet" (`places.tsx:19`) only when no online week is
  saved.
- **Overlap rules:**
  - A doctor's schedules may not overlap across clinics and online (`dsched_conflict`).
  - At booking time, every active visit of the doctor, at any clinic, removes overlapping slots
    (`doctor_free_slots`).
  - The table trigger refuses overlaps (§S12).
- **Leave:** whole days, applied to every place.
- **Clinic closures:** special days and temporary closures apply to that clinic only.
- **How slots are made:**
  - Slots are computed when read, never stored.
  - For each day: take the latest active version for the place, minus leave.
  - Cut it into slot length plus buffer, inside the clinic's intervals for that day.
  - Drop slots inside a temporary closure, or earlier than now plus the minimum notice.
  - Drop slots that overlap an active visit (`doctor_slots_at`, C7a).
  - All of this is built in **Asia/Kolkata** and stored as timestamptz. India has no daylight saving.
- **Capacity:** one patient per slot.
- **Holds:** none.
- **Walk-in token queue:** none (G5 default: fixed slots).

## S6. Booking switches and what "Book a visit" does

**Status:** Real, switched off.

| Control | Where | What it does today | Read by |
|---|---|---|---|
| Flag `clinicBooking` (code default **false**) | `packages/core/src/flags.ts` | Web only. Off: the "Book a visit" buttons are hidden, `/book/...` returns 404, and the actions return `booking_closed`. **The git-ignored local file `apps/web/.env` sets `FLAG_CLINIC_BOOKING=true`, so on this machine it is on** | `details-page.tsx:183,290,311` (passes a `booking` prop to `places.tsx`), `list-page.tsx:40`, `book/[clinic]/[doctor]/page.tsx:45`, `features/appointments/actions.ts:55,98` |
| Setting `clinic_booking_open` (seeded **0**) | `app_settings`. Admin switch at `/clinics/appointments`: `admin_set_clinic_booking_open` (`settings.manage`, audited) | Global database gate. Booking raises `booking_closed`. The public slot read returns `{bookable:false, slots:[]}` and raises nothing | `appointment_book_internal` (C7b-2:208-209), `directory_free_slots` (C7a:667-668) |
| Doctor "Bookings: switched on by HCQ" | `doctor_profiles.booking_enabled`, set by `admin_set_doctor_booking` | Per doctor. Off = not bookable anywhere. Existing visits are not flagged. Turned off automatically when HCQ approves a credential change | `appointment_bookable` |
| Clinic "Bookings: Open / Pause bookings" | `partners.paused_at`; `clinic_set_paused` (clinic) or `admin_clinic_lifecycle` (HCQ) | Pause adds the listing reason `paused`: hidden and not bookable, visits kept. A clinic cannot lift an HCQ pause | `partner_listing_reasons` → `appointment_bookable` and the directory |
| Visits switch for one doctor at a clinic | `clinic_link_switches`; `set_clinic_doctor_visits` | Clinic turns visits off for one linked doctor | `clinic_visits_off` |
| Booking engine | `appointment_book_internal` (created in C7b-1:291, replaced in C7b-2:184), plus wrappers `book_clinic_appointment`, `reschedule_my_appointment`, `cancel_my_appointment`, `set_clinic_appointment_status`, `set_doctor_appointment_status`, `appointment_transition` | Real, switched off | web `/book`, `/appointments`; partner appointment pages; admin `/clinics/appointments` |

**Two buttons are labelled "Book a visit".**

1. **Directory button** (`directory.places.book`, `places.tsx:95-101,169-174`).
   - **When it shows:** only when the flag is on and the place has both a fee and a week.
   - **Where it goes:** `/book/<CLN>/<DOC>`, which needs sign-in.
   - **On this machine it shows**, because `apps/web/.env` turns the flag on. That is most likely the live button
     that was seen.
   - **What happens next:** the database still refuses every booking while `clinic_booking_open` is 0. The page
     shows no free times, and a submit returns "Booking is not open yet".
   - **Not checked:** the deployed Vercel variables (Q-D1).
2. **Signed-in Home button** (`patientHome.upNext.bookCta`, `home-sections.tsx:164-166`).
   - **When it shows:** always, when the patient has no upcoming visit. **It is not flag-gated.**
   - **Where it goes:** `/doctors`, with the text "Book a clinic visit or an online consultation".
   - **Next to it:** a "Consult online" link to `/consult` (`home-sections.tsx:169-173`). There is no `/consult`
     route, so it falls to the "Coming soon" stub.

## S7. Payments, money and notifications

**Status:**
- Payments: **Missing**.
- Statements: **Real**, clinics only.
- Notifications: **Real**, in-app only.

**Payments**
- There is no gateway, checkout, payment table, webhook, ledger or refund.
- The rules for building them are in the untracked `docs/specs/payments-and-mobile-rules.md`.

**Statements (C8a)**
- **Who gets one:** each clinic, for each week of **pay-at-clinic** visits. Statements are grouped by clinic, and
  `collection` can only be 'clinic' (C8a:16,138-146).
- **What they count:**
  - Only **completed** visits carry fees.
  - No-shows and unmarked visits are counted but carry no fee (C8a:138-142).
- **Platform fee:** `platform_fee_bps`, 10 % as a placeholder.
- **Direction of money:** `due_to` is always written as 'hcq' (C8a:228). In other words, the clinic owes HCQ the
  platform fee.
- **HCQ's steps:** HCQ issues each statement and later marks it settled with the date and bank reference
  (`/settlements`, `settings.manage`).
- **When a statement closes:** a week closes `greatest(setting, 8)` days after it ends.
- **Locking:** an appointment's status locks once it is part of an **issued** statement
  (`appointments_settled_guard`, C8a:78-92).
- **Not stored:** partner bank details.
- **Doctors** get **no statements**. Their Earnings page shows a live 12-week visit total (`my_doctor_earnings`,
  C8a:336-357).
- **Clinic staff** cannot read statements.
- **Missing permission:** the C8a spec mentions a `finance.manage` permission, but no migration creates it.

**Earnings pages** (`earnings/page.tsx`)
- Clinic: Real (statements), lines 38-51.
- Doctor: Real (weekly totals).
- Shop: Sample examples, lines 52-58 and 88-91.

**Notifications**
- **In-app only.** There is no email, SMS, WhatsApp or push for any booking event, and no reminders.
- **Patients:** `patient_notifications`, with an unread count.
- **Partners:** `partner_notifications`, shown on the partner Notifications page (§S9).
- **How they are written:** `appointment_notify` and `appointment_flag` insert rows directly. There is no single
  dispatcher and no unique dedupe index (payments-and-mobile-rules §10 requires both).
- **Scheduled jobs:**
  - The Vercel cron `api/cron/auth-cleanup`.
  - The database job `rate-limits-cleanup`, run by pg_cron (`20261123113135_foundation.sql:256-257`).
  - Neither sends messages.
- **Outbound messages:** the only messages the product sends today are sign-in codes through Supabase Auth.

## S8. Patient-facing pages

**Status:** Real.

| Page | Data | Cache | Server-side status rules |
|---|---|---|---|
| `/clinics`, `/doctors`, `/shops` | `directory_search` through `@acurexpress/db/directory` (service role, behind the per-visitor `directoryGate`) | `"use cache"` (`features/directory/server.ts:24`), life 60 s (`:21`) | `partner_listing_reasons` must be empty: approved; listing consent; not hidden; no deletion request; registration certificate verified; clinic profile approved; not paused or closed. Shops add licence checks |
| `/clinics/[ref]`, `/doctors/[ref]` | `directory_entry`, `directory_places` (roster, fee, week), hours, special days, closure | 60 s | Same |
| `/book/[clinic]/[doctor]` | Entries (cached 60 s, `page.tsx:52-53`); free slots for 7 days, read per request | Partly | Flag, then sign-in, then `directoryGate`, then the database gates (§S6) |
| `/appointments`, `/appointments/[id]` | `my_appointments` | None | Own accounts and profiles. Cancel allows any readable profile; reschedule only a bookable one |
| Home (visitor) | Static; directory rows via `api/directory` | Prerendered; rows 60 s | Illustrations only |
| Home (signed in) | `patient-home/sources/real.ts` (most items return null; fixtures in development only) | Per request | §S6 button |

**Badges and status rules:**
- **"A-CureXpress Verified"** shows only when all of these hold:
  - the latest `doctor_verifications` row is in date and not revoked;
  - the three credential documents are still verified (C3b-1:88-93);
  - the application is approved.
- **Otherwise the doctor shows "Registered Doctor".**
- **Not listed:** pending, rejected and suspended doctors.
- **Verification expiry or revocation** drops the badge only. The doctor stays listed, and stays bookable if HCQ
  switched bookings on (E17, Q-B17).

**SEO:**
- **What exists:** doctor and clinic pages set a `title` and a canonical URL
  (`app/[locale]/(public)/doctors/[reference]/page.tsx:7-16`). Missing entries are marked `noindex`.
- **Missing:** a description per page, an XML sitemap and structured data. There is an HTML `/sitemap` page and a
  `robots.ts`.

## S9. Partner app pages (real accounts)

| Workspace | Menu item (route) | Real account sees | Data source |
|---|---|---|---|
| Clinic | Dashboard (`clinic`) | **Placeholder** + directory status card | `my_listing_status` |
| Clinic | Clinic profile | Real | `my_clinic_profile`, hours, address, logo, pause |
| Clinic | Team | Real | `clinic_team` |
| Clinic | Doctors | Real | `my_clinic_doctor_links` |
| Clinic | Schedule and availability | Real | clinic hours, `my_clinic_doctor_schedules`, visits switch |
| Clinic | Appointments | Real, Empty | `my_clinic_appointments` |
| Clinic | Services and booking rules | **Placeholder** | none |
| Clinic | Earnings and settlements | Real | `loadClinicStatements` |
| Clinic | Documents | **Placeholder** (real only for shops) | none |
| Clinic | Notifications (`notifications`, bell) | Real; front desk included | `my_workspace_notifications` |
| Clinic | Settings | Real name and email; phone empty; notification preferences hidden | `partnerGate`, `currentUser` |
| Clinic | Help | Real, static; support contact hidden for real workspaces (`TODO_HCQ`) | `config/company.ts` |
| Doctor | Dashboard (`doctor`) | **Placeholder** + directory status card | as clinic |
| Doctor | My profile | Real | bio, languages, verification, booking switch, changes, agreement |
| Doctor | Availability and leave | Real (fees are set here) | online week, clinic proposals, leave, fees, slot preview |
| Doctor | Consultations | Real, Empty | `my_doctor_appointments` |
| Doctor | Fees and modes | **Placeholder** | none |
| Doctor | Linked clinics | Real | `my_doctor_clinic_links` (through `features/links/data`) |
| Doctor | Earnings | Real | `loadDoctorWeeks` |
| Doctor | Documents, Notifications, Settings, Help | as clinic | |

**Risk:** there is no "Today" view for a clinic, because both dashboards are placeholders.

## S10. Admin app

**Status:** Real.

**Pages:**
- `/queues/[type]` and `/queues/[type]/[id]`
- `/clinics` and `/clinics/[id]`: profile changes, licence, pause, resume, close, ownership
- `/clinics/links`
- `/clinics/appointments`: the list plus the global booking switch
- `/doctors` and `/doctors/[id]`: verify, revoke, booking switch, credential and mode changes, schedules
- `/settlements`, `/listings`, `/audit`, `/staff`

**Permission keys:** `partner.clinic.read/decide`, `partner.doctor.read/decide`, `settings.manage`, `audit.read`,
`dashboard.view`, `staff.read/manage`. There is no finance or support key yet (Q-X3).

**Booking controls:**
- Exist: the global switch, the per-doctor switch, clinic pause and close, link end, and the appointment list.
- **Missing:**
  - staff cancel or reschedule of a patient's visit;
  - access to the patient's contact details for flagged visits;
  - disputes.

**Audit actions written** (`write_audit`):

| Area | Actions |
|---|---|
| `clinic_link.*` | request, request_failed, accept, decline, withdraw, approve, reject, end |
| `clinic_team.*` | Including ownership |
| `clinic_profile.*` | All |
| `clinic_lifecycle.*` | paused, resumed, closed, reopened |
| `doctor_profile.*` | Including verified, revoked, booking_set, change approved/rejected/withdrawn, agreement |
| `doctor_schedule.*` | All |
| `appointment.*` | booked, rescheduled, cancelled, checked_in, completed, no_show |
| `settlement.*` | issued, settled |
| Other | `consent.recorded`, `staff.setting_changed` |

**Defect:** the admin audit viewer cannot show three of these groups.
- The latest `admin_audit_page` allow-list (C8a:410-432) excludes `appointment.%`, `clinic_lifecycle.%` and
  `consent.%`.
- Those rows are written but never shown (§S11 #13).

## S11. Misleading copy and UI defects

Severity: High, Medium or Low. "Launch blocker" is a separate column. Every copy item also exists in the
matching `hi.json` (for example partner `hi.json:2669`, web `hi.json:815`).

| # | Where (file:line) | What | Severity | Launch blocker |
|---|---|---|---|---|
| 1 | partner `en.json:2666` `portal.clinicLifecycle.openText` | "Patients can find and book your clinic." Booking is closed | High | Yes |
| 2 | web `en.json:812` `patientHome.upNext.bookCta`/`bookBody`; `home-sections.tsx:164-173` | Always-on "Book a visit" and "Consult online" (to a stub) | High | Yes |
| 3 | web `en.json:984` `directory.bookingAtClinic`, `:936` `directory.doctors.introBooking`, plus the directory buttons | Shown whenever the flag is on, even while the database setting is 0 | High | Yes |
| 4 | partner `en.json:161`, `:77`, `:47` (landing) | "Patients book you online once your listing is live", "Let patients book your clinic online", "Bookings by A-CureXpress" | Medium | No |
| 5 | web `en.json:3`, `:95`, `:60` (to `/doctors?mode=clinic`), `:185`, `:200` | "book verified doctors ... online consultations", "Book a doctor in minutes", "Book a clinic visit", "each bookable separately" | Medium | No |
| 6 | `workspace-switcher.tsx:70,98`, `top-bar.tsx:67`, `bottom-nav.tsx:118`, `identity-header.tsx:36`; cause `portal/types.ts:44-47` | Doctors offering both modes read "Independent doctor" (§S3) | Medium | No |
| 7 | `details-page.tsx:177-180` | Registration city shown as if it were the practice location | Medium | No |
| 8 | `details-page.tsx:249` | Clinic hours: `sm:grid-cols-2` lays the 7 days out row-wise in pairs (Mon/Tue, Wed/Thu...), with Sunday alone. This matches the "two misaligned columns" in the request | Low | No |
| 9 | `sidebar.tsx:64` "Partners" pill and `top-bar.tsx:86` "Partner portal" crumb | Overlap at narrow widths: **as reported in the request; not reproduced** (no browser this session) | Low | No |
| 10 | partner `config/company.ts:11-15`, web `config/company.ts:15-21` | `TODO_HCQ` placeholders. Partner: hidden in every environment for real workspaces; `reviewWorkingDays` 7 always shown. Web: shown only in development. So production has **no support contact** | Medium | Yes |
| 11 | partner `legal/[slug]/page.tsx:14` | Placeholder legal texts | High | Yes |
| 12 | §S9 | Placeholders reachable by real accounts (clinic Services, doctor Fees, Documents, both dashboards) | Medium | No |
| 13 | `admin_audit_page` (C8a:410-432) | Booking, lifecycle and consent audit rows are invisible in `/audit` | High | Yes |
| 14 | Sample-only copy (`portal.clinic.dashboard.todaySub`, `portal.doctor.consultations.intro`) | Not reachable by real accounts. Real views **do** show the full patient name, so this copy must not be reused | Info | No |

Other `TODO_HCQ` values: `apps/web/.env.example:26` and `site-footer.tsx:68`.

## S12. Security and scale

**Status:** Strong base.

**Risks:**
- a probable deadlock between reschedule and flagging;
- the directory query cost as listings grow.

**Grants and access**
- **Functions:** about 400 SECURITY DEFINER functions. The count is from a migration scan on 2026-12-25; the
  scan sees 528 text matches, including re-definitions. Every one pins `search_path` and revokes EXECUTE from
  `public` and `anon`. Internal helpers also revoke it from `authenticated`.
- **Caller checks:**
  - clinics: `clinic_member_access(workspace, roles[])`;
  - doctors: `doctor_owner_record`;
  - staff: `staff_require(permission)`, with AAL2 enforced in the database.
- **Recent sign-in:** booking does not require one. Partner step-up uses the existing 90-day rule.

**Rate limits**
- Booking, per booking account: 10 per hour, 6 upcoming, under an account advisory lock. Reschedules count
  toward the hourly limit.
- Schedule and clinic writes: per hour.
- Directory: per visitor.
- CSP reports and geo lookups: per IP.

**Double booking.** Two layers already protect it:
1. **The booking function** takes:
   - the account advisory lock;
   - then `partner_lock(doctor)`, a **row lock** on the doctor's `partners` row;
   - then it re-checks bookability, the fee and the free slot before inserting.
2. **The table trigger `appointments_guard`** (C7a:63-96, BEFORE INSERT OR UPDATE):
   - locks the doctor row;
   - raises `slot_taken` for any overlapping active visit of that doctor, buffers included;
   - raises `overlaps_own` if one patient profile would hold two overlapping visits.

A declarative constraint (EXCLUDE) is optional and would need a stored range column. It cannot be written as an
expression: `timestamptz + interval` is not IMMUTABLE (Q-D6).

**Lock order: a probable deadlock**
- `reschedule_my_appointment` locks the appointment row first (C7b-1:428-431), then the doctor row (inside
  `appointment_book_internal`).
- `appointment_flag` locks the doctor row first, then updates appointment rows (C7b-2:122-134).
- These are opposite orders, so one side can be aborted with error 40P01. The app does not map that error.

**Shared doctor lock.** The doctor row lock is also taken by schedule, leave, fee, link and flag writes. A doctor's
bookings therefore queue behind those writes as well.

**Idempotency**
- Today: de-duplication on (profile, doctor, start time), checked **after** the hourly limit.
- Gap: there is no request idempotency key. Payments need one (BP2).

**Indexes**
- `appointments_doctor_active_idx (doctor_id, starts_at)` covers confirmed and checked-in visits.
- Clinic, profile and booked-by indexes support the lists.

**Directory at 100K users** (an estimate, not measured)
- Pages are cached for 60 s, so database load follows distinct searches per minute, not visitors.
- `directory_search` calls `partner_listing_reasons()` per candidate row, and matches the city through an
  unindexed function. That is likely fine at pilot size (hundreds of listings), and a scan risk at thousands.
- `/book` reads slots per request, behind sign-in and the visitor limit. Each read is bounded to 7-14 days for one
  doctor.

## S13. Tests (run 2026-12-25 on this working tree)

| Suite | Result |
|---|---|
| Lint + typecheck + unit, all 7 workspaces | **All pass**: web 411, partner 339, core 302, admin 235, db 110, ui 27, config 6 (1,430) |
| E2E web | **121 passed** |
| E2E admin | **10 passed** |
| E2E partner | First run: the web server did not start within 300 s, while three dev servers were running. Rerun alone: build OK, **13 passed**. Environmental, not a code failure |
| pgTAP (43 files, ~1,983 planned checks; files 32-41 cover C4-C10b) | **Not run** (Docker down) |
| Journeys (web auth, partner, admin) | **Not run** (they need the local stack) |

- **Pre-existing failures:** none in the suites that ran.
- **Known flaky count tests:** project notes (not re-checked) say journey data breaks pgTAP 02 #84, 11 #76 and 20 #49
  until `pnpm db:reset`.
- **Noise:** without a database, the e2e servers print `[db] failed rpc:...` from the new timing log. It is
  harmless; quiet it in test builds.
- **Coverage gaps:**
  - No CI test books, reschedules or cancels a visit end to end.
  - No HTTP-level race test.
  - No test of reschedule against flagging (the deadlock above).
  - No 360 px visual check of the clinic hours table or the partner header.
  - No test for "flag on, setting off".
  - No test that the audit viewer shows booking actions.

## S14. Decisions already encoded in the code

Columns: **Owner** = confirmed by the project owner; **HCQ** = confirmed by HCQ Care. **HCQ Care has confirmed none
of List 2** (`clinic-discovery.md` §6). The owner accepted List 1 on 2026-12-11.

| # | Decision | Where | Confirmed | Conflict |
|---|---|---|---|---|
| E1 | The doctor sets every fee; clinics cannot charge | `set_doctor_fee` | G10 default; HCQ no (Q-C5.3) | — |
| E2 | Fees are per place (per link, plus online) | `doctor_fees.link_id` | Spec C5b | — |
| E3 | Clinic hours constrain clinic schedules | `dsched_outside` | Spec C5a | — |
| E4 | The clinic proposes the doctor's clinic timings; the doctor accepts | `propose_doctor_schedule`, `respond_doctor_schedule` | Q-C5.1 default (b); HCQ no | — |
| E5 | Either side requests a link; the other side **and** HCQ approve | C4 | D6 (owner) | — |
| E6 | Link end, clinic close, suspension or deletion request flags **confirmed** visits and never cancels. A booking switch-off and a pause do not flag | C7b-2, C10a | D6, G17 default; HCQ no | — |
| E7 | Pause = hidden and not bookable, visits kept; a clinic cannot lift an HCQ pause | `clinic_set_paused` | Q-C10.3 default; HCQ no | — |
| E8 | Pay at the clinic only | `payment_mode` check | Owner, 2026-12-12 | G4: per-clinic choice |
| E9 | No slot hold; booking confirms immediately | `appointment_book_internal` | Follows from E8 | **D7: 10-minute hold** |
| E10 | Statuses: confirmed, checked_in, completed, no_show, cancelled | `appointments.status` | Spec C7a | **PC §7** adds Requested, Pending Payment, Reschedule Requested, Rejected |
| E11 | The patient may cancel or reschedule until 120 min before; reschedule is one atomic move and refused if the fee changed | settings, `reschedule_my_appointment` | Q-C7.3 default; HCQ no | — |
| E12 | Check-in from 60 min before until the day ends. Complete (from confirmed or checked-in) and no-show (from confirmed) within 7 days after the start. A partner can cancel before the start only; doctors use only the codes doctor_unavailable and other. These windows are **hard-coded** | `appointment_transition` | Spec C7a/C7b | D3: rules should be settings |
| E13 | One active visit per profile per doctor per day; no overlapping visits for one profile (`overlaps_own`). 10 per hour and 6 upcoming **per booking account** | booking function, trigger, settings | Spec C7a | — |
| E14 | The front desk marks status only; it cannot create or block bookings | C7b-1 | Spec C7b-1 | **G6: Clinic Staff creates bookings** |
| E15 | Clinic and doctor see the full patient name, and the phone from booking until 7 days after the visit. The phone falls back to the account's sign-in phone. The snapshot is masked only while a deletion request is open | `appointment_partner_rows` (C7a:543-555), C7b-2:264 | Q-C7.2 default; HCQ no | payments-and-mobile-rules §10.7 (contact data) |
| E16 | 15 min slots, 0 buffer, 14-day horizon, 60 min notice, one patient per slot | settings | Q-C5.4 default; HCQ no | — |
| E17 | Verification expiry or revocation drops the badge only; still bookable if switched on | C3b-1 | Spec C3b-1 | Addendum B: "Expired → no bookings" (Q-B17) |
| E18 | Every doctor is `independent_doctor`; the mode lives in the application | T3 | Historical | §S3 label |
| E19 | The public doctor city is the doctor's registration address | `directory_row` | Spec L1 | — |
| E20 | Statements are per clinic only, `due_to` HCQ, 10 % fee on completed pay-at-clinic visits; unmarked visits shown, not charged | C8a | Owner (C8a); List 2 #36 default; HCQ no | — |
| E21 | Notifications are in-app only | C7b-2 | Q-C7.6 default ("in-app until DLT") | PC §15 matrix |
| E22 | The booker books for any profile the account may book for (family) | `actable_profile_ids('book')` | G8 default; HCQ no | Guardian rule only through profile access |

## §A. Differences between documents and code

1. D7: a 10-minute checkout hold. Not built (E9).
2. PC §7: the status model is narrower in code (E10).
3. G4 / Q-C7.1: a per-clinic payment choice. Code: pay at the clinic only (E8).
4. G6 / Q-C7.5: Clinic Staff creates bookings. Code: status only (E14).
5. PC §5 step 2 and §6: online as a separate bookable mode. Not built.
6. G11: rank by match, then soonest slot, then nearest. Code ranks by city/pin match, then name.
7. G15: a Verified level for clinics. Not built (licence-verified mark only).
8. PC §15 SEO: XML sitemap and structured data are missing. The notification matrix is in-app only (E21).
9. Addendum B: expired doctors may not take bookings. Code keeps them bookable (E17).
10. D3: configurable rules. The status windows are hard-coded (E12).
11. The C8a spec mentions a `finance.manage` permission. No migration creates it.
12. CLAUDE.md partner row and flag list: out of date (§S1).
13. Project notes said C7a-C10b were uncommitted. Git shows them in fb41184.
14. The C8a migration header says C8b posts the ledger from statements. payments-and-mobile-rules §4.2 says
    statements read the ledger. These need reconciling (Q-B20).

---

## R1. Build on, change, build new

| Component | Build on as is | Must change | Build new |
|---|---|---|---|
| Slot engine | Clinic visits; overlap across places; Asia/Kolkata | Expose the online place to booking; count held visits as taken | — |
| Booking function and trigger | Locks, limits, re-checks, `appointments_guard` | Fix the reschedule lock order; split create from confirm for prepaid (`pending_payment` + `hold_expires_at`); add a request idempotency key | — |
| `appointments` | Yes | Nullable `clinic_id`/`link_id` (or a place key) for online; `payment_mode` adds prepaid; status adds `pending_payment`. Additive only, because older apps share the database | Online session details in a separate table |
| `appointment_active()` (C7a:60) | — | Decide whether a held visit is "active". Its comment already expects "held/pending payment". It is used by the trigger, free slots, the per-day check, limits, `can_cancel`/`can_reschedule`, the admin list and flagging | — |
| Patient pages | `/book`, `/appointments` | Mode choice, payment step, join button | Checkout and payment-status pages |
| Partner pages | Appointment lists | Doctor online list; a "Today" view | Front-desk booking and blocking (Q-B13) |
| Admin | Lists, switches | Show booking audit rows | Staff cancel/reschedule with reason; contact access for flagged visits (permission + audit) |
| Notifications | In-app tables | Route every writer through one dispatcher; dedupe index | Dispatcher, preferences, quiet hours, email/SMS, reminder job |
| Background jobs | pg_cron (`rate-limits-cleanup`), Vercel cron | — | A shared leased-job foundation for hold release and reminders; choose the runner |
| Money | C8a statements | Statements must cover prepaid visits and refunds (Q-B20) | Gateway, webhook, settle, ledger, refunds, reconciliation |
| Mobile | — | Booking is a web server action, not `/api/v1` | `/api/v1` booking routes before the app books |
| Video | — | — | Provider, waiting room, consent (C9) |

## R2. One scheduling engine for clinic and online doctors?

**Yes.** Online is already "a place with `link_id` null" for schedules, fees and `dsched_conflict`, and the trigger
and `doctor_free_slots` already block a doctor's overlaps at every place. What the engine still needs:

- **Data:**
  - online appointments (a nullable clinic and link, or a place key);
  - a `mode` column;
  - online notice and buffer settings, if they should differ.
- **Concurrency:** keep the per-doctor row lock and the trigger. Fix the reschedule lock order (§S12), and add a
  concurrent test.
- **Holds:**
  - **For prepaid bookings only:** the booking is created as `pending_payment` with `hold_expires_at`. The
    default is 10 min (D7), extended while the gateway reports "pending".
  - **Expiry is checked when read:** an expired hold counts as free.
  - **Clean-up:** a leased job releases expired holds.
  - **Pay-at-clinic:** confirms immediately, as now.
- **Overlap across clinics and online:** already enforced.
- **Leave and closures:**
  - Leave applies to every place.
  - Clinic closures apply to that clinic.
  - Online has no closure concept (Q-B9).
- **Time:**
  - India only, Asia/Kolkata, no daylight saving.
  - Render times explicitly in Asia/Kolkata, because servers run in UTC.
  - Any new booking path must reuse the slot function for the notice check.
- **At 100K users** (an estimate):
  - Slot reads are bounded per doctor.
  - Bookings queue per doctor only.
  - The hot spot is the directory, which is already cached. Index the city key before listings reach the
    thousands.

## R3. The booking journey on this codebase

### Offline visit, pay at the clinic (exists, switched off)

1. **Open a page.** The patient opens a clinic or doctor page: `directory_entry` and `directory_places`, cached
   60 s.
2. **Choose a doctor.** The patient taps "Book a visit" and goes to `/book/<CLN>/<DOC>`.
   - Checks in order: sign-in, `directoryGate`, then `directory_free_slots` for 7 days.
   - If closed or not bookable, the page shows no times. A missing entry returns 404.
3. **Choose a profile and a time, then confirm.** This calls `book_clinic_appointment`, which calls
   `appointment_book_internal`:

   | Step | Error if it fails |
   |---|---|
   | Sign-in | `not_authenticated` |
   | Booking open | `booking_closed` |
   | Profile | not found |
   | Start time valid | `invalid_field:starts_at` |
   | Account lock, then limits | `rate_limited`, `limit_reached` |
   | Doctor lock, then bookable | `not_bookable` |
   | Fee unchanged | `fee_changed` |
   | Slot still free | `slot_taken` |
   | One visit per day | `already_booked` |
   | Insert (the trigger runs) | `slot_taken`, `overlaps_own` |
   | Booking reference | `reference_unavailable` |

   On success it writes the `appointment.booked` audit entry and sends the partner notice `booked`.
4. **Confirmation.** The page shows the APT-... reference. The visit is listed under `/appointments`.
5. **Reschedule or cancel.** Allowed until 120 min before the visit.
   - Errors: `too_late`, `no_change`, `already_decided`, `fee_changed`, the deadlock (§S12).
   - Each change writes an audit entry and sends a partner notice.
6. **Clinic or doctor actions.** They mark the visit checked-in, completed or no-show, or cancel it with a code.
   - Each writes an audit entry.
   - A cancel by the clinic or doctor sends the patient an in-app notice.
   - A patient cancel racing a status change: one of the two gets `already_decided`.
7. **Flagging.** A link end, clinic close, suspension or deletion request flags confirmed visits. The patient and
   the clinic get in-app notices; HCQ has no contact data.
8. **Weekly statements.** HCQ issues them: completed visits carry fees, no-shows and unmarked visits are only
   counted. Then HCQ marks them settled.

### Online consultation, prepaid (to build)

| Step | What happens | Schema area (proposed) |
|---|---|---|
| O1 | Choose doctor, mode "online", a slot | online place |
| O2 | Create `pending_payment` with a hold | `appointments` + hold fields |
| O3 | Create the gateway order; the amount comes from the database | payment orders |
| O4 | The patient pays. The verify route **and** the webhook call one settle function: signature, then owner check, then amount check | payment events |
| O5 | `confirmed`, ledger entries | ledger |
| O6 | Notices and reminders through the dispatcher | notification outbox |
| O7 | The join window opens; provider room | consult sessions |
| O8 | Completed or no-show; refund rules | refunds |

**Failures to design for:**
- the hold expires;
- payment succeeds after the hold expired and the slot was taken;
- the amount does not match;
- verify is called by a non-owner;
- the gateway is down at order time;
- the tab is closed during checkout (reconciliation);
- a duplicate webhook, or one that arrives out of order;
- a refund fails;
- a prepaid reschedule (today a reschedule is refused if the fee changed).

Every state change writes an audit entry. No health data goes into any notice, gateway note or log.

## R4. Phase plan

### How the hypothesis maps onto the code

| Hypothesis | Status today | Proposed phase |
|---|---|---|
| BK1 slot engine | Exists (C5, C7a) | — |
| BK2 offline booking and confirmation | Exists, pay at the clinic (C7a) | BP0a/BP0b |
| BK3 appointments, check-in, complete, no-show | Exists (C7a, C7b) | BP0a/BP0b |
| BK4 reschedule, cancel, refund | Reschedule and cancel exist (C7b-1); refunds missing | BP3 |
| BK5 notifications | In-app only | BP1 |
| BK6 online consultation | Missing (C9) | ~~BP4~~ **Core module, right after BP0a: `online-consultation.md` OC1–OC9** |
| BK7 earnings and settlement | Clinic statements only (C8a) | BP5 |

"Offline before online" is agreed, and the code already has that shape. **Launch assumption:** BP0b may open
pay-at-clinic booking **in-app only**, if the owner accepts launching without email or SMS. Otherwise go-live moves
to the end of BP1 (Q-B18).

### BP0a: Make what exists safe (no HCQ input needed)

- **Goal:** booking can be switched on without misleading anyone.
- **Scope:**
  - Fix the §S11 copy in en and hi.
  - Fix the doctor label (all four places) and the city rule (Q-D2, Q-D3).
  - Hide the placeholder menu items (Q-D4).
  - Add the audit allow-list migration (`appointment.%`, `clinic_lifecycle.%`, `consent.%`).
  - Fix the reschedule lock order and add a concurrency test.
  - Run the booking journey in CI.
  - Run pgTAP green.
  - Set the flag explicitly per environment and add it to `.env.example` (Q-D1).
  - Move the status windows into settings (Q-D5).
- **Non-scope:** payments, online, outbound messages.
- **Depends on:** nothing.
- **Reuses:** all of C5 to C8a.
- **New schema areas:** the audit allow-list; settings rows.
- **UI states needing designs:** none.
- **Risks:** copy drift between en and hi.
- **Regression protection:** R5 rows 1, 4, 6, 7; pgTAP 20, 22, 36-40.
- **Decisions:** Q-D1 to Q-D6.

### BP0b: Pilot switch-on, pay at the clinic

- **Goal:** take real bookings in the pilot district.
- **Scope:**
  - Front-desk booking and slot blocking, under the default answer to Q-B13 ("status only"). With a "yes" this
    becomes a full walk-in booking form.
  - Staff cancel and reschedule with a reason.
  - HCQ access to the contact details of flagged visits (new permission + audit).
  - A clinic "Today" view.
  - Then turn on the flag and the setting.
- **Non-scope:** money, online.
- **Depends on:** BP0a; answers to Q-B1 to Q-B5, Q-B10, Q-B13, Q-B14, Q-B16, Q-B17, Q-B18; the legal texts and
  the support contact.
- **Reuses:** C7 functions.
- **New schema areas:** a staff booking function; a contact-access permission.
- **UI states needing designs:** front-desk booking or blocking; admin cancel dialog; "Today" view.
- **Risks:** opening with rules HCQ has not confirmed.
- **Regression protection:** R5 rows 1-3, 7.
- **Decisions:** the listed questions.

### BP1: Notifications

- **Goal:** patients and partners hear about bookings outside the app.
- **Scope:**
  - One dispatcher: preferences, quiet hours, a unique dedupe index, no notices to oneself.
  - Move every writer into the dispatcher.
  - Email first; SMS after DLT template registration and SMS consent.
  - A reminder job on a leased-job foundation.
- **Non-scope:** push (needs the app); WhatsApp.
- **Depends on:** Q-B6.
- **Reuses:** the in-app tables; pg_cron.
- **New schema areas:** notification outbox, preferences, delivery log, job leases.
- **UI states needing designs:** preferences; email and SMS templates in en and hi.
- **Risks:** DLT lead time; no health data in any message.
- **Regression protection:** pgTAP 38.
- **Decisions:** Q-B6, Q-B19.

### BP2: Payments core

- **Goal:** take money safely, per the payments-and-mobile rules.
- **Scope:**
  - Gateway order, verify route, webhook, one settle function.
  - Ledger and reconciliation.
  - Hold → confirm → release.
  - A request idempotency key.
- **Non-scope:** a refund UI beyond the basics.
- **Depends on:** Q-B7, Q-B1, Q-B20, Q-B21.
- **Reuses:** the payments-and-mobile rules.
- **New schema areas:** payment orders, payment events, ledger entries, holds.
- **UI states needing designs:** checkout, pending, failed, success, hold expired, with an accessible countdown.
- **Risks:** RBI payment-aggregator rules; idempotency; GST and invoices.
- **Regression protection:** R5 rows 1-2, 5.
- **Decisions:** Q-B1, Q-B7, Q-B8, Q-B20, Q-B21.
- **Note:** with the Q-B1 default (pay at the clinic), the first user of payments is online consultation (BP4).

### BP3: Cancel, refund, reschedule with money

- **Goal:** changes that move money correctly.
- **Scope:**
  - Refunds linked to the original payment, with a reason.
  - Doctor or clinic cancel = full refund.
  - Prepaid reschedule.
  - Statements cover prepaid visits and refunds.
- **Non-scope:** disputes.
- **Depends on:** BP2; Q-B4, Q-B5, Q-B22.
- **Reuses:** C7b-1, C8a.
- **New schema areas:** refunds; policy settings.
- **UI states needing designs:** refund status; policy text at checkout.
- **Risks:** refund approval rules (G18).
- **Regression protection:** R5 rows 1, 5.
- **Decisions:** Q-B4, Q-B5, Q-B22.

### BP4: Online consultations (C9)

- **Goal:** book and join a video consultation.
- **Scope:**
  - The online place in the engine; prepaid only.
  - Join window, provider room.
  - Consent; the "not an emergency service" notice.
  - The doctor's online list.
- **Non-scope:** recording; chat outside a consultation; prescriptions.
- **Depends on:** BP1 (reminders), BP2, BP3 (refunds on doctor cancel); Q-B9, Q-B11.
- **Reuses:** the slot engine, fees, schedules.
- **New schema areas:** consult sessions; consent records.
- **UI states needing designs:** mode choice on `/book`, waiting room, join, reconnect, ended, doctor online list,
  all in en and hi.
- **Risks:** the vendor's data terms; clinical rules.
- **Regression protection:** R5 rows 1-3.
- **Decisions:** Q-B9, Q-B11.

### BP5: Earnings and settlement v2

- **Goal:** statements that cover prepaid money owed to partners, doctors included.
- **Scope:**
  - Statements built from the ledger.
  - Doctor statements.
  - Export.
  - Finance permission and two-person approval (G18).
- **Non-scope:** automatic bank payouts.
- **Depends on:** BP2, BP3; Q-X3, Q-B12, Q-B21.
- **Reuses:** C8a.
- **New schema areas:** statement lines from the ledger; the finance permission.
- **UI states needing designs:** partner statement detail.
- **Risks:** double counting pay-at-clinic and prepaid visits.
- **Regression protection:** R5 row 5.
- **Decisions:** Q-X3, Q-B12, Q-B21.

## R5. Regression-risk register

| # | Area | Changed by | Risk | Guard |
|---|---|---|---|---|
| 1 | `appointment_book_internal`, `appointments_guard` | BP0a, BP0b, BP2, BP4 | Last-slot race; deadlock (reschedule vs flagging) | pgTAP 36-38; a new concurrency test; one lock order (doctor row before appointment rows) |
| 2 | `appointments` columns and checks | BP2, BP4 | Deployed apps break (shared database) | Additive, nullable, defaults; never edit old migrations |
| 3 | `doctor_free_slots`, `doctor_slots_at`, `appointment_active()` | BP2, BP4 | Online or held slots leak into clinic pages; holds counted wrongly | pgTAP 34, 36 per place and per status |
| 4 | `partner_listing_reasons` | Any status rule | The directory hides or shows the wrong listings | pgTAP 20, 22, 40 |
| 5 | C8a statements | BP3, BP5 | Double counting | One item per appointment; ledger tests |
| 6 | Partner pages | BP0a | Sample and real branches drift apart | C1 guard tests; components tests |
| 7 | Web flag gating | BP0a, BP0b | A button shows while the database is closed | E2E for flag on with setting off |
| 8 | `admin_audit_page` | BP0a | The allow-list regresses | Audit viewer test |

---

## Questions and decisions

Each row gives: **ID**, the phase it blocks, the question, **why it is open**, the options with their
consequences, the **recommendation**, the **decider**, and the **default**. The default is what Flucks builds if the
question is not answered.

| ID | Blocks | Question | Why open | Options → consequence | Recommendation | Decider | Default |
|---|---|---|---|---|---|---|---|
| Q-0 | Report accuracy | Add the agency brief to the repo? | This report could only check PC summaries | (a) add it → exact checks; (b) don't → summaries stay the reference | (a). New files in `docs/` need your OK | You | (b) |
| Q-B1 | BP0b, BP2 | When do patients pay for clinic visits and online consults? (Q-C7.1) | Code is pay-at-clinic only; G4 wants a per-clinic choice | (a) pay at clinic → launch now, no refunds; (b) prepaid → wait for BP2; (c) per clinic → both | (a) for the pilot; online prepaid | HCQ | (a); online prepaid |
| Q-B2 | BP0b | Slot length and patients per slot (Q-C5.4) | Placeholder settings | (a) per doctor, default 15 min, one patient → as built; (b) fixed for all → less flexible | (a) | HCQ | (a) |
| Q-B3 | BP0b | Who sets a doctor's clinic timings? (Q-C5.1) | Built as the default, not confirmed | (a) clinic proposes, doctor accepts, within clinic hours → as built; (b) doctor proposes too → small change; (c) clinic edits alone → doctor loses control | (a) | HCQ | (a) |
| Q-B4 | BP0b, BP3 | Cancel and reschedule notice; who may cancel; refunds when the doctor or clinic cancels a paid visit (Q-C7.3) | 120 min placeholder | (a) HCQ base rule, clinics cannot loosen it → simple; (b) per clinic → more settings | (a), 120 min; full refund when prepaid | HCQ | (a) |
| Q-B5 | BP0b, BP3 | No-show: fee or limits? | Not in PC (brief not read) | (a) record only → no friction; (b) fee → needs prepay; (c) block after N → support load | (a) | HCQ | (a) |
| Q-B6 | BP1 | Which channels and vendors? (Q-C7.6) | In-app only today | (a) email now, SMS after DLT → fastest; (b) SMS only → waits for DLT; (c) WhatsApp → vendor and template approval | (a); start DLT now | HCQ (vendor, DLT); you (technical) | In-app only until answered |
| Q-B7 | BP2 | Which gateway, and who opens the merchant account? (Q-C8.4) | No gateway chosen | Razorpay / Cashfree / PayU → similar fees; compare webhooks, settlement and support | HCQ opens it; Flucks compares the three on webhooks, split settlement and fees | HCQ | **None: BP2 waits for a reply** |
| Q-B8 | BP2 | How long is a hold while paying? (D7) | D7 says 10 min | 5 min → more failed payments; 10 min → balanced; 15 min → slots blocked longer | 10 min, extended while pending | You | 10 min |
| Q-B9 | BP4 | Video provider, recording, consult length, online days off (Q-C9.1) | No vendor; D15 says no recording | Vendor A/B/C from a shortlist Flucks will send → cost and data terms differ | No recording; choose from the shortlist | HCQ | **None: BP4 waits** |
| Q-B10 | BP0b | What may clinic staff and doctors see about a patient? (Q-C7.2) | Code: full name; phone from booking until 7 days after the visit | (a) as built → staff can call; (b) first name + initial → calls go through HCQ; (c) reference only → no direct contact | (a), never the reason or symptoms | HCQ | (a) |
| Q-B11 | BP4 | Telemedicine eligibility and consent wording (Q-C9.2) | Legal | Adviser text → required | HCQ's adviser | HCQ | **None: BP4 waits** |
| Q-B12 | BP5 | Platform fee per visit type, and who owes whom (C8a, List 2 #36) | 10 % placeholder | (a) one rate → simple; (b) per type → more settings | (a) until agreed | HCQ | 10 % placeholder |
| Q-B13 | BP0b | May front-desk staff book or block slots for walk-ins? (Q-C7.5, G6) | Code: status only | (a) status only → walk-ins can clash with online bookings; (b) book walk-ins → new form; (c) block slots only → fewer clashes, no patient record | (b) at their own clinic | HCQ | (a) |
| Q-B14 | BP0b | Future visits when a doctor is unlinked or suspended, or a clinic paused or closed (Q-C7.8, G17) | Code flags, never cancels; HCQ cannot see contact details | (a) flag, then HCQ contacts → needs contact access (BP0b); (b) auto-cancel → harsh for patients | (a) | HCQ | (a) |
| Q-B15 | BP0b | How do the four booking switches combine? | Global, doctor, clinic pause, visits switch | (a) all must be "on" → as built; (b) simplify → loses control | (a), explained in partner copy | You | (a) |
| Q-B16 | BP0b | Children booked from a guardian's account, no own login? (Q-C7.7, G8) | Profile access exists | (a) yes → as built; (b) own login at 13+ → new rules | (a) | HCQ | (a) |
| Q-B17 | BP0b | Must an expired or revoked Verified doctor stop taking bookings? (Addendum B) | Code: badge drops, bookings continue | (a) keep bookable as Registered → no disruption; (b) stop bookings → visits flagged | (a); Addendum B's "expired" read as credential expiry | HCQ | (a) |
| Q-B18 | BP0b | Launch clinic booking with in-app notices only? | No email or SMS yet | (a) yes → earlier pilot; (b) wait for BP1 → better experience | (b) if BP1 email is quick, else (a) | You | (b) |
| Q-B19 | BP1 | How long is a visit's patient-name and phone snapshot kept, and which phone is used? | Kept forever; falls back to the sign-in phone | (a) keep for the legal period, booking phone only → clean; (b) as built | (a) | HCQ (retention), you (source) | As built |
| Q-B20 | BP2, BP5 | Statements from the ledger, or the ledger from statements? | The C8a header and the payments rules disagree | (a) statements read the ledger (rules §4.2) → one truth; (b) as the C8a header says | (a) | You | (a) |
| Q-B21 | BP2, BP5 | Who receives a prepaid clinic-visit fee, how is it split, and how are GST and invoices handled? | Not decided | (a) HCQ collects all, pays out weekly (Q-X1) → as decided for HCQ; (b) split settlement → gateway feature | (a); GST per HCQ's adviser | HCQ | (a) |
| Q-B22 | BP3 | Who approves refunds? (G18) | Not decided | (a) one finance user with a reason → fast; (b) two people over an amount → safer | (b) over a set amount | HCQ | (a) |
| Q-X3 | BP5 | Admin roles for finance and support (clinic-discovery Q-X3) | Default "later" | Add finance and support roles now or later | Add them with BP2 | You (technical) + HCQ | Later |
| Q-D1 | BP0a | Which environments have `FLAG_CLINIC_BOOKING=true`? | It is on locally (`apps/web/.env`); deployed environments were not read | (a) off everywhere until BP0b → no false buttons; (b) keep as is | (a); add it to `.env.example` | You | (a) |
| Q-D2 | BP0a | Show the doctor's mode in the label everywhere? | Four places, mode only for online-only | (a) "Doctor · Online and at a clinic" from `consult_mode` → accurate; (b) rename the type only | (a) | You | (a) |
| Q-D3 | BP0a | Public doctor location | Registration city shown | (a) show linked clinics' cities, and the registration city only when there are none → accurate; (b) label it "Registered address" | (a) | You | (a) |
| Q-D4 | BP0a | Placeholder menu items for real accounts | §S9 | (a) hide until built → honest; (b) keep "coming soon" | (a); Fees is already on Availability | You | (a) |
| Q-D5 | BP0a | Move the status windows into settings? (D3) | Hard-coded (E12) | (a) yes → HCQ can tune them; (b) no | (a) | You | (a) |
| Q-D6 | BP2 | Add a declarative EXCLUDE backstop (stored `occupied` range + `btree_gist`)? | The trigger already guards | (a) add it with holds in BP2 → a second guard at the schema level; (b) rely on the trigger | (a), together with holds | You | (b) |

**Decisions for you:** Q-0, Q-B8, Q-B15, Q-B18, Q-B20, Q-X3 (technical part), Q-D1 to Q-D6, the technical part of
Q-B6 and Q-B19, and the phase order (R4).

### For HCQ Care (paste-ready)

> **A-CureXpress: clinic booking — our understanding and your decisions**
>
> **We understand that:**
> 1. Clinics, doctors, their links, timings and fees are built. Patients can book a clinic visit and pay at the
>    clinic. This is built but switched off until you approve the rules below.
> 2. The system refuses two bookings for the same doctor at the same time, at any clinic.
> 3. A doctor sets their own fee within limits you set; a clinic cannot add a charge.
> 4. If a doctor leaves a clinic, is suspended, or a clinic closes, booked patients are flagged and see a message
>    in the app. Nothing is cancelled. Today HCQ staff cannot see these patients' contact details; we plan to
>    add that.
> 5. Today the app sends messages only inside the app: no email, SMS or reminders yet.
> 6. Online consultations and online payment are not built yet.
>
> **A. If you agree with our suggestion in brackets, no reply is needed.**
> 1. (Q-B1 / Q-C7.1) When do patients pay? [At the clinic for the pilot; online consultations will be paid in advance]
> 2. (Q-B2 / Q-C5.4) Appointment length and patients per slot? [Each doctor chooses; 15 minutes and one patient to start]
> 3. (Q-B3 / Q-C5.1) Who sets a doctor's timings at a clinic? [The clinic proposes, the doctor accepts, within clinic hours]
> 4. (Q-B4 / Q-C7.3) Cancellation and reschedule? [Patients can change or cancel up to 2 hours before; once visits are paid online, a doctor or clinic cancellation is fully refunded]
> 5. (Q-B5) What happens after a no-show? [Recorded only]
> 6. (Q-B10 / Q-C7.2) What may clinic staff and doctors see about a patient? [Name and phone, from booking until 7 days after the visit; never the reason or symptoms]
> 7. (Q-B12 / List 2 #36) Platform fee? [10 % placeholder until agreed; the clinic owes it on completed pay-at-clinic visits]
> 8. (Q-B13 / Q-C7.5) May front-desk staff book walk-in patients? [Until you reply: no; front desk marks arrival and outcomes only. We suggest yes, at their own clinic]
> 9. (Q-B14 / Q-C7.8) Future bookings when a doctor or clinic stops? [They are flagged; HCQ contacts each patient to offer another time or doctor]
> 10. (Q-B16 / Q-C7.7) Children are booked from a parent's or guardian's account? [Yes]
> 11. (Q-B17) When a doctor's "A-CureXpress Verified" status expires, may they still take bookings as a Registered Doctor? [Yes]
> 12. (Q-B19) How long must booking contact details be kept? [For the legal period your adviser sets]
> 13. (Q-B22 / G18) Who approves refunds? [One finance user with a reason, two people above an amount you set]
>
> **B. We need your reply before we can build these parts.**
> 14. (Q-B6 / Q-C7.6) Which messages should patients and clinics get? We suggest email now, and SMS once DLT
>     registration is done (please start DLT registration now). Until you reply, messages stay in the app.
> 15. (Q-B7 / Q-C8.4) Which payment provider, and will HCQ open the merchant account? We will send a comparison.
> 16. (Q-B9 / Q-C9.1) Which video provider? We will send a shortlist. Consultations will never be recorded.
> 17. (Q-B11 / Q-C9.2) Please confirm the telemedicine rules and consent wording with your adviser.
> 18. (Q-B21) For paid online visits: confirm that HCQ collects every payment and pays partners weekly, and how
>     GST and invoices should be handled (your adviser).
> 19. Please send the support email and phone, registered office, CIN, GSTIN and the legal texts. They are needed
>     before any launch.

## Out of scope and design needs

**Out of scope:** medicines, stock, prescriptions and orders. The UI standard stays: new real-data states use
existing components.

**States with no design reference (send to Stitch, in en and hi):**
- **Patient booking (BP0b):**
  - mode choice on `/book`;
  - hold-expired;
  - checkout pending, failed and success.
- **Partner and admin screens (BP0b):**
  - clinic "Today" view;
  - front-desk booking or blocking;
  - admin cancel/reschedule dialog;
  - flagged-visit contact view.
- **Money and messages (BP1, BP2, BP3, BP5):**
  - refund status;
  - notification preferences;
  - email and SMS templates;
  - partner statement detail.
- **Online consultations (BP4):**
  - waiting room;
  - join, reconnect and ended;
  - the doctor's online list.

**Accessibility notes:**
- The hold countdown must be announced and extendable.
- Timeouts must warn the user before they expire.

## Review log

| Date | Reviewers | Findings | Resolution |
|---|---|---|---|
| 2026-12-25 | Goldfish (EGM synthesizer): codebase-details ×2, implementation-readiness, comprehension, zoom-out, structural/style. Design lens folded into readiness and zoom-out | 4 critical, 17 major, ~30 minor | **All critical** fixed after re-checking the code: schedule ownership (C5a:526,551), the doctor label (`guard.ts:120`, `types.ts:44-47`, `workspace-switcher.tsx`), the double-booking trigger (C7a:63-96) and the HCQ text defaults. **All major** fixed: the local flag in `apps/web/.env`, the slot read not raising, audit coverage and the viewer allow-list defect, settlement facts, the lock-order deadlock, phase renaming BK→BP with a mapping, BP0 split, per-phase fields, status events, privacy windows, hold and money gaps, the Notifications page, missing copy, background jobs, mobile, failure cases, codes key, complete questions table. **Minor** fixed where they change meaning (citations, migration count, statuses, idempotency, settled guard, inert policies); layout items applied |
