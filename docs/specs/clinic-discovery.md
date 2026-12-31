# Clinic partner: discovery, reasoning, phase plan and open questions (C0)

Status: rev 5, approved by the owner (2026-12-11), discovery only. Owner decisions recorded in §6 "Owner decisions". Nothing in code, migrations, UI, dependencies or environments was
changed. Rev 1 was reviewed by three Goldfish reviewers (not ready: 6 blockers, 24 majors, 21 nits); rev 2
applies all blockers and majors (review log at the end). Each later phase gets its own spec and review.

## 0. How to read this

**Sources.** CLAUDE.md; `docs/ACureXpress_Product_Context.md` ("PC"); `docs/SUPABASE.md`; `docs/TESTING.md`;
every file in `docs/specs/`; the code. **The agency brief (v1.0, October 2026, with Addendum) is not in the
repository.** Brief references come from PC (which cites brief pages) or from the owner's summary; items only
in the owner's summary are marked *(owner summary)*. Action: the owner supplies the brief (A-1, §6).

**Labels.**
- **Decided**: settled in PC §22 (D0-D25), PC §21 "our answers", or by the owner.
- **PC default (Gn)**: PC §23 open-point default. PC says these are built as configuration until HCQ Care
  answers. Not yet confirmed by HCQ.
- **Proposed default**: this document's fallback where neither exists, or where the owner's notes differ
  from a PC default (each such case says so).
- **Q-x**: a question in §6. **Owner** = the project owner (Flucks side). **HCQ Care** = the client.

**Glossary.**
| Term | Meaning (spec file) |
|---|---|
| T1-T5 | Partner onboarding tasks: patient gate, shared sign-in, applications, documents, screens (`partner-t1..t5-*.md`) |
| A1, A2 | Admin foundation (staff sign-in, roles, audit) and review queues (`admin-foundation.md`, `admin-a2-review-queues.md`) |
| Seed 1 | Partner portal shell and sample workspaces (`partner-portal-seed1.md`) |
| P1, P2, P3 | Shop records and profile; staff alerts and escalation; per-document verification (`shop-partner-p1.md`, `shop-partner-p2-*.md`, `partner-p3-*.md`) |
| L1, L1.1-L1.3, L2 | Public directory and maps; nearest/online doctors; verify sync; directory status; partner-placed pins (`listing-l1-*.md`, `listing-l2-*.md`) |
| F3 | Seed 1 rule: one account holds at most one non-rejected application |
| P1 D3 / D6 | P1 decisions: account-deletion behaviour for shop owners; owner-only membership until a membership table exists |
| L-3 | L1 owner decision: no registration number on public doctor profiles (replaced by DP-2, 2026-12-30, docs/specs/doctor-dp1-profile-details.md) |
| md5-pinned | A function whose body a test (`13_p1_legacy`) fixes; it must never change |
| xPress | The linked Supabase project (production database) |
| Stitch | The design tool used for new screen designs |
| Addendum B states | Doctor labels: Registered/Pending, Approved Registered Doctor, A-CureXpress Verified, Rejected, Suspended/Expired (PC §19) |

---

## 1. Summary

**Where clinics stand.** A clinic registers, uploads documents, is reviewed and approved (T1-T5, A2, P3). On
approval it gets the partner role, a public directory listing **built from its application row** (L1) with a
`CLN-` reference, and a staff-confirmed map pin (L2). It gets **no clinic record**: no profile, hours, licence
tracking, change requests or notifications (all shop-only), and after approval it **cannot edit its own
public name, phone or address** (applications are editable only in draft/needs changes). Its workspace pages
show **sample data in development and Vercel preview** (under a generic "Sample data" strip, with a "Live"
banner and checklist that contradict its real listing) and **"available soon" placeholders in production**,
where even the L2 map card is unreachable. No doctor record, doctor-clinic link, schedule, slot, booking or
payment model exists.

**What to build, in order** (§5): C1 truthful workspace → C2a clinic record → C2b clinic profile operations →
C3 doctor record and states → C4 doctor-clinic links → C5 schedules and slot engine → C6 public clinic page →
C7 offline at-clinic booking → C8 money → C9 online consultations (flag off) → C10 clinic staff and lifecycle.

**What is blocked.** C1 needs no decisions (two preconditions: commit L1/L2, baseline recorded). C2a needs
two owner decisions (Q-C2.7, Q-C2.8). C2b needs Q-C2.1-C2.6 (HCQ). C3-C10 need HCQ answers (§6 List 2).
Two owner notes differ from PC (payout mechanism; settlement cycle) and one code rule (F3) blocks "a clinic
owner who is also a doctor"; all three need decisions.

---

## 2. Brief and PC requirements for clinics

| # | Requirement | Source | Status |
|---|---|---|---|
| R1 | One clinic profile, many linked doctors, each individually bookable; clinic and doctor separate entities | PC §3 Model A, §5 | Decided |
| R2 | Profile: name, logo/photo, description, address, map pin, phone, email, opening hours, services, specialities, facilities, accessibility, appointment instructions, offline and online availability (explicit), roster, booking rules, cancellation policy, service area, status (draft, pending verification, active, paused) | PC §5 | Required; several fields undefined (Q-C2.x) |
| R3 | Clinic administrator: manages profile, hours, services, roster; sees clinic bookings as authorised; cannot change doctor credentials or see unrelated patient records | PC §4 *(owner summary of brief §03)*; G6 | Partly undefined (Q-C10.x) |
| R4 | Modes per clinic and doctor, never inferred; doctor-level availability and capacity; clinic hours an optional constraint | PC §3 Model A; PC §21 "set per doctor; a clinic can switch a mode off" | Decided (doctor-level; clinic switch). PC §5 "each link defines the doctor's schedule at that clinic" adds per-link offline schedules (Q-C5.1 asks who edits them) |
| R5 | Doctor-clinic link: several clinics allowed; per-link offline schedule; doctor enables online; removal keeps profile, bookings and records; membership does not verify | PC §5, §21, §20 (Addendum C) | **Decided D6**: either side requests; the other side **and** an admin approve; ending stops new bookings, flags existing ones, keeps history |
| R6 | Booking states (Requested, Confirmed, Checked-in/Started, Completed, Pending Payment, Reschedule Requested, Cancelled, Rejected, No-show); no double booking; holds; consistent time | PC §5 flow, §7 *(states: owner summary)* | **Decided D7**: one doctor never in two places/modes at once; buffer configurable; hold 10 min, extended while payment pending |
| R7 | Admin: approve profile, edit public details, status, verify address, view roster; reasons for high-impact actions; audited | PC §10 | Shop pattern exists |
| R8 | Payments: per appointment provider, mode, fee, payment status, refund rule, settlement; configurable formula; ledger source of truth | PC §11; **D3** | PC §21/G2: HCQ collects and pays out (Q-X1 on mechanism) |
| R9 | Doctor states and labels | PC §19 (Addendum B); hard rule 6 | Labels in UI only (A7) |
| R10 | Acceptance scenarios 1-5, 11 | PC §16 | Test targets for C4-C9 |
| R11 | Health records only for treating doctor and patient | **D8** | Bounds clinic-admin views (Q-C7.2) |
| R12 | Video: third-party SDK, no recording, India hosting, listed processor | **D15**, D4, PC §24 shortlist | Vendor not chosen (Q-C9.1) |
| R13 | Regulated features behind flags; licences/approvals are HCQ's launch gate | **D0**, CLAUDE.md, PC §14 | Every phase states its flag (§5) |

