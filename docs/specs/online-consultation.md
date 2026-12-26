# Online consultation: the core module, end to end

Status: **revision 3.1, umbrella spec, for owner approval. No code
before approval** (CLAUDE.md workflow rule) · Date: 2026-12-25 · Author: Claude for Flucks · Review log: §22.

Owner direction (2026-12-25): "online consult is the heart of this application." This umbrella spec fixes the
journeys, rules, data shape, phases and gates. Each phase then gets its own EGM design doc with full DDL,
signatures and tests (§12). Tables of functions and migrations here are **indicative; the phase doc is
authoritative**.

Online consultation follows BP0a directly (the order in SR R4, `clinic-doctor-booking-status.md:783`).

**Precedence.** `docs/ACureXpress_Product_Context.md` ("PC"), `docs/specs/payments-and-mobile-rules.md` ("PMR"),
`docs/SUPABASE.md` and CLAUDE.md win over this spec until the project lead applies §20. The owner accepted every
§20 row on 2026-12-25; rows 1, 2 and 4 are conditions of approval for the lead (if not applied, OC1a cannot ship
as designed).

## 0. Plain words

| Term | Meaning here |
|---|---|
| HCQ / Flucks | HCQ Care Private Limited (the company) / the team building the platform |
| PC, PMR, SR | Product Context; payments-and-mobile rules; the clinic/doctor booking status report (`clinic-doctor-booking-status.md`) |
| D-n, G-n | PC §22 decisions / PC §23 working defaults. C5a, C7a, BP0a… are earlier build phases (each has a spec in `docs/specs/`) |
| Consultation | A booked, prepaid, time-boxed video or audio call between a patient and a registered doctor: an `appointments` row with `mode = 'online'` |
| Online place | The doctor's online schedule and fee: rows with `link_id is null` in `doctor_schedule_versions` and `doctor_fees` (C5a/C5b) |
| Hold | The consultation row itself in status `pending_payment`, reserving the doctor's time until `hold_expires_at`. A hold occupies time **until a status change ends it** (§6.1) |
| Occupied | Rows in status `confirmed`, `checked_in`, `in_session` or `pending_payment` (§6.1) |
| Settle | The one database function that turns a paid hold into a confirmed consultation (PMR §4.3 step 4) |
| Session record | Who was connected to the video room, and when. Never the audio or video. Built from **vendor events** (signed join/leave messages from the video vendor) |
| Join window | When Join works: from `online_join_before_minutes` before `starts_at` to the tail end, `ends_at` + the tail fixed when the window opens (§6.3) |
| Grace | How late after `starts_at` the doctor may join before it counts as a doctor no-show |
| Notice | The minimum time before `starts_at` that a slot can still be booked (`appointment_min_notice_minutes`, as for clinic visits) |
| Kill switch | `admin_stop_doctor_consultations`: HCQ stops one doctor's consultations and starts the G17 refund-or-rebook flow (§6.4) |
| Incident switch | An HCQ setting that marks a video vendor outage window; outcomes in it become `technical` (§7) |
| Fails closed | When a check cannot be made, the answer is "no" (no booking, no money moved against anyone) |
| Backstop | A database constraint that catches a mistake the main logic should already prevent |
| Walking skeleton | The thinnest end-to-end version that really works (book → pay → join → outcome) |
| TPG | India's Telemedicine Practice Guidelines (2020, as amended). HCQ's adviser confirms what applies (PC §14, §6) |
| DLT | India's registration system for SMS templates, required before SMS reminders |
| OC-D / OQ / R | This spec's decisions / open questions / risks |

## 1. Why

- PC §2: the platform "helps independent doctors offer online consultations". PC §6 makes online-only doctors a
  first-class path. PC §7 makes online a **separate choice** next to clinic visits.
- Tier-2 and tier-3 patients (the pilot market) often live far from a specialist; a call removes the trip.
- Doctors already save an online week and fee (C5a, C5b), and public pages show them. Nothing books against them,
  and `/consult` itself is still a "Coming soon" stub (`apps/web/src/config/stub-pages.ts:17`).

**Success (staging, then the pilot):**
- A patient books, pays (test mode on staging), joins and completes a call on the reference device: Android 10,
  3 GB RAM, Chrome, 1 Mbps down, 150 ms round trip.
- Join success ≥ 95 % of booked calls where both sides tapped Join; median tap-to-connected ≤ 10 s. Source: the
  `consult_join` call time and the vendor's peer-joined event, in an OC2 report.
- Every rupee is in the ledger; reconciliation shows zero unexplained differences per day.
- Doctors' earnings are in the ledger and reconcile; payout through an audited two-person manual action (OC6) until
  OC8 automates it.
- No health data outside the treating doctor and the patient (D8), checked by RLS deny tests.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Book an online consultation from the doctor page, `/consult`, Home and search, in en and hi.
2. Prepaid checkout on a shared, module-neutral payments core (PAY1): hold → pay → settle → confirm, with release.
3. A call that works on weak networks: device check, waiting room, reconnect, one-tap audio, connection status.
4. A clinically safe frame: TPG consent, identity check (guardian for minors), the doctor's registration shown, an
   emergency notice, records for both parties only.
5. After the call: summary, follow-up advice, receipt, feedback; a prescription only when `onlinePrescribing` is on.
6. Money right in every outcome (§7).
7. Web first; the Android app later over `/api/v1` (PMR §5) with the same rules.

**Non-goals (this module)**
- Recording or transcribing calls (PC §26, D15). Never. In-house video (PC §26).
- **Prepaid clinic visits**: a separate spec (owner); the handoff is §17.
- Chat outside a consultation (G9). In-call chat: OQ-11.
- AI triage (`aiConsultant`). Medicine ordering (`medicineSales`).
- Clinic-branded online consultations and clinic-configured online availability (PC §5; OQ-9).
- PC §6 one-off online exceptions and holidays beyond the existing C5a leave: later phase (OQ-17).
- Separate video and audio fees (OQ-11). Staff access to health records (§10).

**Anti-goals**
- A Book, Pay or Join button that the server would refuse.
- Health data in notifications, Razorpay notes or receipts, logs, analytics or error messages.
- A patient charged for a call that did not happen through no fault of theirs, without an automatic refund.
- Two bookings on one doctor's time across online and clinic places, including holds (D7).
- Weak evidence moving money against anyone; a doctor's button deciding money without evidence (§7).
- Breaking the web, partner or admin builds already deployed on the shared database.

## 3. What exists today