Brief/PC silent: contents of facilities, accessibility, appointment instructions, service area, booking rules;
branches; clinic staff permissions beyond G6; clinic Verified label (PC default G15: two levels like doctors).

---

## 3. Findings (Step A)

### A1. Git state (2026-12-11)
- Committed up to `15d31f0`: T1-T5, A1, A2, Seed 1, P1, P2, P3 (migrations `20261207120000`-`20261209140000`).
- **Uncommitted:** L1, L1.1-L1.3, L2 (7 migrations `20261210120000`-`20261210160100`, **all already pushed to
  xPress**), their code in web/admin/partner/packages, specs `listing-l1-*`, `listing-l2-*`, pgTAP 20 and 21,
  ~112 modified files; working folder `egm-review-l1/` (not to commit).
- **Precondition for C1:** the owner commits L1/L2 so the repository matches the remote migration history.
- Unfinished: admin journeys for L2 pin confirm/requests (database- and unit-tested only); intermittent
  `/audit` 360 px contrast check.

### A2. Clinic application
- Shared table `partner_applications` (`20261127090300`). Clinic `type_details`: `clinic_registration_number`,
  `owner_admin_name`, `applicant_is_owner` (required), `specialities` (optional). Common columns: business
  name, description, website, contact, business mobile/email, PAN and GSTIN (write-only), address, L2 pin.
- Documents (`packages/core/src/partner/documents.ts`): `id_proof`, `logo`, `clinic_registration_certificate`
  (always), `authorisation_letter` (when applicant ≠ owner), `gst_certificate` (optional); P3 per-document
  verification; download-only, "Not virus-scanned" (D25).
- **No licence authority or expiry for clinics** (shops capture drug licence fields). Owner note "a licence
  is required for every clinic" has no matching field (Q-C2.1).
- Statuses: draft, submitted, under_review, needs_changes, approved, rejected, suspended; withdrawal is a
  terminal flag on decisions.
- **After approval the applicant cannot edit any application field**: the update policy allows only draft
  and needs_changes (`20261127090300:458-463`). A clinic's public name, phone and address are frozen until C2.

### A3. Clinic approval path
- `review_partner_application` (md5-pinned); permission `partner.clinic.decide` (`ops_admin`,
  `clinic_reviewer`, `super_admin`); gates in `partner_applications_validate` (P3 documents, L2 pin).
- On approval: `user_roles.partner` granted (one account-wide role); trigger `partner_applications_create_shop`
  makes a shop record for shops only and a `partner_listings` row for every type (L1). Clinics: listing only.
- Suspension revokes the partner role (hides listing); restore re-grants. Audit `partner_application.*`,
  `partner_document.*`, `listing.*`. Tests: 07, 09, 11, 13, 19, 20, 21.

### A4. Generic partner record and shop-only sites
- `partners` (`20261207120100`): generic `partner_type`, `reference` (SHP-/CLN-/DOC- generator since L1),
  `profile_state`, `owner_user_id` (immutable by trigger), **`application_id not null unique`** (one record
  per application). Generic in shape: `partner_effective_state`, `partner_lock`, `partner_record_events`,
  `partner_notifications`.
- **`partner_verified_on()` returns "Verified on" whenever `profile_state = 'approved'`** (`:241-253`; shop
  reads emit `verified_on`). Safe for shops (P1 meaning), **wrong for doctors/clinics** (hard rule 6).
- **No membership table**: `is_partner_member` checks `owner_user_id` only (P1 D6).
- Shop-only sites (must be extended or bypassed for clinics):

| Area | Sites |
|---|---|
| Owner/staff access | `shop_owner_access`, `shop_staff_record` (`partner_type = 'shop'`); `partner_location_owner` (L2) and `partner_notify` use `owner_user_id` directly |
| Workspace lookup | `my_partner_workspaces()` inner-joins `shop_profiles` (drives the partner guard) |
| Record creation | `partner_create_shop_record`; trigger `partner_applications_create_shop` |
| Staff lists/alerts | `admin_shop_list` (matches `^SHP-`), P2 alerts and escalation functions |
| Notifications | `partner_notifications_validate`: params only `change_kind` from `shop_change_kind` |
| L1 directory | `partner_listing_name`, `partner_listing_reasons`, `directory_row` (clinics: no hours/open-now), `directory_search`, `directory_cities`, `directory_nearest`; clinic data read from the application |
| App code | `apps/partner/src/portal/guard.ts`, `features/portal-shell/portal-page.tsx`, `portal-shell.tsx` (sample strip for non-shops), admin `queues/[type]/[id]` and `listings/[reference]` (shop-only links), `features/shops/components/shops-tabs.tsx` |

- Verdict: the record is reusable; its access, creation, notification, directory and workspace paths need
  clinic branches; `partner_verified_on` stays shop-only.

### A5. Reusable shop machinery
See the reuse map (§7).

### A6. Partner app clinic workspace
- Routes: `/w/[id]/clinic` (dashboard), `/clinic/profile`, `/clinic/doctors`, `/clinic/schedule`,
  `/clinic/appointments`, `/clinic/services`, shared `/documents`, `/earnings`, `/notifications`,
  `/settings`, `/help`; components `features/clinic/*`. Doctor workspace: `/doctor/*`, `features/doctor/*`.
- Workspace id: **application id** for clinics/doctors (shops: partner record id). Real workspaces show the
  **first 8 characters of the application id** as their reference (`portal/types.ts`, `guard.ts`), not CLN-.
  Real doctor workspaces hard-code `doctorMode: "online_only"` (`guard.ts`).
- Data seam `PartnerPortalData` (19 methods). `getPartnerData()` routes **only real shops** to real data;
  others use **`sampleData` when `isSampleEnv()`** (local development, Vercel preview/development) and
  **`emptyData`** in production.
- In development/preview a real clinic sees sample doctors, bookings, KPIs, earnings under a generic strip
  "Sample data. This is a layout preview, not your real information." (`portal-shell.tsx`,
  `en.json:764`), plus a **"Live: patients can find you" banner and a mostly-done checklist**
  (`portal/data/sample.ts:459`, `:443-452`) that contradict its real listing state.
- In production every clinic page is a placeholder; **the L2 "Your location on the map" card never renders**,
  because `/clinic/profile` returns `ModulePlaceholder` before reaching `LocationPanel`.
- `TODO_HCQ` support contacts (`config/company.ts`) are hidden only when `VERCEL_ENV === "production"`; they
  show in Vercel preview and in non-Vercel `next start` (a different rule from `isSampleEnv`).
- **Which builds do real clinics use?** Real partners should only use production. Preview builds are
  reachable by anyone with the link and read the same database (xPress), so a real clinic can see sample
  data there; C1 removes that.

### A7. Doctor side
- Independent doctor application: full name, qualifications, speciality, medical registration number,
  state council, experience, consult mode (`online`, `at_clinic`, `both`), languages; documents
  (P3-verified). On approval: listing only (DOC-); public "Registered Doctor" once the registration
  certificate is verified (L1). Doctor workspace pages: sample/empty.
- Addendum B: only UI badges (`VerifiedBadge`, `RegisteredBadge`; `BadgeType`). No doctor table, agreement
  record, state machine, **doctor-clinic link table**, or path for clinic-employed doctors.

### A8. Admin app
Queues per type with application detail, documents (verify/reject), decision panel, L2 location card,
notes; `/listings` (pins, hide, location requests, directory status). Shops additionally have `/shops`
(profiles, changes, files), alerts and escalation. Staff role labels in code: Super Admin, Admin
(`ops_admin`), Medical Shop Admin (`shop_reviewer`), **Clinic Admin (`clinic_reviewer`, an HCQ reviewer)**,
Doctor Admin.

### A9. Patient site
Real: `/clinics`, `/doctors`, `/shops` directory, details, nearest and online doctors, Home rows and shops
map. Clinic data comes from the **application** (frozen after approval, A2); clinics show "Call to check
timings". Sample-based: category strip, speciality grid, trust strip, `clinic-card`/`mode-chip`, signed-in
home fixtures; `/appointments` on fixtures. Home copy "See clinics, their doctors and visiting hours"
(`apps/web/src/i18n/messages/en.json:842`) promises roster and hours that do not exist. **No booking, slot,
appointment or payment model.**

### A10. Cross-cutting
Audit (`write_audit` md5-pinned; viewer prefixes incl. `listing.`), `app_settings`, HMAC rate limits,
recent sign-in, staff caps. Account deletion records intent only; partner rows reference users with `on delete
restrict`; P1 D3 shows "deletion requested" to staff and L1 delists. **No defined deletion behaviour for
clinic owners or doctors** (Q-C10.4). Notifications: in-app, shop record only; no SMS/WhatsApp/email
channel for partners (Q-C7.6).

### A11. One login, several workspaces
F3 (`partner_applications_one_active_idx`, `…090300:260`) allows one non-rejected application per account.
Relaxing it is **not** "an index change". It touches:
- `my_partner_state()` (**md5-pinned**) selects the single active application;
- `review_partner_application` (**md5-pinned**) grants/revokes **one account-wide `partner` role**:
  suspending a clinic would lock the same person out of their doctor workspace;
- `apps/partner/src/portal/guard.ts` reads exactly one `gate.state.application`.
A change needs new state/review wrappers (or versions), a per-record role model (membership), and guard and
resolver work, and is an **exception to the "never edit pinned functions" rule needing owner sign-off**
(Q-C3.3).

### A12. Baseline tests
See §8.

### A13. Regression-risk register
See §8.

### A14. UI inventory and states
Clinic pages use the Seed 1 portal shell (PortalPage, PageHeader, Card, KpiRow, ListingBanner,
ModulePlaceholder, Status, IdentityHeader, checklist) and `@acurexpress/ui` tokens and primitives; the P1 real
shop pages add profile-state banner, change control, checklist. Deviations today: Seed 1 inputs that do not
save, "illustrative" KPI/earnings cards, a `live` banner not tied to data.

States needed and whether a design exists:
| State | Phase | Data value | Shop design to reuse? |
|---|---|---|---|
| Profile draft / in review / changes requested / approved / paused | C2b | `partner_profile_state` | Yes (P1) |
| Suspended (application) | C2a | effective `suspended` | Yes (P1) |
| Licence expiring / expired | C2b | licence status | Yes (P1/P3) |
| Not listed + reason | C1 | listing reasons (L1.3) | Partly (admin card); partner version needed |
| Doctor Registered / Verified / suspended / expired | C3 | doctor state | **No** (Stitch) |
| Link requested / declined / active / ended | C4 | link state | **No** (Stitch) |
| Roster empty; no bookable doctors | C4/C6 | — | **No** (Stitch) |
| Slot held / hold expired / booking states / unlink with future bookings | C7 | booking state | **No** (Stitch) |

---

## 4. Reasoning (Step B)

### B1. Data model direction
- **Clinic record:** a `partners` row (`partner_type = 'clinic'`) plus `clinic_profiles`. **It adopts the
  existing listing reference (`CLN-`)**, not a new one (`/clinics/[reference]` URLs stay valid), and
  `partner_listings.partner_id` is backfilled. Workspace id switches to the record id; the application id
  stays accepted as an alias (as L2 already does).
- **Doctor record:** a `partners` row (`independent_doctor`) plus `doctor_profiles`, adopting the `DOC-`
  reference. A doctor is always its own record, also when linked to clinics (R1, Addendum C).
- **Labels:** `partner_verified_on`/`verified_on` stay shop-only. Doctor and clinic labels are derived on the
  server from a separate **verification record** (agreement version, signed_at, verified_at/by, expiry,
  revoked_at); pgTAP asserts no clinic/doctor read returns `verified_on`.
- **Links:** `clinic_doctor_links` (both record ids, state, requesting side, approvals per D6, per-link modes,
  ended_at/reason; history kept).
- **Membership:** `partner_members` (record, user, role). Once it exists, membership is the authority;
  `owner_user_id` only records the original applicant. Constraints to change later: `application_id not
  null unique` (a clinic-created doctor would need no application, Q-C4.1) and immutable `owner_user_id`
  (ownership transfer, Q-C10.2).

Alternatives considered:
| Choice | Picked | Rejected and why |
|---|---|---|
| Base record | Generic `partners` row | Dedicated clinic/doctor tables: duplicates review, notifications, audit, listing |
| Hours etc. | Decide in C2b: generalise `shop_*` (rename-free, type-aware access) vs clinic copies | Generalising touches tested shop paths (14-18); copies duplicate logic. Criterion: regression surface vs duplication, measured in the C2b spec |
| Membership timing | C2a (owner-only rows), roles in C10 | Waiting until C10 means rewriting every access check twice |

### B2. Booking engine boundary
- **One engine** for independent and clinic-linked doctors. Bookable unit: **doctor × place (clinic link or
  online) × service × time**, with capacity (default 1; >1 or tokens later per G5).
- **Conflicts:** an exclusion constraint (`btree_gist`) on (doctor, time range) over rows whose **status** is
  active (held, pending payment, confirmed, checked-in). A status filter only: an exclusion constraint cannot
  test `expires_at > now()`. The booking function locks the doctor row, flips expired holds in the range to
  `expired`, then inserts; a periodic sweep is housekeeping only. Buffers are applied at write time and
  stored on the row. Overlapping weekly patterns across links are refused when saved (scenario 4).
- **Time:** `timestamptz` storage, Asia/Kolkata display (India only, no DST).
- **Scale (100K users, D20):** slot reads dominate; index by doctor and day, cache public availability
  briefly (60 s like L1), keep writes in one definer function.
- Open for the C5 spec (alternatives table there): materialised vs computed slots; range exclusion vs
  occupancy rows (needed if capacity > 1); online sub-modes (video/audio, G9).

### B3. Requirement groups
| Group | Requirements |
|---|---|
| Profile management | R2 (non-booking fields), R7, address/map, licence |
| Roster and links | R1, R5, R9, Addendum C |
| Schedules and fees | R4, D7, G5, G10 |
| Public discovery | R1/R2 public page, roster, modes only when enabled (R10 scenario 2) |
| Booking and appointments | R6, D7, PC §5 flow, G7, R11 |
| Money | R8, D3, G2, G4 |
| Online consultations | R12, PC §6, R13 |
| Staff and lifecycle | R3, G6, pause/close, deletion, branches |