| Piece | Where | State |
|---|---|---|
| Consult mode `online` / `at_clinic` / `both` | `partner_applications.type_details.consult_mode`; changed through a staff-reviewed C3b-2 request (`20261212100100_c3b2_doctor_changes.sql:28,183-185`) | Real. Missing mode = both in `dsched_mode_ok` (c5a:156) but not in `directory_online_doctors` (l1_nearest:71); OC1a makes the directory treat missing as both too |
| Online week and fee | `doctor_schedule_versions`, `doctor_fees` (`link_id is null`), `save_doctor_online_schedule` (C5a/C5b) | Real |
| Slot engine | `doctor_free_slots`, `doctor_slots_at`, `doctor_place_unavailable` handle `p_link is null` (c5b:98,160; c7a:103-162,213-225); doctor preview `my_doctor_slots` | Real for online; **no public or patient read** |
| Overlap guard | `appointments_guard` (live body `20261225120000_bp0a_locks_and_windows.sql:28-56`; the overlap condition at :40 checks only rows *entering* an occupying status) + `appointment_active()` (c7a:55-61) | Only `confirmed`/`checked_in` occupy |
| Booking core | `appointment_book_internal` (`20261212170100_c7b2_notices.sql:184`); always notifies "booked" (:282) | Clinic, `pay_at_clinic` |
| `appointments` | c7a: `clinic_id`, `link_id` not null; `fee_paise integer`; `payment_mode in ('pay_at_clinic')`; `cancelled_side`/`cancel_code` only when cancelled (c7a:33,39); `rescheduled` (c7b1); `attention_at` | Clinic only |
| Public online doctors | `directory_online_doctors` (l1_nearest:51-86) | Shown, not bookable |
| Admin switches | `admin_set_clinic_booking_open` (C7a, c7a:625-654), `admin_set_doctor_booking` (C3b-1, c3b1:225-247), `admin_doctor_booking_state` (BP0a, bp0a_reads:386-435) | Real; patterns reused |
| `booking_enabled` | auto-off on every approved C3b-2 change except mode (c3b2:722-727) | Real; **must not gate Join** (§6.4) |
| Web pieces | Home `join_call`, `PaymentPendingItem.holdExpiresAt`, `SlotHoldTimer`, Needs-attention "Complete payment" | Built, dev fixtures only |
| Partner pieces | `ConsultationsView`, `JoinButton`, `ConsultModeChip`; "Consultations" lists clinic visits today. Two `ConsultMode` types exist (`portal/types.ts:6` application mode; `portal/data/types.ts:341` sample view model): online uses the first | Partly placeholders |
| Entry points (kept, BP0a OWN-8) | Bottom tab Consult, hero online slide and chip, quick action, category tile, promo band, footer link and `footer.disclaimerConsult`, sitemap `/consult`, how-it-works step, signed-in Consult button, `upNext.onlineHint`, consult banner, `directory.onlineTitle`, `directory.home.onlineTitleDoctors`, `directory.places.onlineNote`, partner "Consultations" | Link to `/consult` (a stub) or doctor pages |
| Agreement | `doctor_profiles.agreement_file_id` (c3b2:17), part of `doctor_verifications` (the Verified badge); no "current" notion | Real, not a booking gate |
| Payout details, payments, ledger, webhooks | PMR §4 | **Not built**; no payout table |
| Notifications | In-app tables (C7b-2); `partner_notification_kind` is an enum (`20261212170000_c7b2_enums.sql`) | No outbox, dispatcher, email, SMS or push |
| Jobs | Vercel cron with `CRON_SECRET` (`apps/web/src/app/api/cron/auth-cleanup/route.ts`); a pg_cron attempt (`20261123113135_foundation.sql:254-262`) | No lease table |
| Mobile, `/api/v1` | — | **None exist** |

## 4. Decisions

### 4.1 PC decisions (§22) followed

| Ref | Decision |
|---|---|
| D0 | Regulated features are built behind flags; legal approvals do not block development |
| D7 | One doctor, one time, across places and modes; buffer configurable; hold 10 min, extended while payment is pending |
| D8 | Health records visible only to the treating doctor and the patient; wider sharing needs recorded consent |
| D15 | Third-party video SDK; no recording; usage cost listed |

### 4.2 PC working defaults (§23) relied on (HCQ may change them; each is a setting)

| Ref | Default used | Where |
|---|---|---|
| G1 | Prescriptions in the platform; allowed classes per consultation type are an HCQ setting; behind `onlinePrescribing` | OC7 |
| G4 | Online consultations prepaid | everywhere |
| G7 | Doctor cancels: full refund + rebooking offer | §6.2, §5.2 D8 |
| G8 | Family members bookable; a child via a guardian account | §5.1 P4 |
| G9 | Video and audio first; chat only inside a consultation; no recording | §9 |
| G10 | Doctor sets the fee within HCQ limits; platform charge a separate line | §5.1 P7 |
| G17 | Doctor suspended or expired: staff alerted per booking; patient offered another doctor or a full refund | §6.4 |

### 4.3 Owner decisions (2026-12-25)