### B4. Safe now vs blocked
- **Safe now:** C1.
- **Owner-decidable, cheap to reverse:** C2a (record, reference adoption, owner-only membership, workspace id,
  unreviewed fields) after Q-C2.7/Q-C2.8.
- **Blocked (expensive to reverse):** licence semantics; doctor verification and agreement; link rules
  beyond D6; per-link schedule ownership; fees; payout mechanism; cancellation/refund; staff roles and
  patient-data scope; branches; F3.

### B5. What shop work gives clinics
Partner record and reference, profile review, effective state, hours/special days/closures/open-now, change
requests for reviewed fields, files and renewal, notifications, admin profile area, alerts and escalation,
document verification, listing, pins and pin moves. **Clinic-specific:** facilities, accessibility,
appointment instructions, services, modes, booking rules, cancellation policy, service area, roster, a clinic
licence instead of a drug licence.

### B6. Risks (ranked in §10)
Legal (money custody, telemedicine, state clinic registration), privacy (patient data in clinic views,
booking reasons), safety (status checks at booking time, impersonation via invites), operational (unlink or
suspension with future bookings), scale, regression (shop paths, pinned functions, listing pins).

---

## 5. Phase plan (Step C)

Changes from the owner's hypothesis: (1) a small **C1 truthful workspace** first (real clinics see sample data
today); (2) **C2 split** into C2a (record) and C2b (profile operations) to limit shop regressions; (3) a
**doctor record phase (C3) before links** (links need doctor records); (4) public clinic page after links,
before booking; (5) **C7 limited to offline at-clinic booking** (pay at clinic or no payment); online
consultations become **C9 behind a flag**, after money (they are prepaid, G4); (6) membership lands in C2a,
staff roles in C10.

| Phase | Goal | Flag | Can start? |
|---|---|---|---|
| C1 | Truthful clinic/doctor workspace | none | **Now** (after committing L1/L2) |
| C2a | Clinic record: creation + backfill, CLN- adoption, clinic team (owner + clinic admins by invitation), workspace id, editable unreviewed fields | none | **Owner answers recorded; can start after C1** |
| C2b | Profile operations: reviewed fields via change requests, hours, licence, review gate, admin Clinics area, notifications, directory reads the clinic profile | none | After Q-C2.1-C2.6 (HCQ) |
| C3 | Doctor record, Addendum B states, agreement, booking-enabled switch | `doctorVerification` (labels) | After Q-C3.x |
| C4 | Doctor-clinic links (D6), invites, roster | none | After Q-C4.x |
| C5 | Schedules, modes, fees, slot engine | none (no public booking yet) | After Q-C5.x |
| C6 | Public clinic page with roster | none | After C4 |
| C7 | Offline at-clinic booking and appointments | `clinicBooking` (off) | After C5, Q-C7.x |
| C8 | Money: collection into HCQ's account, refunds, ledger, weekly amount-owed reports (payout outside the app) | `onlinePayments` (off) | After Q-C8.x |
| C9 | Online consultations | `onlinePrescribing`/new `onlineConsults` (off) | After C8, Q-C9.x, HCQ launch gate |
| C10 | Clinic staff, offboarding, pause/close, erasure | none | After Q-C10.x |

### C1 Truthful workspace
- Scope: real clinic/doctor workspaces use `emptyData` in every environment (samples only for `sample-*`);
  dashboard banner from the real listing reasons (L1.3); `LocationPanel` rendered on `/clinic/profile` even
  when the profile is a placeholder; real reference (`CLN-`/`DOC-`) instead of the UUID prefix; doctor mode
  from the application, not hard-coded; `TODO_HCQ` hidden for real workspaces in every environment; web Home
  "visiting hours" copy corrected; copy audit (§9).
- Non-scope: new features. Preconditions: L1/L2 committed; baseline recorded. Tasks: partner app (+ web copy);
  unit + journeys. Regression: sample workspaces and real shop data unchanged.

### C2a Clinic record
- Scope: `partners` row for clinics on approval (reuse the existing trigger name), idempotent backfill for
  approved/suspended clinics, **adopt the listing `CLN-` reference**, backfill `partner_listings.partner_id`,
  `partner_members` with several people per clinic from the start (roles owner and clinic admin; invite by
  email or phone, accept, remove; every action audited with the person, not the clinic; each member sees a
  role-specific view; `is_partner_member`, `partner_location_owner`, `partner_notify` read it),
  `my_partner_workspaces` for clinics, workspace id switch with alias, `clinic_profiles` with fields that
  need no review (description, email, facilities, accessibility, appointment instructions). The directory
  keeps reading the application. Non-scope: reviewed fields, hours, licence, admin area.
- Regression: shop paths unchanged (14-18, 20, 21); reference equality and pin-current checks (pgTAP).

### C2b Profile operations
- Scope: reviewed fields (name, main phone, logo, address/map, licence) via change requests (address moves
  must keep or re-confirm the pin key, L2); hours/special days/closures; licence tracking (Q-C2.1); profile
  review and states; notifications (validator extended); admin Clinics area; directory reads the clinic
  profile and hours (open-now for clinics). Non-scope: doctors, booking.

### C3 Doctor record and states
- Scope: `doctor_profiles`, verification record and states (Addendum B), agreement upload and admin
  confirmation (G16), per-doctor booking-enabled switch for Registered doctors (Addendum B), admin doctor
  area, ABDM identifier columns (D5, empty), public doctor page from the profile.

### C4 Doctor-clinic links
- Scope: `clinic_doctor_links` (D6), invite flow (Q-C4.1), roster pages for clinic and doctor, admin link
  queue, unlink with history (D6). Risk: impersonation by invite (registration number must match a verified
  doctor record).

### C5 Schedules, modes, fees, slot engine
- Scope: per-link offline patterns and exceptions, doctor online pattern, clinic mode switch (PC §21), clinic
  hours as constraint, fees (G10, D3), slot computation, conflict rules (B2). No public booking.

### C6 Public clinic page
- Scope: clinic page with profile, map, hours, modes, roster and doctor cards; booking buttons hidden.

### C7 Offline at-clinic booking
- Scope: holds, booking states (R6), status checks at hold/confirm (hard rule 5, Addendum C), check-in,
  reschedule, cancel, no-show, notifications (Q-C7.6 channels), clinic appointment list scoped by D8 and
  Q-C7.2, family/child bookings (G8). Pay at clinic or no payment. Depends on C5, Q-C7.1.

### C8 Money
- Scope (Q-X1 decided): all patient payments go to HCQ's single account through the gateway (Q-C8.4);
  ledger, payment states, refunds, webhook idempotency (PC §16 scenario 10); a **weekly amount-owed report
  per partner** for HCQ finance (with export) and the matching statement on the partner's earnings page;
  optionally HCQ marks a week "paid" with its bank reference (Q-C8.5).
- Non-scope: moving money to partners. HCQ pays by bank transfer outside the app. No split settlement, no
  partner onboarding with the gateway, no partner bank details in the app (Q-C8.6).

### C9 Online consultations
- Scope: video vendor (Q-C9.1), consent, emergency notice, join window, interruption handling, prepaid
  online booking, D4 processor register entry, launch gate (D0). PC §16 scenario 3.

### C10 Clinic lifecycle
- Scope: further staff roles beyond owner, clinic admin and front desk (Q-C10.1), scoped RLS tests per
  role, ownership transfer, pause/close, deletion (Q-C10.x). Team basics land earlier: owner and clinic
  admin in C2a, front desk in C7 (Q-C7.5).

Every phase: all existing suites green (incl. `13_p1_legacy`), a new pgTAP file, journeys for new flows.

---

## 6. Questions and decisions (Step D)

Format per question: question · why open · options (consequence) · **recommendation** · decider · **default**
(PC default or proposed) and cost of changing later.

### Already decided (not asked again)
| Topic | Decision |
|---|---|
| Doctor may link to several clinics | PC §21 "Yes"; PC §3 |
| Who approves a link | D6: either side requests; other side and admin approve |
| Clinic membership does not verify a doctor | PC §20 (Addendum C), hard rule 6 |
| Modes | PC §21: set per doctor; a clinic can switch a mode off; no overlaps (D7) |
| Unlinked doctor / suspended doctor with bookings | D6 + G17: bookings flagged, admin alerted per booking, patient offered another doctor or a full refund (refund detail: Q-C7.4) |
| Health data visibility | D8 |
| Video | D15 + D4 (no recording; India hosting; listed processor); vendor open (Q-C9.1) |
| Who collects money | PC §21 and G2: HCQ collects and pays out (mechanism: Q-X1) |
| Verification checklist | D5: configurable; manual registration check |

### Actions (not questions)
- **A-1** Owner supplies the brief (v1.0 + Addendum) to check sections 03, 09, 10, 15.
- **A-2** Owner commits L1/L2 (precondition for C1).

### Cross-cutting
- **Q-X1 — Decided (owner, 2026-12-11, agreed with HCQ):** HCQ collects every payment into its own account
  and settles with partners **weekly by bank transfer, outside the app**. This replaces PC default G2 (split
  settlement). The ledger stays neutral, so moving to split settlement later changes only the payout step.
  Legal note for HCQ (D0 launch gate): holding partners' money may fall under RBI payment-aggregator rules;
  HCQ's adviser should confirm before C8 goes live.
- **Q-X2 — Decided (owner):** weekly for all partner types. Stored as a setting (PC §11 allows other cycles
  by agreement), default weekly.
- **Q-X3 (C10, admin)** Target staff roles: owner note (SuperAdmin, medicalAdmin, clinicAdmin, doctorAdmin,
  Admin) vs code (super_admin, ops_admin, shop/clinic/doctor reviewer) vs G18 (verification, finance, support,
  content, super admin). · **Rec:** keep code roles; add finance (C8) and support (C7). · Owner (technical) +
  HCQ (finance/support). · **Proposed default:** code roles (labels changeable anytime).
- **Q-X4 (all)** Rename the staff label "Clinic Admin" (an HCQ reviewer) to "Clinic Reviewer" so it is not
  confused with the clinic's own administrator? · **Rec:** yes. · Owner. · **Proposed default:** rename (cheap).

### C1
- **Q-C1.1** Real workspaces never show samples, in any environment? · **Rec:** yes. · Owner. · **Proposed
  default:** yes (trivial).

### C2a / C2b
- **Q-C2.1 (C2b)** What is the clinic licence? Only a registration number and certificate are captured. ·
  (a) the registration certificate is the licence, add authority and expiry (renewal like shops); (b) a
  separate establishment licence document. · **Rec:** (a). · HCQ Care. · **Proposed default:** (a), expiry
  optional; adding (b) later = form and review change.
- **Q-C2.2 (C2b)** Which fields need HCQ review before going public? · **Rec:** name, main phone, logo,
  address/map, licence reviewed; others live. · Owner. · **Proposed default:** as rec (cheap).
- **Q-C2.3 (C2b)** Facilities and accessibility: fixed lists or free text? · **Rec:** fixed lists + note. ·
  HCQ Care (lists). · **Proposed default:** starter list labelled for review (cheap).
- **Q-C2.4 (C2b)** "Service area": what is it? · **Rec:** not shown at launch. · HCQ Care. · **Proposed
  default:** omit (adding later = one field).
- **Q-C2.5 (C2a/C7)** Appointment instructions in C2a (free text, unreviewed); booking rules and cancellation
  policy with booking (C7)? · **Rec:** yes. · Owner. · **Proposed default:** yes.
- **Q-C2.6 (C2b)** Branches: one clinic record per branch? · **Rec:** yes; organisation grouping later. · HCQ
  Care. · **Proposed default:** separate records (later grouping = new table, no data loss).
- **Q-C2.7 (C2a)** Profile review before public listing (two steps like shops) or application approval
  enough? · **Rec:** two steps like shops; existing clinic listings stay visible during migration. · Owner. ·
  **Proposed default:** as rec.
- **Q-C2.8 (C2a)** Adopt the existing `CLN-` listing reference as the clinic record reference? · **Rec:** yes
  (URLs stay). · Owner. · **Proposed default:** yes (changing later breaks URLs).

### C3 Doctors
- **Q-C3.1** Verified doctor: which checks (D5 configurable), agreement (G16: signed PDF, admin confirms),
  expiry? · **Rec:** G16; expiry as a setting. · HCQ Care. · **PC default G16**; expiry proposed 12 months
  (a setting, cheap).
- **Q-C3.2** Per-doctor "booking enabled" switch for Registered doctors (Addendum B: bookings only if admin
  enables and checks complete)? · **Rec:** yes, admin-controlled. · HCQ Care. · **Proposed default:** off until
  admin enables.
- **Q-C3.3** One login for a clinic owner who is also a doctor (relax F3)? · Cost: A11 (pinned functions,
  account-wide role, guard). · **Rec:** yes, one application per type, delivered with membership roles; needs
  owner sign-off for the pinned-function exception. · Owner (technical) + HCQ. · **Proposed default:** keep F3
  until C3 (relaxing later = wrappers + role model + guard).
- **Q-C3.4** Store ABDM identifiers (HPR, HFR) now as optional fields (D5)? · **Rec:** yes, empty. · Owner. ·
  **Proposed default:** yes.

### C4 Links
- **Q-C4.1** A clinic adds a doctor who never registered: invite (doctor registers and accepts) or clinic
  creates the record? · **Rec:** invite; the doctor owns the record (needs no schema change to
  `application_id`). · HCQ Care. · **Proposed default:** invite (clinic-created records later = schema change).
- **Q-C4.2** Must an invited doctor be an approved Registered Doctor before appearing on the roster? ·
  **Rec:** yes (registration certificate verified); Verified separate (Addendum C). · HCQ Care. ·
  **Proposed default:** yes.

### C5 Schedules and fees
- **Q-C5.1** Who edits a doctor's per-clinic offline schedule? · PC §3/§21: availability at doctor level;
  PC §5: the link defines it. · (a) doctor only; (b) clinic proposes, doctor accepts; (c) clinic edits. ·
  **Rec:** (b). · HCQ Care. · **Proposed default:** (b) (changing later = permission change).