| ID | Decision |
|---|---|
| OC-D1 | `/consult` and every entry point are **always-on information pages**: what online consultation is, how it works, doctors who consult online, fees. The gates (§4.5) control **new Book**, and **Pay** for holds made while open. **Join and refunds for paid consultations are never gated.** No exception to "flag-off UI is hidden" is needed |
| OC-D7 | Completion and no-show come from **vendor events**. A doctor's action stands only when the evidence agrees (§7) |
| OC-D8 | **Payment model.** Online consultations are always prepaid. Pay at the clinic is only for in-person visits: **the clinic allows it; a doctor may only narrow it** for their own visits at that clinic. Until the prepaid-clinic-visit spec ships, clinic visits stay pay-at-the-clinic only and OC1 does not change them. Existing clinics and links start as allowed and **stay allowed** until the clinic (or, later, the doctor) changes it. Doctor narrowing is offered only once online payment for clinic visits is live. Copy strings: BP0a OWN-9 (amended 2026-12-25 to this rule) |
| OC-D9 | Present-tense "Pay securely online" copy is accepted during in-house development; §15 checks copy against live state (copy-by-state table §15.1) |
| OC-D11 | **Split the first phase** into three design docs: **OC1a** (mode, occupancy, readers, predicates, slot read, hold and release, `/consult` information page), **PAY1** (module-neutral payments core, shared with prepaid visits and medicine orders), **OC1b** (checkout, cancel, the booking UI) |
| OC-D12 | **`btree_gist` is approved** (already in PC §24's stack): OC1a adds an `EXCLUDE` backstop on doctor time over the occupying statuses (§6.1) |
| OC-D13 | A doctor may **pause online consultations** alone (`doctor_profiles.online_paused`, audited). It stops new bookings only; paid calls stay, and the doctor may cancel them with a full refund (G7) |
| OC-D14 | **The staging switch stays closed until OC2** (the first real call works). OC1a/OC1b/PAY1 run in local and CI journeys only |
| OC-D15 | **A hold is the appointment row** in `pending_payment`, not a separate `slot_holds` table (deviation from SUPABASE.md §10 and PMR §4.3's hold step; §20 row 4 for the lead) |

### 4.4 Design decisions (this spec)

| ID | Decision | Why |
|---|---|---|
| OC-D2 | **Gate layers.** The env flag `onlineConsultation` (`FLAG_ONLINE_CONSULTATION`, default false) is checked by the **apps** (routes and server actions → `feature_off`). The database switch `online_consultation_open` (audited, staff-only) is checked by the **database** through `online_booking_open()` (mirrors `booking_open()`, bp0a_reads:77-86) → `booking_closed`. Production keeps the switch at 0 until §15, so the database refuses whatever a build's flag says. Mobile reads "flag AND switch" from a server route in OC9 | Postgres cannot read env flags; this is the pattern clinic booking already uses |
| OC-D3 | One `appointments` table with `mode` (`clinic` default, `online`); `clinic_id`/`link_id` null exactly when online | One slot engine, one overlap rule, one patient list |
| OC-D4 | Consultation length = the online `slot_minutes` (10-60) | Uses what doctors already set |
| OC-D5 | Video by default; audio on either side's choice; a **mode timeline** is stored (TPG prescribing) | Weak networks; TPG |
| OC-D6 | Two predicates, one fact list (§8.1): `online_bookable(doctor)` for **new bookings**, `consult_can_run(appointment)` for **paid consultations**. No separate `online_enabled` column | One place to read each rule |
| OC-D10 | The hold is taken at **Review** (P7), not when a time is picked | Consent and review do not eat the hold |
| OC-D16 | **Weak evidence moves money only toward the patient.** A tapped Join with no connected interval is `technical`, never a patient no-show | Weak 4G is common in the pilot market |
| OC-D17 | **Terms are snapshotted at booking:** each row stores `policy_id` → a versioned `consult_policies` row with the cancellation, refund and no-show settings that applied when the patient agreed | Changing a setting never changes a paid patient's terms |

### 4.5 Gates: what each actor sees

| Flag | Switch | New Book | Pay a live hold | Join / refund a paid consultation |
|---|---|---|---|---|
| off | any | hidden; route `feature_off` | refused (`feature_off`); the hold expires | **allowed** |
| on | off | hidden; database `booking_closed` | allowed until the hold expires | **allowed** |
| on | on | shown where `online_bookable` | allowed | **allowed** |

Per environment: local and CI flag on, switch through the audited admin action; staging switch closed until OC2
(OC-D14); production flag off and switch 0 until §15.

## 5. Journeys

### 5.1 Patient

| # | Step | Screen | System | Phase |
|---|---|---|---|---|
| P1 | Discover | Home, `/consult` information page, doctor page, search with an "Online" filter | `directory_online_doctors`; Book only when `online_bookable` | OC1a (page), OC1b (filter) |
| P2 | Choose | Doctor page: speciality, badge (rules unchanged), registration number and council, languages, online fee, next free times | `directory_online_slots` | OC1a |
| P3 | Pick a time | `/consult/book/<DOC>`; `/consult/book` is added to `PRIVATE_PREFIXES` (`apps/web/src/security/route-class.ts`) as a prefix, so `/consult` stays public | IST; occupied and unswept-expired times hidden | OC1b |
| P4 | Who it is for | Profile picker (self or family; a minor only from the guardian's account, G8) | Same profile rules as clinic booking | OC1b |
| P5 | Before the call (optional) | Reason and documents | Drafts keyed to the request key; visible to the doctor after settle; purged after the late-capture window | OC5 (OC1 skips it) |
| P6 | Consent | TPG teleconsultation consent (adviser wording, OQ-2), versioned, en and hi | `consult_consent_texts`, `consult_consents`; booking refuses `consent_required` | OC1b |
| P7 | Review | Doctor, time, "Online consultation", fee, platform charge (if any), total, the cancellation and refund terms | **Hold taken here**; amounts and `policy_id` snapshotted | OC1b |
| P8 | Pay | "Pay {total} securely online" → Razorpay Checkout, timeout = the hold's remaining time | PAY1: order → verify + webhook → settle | OC1b |
| P9 | Confirmed | "Paid {total} online · Ref APT-…", add to calendar | Outbox notice (no health data) | OC1b |
| P10 | Reminders | 24 h and 15 min before | Dispatcher; links open the appointment page, never a room | OC3 |
| P11 | Waiting room | `/appointments/<id>/join`: device check; emergency notice; "The doctor will join shortly" | `consult_can_run` (§6.4); vendor token minted on tap | OC2 |
| P12 | Call | Video or audio; status; reconnect; switch to audio | Vendor SDK; events to `consult_events` | OC2 |
| P13 | After | Summary, follow-up, prescription (flag), receipt, feedback | Records: patient + treating doctor only | OC4, OC7 |
| P14 | Follow-up | "Book a follow-up" | Normal booking; pricing OQ-6 | OC4 |
| P15 | Changes | Cancel (bands §6.3), reschedule (§6.5), report a problem | Support ticket; one record shared with consent | OC1b (cancel), OC6 |

Until OC2, Home's Up next shows an online consultation with **"View details"**, never Join (a test asserts it).

### 5.2 Doctor

| # | Step | System | Phase |
|---|---|---|---|
| D1 | Offer online: mode via C3b-2 (staff-reviewed); online week, slot length, fee (C5a/C5b) | Exists | — |
| D2 | Readiness on "Consultations": blocking reasons from `online_bookable`; non-blocking hints (agreement on file, payout details) | §8.1 | OC1b |
| D3 | Upcoming consultations: time, patient name (or "Patient" during a deletion request), phone for 7 days, reference, as `appointment_partner_rows` gives clinic visits. No age (not returned today). Intake on open, logged (§10) | New doctor online list | OC1b (list), OC5 (intake) |
| D4 | Pause online (OC-D13) | `set_my_online_paused`, audited | OC1b |
| D5 | Join; identity step (name, age asked on the call, guardian present for a minor) | `consult_identity` (§11.1) | OC2 |
| D6 | During: private working notes; shared summary and follow-up | Append-only after signing | OC4 (in the pilot) |
| D7 | Prescribe (flag): classes from the server-computed `prescribing_basis` (mode timeline, first or follow-up) | OC7 |
| D8 | Cancel with a code → full refund + rebooking offer (G7) | `cancel_online_consultation` (doctor side) | OC1b |
| D9 | After the call: "Referred to an in-person visit", "Report a problem". (No "patient did not join" button: evidence decides, §7) | OC2 |
| D10 | Earnings: ledger lines, pending for a dispute window, then payable | OC8 (manual payout OC6) |

### 5.3 HCQ staff

- `admin_set_online_consultation_open` (mirrors `admin_set_clinic_booking_open`: `settings.manage` via
  `staff_require`, audit `staff.setting_changed` with field `online_consultation_open`, a read function, page
  `/consultations/settings`, behind the existing AAL2 gate).
- The doctor booking switch (new bookings only); the **kill switch** (§6.4); the **incident switch** (§7).
- Consultation list (reference, doctor, time, status, payment state). No intake, notes or prescriptions.
- Queues (OC6; until then rows stay `confirmed` with a staff alert and an admin SQL report): amount mismatches,
  short connections, contradicted doctor actions, refund failures, past-start rows with no outcome.
- Manual refunds and payouts need two people (PMR §4.6). Automatic refunds from §6-§7 rules do not.
- Audit viewer: `consultation.%`, `payment.%`, `refund.%` prefixes; `audit_metadata_visible` allows the keys
  `side`, `request_id`, `job`, `field`; patient actors masked (BP0a OD-12).

### 5.4 Failure cases (each has a test row, §13)

1. Hold expires before payment → the release step cancels it (`hold_expired`); time free; no charge.
2. Payment captured after the hold expired (only `hold_expired`): if every re-take guard passes under the doctor
   lock (§6.2), the row returns to `confirmed`; otherwise an automatic full refund and other times offered. A
   payment against any other cancellation is refunded.
3. Two tabs or devices → one live order per hold; a second capture is refunded automatically.
4. Amount mismatch → not settled; staff alert.
5. Verify called by someone else → refused (owner check).
6. Webhook duplicated, late or out of order → idempotent; an older event never overwrites a newer state.
7. Gateway down at order time → "Try again"; the hold is not extended.
8. A declined card (`payment.failed`) → the hold stays; the patient may retry until it expires. Only expiry or an
   order-level terminal state from reconciliation ends a hold.
9. Tab closed during checkout → reconciliation settles or the hold expires.
10. Doctor suspended or kill switch → G17: paid consultations refunded or rebooked; Join
    refused for that doctor. A routine `booking_enabled` change never does this.
11. Network drops mid-call → reconnect within the window; audio fallback; every interval kept.
12. Neither side connects → `cancelled` (`no_one_joined`), full refund.
13. Only one side connects; short overlap; vendor outage → §7.
14. Overlapping bookings (online vs online, online vs clinic, hold vs clinic) → refused (guard + EXCLUDE).
15. A refund fails at Razorpay → retried with the same idempotency key; staff alerted.
16. No camera or permission denied → audio-only explained.
17. Doctor changes the online week, adds leave or changes mode after a payment → the paid row stays valid (§6.6).

## 6. States and time rules

### 6.1 Occupancy (status only)

- One **immutable** function `appointment_occupies(status)`: true for `confirmed`, `checked_in`, `in_session`,
  `pending_payment`. A hold occupies time until a status change ends it; nothing reads the clock to decide
  occupancy.
- **Expiry is a real status change** `pending_payment → cancelled (hold_expired)`, done under the doctor lock and
  compared with `clock_timestamp()` read **after** taking the lock. It runs in the release job (about every minute),
  at the start of any booking for that doctor, and at the start of settle and of `extend_consultation_hold`.
- The guard uses `appointment_occupies` for its entry rule; online rows entering `confirmed` also require a paid
  order (§6.2). `appointment_active()` stays for its existing callers; each call site is listed in OC1a and
  re-checked by the prepaid-visit spec.
- The partial index becomes `where status in (the four statuses)`, and **`EXCLUDE using gist (doctor_id with =,
  tstzrange(starts_at, ends_at) with &&) where (status in (…))`** is added as the backstop (OC-D12), with
  `btree_gist`.
- `doctor_free_slots` / `doctor_slots_at` use the same rule for **every** place. Public reads may also hide holds
  past `hold_expires_at` that are not yet swept (display only).
- Cost: an expired hold blocks its time until the next sweep (at most about a minute). That errs toward lost
  availability, never toward double booking.

### 6.2 Statuses, codes and transitions

New statuses: `pending_payment`, `in_session`. New `cancel_code` values: `hold_expired`, `payment_failed`
(order-level terminal only), `no_one_joined`, `technical`. New `cancelled_side`: `system`. New `payment_mode`:
`prepaid`. New columns (§12.1): `mode`, `hold_expires_at`, `platform_charge_paise`, `total_paise`, `request_key`,
`policy_id`, `no_show_side` (`patient`/`doctor`, set if and only if status = `no_show`), `rescheduled_from`,
`referred_in_person`. Job transitions set `status_changed_by` null and record the job name in the audit entry.

**Guard rule:** an online row may enter `confirmed` only if a `paid` order exists for it or for the first row of
its `rescheduled_from` chain. That makes "settle only" enforceable. Until OC6 ships `reschedule_online_consultation`, a `technical` row offers the full refund only.

| From | To | Actor | Guard | Money | Notification |
|---|---|---|---|---|---|
| — | pending_payment | patient | app flag; `online_booking_open()`; `online_bookable`; consent; time free; limits | none | none |
| pending_payment | confirmed | settle | paid amount = order amount; under the doctor lock, time free | capture → patient clearing (PAY1) | patient + doctor: booked |
| pending_payment | cancelled (`hold_expired`) | release step | `clock_timestamp()` past `hold_expires_at`, under the lock | none | none |
| pending_payment | cancelled (`payment_failed`) | reconciliation | the order is terminally failed | none | patient: payment failed |
| pending_payment | cancelled (`patient_request`) | patient | — | none | none |
| cancelled (`hold_expired` only) | confirmed | settle (re-take) | paid order belongs to this row; `online_bookable`; time free; no own overlap; ≥ notice ahead; fee unchanged. Clears `cancel_code`/`cancelled_side`; order `expired → paid` for this case only; audit `consultation.retaken` | as settle | as settle |
| confirmed | cancelled (`patient_request`) | patient | before `starts_at` (bands §6.3) | refund per band | doctor: cancelled |
| confirmed / in_session | cancelled (`doctor_unavailable`) | doctor | any time up to the tail end | full refund (G7) | patient: cancelled + rebook offer |
| confirmed / in_session / pending_payment | cancelled (`other`, side hcq) | staff, or the kill switch | reason required | full refund of anything paid | both |
| confirmed | in_session | session events | both connected | none | none |
| confirmed / in_session | completed / no_show / cancelled | resolution job | §7, after vendor room-log reconciliation | §7 | both |
| queued row | any §7 result | staff (OC6) | reason; non-health evidence only | §7 | both |
| cancelled (`technical`) | confirmed (new row) | patient (free reschedule) | within `online_technical_reschedule_days`; cap per account | none (same payment) | both |

A doctor action that contradicts the evidence is stored on the row (`doctor_reported`) but not applied, and the
row goes to the queue. A second capture creates a refund, never a transition. `pending_payment` and `in_session`
rows cannot be rescheduled.

### 6.3 Time and money settings (`app_settings`, seeded in the phase that reads them)

| Setting | Default | Clamp | Read |
|---|---|---|---|
| `online_hold_minutes` | 10 | 5-20 | at booking |
| `online_hold_extend_minutes` (per extension) | 5 | 1-10 | at extension |
| `online_hold_max_minutes` (total incl. extensions; never past `starts_at` − notice) | 20 | 10-30 | at extension |
| `online_max_open_holds` per account | 2 | 1-5 | at booking |
| `online_join_before_minutes` | 10 | 0-30 | at join |
| `online_doctor_grace_minutes` (effective = min(setting, slot/2)) | 10 | 2-15 | snapshot |
| `online_after_minutes` (tail after `ends_at`, fixed when the window opens: min(setting, gap to the doctor's next occupied time)) | 15 | 0-30 | at window open |
| `online_min_connected_minutes` (both connected, summed) | 3 | 1-10 | snapshot |
| `online_patient_cancel_before_minutes` | 120 | 0-1440 | snapshot |
| `online_patient_refund_percent_after_cutoff` | 0 | 0-100 | snapshot |
| `online_patient_no_show_refund_percent` | 100 until reminders reach SMS or push (OQ-6b), then 0 | 0-100 | snapshot |
| `online_staff_decision_hours` (queue default applies after) | 48 | 12-168 | at resolution |
| `online_technical_reschedule_days` / `online_technical_reschedules_per_30d` | 7 / 1 | 1-30 / 0-5 | at reschedule |
| `online_earning_hold_days` | 7 | 0-30 | at completion |

"Snapshot" settings are copied into the booking's `consult_policies` row (OC-D17). Slots closer than notice +
`online_hold_minutes` are not offered. Patient cancel bands: **before the cutoff** full refund; **cutoff to
`starts_at`** `online_patient_refund_percent_after_cutoff`; **after `starts_at`** refused (`too_late`). At the tail
end the room closes and the resolution job runs.

### 6.4 Two predicates and the kill switch

The canonical fact list is §8.1.
- `online_bookable(p_doctor)` decides **new bookings**.
- `consult_can_run(p_appointment)` decides **Join** for paid consultations: caller is the booking account (or the
  guardian's account for a minor) or the doctor; status `confirmed` or `in_session`; inside the window; the doctor
  is not suspended, kill switch off. (The registration certificate check, `doctor_document_verified` c3b1:240, has no expiry, so it gates new bookings only.) It **does not** read `booking_enabled`,
  `online_paused`, the switch or the flag. One patient connection at a time.
- `admin_stop_doctor_consultations(p_doctor, p_reason)` (the kill switch) and suspension are the **only** triggers
  of the G17 flow: paid consultations are cancelled (`other`, side hcq) with a full refund and a rebook offer; live
  holds are cancelled.

### 6.5 Reschedule (patient)

`reschedule_online_consultation` cancels the old row as `rescheduled` and inserts the new row **in one
transaction under the doctor lock** (as clinic reschedule does, bp0a_locks:104-110); this atomicity is how PMR
§10.1 is met. The new row carries `rescheduled_from` = old id. Every money function follows the chain back to the
first row's payment, and no refund path refunds a `rescheduled` cancellation. Same fee only (`fee_changed`
otherwise); allowed until the cancel cutoff. Doctors do not reschedule; they cancel (G7).

### 6.6 Changes after payment

A new online week, leave or an approved mode change **does not** invalidate paid online rows
(`appointment_slot_valid` skips paid online rows). The doctor keeps the appointment or cancels it (G7). Only §6.4's
triggers cancel paid rows on the doctor's behalf.

## 7. Outcomes and money (vendor events, OC-D7, OC-D16)

Inputs after vendor room-log reconciliation: patient connected (any interval); patient tapped Join (token minted);
doctor connected; doctor connected **by** `starts_at` + effective grace ("in grace"); both-connected minutes;
incident switch covering the window. **Rows are evaluated top to bottom; the first match wins.**

| # | Condition | Result | Patient money | Doctor earning |
|---|---|---|---|---|
| 1 | both connected, overlap ≥ min, doctor in grace | `completed` (`referred_in_person` if the doctor set it) | none | fee, pending |
| 2 | both connected, overlap ≥ min, doctor late | `completed` + staff flag (OQ-18) | none (default) | fee, pending |
| 3 | incident on, and rows 1-2 do not match | `cancelled` (`technical`) | the patient chooses a free reschedule or a full refund; refund after `online_staff_decision_hours` | none |
| 4 | both connected, overlap < min | staff queue | full refund after `online_staff_decision_hours` unless staff decide otherwise | none unless staff decide |
| 5 | patient connected; doctor never connected or not in grace | `no_show`, `no_show_side = 'doctor'` | full refund + rebook offer | none |
| 6 | doctor connected and still connected at `starts_at` + effective grace; patient tapped Join but never connected | `cancelled` (`technical`) | as row 3 | none |
| 7 | doctor as row 6; patient never tapped Join | `no_show`, `no_show_side = 'patient'` | fee × refund % / 100 (snapshotted setting) | fee × (100 − refund %) / 100, pending (OQ-7) |
| 8 | nobody connected | `cancelled` (`no_one_joined`, side system) | full refund | none |
| 9 | evidence missing or reconciliation failed | staff queue (both sides fail closed) | nothing moves until staff decide; refund after `online_staff_decision_hours` | nothing moves |
| 10 | anything else (for example the doctor connects only after grace, or leaves before `starts_at` + grace, and the patient never connects) | staff queue (row 9 rules) | as row 9 | as row 9 |

Rules:
- Every row resolves to exactly one result; row 10 means no row stays `confirmed` after the tail end.
- **One payment, one outcome:** choosing a free technical reschedule cancels that row's default refund, and a row that is the source of any `rescheduled_from` link (`rescheduled` or `technical`) is never refunded; money follows the chain to its last row.
- Refund idempotency keys are derived from (appointment id, rule or reason code), never per job run. A staff
  reversal of an automatic outcome is a ledger reversal with its own key.
- Earnings stay `pending` for `online_earning_hold_days`; a dispute in that time reverses through the ledger.
- Money accounts (PAY1 writes every debit/credit pair): patient clearing, platform revenue, doctor payable
  (pending, payable), gateway fees, refunds payable. **No Razorpay Route until OC8**: HCQ collects and pays out.
- Gateway fee on refunds, platform-charge refunds, GST, TDS 194O, chargebacks: OQ-5 (HCQ and CA). Until decided,
  the platform charge is 0 in test settings and the platform account bears gateway fees.

## 8. Facts, functions and error keys (indicative; phase docs are authoritative)

### 8.1 The one fact list

| Fact | Source | `online_bookable` | `consult_can_run` | Shown to doctor |
|---|---|---|---|---|
| Database switch | `online_booking_open()` (`app_settings.online_consultation_open`) | blocks (`booking_closed`) | — | yes |
| HCQ doctor booking switch | `doctor_profiles.booking_enabled` | blocks | — | yes |
| Doctor paused online | `doctor_profiles.online_paused` (new, OC1a) | blocks | — | yes |
| Mode offers online | `type_details.consult_mode`, missing = both | blocks | — | yes |
| Listed (approved, consented, not hidden, no deletion) | `partner_listing_reasons` | blocks | — | yes |
| Registration certificate verified | `doctor_document_verified(…, 'medical_registration_certificate')` (c3b1:240; no expiry) | blocks | — | yes |
| Not suspended | partner application status | blocks | blocks | yes |
| Kill switch | `doctor_profiles.consultations_stopped_at` (new, OC1a) | blocks | blocks | yes |
| Online week today, fee within limits | C5a/C5b | blocks | — | yes |
| Agreement on file | `doctor_profiles.agreement_file_id` | hint only (OQ-8, OQ-19) | — | yes |
| Payout details | none yet (OC8) | hint only | — | yes |

The app flag is checked by the apps, not here (OC-D2).

### 8.2 Functions and routes

| Function / route | Does | Phase |
|---|---|---|
| `online_booking_open() → boolean` | the switch, as `booking_open()` | OC1a |
| `online_bookable(p_doctor uuid) → jsonb {bookable, reasons[]}` | §8.1 | OC1a |
| `consult_can_run(p_appointment uuid) → jsonb {ok, reason}` | §6.4 | OC1a (read), OC2 (Join) |
| `directory_online_slots(p_doctor_ref text, p_from date, p_days int) → jsonb` | public wrapper over the slot engine with `p_link = null`, BP0a `reason` codes | OC1a |
| `book_online_consultation(p_profile uuid, p_doctor_ref text, p_starts_at timestamptz, p_expected_fee_paise integer, p_consent_version int, p_request_key uuid) → jsonb {appointment_id, reference, hold_expires_at, total_paise}` | wrapper over a generalised `appointment_book_internal` (mode and initial-status arguments, **no "booked" notice on a hold**); lock order §8.3 | OC1a (hold), OC1b (UI) |
| `extend_consultation_hold(p_appointment uuid) → timestamptz` | §6.3 | OC1a |
| `release_expired_holds()` | the release step for the job | OC1a |
| `cancel_online_consultation(p_id uuid, p_side text, p_code text)`, `set_my_online_paused(boolean)` | §6.2, §6.3 bands, OC-D13 | OC1b |
| `reschedule_online_consultation` | §6.5 | OC6 |
| PAY1: `payment_create_order`, `POST /api/v1/payments/orders`, `/verify`, Razorpay webhook, `payment_settle`, refund request/apply, reconciliation | PMR §4.3-4.6, `purpose = 'booking'`; one live order per hold; settle's late-payment branch (§6.2) | PAY1 |
| `POST /api/v1/consultations/<id>/join` → `consult_join` | `consult_can_run`; room created once; short-lived token per person and role | OC2 |
| Vendor webhook → `consult_record_event`; `resolve_consultation` | signed, idempotent, out-of-order guard; §7 | OC2 |
| `admin_set_online_consultation_open`, `admin_stop_doctor_consultations`, `admin_set_incident` | §5.3, §6.4, §7 | OC1a, OC6 |
| `my_appointments_v2`, doctor online list, `admin_appointment_list_v2` | §11 | OC1a |
| Jobs | release holds; resolution; reminders; reconciliation; vendor room-log reconciliation; refund retries | OC1a, PAY1, OC2, OC3 |

Every function: `security definer`, `search_path = ''`, grants revoked from `public`/`anon` then granted to
`authenticated` or `service_role`, errors as keys, never raw database text. The **apps** map lock and timeout
SQLSTATE codes to the `busy` key with one retry (BP0a B5); the database does not raise `busy`.

### 8.3 Lock order (one, written)

Account advisory lock (keyed on `booked_by` when there is no `auth.uid()`) → doctor `partner_lock` → appointment row
→ payment order row → notices and audit.

### 8.4 Error keys

Existing: `not_authenticated`, `not_found`, `not_bookable`, `booking_closed`, `slot_taken`, `fee_changed`,
`rate_limited`, `limit_reached`, `already_booked`, `overlaps_own`, `already_decided`, `no_change`, `too_late`,
`invalid_transition`, `busy` (app). New: `feature_off` (app), `hold_expired`, `not_payable`, `not_in_window`,
`not_participant`, `wrong_mode`, `consent_required`. `/api/v1` HTTP mapping: in the PAY1 doc.

**`wrong_mode`:** `cancel_my_appointment`, `reschedule_my_appointment`, `set_clinic_appointment_status`,
`set_doctor_appointment_status` and `appointment_transition` refuse online rows, each with a pgTAP deny test.

**Limits for holds:** live holds count toward `patient_max_upcoming`; every hold, expired or not, counts toward
`patient_bookings_per_hour` (deters squatting); `already_booked` applies per mode.

## 9. Video

- Vendor from a shortlist (100ms, Daily, Agora; PC §24), chosen by HCQ (OQ-1). Acceptance: two peers per room;
  short-lived tokens tied to one user and role; opaque peer names; no recording or transcription possible on the
  account; India data residency or an approved data-flow entry (D4); signed webhooks and a room-log API; a React
  Native SDK with an Expo config plugin.
- **To build:** a Flucks developer tier, and a **fake adapter** (signed fake events through the real
  `consult_record_event` path, refused in production) for tests and journeys. **To switch on:** HCQ's contract.
- One server-side adapter; the vendor secret is server-only.
- Low bandwidth: low starting resolution, adaptive; one-tap audio; "Your connection is weak".
- CSP: vendor hosts only on join pages and Razorpay Checkout hosts only on checkout pages (the per-route pattern in
  `route-class.ts`). Both are dependency and CSP changes: **owner approval in the phase docs**.
- Accessibility: no captions (no transcription), stated on screen; controls ≥ 44 px; keyboard operable; status in
  text; reduced motion respected.
- Cost: tokens are minted only on tap, so idle rooms are not billed.

## 10. Safety, privacy and compliance

- Emergency notice before and during the call, reusing PC §25 and the live `footer.disclaimer` / `faq.q6` wording:
  "Not for emergencies. In an emergency, call 112." en and hi.
- TPG mechanisms, wording by HCQ's adviser (OQ-2, OQ-4): consent recorded; identity confirmed at the start (guardian
  for a minor); the doctor's name, registration number and council shown; first vs follow-up; mode timeline.
- D8: patient and treating doctor only. **No staff access in v1**; RLS deny tests for staff on every health table.
  Every read of intake, notes or prescriptions goes through a function that writes an append-only
  `health_record_access_log` row (who, what, when; no content).
- Intake uploads: private bucket `consult-intake` (PDF/JPEG/PNG, ≤ 5 MB, ≤ 5 files). Malware scanning or a new
  waiver **gates OC5** (OQ-12).
- No health data in notifications, email, SMS, push, Razorpay notes or receipts (PMR §4.7), logs or analytics.
  Analytics: consultation booked / started / completed only.
- DPDP: consent records; withdrawal stops future use; guardian consent under 18. Retention of intake, notes and
  prescriptions: not purged until OQ-3. A **patient** deleting their account: paid upcoming consultations are
  cancelled and refunded (OC1b). A **doctor owner** deleting: `account_deletion_flag_visits` (live body bp0a_locks:178) is
  extended to `pending_payment` online rows.
- The pilot keeps clinical records: OC4's notes and summary are part of the pilot (§12).

## 11. Readers and writers

Old readers keep returning **clinic rows only**, so deployed builds see no change. v2 readers include online rows.
A v1 reader is dropped once no deployed build calls it.

| Function or reader | Change | Phase |
|---|---|---|
| `my_appointments` → `my_appointments_v2` | v1 clinic only; v2 with mode, online fields, all statuses | OC1a |
| `apps/web` `parseAppointments`; `upNextFrom` | move to v2; a test fails if a status has no mapping; online → "View details" until OC2 | OC1a |
| `my_patient_notifications` (inner-joins clinic, c7b2_notices:520); web `loadPatientNotices` kinds (`apps/web/src/features/appointments/data.ts:87`) | v2 with left join; add online kinds | OC1a |
| `realSource.attention` / `unfinishedBooking` (`patient-home/sources/real.ts`) | read live holds → "Complete payment" | OC1b |
| `appointment_partner_rows`, `my_clinic_appointments` (c7b1:227), `my_doctor_appointments` (c7a:579); partner status parser (`apps/partner/src/features/appointments/data.ts:24`) | clinic only; new doctor online list | OC1a |
| `admin_appointment_list` → `admin_appointment_list_v2` | v1 unchanged (the deployed parser drops rows with no clinic); v2 left join, mode column, all statuses | OC1a |
| `appointment_slot_valid` | online rows checked against `online_bookable`; paid online rows skipped (§6.6) | OC1a |
| `appointment_flag`, `clinic_flag_future`, `partner_applications_flag_suspended` | online and hold rows by doctor; G17 only from §6.4 triggers | OC1a |
| `admin_doctor_booking_state` | an `online` entry with its own `first_block` | OC1a |
| `my_doctor_earnings` (C8a), statements | online excluded until OC8 | OC1a |
| `patient_notifications.kind`, `partner_notification_kind` enum | new `appointment_*` kinds (one `reference` param, c7b2_notices:36-40) | OC1a (`oc1a_enums`) |
| `appointments_guard` frozen tuple | add `mode`, `platform_charge_paise`, `total_paise`, `policy_id`, `rescheduled_from`; `hold_expires_at` mutable while `pending_payment` | OC1a |
| `08_function_grants.test.sql` | update the pinned `directory_%` list (:95-102) and grants | OC1a |

### 11.1 Data objects

| Object | Kind | Health data | Written by | Read by (RLS) | Phase |
|---|---|---|---|---|---|
| `appointments` (online rows) | table (existing) | no | booking, settle, jobs | patient, doctor, staff list | OC1a |
| `consult_policies` | table, versioned | no | migration / staff | functions | OC1a |
| `consult_consent_texts`, `consult_consents` | tables | no (consent fact) | migration; booking | patient; staff (audit) | OC1b |
| `payment_orders`, `webhook_events`, `ledger_entries`, `refunds` | tables (PMR §4.2) | no | PAY1 functions | patient (own), staff | PAY1 |
| `job_leases` | table | no | jobs | service | OC1a (shared with OC3) |
| `consult_sessions` (room id), `consult_events` (intervals) | tables | no | `consult_join`, vendor webhook | functions | OC2 |
| `consult_identity`, mode timeline | columns on `consult_sessions` | yes (identity confirmation) | doctor | patient + doctor | OC2 |
| `consult_notes` (private), `consult_summaries` | tables | yes | doctor | doctor; summary also patient | OC4 |
| `consult_intake` + bucket `consult-intake` | table + storage | yes | patient | patient; doctor after settle | OC5 |
| prescriptions | table | yes | doctor | patient + doctor | OC7 |
| `health_record_access_log` | append-only | no (who/what/when) | read functions | staff (audit) | OC4 |
| Incident switch, kill switch, `online_paused` | settings / columns | no | staff / doctor | functions | OC1a, OC6 |

**Data flow:** apps → server actions, RPC and `/api/v1` → Postgres; Razorpay → webhook → settle; vendor → webhook →
`consult_record_event`; scheduled jobs (lease-claimed) → release, resolution, reconciliation, refund retries.

## 12. Phases

| Phase | Delivers | To build | To switch on |
|---|---|---|---|
| OC0 | This spec approved | owner | — |
| **OC1a** | Enums; `mode` and new columns; status-only occupancy, release step and job, EXCLUDE backstop; §11 readers; `online_bookable`, `consult_can_run`, `online_booking_open`; `directory_online_slots`; hold booking; `online_paused`, kill-switch column; admin switch; **`/consult` information page** (real page, added to `REAL_PAGES` in the sitemap) | `btree_gist` (approved) | — |
| **PAY1** | Module-neutral payments core: orders, verify, webhook (401/409/500/200), settle incl. the late-payment branch, ledger, reconciliation, **refund executor** (table, function, retry job, Razorpay test refunds), fake Razorpay for tests | Razorpay **test** account (Flucks); SDK vs `fetch` decision | HCQ live account, KYC |
| **OC1b** | Consent; booking UI and checkout; patient and doctor cancel; doctor pause; the doctor online list and readiness; "Complete payment"; Online filter; the `/consult/book` private prefix; Checkout CSP | CSP approval | — |
| OC2 | Join, waiting rooms, fake and real vendor adapter, events, §7 resolution job, room-log reconciliation, identity step | vendor developer tier; CSP approval | vendor contract (OQ-1); **staging switch may open (OC-D14)** |
| OC3 | One outbox and dispatcher (in-app + email, PMR §10.3 dedupe), reminders | — | email domain; SMS after DLT |
| OC4 | Notes and summary (in the pilot), receipt, feedback, follow-up | — | adviser (OQ-3) |
| OC5 | Intake and documents | scanning or waiver (OQ-12) | — |
| OC6 | Queues UI, reschedule, incident switch, manual two-person payout action | — | refund rules (OQ-7, OQ-13) |
| OC7 | Prescriptions behind `onlinePrescribing` | — | adviser (OQ-4); signing (OQ-9) |
| OC8 | Earnings and automated payout (Route or bank transfer) | — | agreements; CA (OQ-5) |
| OC9 | Android app over `/api/v1`; config route (flag AND switch) | React Native SDK + Expo plugin (approval) | store accounts (HCQ) |

**Pilot** = OC1a + PAY1 + OC1b + OC2 + OC3 + OC4 + OC6 (OC5 if intake is wanted).

**OC1 exit rule (OC-D14):** after OC1a/PAY1/OC1b, paid rows exist only in local and CI. A paid row past
`starts_at` stays `confirmed`, is listed in an admin SQL report, and is cancelled and refunded by the journey
cleanup. Staging opens only once OC2 resolves every row to a terminal state.

### 12.1 Migrations, deploy order, rollback (OC1a; names final in its doc)

1. `oc1a_enums`: new `partner_notification_kind` values (its own file: Postgres cannot use a new enum value in the
   transaction that adds it).
2. `oc1a_appointments_mode`: `consult_policies` first (so `policy_id` can reference it), then the columns (§6.2; `fee_paise` stays `integer`, new money columns `bigint`, the wrapper
   casts); drop and recreate the `status`, `payment_mode`, `cancel_code`, `cancelled_side` checks and the
   `clinic_id`/`link_id` not-nulls, replaced by `check ((mode = 'clinic') = (clinic_id is not null and link_id is
   not null))`, `check (mode <> 'online' or payment_mode = 'prepaid')`, `check ((hold_expires_at is not null) =
   (status = 'pending_payment'))`, `check ((no_show_side is not null) = (status = 'no_show'))`. **Owner approval
   for the drops is in the OC1a doc.**
3. `oc1a_occupancy`: `appointment_occupies`, guard, partial index, `btree_gist` + EXCLUDE, release function.
4. `oc1a_readers`: §11.
5. `oc1a_online_booking`: predicates, slot read, hold booking, the first `consult_policies` row, settings rows, switch.
6. `oc1a_jobs`: `job_leases` (shared with OC3) and the schedule. Runner: Vercel cron with `CRON_SECRET` (check plan
   frequency) or pg_cron, chosen in the OC1a doc.

PAY1 and OC1b have their own migration lists. Deploy order: database → Edge Functions → web apps → mobile (PMR §6).
Rollback: while no online row exists, a script restores the constraints; after that, forward-only (flag off,
cancel and refund).

## 13. Tests

| Requirement | §5.4 | Test | Phase |
|---|---|---|---|
| Occupancy: hold vs clinic booking; settle racing expiry; extension racing expiry; EXCLUDE rejects overlap | 1, 14 | pgTAP + concurrency harness (BP0a style) | OC1a |
| `wrong_mode` per old writer; old readers exclude online; v2 include; `08_function_grants`; existing c7a/BP0a suites (36-41, 44) stay green | — | pgTAP | OC1a |
| §4.5 gates, every cell | — | unit + journey | OC1a, OC1b |
| §8.1 facts: each blocks or hints as listed; `consult_can_run` ignores `booking_enabled` | 10 | pgTAP | OC1a |
| Payments: orders, verify owner check, webhook contract, idempotency, out-of-order, mismatch, double capture, late capture re-take, declined card keeps hold, reconciliation | 2-9 | pgTAP + unit (pure handler) + journey with fake Razorpay; live test mode on staging only | PAY1 |
| Refund retry with the same key | 15 | unit + pgTAP | PAY1 |
| Cancel bands; doctor cancel; pause | — | pgTAP + journey | OC1b |
| Up next shows "View details" for online until OC2 | — | unit | OC1a |
| §7 every row, first-match order | 11-13 | pgTAP on `resolve_consultation` with fake events | OC2 |
| Join checks; vendor webhook signature, idempotency | 10 | unit + pgTAP | OC2 |
| Changes after payment keep paid rows valid | 17 | pgTAP | OC1a |
| Audio fallback copy | 16 | component test | OC2 |
| D8 deny for staff, other doctors, anon; access log written | — | pgTAP | OC4, OC5 |
| Consent versioning | — | pgTAP | OC1b |
| CSP only on join and checkout pages | — | unit (`route-class`) | OC1b, OC2 |
| PMR §10.4 guard tests; no hard-coded prices | — | unit | PAY1, OC1b |
| axe 360/1280, en/hi parity | — | Playwright + unit | each |

## 14. Alternatives considered

| Question | Chosen | Alternatives and why not |
|---|---|---|
| Where consultations live | `appointments` + `mode` | A `consultations` table: two overlap rules and two patient lists |
| What a hold is | the row in `pending_payment` (owner) | A `slot_holds` table: a second place to check overlap |
| Occupancy | status only, expiry as a status change | Clock-based (`now()`): races with the guard and cannot back an index or EXCLUDE |
| Gates | app flag + database switch | Flag only: needs a deploy to open or close. Switch only: no build-time hiding |
| When the hold is taken | at Review | At time pick: consent and intake eat the hold |
| Waiting room | ours, then the vendor's room | Vendor lobby only: no eligibility re-check or emergency notice |
| Completion | vendor events (owner) | Doctor-marked: the doctor decides money. "Token minted = joined": weak evidence |
| Late payment | re-take only `hold_expired`, under guards | Always refund: loses bookings a patient paid for in good faith |
| Pay at clinic | clinic allows, doctor narrows (owner) | Either side switches on: cash at a clinic that never agreed |
| Entry points before launch | always-on information pages (owner) | Hidden or greyed out |
| Terms | snapshotted per booking | Live settings: a change would alter a paid patient's terms |

## 15. Launch gate

- Vendor contract: no recording, data residency or an approved data-flow entry, DPA.
- TPG consent, identity and prescribing texts approved by HCQ's adviser; Hindi reviewed.
- Razorpay live account, a webhook secret per environment, reconciliation green for 7 days on staging.
- Refund, cancellation and no-show settings confirmed by HCQ (OQ-7, OQ-13, OQ-18).
- Reminders deliverable (email at least; SMS after DLT, or the patient no-show refund at 100 %: OQ-6b).
- Copy matches live state per §15.1, signed off by HCQ.
- Staging rehearsal of every §5.4 case; switch-on and kill-switch procedure in `docs/DEPLOYMENT.md`.

### 15.1 Copy by state

| Key / surface | Flag or switch off | Both on |
|---|---|---|
| `directory.places.onlineNote` | "Online consultation booking is coming soon." | hidden (Book shows instead) |
| `faq.items.q3.a` | "…coming to A-CureXpress soon…" | "Book an online consultation from the doctor's page and pay securely online." |
| `/consult` hero | how it works + doctors, no Book | same + "Book" on bookable doctors |
| Any online surface | never "Pay at the clinic" | never "Pay at the clinic" |

Switching copy is read per request from the same gates (never cached). Strings in en and hi, Hindi marked
TODO-review.

## 16. Risks and limits

| ID | Risk | Mitigation |
|---|---|---|
| R1 | Join-token theft or replay | short-lived per-person tokens minted on tap; one patient connection |
| R2 | Account takeover leads to joining someone's call | recent-sign-in check before Join (`@acurexpress/db/auth`) |
| R3 | Vendor outage, residency, media storage | adapter; incident switch; acceptance criteria |
| R4 | Video cost at scale (D20) | tokens on tap; cost line (D15) |
| R5 | Spoofed webhooks | signatures first; reconciliation against vendor and Razorpay APIs |
| R6 | CSP widening | per-route hosts only |
| R7 | Job lag at peak | sweep at booking and settle as well as in the job; leased jobs |
| R8 | Hold squatting | `online_max_open_holds`; holds count toward the hourly limit |
| R9 | Unverified minors | guardian account; identity step |
| R10 | Unfair patient no-shows | OC-D16; no-show refund 100 % until reminders reach SMS or push |
| R11 | Expired holds block a slot until swept | sweep about every minute and at each booking for that doctor |

## 17. Context for the prepaid clinic visits spec (owner: a separate spec)

That spec must carry:
- **Payment model (OC-D8):** online secure payment by default for every booking once it ships; pay at the clinic only
  for in-person visits, **allowed by the clinic and narrowed by a doctor** per clinic link. Existing clinics and links
  start as allowed and stay allowed until changed. Doctor narrowing appears only once online payment for clinic
  visits is live (otherwise a doctor could leave visits with no way to pay). One server function
  `booking_payment_options(link) → {online, pay_at_clinic}` read by every surface and booking function. Settings: a
  clinic-level `pay_at_clinic_allowed` (on `partners`, clinic owner or admin, audited) and a link-level narrowing set
  by the doctor (audited).
- It supersedes SR Q-B1 (pilot = pay at the clinic) once online payment for clinic visits is live.
- **Reuse:** status-only occupancy (§6.1; re-check every `appointment_active` call site once clinic rows can be
  `pending_payment`), hold = row in `pending_payment`, PAY1 (orders, settle, late payment, refunds, ledger), versioned
  readers (§11), `consult_policies`-style snapshotted terms.
- **Different:** clinic no-show evidence is the clinic's status; check-in; C8a statements (today `pay_at_clinic`
  only, c8a:144) must read prepaid visits from the ledger (SR Q-B20 (a)); pay-at-clinic visits keep confirming
  immediately.
- Wording: BP0a OWN-9 (amended). Also in the memory note `prepaid-clinic-visits-context`.

## 18. Owner and lead approvals needed in phase docs

Constraint drops and recreates and the index rebuild (OC1a); `btree_gist` (approved, OC-D12); Razorpay SDK vs
`fetch` and its CSP hosts (PAY1/OC1b); the vendor SDK and its CSP hosts (OC2); the new flag (§20 row 2); the
Razorpay test-account webhook registration; every `db push` (dry run first). Env vars: `RAZORPAY_KEY_ID`,
`RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `FLAG_ONLINE_CONSULTATION` (`.env.example` files; `turbo.json`
already passes `FLAG_*`).

## 19. Open questions

| ID | For | Question | Default until answered |
|---|---|---|---|
| OQ-1 | HCQ | Video vendor, contract, residency | Flucks developer tier + fake adapter |
| OQ-2 | Adviser | TPG consent, identity and guardian wording | Placeholder text marked TODO_HCQ |
| OQ-3 | Adviser | Retention of intake, notes, prescriptions | Kept; not purged |
| OQ-4 | Adviser | Prescribing matrix by mode and first/follow-up; mid-call switch to audio | `onlinePrescribing` stays off |
| OQ-5 | HCQ + CA | Platform charge, GST, TDS 194O, invoices, gateway fee on refunds, chargebacks | Charge 0 in test; no tax invoice; chargebacks to staff queue |
| OQ-6 | HCQ | Follow-up pricing and validity | None |
| OQ-6b | Owner | Are SMS or web-push reminders a pilot launch gate? | No-show refund 100 % until they are |
| OQ-7 | HCQ | Doctor earning on a patient no-show; partial refund on referral | fee × (100 − refund %) / 100; no refund on referral |
| OQ-8 | Adviser | May "Registered Doctor" (not Verified) doctors consult online? | Yes, as for clinic booking |
| OQ-9 | HCQ | Clinic-branded online consultations | Not now |
| OQ-9b | HCQ | Prescription signing method (eSign/DSC vs click-to-sign) | Decided in OC7 |
| OQ-10 | HCQ | Staff access to health records at all (a D8 amendment)? | No |
| OQ-11 | HCQ | In-call chat in v1 | No |
| OQ-11b | HCQ | Separate video and audio fees | One fee |
| OQ-12 | Owner/HCQ | Malware scanning of intake uploads, or a waiver | OC5 waits |
| OQ-13 | HCQ | Reschedule fee-difference rule, cancellation refund %, cutoff | Same fee only; §6.3 defaults |
| OQ-17 | HCQ | One-off online exceptions and holidays (PC §6) beyond C5a leave | Later phase |
| OQ-18 | HCQ | A late doctor who holds a full-length call: completed, partial or full refund? | Completed + staff flag |
| OQ-19 | Adviser | Do a current agreement and payout details gate online booking for Registered Doctor accounts? | Hints only |
| OQ-20 | HCQ | Cap on free technical reschedules; deadline to choose reschedule or refund | 1 per 30 days; refund after 48 h |
| OQ-21 | HCQ + CA | Razorpay Route or HCQ collect-and-pay-out until OC8 | Collect-and-pay-out; manual payout in OC6 |

OQ-14, OQ-15 and OQ-16 are retired (OQ-16 answered by OC-D12).

## 20. Proposed changes for the project lead (accepted by the owner 2026-12-25; not applied)

| # | File | Change | If not applied |
|---|---|---|---|
| 1 | SR R4 (`clinic-doctor-booking-status.md`) | SR BP1 (notifications), BP2 (payments) and BP3 (refunds/reschedule) are absorbed by OC3, PAY1 and OC6: one dispatcher, one lease table, one refunds design | Duplicate designs |
| 2 | PC flag list; `packages/core/src/flags.ts`; CLAUDE.md:84 | New flag `onlineConsultation` (default false) | OC1b cannot ship Book |
| 3 | PC G4 | "set per clinic" → "the clinic allows pay-at-clinic and a doctor may narrow it; online payment is the default for every booking" | prepaid-visit spec waits |
| 4 | SUPABASE.md §10; PMR §4.3 | Hold-as-row deviation (OC-D15) | OC1a would need a `slot_holds` table |
| 5 | SUPABASE.md §10; PC §24 rule 2 | Until OC1a, doctor time was protected by trigger + lock only (an unlisted deviation); OC1a adds the EXCLUDE backstop | — (records history) |
| 6 | SUPABASE.md §9 | Names: `webhook_events` (as SUPABASE.md); `health_record_access_log` generalises `prescription_access_log` | OC4 uses `prescription_access_log` for prescriptions only |
| 7 | PMR §4.2 | `appointments.fee_paise` stays `integer`; new money columns `bigint` | — |

## 21. What the OC1a, PAY1 and OC1b docs must contain

From the second review's list: ordered migrations with header comments; exact constraint DDL and the frozen-column
tuple; occupancy with both race tests; the gate layers and grants; both predicates and the kill switch; full
signatures, returned keys, grants, lock order and error keys; payments DDL with RLS, the webhook contract, capture
mode (manual capture checked against Razorpay UPI behaviour), ledger pairs and refund keys; the job runner and lease
table; settings rows and snapshots; consent tables; every reader with its test; the app file list (incl. the
`/consult` page and copy-by-state strings); the exit rule; owner approvals; tests; deploy order and rollback.

## 22. Review log

- **Revision 1** (2026-12-25): first draft.
- **EGM review 1** (eight lenses): 5 Critical, 14 High, 17 Medium, 12 Low, 17 factual errors.
- **Revision 2**: owner answers (pay-at-clinic precedence, prepaid visits separate, information pages, vendor
  evidence); CR-1..CR-5, H-1..H-14, F-1..F-17 addressed.
- **EGM review 2** (eight lenses): 0 Critical, 12 High, 24 Medium, 18 Low, 14 factual errors (G-1..G-14). Verdict:
  not approvable until a short revision 3.
- **Revision 3** (2026-12-25): owner accepted all recommendations (OC-D11 split, OC-D12 `btree_gist`, OC-D13 doctor
  pause, OC-D14 staging closed until OC2, OC-D15 hold-as-row, §20 rows, OC-D8 "stay allowed" and narrowing after
  prepaid visits). Closures: H-1 status-only occupancy (§6.1); H-2 re-take edge, declined cards (§6.2, §5.4); H-3 gate
  layers (OC-D2, §4.5); H-4 two predicates, kill switch (§6.4); H-5 ordered outcome table, `no_show_side`,
  `no_one_joined`, OC-D16 (§7); H-6 reschedule chain (§6.5); H-7 exit rule, View details, refund executor in PAY1,
  doctor cancel in OC1b (§12); H-8 split (OC-D11, §20 row 1); H-9 OC-D8, OWN-9 and `whyTrust.paymentsBody` amended;
  H-10 one fact list (§8.1); H-11 §20 rows 4-5; H-12 `/consult` page in OC1a, copy by state (§15.1). Mediums: readers
  (§11), enums (§12.1), outbox and no hold notice (§8.2), limits (§8.4), consent and drafts (§5.1), `request_key`,
  money types (§20 row 7), table names (§20 row 6), ledger accounts and no Route (§7), refund keys (§7), settle-only
  guard (§6.2), pause (OC-D13), changes after payment (§6.6), snapshots (OC-D17), window and extension (§6.3), cancel
  bands (§6.3), missing edges (§6.2), success sources (§1), pilot records (§10, §12), data inventory (§11.1), test
  traceability (§13), admin switch (§5.3), split OQs. Factual: G-1 error keys (§8.4); G-2 (OC-D2); G-3 deletion (§10);
  G-4 stub (§1, §3); G-5..G-7 citations (§3); G-8 (OC-D8); G-9 (OC-D12, §20 row 5); G-10 (§5.2 D3); G-11 (§8.1); G-12
  (§13); G-13 (header, §20 row 1); G-14 (§4.2, §5.1 P15).
- **Light check** (2026-12-25): H-1..H-12 and G-1..G-14 closed; three new gaps fixed in place (N-1 registration expiry
  removed from `consult_can_run`, since no expiry exists; N-2 catch-all outcome row 10; N-3 one payment, one outcome for
  technical reschedules), plus the `consult_policies` migration order, the OC2-OC6 reschedule gap and a citation.
- Next: owner approval; then the OC1a design doc.