- **Q-C5.2** Modes: doctor mode **and** per-link mode **and** the clinic's switch-off (PC §21): confirm the
  three layers and that a clinic cannot turn a mode on that the doctor has off? · **Rec:** confirm. · HCQ
  Care. · **Proposed default:** as rec.
- **Q-C5.3** May a clinic add its own charge or set its doctors' fees? · G10: doctor sets within HCQ limits;
  platform charge separate. · **Rec:** no clinic charge at launch. · HCQ Care. · **PC default G10**; adding a
  clinic charge later = fee rule change.
- **Q-C5.4** Slot length and buffer defaults (fixed slots at launch, G5)? · **Rec:** 15 min, buffer 0, both
  settings. · HCQ Care. · **PC default G5** + proposed values (cheap).
- **Q-C5.5** Patient ranking: best match, soonest slot, nearest (G11)? · **Rec:** G11. · HCQ Care. · **PC
  default G11**.

### C7 Booking
- **Q-C7.1** Payment timing for clinic visits: prepaid or pay at clinic, per clinic (G4)? · **Rec:** G4; C7
  ships pay-at-clinic only. · HCQ Care. · **PC default G4**.
- **Q-C7.2** Which booking details a clinic admin sees (D8 excludes health records): name, phone, time, mode,
  status; booking reason? · **Rec:** no free-text reason or symptoms in clinic views or notifications. ·
  HCQ Care (privacy). · **Proposed default:** as rec.
- **Q-C7.3** Cancellation, reschedule, no-show rules and who may cancel (patient, clinic, doctor, admin)? ·
  G7: HCQ base rule, adjustable; doctor cancels = full refund + rebooking. · **Rec:** G7; all four may cancel
  with reasons. · HCQ Care. · **PC default G7**.
- **Q-C7.4** Refund when a link ends or a doctor is suspended with paid bookings (D6/G17 leave the amount
  open)? · **Rec:** full refund. · HCQ Care. · **Proposed default:** full refund.
- **Q-C7.5** Front-desk bookings at launch: owner-only operation acceptable, or a minimal Clinic Staff role in
  C7 (G6)? · **Rec:** minimal role in C7 if clinics take walk-in bookings. · HCQ Care. · **PC default G6**.
- **Q-C7.6** Notification channels for booking events: in-app only, SMS (DLT templates, lead time), WhatsApp,
  email? · **Rec:** in-app + SMS; start DLT registration early. · HCQ Care. · **Proposed default:** in-app
  only until DLT is registered.
- **Q-C7.7** Family and child bookings (G8): patient books for family members; a child needs a guardian
  account? · HCQ Care. · **PC default G8**.
- **Q-C7.8** Future bookings when a clinic is suspended? · **Rec:** G17 pattern. · HCQ Care. · **Proposed
  default:** G17 pattern.

### C8 Money
- **Q-C8.1** = Q-X1. **Q-C8.2** Commission/platform fee and settlement statement contents? · **Rec:** formula
  as configuration (D3); statement per partner per cycle. · HCQ Care. · **Proposed default:** placeholder rates
  (D3). **Q-C8.3** Refund timing and who bears gateway fees? · **Rec:** refunds within the gateway's standard
  window; HCQ bears fees on doctor-side cancellations. · HCQ Care. · **Proposed default:** as rec.
  **Q-C8.4** Gateway provider? · **Rec:** shortlist in PC §24. · Owner + HCQ. · **Proposed default:** none
  until chosen (blocks C8).
- **Q-C8.5** What does HCQ finance need from the app for the weekly payout? · **Rec:** a weekly report per
  partner (bookings, fees, refunds, platform fee, amount owed) with a download, and a "mark as paid" step
  with date and bank reference so the partner sees "Paid on". · HCQ Care. · **Proposed default:** as rec
  (dropping "mark as paid" later is cheap).
- **Q-C8.6** Partner bank account details: kept by HCQ outside the app (with the agreement)? · **Rec:** yes
  at launch; keeps sensitive bank data out of the database. · HCQ Care. · **Proposed default:** outside the
  app (adding them later = new encrypted fields + staff reveal audit).

### C9 Online consultations
- **Q-C9.1** Video vendor (from the PC §24 shortlist) and its data terms? · HCQ Care + owner. · blocks C9.
- **Q-C9.2** Telemedicine eligibility and consent wording (PC §14 checklist)? · HCQ Care (legal). · blocks C9.

### C10 Staff and lifecycle
- **Q-C10.1** Clinic staff roles beyond G6 "Clinic Staff"? · **Rec:** G6 only at launch. · HCQ Care. ·
  **PC default G6**.
- **Q-C10.2** Ownership transfer when a clinic changes hands? · **Rec:** via membership, admin-approved. ·
  HCQ Care. · **Proposed default:** admin-assisted only.
- **Q-C10.3** Pause vs close a clinic, and what patients see? · **Rec:** pause hides from search, keeps
  bookings; close ends future bookings (G17 pattern). · HCQ Care. · **Proposed default:** as rec.
- **Q-C10.4** Account deletion by a clinic owner or doctor with booking or money history? · **Rec:** P1 D3
  pattern: delist, keep records for the legal period. · HCQ Care (legal). · **Proposed default:** P1 D3.

### Owner decisions (2026-12-11)
- All List 1 recommendations accepted: Q-X3 (keep code roles; finance and support later), Q-X4 (rename the
  staff label to "Clinic Reviewer"), Q-C1.1, Q-C2.2, Q-C2.5, Q-C2.7, Q-C2.8, Q-C3.4, Q-C8.4 (shortlist).
- **Q-C3.3 reframed by the owner:** the need is a **clinic team**: several people (owner, clinic admin, front
  desk, the clinic's doctors) signed in at the same time on their own devices, each seeing what is for them.
  Decision: **one login per person**, never a shared login (sign-in codes reach one device only, the audit
  log must name the person, removing one person must not affect others, D8 views per role). Sessions are
  already per device (docs/AUTH.md: "sign out" vs "sign out everywhere"). Delivery: team table with owner and
  clinic admin in C2a; front desk role in C7 (Q-C7.5); doctors join with their own doctor accounts through
  links (C4). "Clinic Reviewer" is an HCQ staff role in the admin app, not a clinic member.
- **Q-C8.5 and Q-C8.6 accepted as proposed** (owner, 2026-12-11): weekly amount-owed report per partner with a
  download and a "mark as paid" step with the bank reference; partner bank details stay outside the app.
- **Build order (owner, 2026-12-11):** build the phases in order, one spec and review each. Unanswered HCQ
  questions use the defaults in §6, built as settings where possible (PC §23), and are listed in each phase
  report so HCQ answers can still change them.
- Still open (technical, later): one person who is both a clinic owner and an independent doctor (F3, A11).
  Default: keep F3 until C3; revisit with the team table.

### List 1: the owner decides
Q-X3 (technical part), Q-X4, Q-C1.1, Q-C2.2, Q-C2.5, Q-C2.7, Q-C2.8, Q-C3.3 (technical part and the
pinned-function exception), Q-C3.4, Q-C8.4 (technical part), A-1, A-2, and the technical choices in §4.

### List 2: for HCQ Care (paste-ready)

> **A-CureXpress: clinic and doctor features, questions for HCQ Care**
> We are planning the clinic and doctor parts of A-CureXpress. Below is what we understand from the brief,
> then the questions we need answered. Each question has our suggested answer in brackets; if you agree,
> no reply is needed for that item. Please reply by question number.

**We understand that:**
1. A clinic and a doctor are separate accounts. A doctor keeps their own profile when they work with clinics.
2. A doctor can work with several clinics. Either side asks to link; the other side and HCQ approve.
3. One doctor can never be booked in two places or modes at the same time.
4. Only the treating doctor and the patient see health records.
5. Fees and commissions are settings HCQ can change, not fixed in the software.
6. HCQ collects every patient payment into its own account and pays clinics and doctors weekly by bank
   transfer, outside the app. The app records the payments and shows what each partner is owed.
7. Video consultations use an outside video service, are never recorded, and patient data stays in India.

**Questions:**
1. (Q-C8.5) For the weekly payout, what should the app give your finance team? [A weekly report per partner
   with a download, and a "mark as paid" step with the bank reference so partners see "Paid on"]
2. (Q-C8.6) Will you keep partners' bank details outside the app, with their agreements? [Yes] Please also
   ask your legal adviser to confirm that HCQ may hold partners' money before paying them (payment-aggregator
   rules).
3. (Q-X3) Which admin roles do you need besides the current reviewers? [Add Finance and Support later]
4. (Q-C2.1) Is the clinic registration certificate the clinic's licence, and does it expire? [Yes; expiry date optional]
5. (Q-C2.3) May we use a starter list for clinic facilities and accessibility for you to review? [Yes]
6. (Q-C2.4) What does "service area" mean for a clinic? [Not shown at launch]
7. (Q-C2.6) Is each branch of a clinic registered as its own clinic? [Yes]
8. (Q-C3.1) What must a doctor do to become "A-CureXpress Verified", and for how long does it last? [HCQ checks + signed agreement uploaded and confirmed; valid 12 months]
9. (Q-C3.2) Should HCQ switch on bookings per doctor before a doctor can be booked? [Yes]
10. (Q-C3.3) May a clinic owner who is also a doctor use one login for both? [Yes]
11. (Q-C4.1) When a clinic adds a doctor, should the doctor register and accept an invitation? [Yes]
12. (Q-C4.2) Must that doctor first be approved by HCQ as a Registered Doctor? [Yes]
13. (Q-C5.1) Who sets a doctor's timings at a clinic? [The clinic proposes, the doctor accepts]
14. (Q-C5.2) Can a clinic only switch off a mode (in-clinic or online) that a doctor offers, not switch one on? [Yes]
15. (Q-C5.3) May a clinic add its own charge to a doctor's fee? [No]
16. (Q-C5.4) What appointment length and gap between appointments should we start with? [15 minutes, no gap]
17. (Q-C5.5) How should search results be ordered? [Best match, then soonest slot, then nearest]
18. (Q-C7.1) Do patients pay at the clinic or in advance for clinic visits? [Each clinic chooses; we start with pay at clinic]
19. (Q-C7.2) What may clinic staff see about a patient's booking? [Name, phone, time, mode, status; not the reason or symptoms]
20. (Q-C7.3) What are the cancellation, reschedule and no-show rules, and who may cancel? [HCQ basic rule, clinics adjust; if the doctor cancels, full refund]
21. (Q-C7.4) If a doctor leaves a clinic or is suspended, do patients with paid bookings get a full refund? [Yes]
22. (Q-C7.5) Do clinics need a front-desk staff login at launch? [Yes, one "Clinic Staff" role for bookings and arrival]
23. (Q-C7.6) Which messages should patients and clinics receive (in-app, SMS, WhatsApp, email)? [In-app and SMS; SMS needs DLT registration first]
24. (Q-C7.7) Can a patient book for family members and children? [Yes; a child needs a guardian's account]
25. (Q-C7.8) What happens to bookings if a clinic is suspended? [HCQ contacts each patient: another doctor or a full refund]
26. (Q-C8.2) What is the platform fee or commission, and what should a partner's payment statement show? [Settings; placeholder rates in testing]
27. (Q-C8.3) How fast are refunds, and who pays the payment provider's fees? [Provider's standard time; HCQ pays when the doctor cancels]
28. (Q-C9.1) Which video provider should we use? [We will send a shortlist]
29. (Q-C9.2) Please confirm the telemedicine rules and consent wording with your adviser. [Required before online consultations go live]
30. (Q-C10.2) How should clinic ownership change hands? [Through HCQ support]
31. (Q-C10.3) What should patients see when a clinic pauses or closes? [Paused: hidden from search; closed: future bookings handled as in 25]
32. (Q-C10.4) When a clinic owner or doctor deletes their account, how long must records be kept? [Delist; keep records for the legal period]
33. (C2b-2) Should a clinic with an expired licence be hidden from patients, as a medical shop is? [Yes, hide until renewed]
34. (C3b-1) Must removing a doctor's Verified badge be approved by two HCQ staff? [No at launch: one reviewer with a written reason, audited]
35. (C3b-2) How do doctors get the A-CureXpress agreement to sign? [HCQ emails it; a download in the app later]
36. (C8a) For visits paid at the clinic: is the platform fee owed to HCQ by the clinic, and should visits the clinic never marks completed or no-show count towards it? [The clinic owes the fee; unmarked visits are shown but not counted]

---

## 7. Reuse map

| Shop machinery | Clinic need | Verdict |
|---|---|---|
| `partners` record, reference, profile state, effective state, lock, events | Clinic and doctor records | **Reuse with changes** (creation, reference adoption, workspace id; `application_id` unique and immutable `owner_user_id` constrain C4/C10) |
| `partner_verified_on` / `verified_on` | Labels | **Do not reuse** for doctors/clinics (B1) |
| `is_partner_member` (owner only) | Owner now, staff later | **Rebuild** as `partner_members` (C2a) |
| Hours, special days, closures, `shop_open_state` | Clinic hours | **Reuse with changes** (decided in C2b) |
| Change requests, address read-only | Reviewed clinic fields | **Reuse with changes** |
| Licence tracking and renewal | Clinic licence | **Reuse with changes** after Q-C2.1 |
| `partner_notifications` | Clinic notices | **Reuse with changes** (validator, kinds) |
| Checklist and profile review | Same | **Reuse with changes** |
| Admin Shops area, alerts, escalation | Admin Clinics area | **Reuse with changes** |
| Map location (L2), Google loaders, geocoding | Same | **Reuse with changes**: moving the address source must keep the pin address key (copy byte for byte or re-confirm) |
| Public directory (L1) | Clinic profile data, hours | **Reuse with changes** |
| P3 document verification, T4 documents, D25 gate | Clinic and doctor documents | **Reuse as is** |
| Seed 1 clinic and doctor pages | Real pages | **Reuse layouts**, replace data, remove sample copy |

---

## 8. Regression-risk register and baseline

### Baseline (run 2026-12-11, before any clinic work)
Run on the local stack, uncommitted working tree (L1/L2 included), local database not reset first.

| Suite | Result |
|---|---|
| `pnpm lint` | 7/7 tasks pass |
| `pnpm typecheck` | 6/6 tasks pass |
| Unit (Vitest) | 1,254 pass, 0 fail: config 6, core 293, ui 27, db 99, partner 233, admin 204, web 392 |
| `pnpm db:test` (pgTAP) | 21 files, 1,327 tests, PASS |
| Smoke e2e + axe | web 121, admin 10, partner 13: all pass |
| Partner journeys | 29 pass |
| Admin journeys | 33 pass |
| Web sign-in suite (`test:e2e:auth`) | **50 pass, 9 fail** (37.5 min) |

The 9 failures, **not diagnosed** in this read-only task (the log holds only the reporter lines):
- `directory.spec.ts:153` online-only doctor in the online section (5 s): L1 test; possibly local data
  left by earlier journeys.
- `profile-contacts.spec.ts:71` T6 taken email (3.3 min), `signed-in-home.spec.ts:27` and `:44` (15.2 and
  7.5 min): long waits suggest sign-in codes or rate limits timing out.
- `signed-in-home.spec.ts:110` layout shift (both projects), `:44` at 360 px, and both
  `signed-in-home.fixtures.spec.ts` tests: the browser logged "section failed: your_doctors", so a Home
  section errors in this build.

Before C1 starts: `pnpm db:reset`, rerun the sign-in suite, and diagnose what remains (fixing is outside this
task). Any failure that persists is pre-existing, not caused by clinic work.

### Register
| Area | Touched by | Risk | Protection |
|---|---|---|---|
| Pinned functions (`review_partner_application`, `my_partner_state`, `partner_allowed_transitions`, `write_audit`, `admin_queue_counts`, `audit_metadata_visible`) | Approval, F3 | Test 13 fails | Never edit; wrappers; F3 change only with owner sign-off (A11) |
| `partner_applications` trigger list | Record creation | Pinned names | Reuse `partner_applications_create_shop` (create or replace) |
| `partner_applications_validate` | Gates | Lost gates | Always from the latest body; 07/19/20/21 |
| Shop-only sites (A4 table) | C2a/C2b | Shops break | Keep shop functions; clinic branches; tests 14-18 |
| Listing reference and pins | C2a/C2b | Broken URLs, pins drop off | Reference adoption + pin-current pgTAP checks |
| `partner_notifications_validate` | C2b | Shop notices rejected | Additive params; 14/15 |
| L1 directory functions | C2b | Directory regressions | 20/21 + web directory journeys |
| Partner composite seam, guard | C1, C2a | Shop data path | `composite.test.ts`, portal journeys |
| Admin queues and listings | C2b | Review flows | Admin journeys |

---

## 9. Sample data and misleading copy for real clinics and doctors (C1 actions)

| Where | What a real workspace sees | C1 action |
|---|---|---|
| All clinic/doctor pages, dev and preview (`portal/data/index.ts`, `sample.ts`) | Sample doctors, appointments, schedule, services, KPIs, earnings under a generic "Sample data" strip | Real workspaces never use `sampleData` |
| Clinic dashboard banner and checklist (`sample.ts:459`, `:443-452`) | "Live: patients can find you", mostly-done checklist | From the real listing reasons |
| `/clinic/profile` in production (`page.tsx`) | Placeholder; L2 map card unreachable | Render `LocationPanel` regardless |
| Workspace reference (`portal/types.ts`, `guard.ts`) | First 8 characters of the application id | Show `CLN-`/`DOC-` |
| Doctor workspace mode (`guard.ts`) | Always "online only" | From the application |
| KPI row, earnings snapshot (`illustrative`) | Illustrative numbers | Hide for real workspaces |
| Help page, footer (`config/company.ts`) | `TODO_HCQ` contacts in preview and non-Vercel builds | Hide for real workspaces everywhere |
| Seed 1 forms (profile, services, schedule) | Inputs that do not save | "Coming soon" until C2/C5 |
| Doctors, appointments, earnings, settlements | Sample data | "Coming soon" until C4/C7/C8 |
| Doctor workspace (`/doctor/*`: availability, clinics, consultations, fees) | Sample data | "Coming soon" until C3-C9 |

Patient-site note (not seen by clinics): Home "See clinics, their doctors and visiting hours"
(`apps/web/.../en.json:842`) overpromises; correct in C1.

---

## 10. Risks (ranked)

| # | Risk | Owning phase | Mitigation |
|---|---|---|---|
| 1 | Money custody under payment-aggregator rules (Q-X1 decided: HCQ holds funds) | C8 | HCQ legal confirmation before C8 goes live (List 2, item 2) |
| 2 | Patient data in clinic views and notifications (booking reasons, symptoms) | C7 | Q-C7.2; no free text in clinic views/notices; RLS tests per role |
| 3 | Booking accepted for a suspended/unverified doctor or closed clinic | C7 | Server-side status checks at hold, confirm and payment webhook (hard rule 5) |
| 4 | Doctor impersonation through clinic invites | C4 | Link only to verified doctor records; admin approval (D6) |
| 5 | Remote database ahead of committed code | C1 | Commit L1/L2 first (A-2) |
| 6 | Regressions in shop paths and pinned functions | C2a/C2b | §8 register |
| 7 | Listing URL and pin loss on migration | C2a/C2b | Reference adoption; pin checks |
| 8 | Unlink/suspension with future bookings | C4/C7 | D6/G17 flows, admin alerts |
| 9 | Minors and guardians | C7 | G8 |
| 10 | Telemedicine compliance | C9 | Flag off; HCQ launch gate (D0) |
| 11 | Scale of slot reads; retention of bookings, holds, ledger | C5/C7/C8 | Indexes, short caches, partitioning plan in C5/C8 specs |
| 12 | Audit of booking edits and staff viewing booking lists | C7/C10 | Audit actions defined per spec |

---

## 11. Recommendation

Start **C1** now (after A-2): it removes misleading data from real clinic and doctor accounts and needs no
answers. Then **C2a** once the owner answers Q-C2.7 and Q-C2.8. Send **List 2** to HCQ Care now so answers for
C2b-C10 arrive while C1 and C2a are built.

## Review log

| Round | Date | Result |
|---|---|---|
| 1 | 2026-12-11 | Three Goldfish reviewers (design, codebase-details, comprehension): not ready, 6 blockers, 24 majors, 21 nits. |
| — | 2026-12-11 | Rev 4: Q-X1/Q-X2 decided (HCQ collects, weekly bank transfer outside the app); C8 scope narrowed; Q-C8.5/C8.6 added; List 2 items 1-2 replaced. |
| — | 2026-12-11 | Rev 3: owner decisions recorded; Q-C3.3 reframed as clinic team (one login per person, team in C2a). |
| — | 2026-12-11 | Rev 2 applies all blockers and majors: baseline recorded; List 2 rewritten (intro, plain words, one question each, settled items removed, missing ones added); online consultations as C9 behind a flag and flags per phase; `verified_on` kept shop-only; L2 card reachability, F3 cost, reference adoption, pin key, C2 split, hold handling, shop-only site table, settled questions moved to "Decided", PC-default labels, Q-X1 reframed, missing decisions (G8, G6, booking switch, channels, G11, ABDM), risks ranked, alternatives, glossary, corrected citations, UI state table. |
