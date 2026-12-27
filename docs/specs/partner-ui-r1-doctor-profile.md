# UI-R1: partner shell re-skin and Doctor "My profile" redesign

Status: **approved by the owner 2026-12-27** ("yss": every recommendation in §17 accepted). Building in stages T1-T4. UI only: no schema, migration, RLS, grant, server action, validation, permission or business-rule change.
Step 1 of the partner redesign. Later steps (dashboard, appointments, availability, clinic pages) reuse the shell and parts built here.

References (visual direction, not a pixel spec; sample data in them is never copied): 0-current (today's page), 1-desktop (target), 2-states, 3-dialogs. Saved in `docs/designs/partner-ui-r1/` (D7).

## 1. Goals

- A calmer, more organised partner shell: dark navy sidebar, clean top bar, left-aligned 12-column content area.
- A Doctor profile page where status (verification, bookings, agreement) reads at a glance, the doctor sees a live preview of their public card while editing, and credentials sit in one aligned table.
- Every fact on screen comes from real data, appears once, and never claims something the product does not do.

## 2. Non-goals

- No new data, RPC, column or setting. No change to `my_doctor_profile`, `save_my_doctor_profile`, change-request or agreement actions, their validation or their messages.
- No renewal flow, photo upload, ratings, reviews, online payment, video, prescriptions or "Book a visit" in the preview.
- No restyle of other pages' contents (dashboard, availability, clinic and shop pages keep their content; they only get the new shell).
- No route, loader, action or RPC rename.

## 3. Coordination

- `docs/specs/booking-bp0a.md` T2 and T3 (doctor mode label `workspaceTypeLabel`, sample-only menu items `sampleOnly`/`navFor`, copy) are **built and committed**. The partner app has no uncommitted changes. UI-R1 builds on them and does not undo them.
- The working tree has uncommitted **web** work (PA1, appointment list). UI-R1 does not touch `apps/web`.

## 4. What exists today (discovery)

### 4.1 Shell (`apps/partner/src/features/portal-shell`)

| Part | File |
|---|---|
| Shell root (server): sidebar, top bar, sample strip, main, footer | `portal-shell.tsx` |
| Sidebar 248 px / 72 px rail, logo, switcher, menu, "Need help?" box, collapse | `sidebar.tsx`, `sidebar-state.tsx`, `sidebar-pref.ts` |
| Workspace switcher (card and tile) and `WorkspaceTile` | `workspace-switcher.tsx` |
| Top bar (breadcrumb, EN/हिंदी, bell with count, user menu; mobile app bar) | `top-bar.tsx`, `user-menu.tsx` |
| Mobile bottom nav and More sheet | `bottom-nav.tsx` |
| Page wrapper, guard and header | `portal-page.tsx`, `ui/page-header.tsx` |
| Menu config (labels, segments, `sampleOnly`) | `portal/nav.ts` |
| Initials | `initialsOf()` in `types.ts` (one function, already used by both switcher and user menu) |
| Building blocks | `ui/card`, `ui/fields`, `ui/form` (`usePortalForm`: dirty, discard, validation), `ui/save-bar` (`StickySaveBar`), `ui/confirm-dialog`, `ui/file-picker`, `ui/choice-cards`, `ui/status`, `ui/status-badge`, `ui/verification-badge`, `ui/data-table`, `ui/tabs`, toasts from `@acurexpress/ui` |
| Shared primitives (`packages/ui`) | button, badge, dialog, alert-dialog, dropdown-menu, popover, sheet, `Logo` (has `tone="light"`: white tile behind the mark, white wordmark), `VerifiedBadge`, `RegisteredBadge` |

Pages inside the shell: **27** (`app/[locale]/(portal)/w/[workspaceId]/**/page.tsx`: 6 shared, 5 shop, 8 clinic, 7 doctor, plus the catch-all). Outside the shell, unaffected except by the token change: the workspace chooser, `/dashboard` resolver, onboarding, sign-in and legal pages.

### 4.2 Doctor profile

| Part | File |
|---|---|
| Page | `app/[locale]/(portal)/w/[workspaceId]/doctor/profile/page.tsx` (real: `DoctorProfileEditor`; sample: `features/doctor/profile-form.tsx`) |
| Loader | `features/doctor-profile/data.ts` → RPC `my_doctor_profile` |
| Save | `features/doctor-profile/actions.ts` → `save_my_doctor_profile` |
| Credential changes and agreement | `features/doctor-profile/change-actions.ts`, `credential-changes.tsx` |
| Clinic links and fees | `features/timings/data.ts` `loadDoctorTimings` (per clinic: name, reference, fee, live; online: modeOffered, fee) |
| Listing status | `portal/listing-status.ts` `myListingStatus` |
| Tests | `doctor-profile/data.test.ts`, shell `components.test.tsx`, `forms.test.tsx`, `nav.test.ts`, partner journeys (`e2e-journeys/portal.spec.ts`, doctor journeys), i18n parity test |
| Strings | `portal.doctorProfile`, `portal.doctorChanges`, `portal.doctorVerification` (en, hi) |

### 4.3 Data in the target: what exists

| Target element | Exists? | Source |
|---|---|---|
| Name, qualifications, speciality, reference | yes | `my_doctor_profile` |
| Registration number and council | yes | same |
| Consultation mode | yes | same |
| Biography (≤ 1500, no "verified"/"a-curexpress", enforced on the server) | yes | same |
| Languages (none, or 1 to 10, each 2 to 40 characters, free text) | yes | same |
| Years of experience (0 to 70, whole) | yes | same |
| Verification state, valid until, revoke reason | yes | `verification` |
| Verification start date (for the progress bar) | **in the RPC, not parsed** | `verification.verified_on`; the parser adds it (app code only) |
| Bookings switched on by HCQ | yes | `booking_enabled` |
| Agreement upload date | yes | `agreement.uploaded_on` |
| Change request per kind (pending, rejected with reason, withdrawn) and request date | yes | `changes` |
| Clinic links with clinic name and fee | yes | `loadDoctorTimings` places |
| Online fee and whether online is offered | yes | `loadDoctorTimings().online` |
| Listed in the public directory | yes | `myListingStatus` |
| Patient site base URL | yes | `NEXT_PUBLIC_PATIENT_URL` (already used by the shop dashboard; link hidden when empty) |
| Light logo for a dark sidebar | yes | `Logo tone="light"` |

### 4.4 Data in the target that does NOT exist, and how it is handled

| Target element | Handling |
|---|---|
| Clinic **city** in "Where you consult" | Left out. Clinic name and fee only. |
| "Dr." title | Left out. The public page shows the name as entered, so the preview does too. |
| "Why are you changing this?" reason select | Left out. The existing request form has no reason field. |
| "Start renewal" button | Left out. No renewal flow exists. The expired variant says to contact partner support, as today. |
| "Choose at least one language" error | Left out. The server allows no languages. The hint stays "up to 10". |
| A fixed language list (combobox) | Free-text chips. Suggestions come from common Indian languages; any language the server accepts today stays allowed. |
| "Patients can book you" under Bookings | Not used as written. `booking_enabled` alone does not mean patients can book: the doctor also needs an active, bookable clinic link and the booking switch. Truthful copy is in §9. |
| "After approval, your bookings may pause briefly" note | Replaced with the real rule (§8). |

## 5. Design tokens

All new tokens are additive in `packages/ui/src/styles/tokens.css`, so web and admin do not change. Where the target value differs from an existing token only slightly, the existing token is kept.

| Token | Value | Use | Note |
|---|---|---|---|
| `--sidebar` (new) | `#0B1B4D` | sidebar background | existing `--navy` (#0B1F5C) stays for web promo strips |
| `--sidebar-ink` (new) | `#FFFFFF` | sidebar text | inactive items use 70% white (about 9.7:1 on `--sidebar`) |
| `--tint-teal` (new) | `#E0F7F6` | icon chip | |
| `--tint-amber` (new) | `#FEF3C7` | icon chip, expiring panel | text on it uses `--warning` #B45309 (4.8:1) |
| `--radius-card` (new) | `16px` | cards | `--radius` (12 px) stays for inputs and buttons |
| `--shadow-card` (new) | `0 1px 2px rgb(15 27 51 / .04), 0 2px 8px rgb(15 27 51 / .04)` | cards | |
| `--page-bg` | `#F3F6FC` **in the partner app only** (`apps/partner/src/styles/globals.css` overrides the variable) | page | Web and admin keep #F1F5F9. `--muted` on it is 4.4:1, so muted text on the page background uses `--body`, as on web today. |
| brand blue, deep blue, teal, `--tint-blue` | unchanged (`#155DFC`, `#0A2E9E`, `#0EA5A4`, `#EAF1FF`) | | already match |
| `--tint-green` | unchanged `#E7F6EC` | | target #E8F6EE is visually the same |
| `--line` | unchanged `#E2E8F0` | borders | target #E3E8EF is visually the same |

No purple, no gradients. Inter stays. 4 px spacing scale stays. A new guard test fails on raw colours (`bg-[#…]`, `text-[#…]`) in the shell folder and the doctor-profile folder. The 36 raw hex colours elsewhere in the partner app are out of scope; the shell's own ones are replaced with tokens.

## 6. Shell changes (all partner pages)

- **Sidebar:**
  - Background `--sidebar`, full height, fixed.
  - Logo `tone="light"` on one line (`whitespace-nowrap`; never redrawn or squeezed), then the "Partners" tag.
  - Switcher card on a translucent white tile: name, then type and mode on up to two lines (wraps, never an ellipsis), plus the reference.
  - Menu with a filled `--brand-blue` pill for the selected item; inactive items at 70% white.
  - "Help and support" stays as a menu item. The large "Need help?" box is removed. The support contact and "Not an emergency service" move to the Help page (see below).
  - Collapse pinned to the bottom.
  - The 72 px rail keeps tooltips, on the dark background.
  - Focus ring: 2 px white ring plus a brand-blue offset, visible on dark.
- **Not an emergency service:**
  - It shows in the shell footer on every page ("Not an emergency service", next to the copyright).
  - The Help page gets the full sentence (`portal.shell.emergency`) and the support contact block.
  - Nothing is lost.
- **Top bar:**
  - Breadcrumb, EN/हिंदी, notifications bell, user menu (initials and name).
  - The bell keeps its visible unread count (a dot alone would hide information the bar shows today). The badge colour becomes a token.
  - The Help icon stays (it is in today's bar).
- **Content:** 12-column grid helper. 32 px page padding from 1280 (24 px at 768, 16 px at 375). Max width 1280, left-aligned: today's `mx-auto` centring is removed, so wide screens leave the space on the right. Card padding 24 and gaps 24.
- **Doctor menu label:** "Consultations" becomes "Appointments" in en and hi for `nav`, `navShort`, the page title (`appointments.pageTitle.doctor`) and the sample page title. The route `doctor/consultations` is unchanged. See D4 for the dashboard wording.
- **Mobile (< 768):** app bar with the workspace tile, name and type; bottom tab bar and More sheet as today, re-skinned (white bar, selected item in brand blue with a pill behind the icon).

## 7. Doctor profile page structure

### 1440 and 1280 (12 columns, gap 24)

1. **Header:** "My profile" (title key changes from "Your profile"), existing intro.
2. **Status strip:** one card, four equal cells, vertical dividers, top-aligned.
   1. **Identity:** initials avatar; name; speciality · qualifications; reference chip.
   2. **Verification** (§9).
   3. **Bookings:** on or off, with an info button (Popover, works on touch).
   4. **Agreement:**
      - **Uploaded:** "On file" chip, "Uploaded {date}", and the existing upload action ("Upload a new copy") with "PDF, up to 5 MB".
      - **Not uploaded:** "Not on file" and "Upload".
3. **Edit and preview row** (equal height):
   - **Public profile** (7 columns):
     - biography with counter and hint;
     - Languages (chips) and Years of experience (stepper − n +, 0 to 70; typing still allowed);
     - footer: "Shown to patients after you save", with Discard and Save changes.
   - **How patients see you** (5 columns, sticky):
     - a live preview from the form's current values, in a tinted panel with no nested borders: avatar, name, `VerifiedBadge` or `RegisteredBadge` from the real state, speciality · qualifications, years and languages, biography;
     - "Where you consult": each live clinic link with clinic name and fee; online only when offered, as "₹{fee} · not bookable yet";
     - "Open public page" only when listed and `NEXT_PUBLIC_PATIENT_URL` is set.
4. **Credentials:** a full-width table with columns Credential, Current value, Status and Action, for Name, Medical registration, Qualifications and speciality, and Consultation mode.
   - **Status:** "No change pending" (icon and text) or "Under review · {date}" from the pending request. A rejected request adds a line with the reason, as today.
   - **Action:** "Request a change" or "Withdraw" (existing actions, existing confirm dialog).

"No duplicate facts" check: the name appears in the identity cell, the preview and the credentials row. The preview is a picture of the public card, and the table row is the editable credential. **Decision D5**: hide the name and registration from the identity cell, or accept the preview as the one exception. Recommendation: accept the preview exception, because the identity cell anchors the page.

### 1024 to 1279

Same structure. The preview stays beside the form (7/5 fits at 1024 with the 248 px sidebar collapsed to the 72 px rail by default below 1280, as today).

### 768 to 1023

- The status strip is 2 × 2.
- The form is full width.
- The preview becomes a collapsed "How patients see you" disclosure placed after the form and before Credentials.
- Credentials become stacked rows: label, value, status chip, then a full-width action button.
- The save bar stays sticky.

### 375

As 768, but in one column. Checks: no horizontal scroll, 44 px targets, Hindi wraps (text up to 130% of English length).

## 8. Request-a-change dialogs (same logic, restyled)

- 520 px dialog. Current value in a tinted read-only panel. The new-value fields that exist today, with the same limits:
  - name: 2 to 80;
  - registration number: 3 to 60;
  - council: 2 to 120;
  - qualifications: 2 to 200;
  - speciality: 2 to 60.
- Proof: the existing file picker restyled as a drop area, PDF/JPEG/PNG up to 5 MB, showing the chosen file's name and size with a remove button. The same `uploadDoctorFile` flow.
- Consultation mode: radio cards for the three real options (`choice-cards`). No proof, as today.
- **Note (facts from `admin_decide_doctor_change`, C3b-2):**
  - When HCQ approves a name, registration or qualifications change, the doctor stops being A-CureXpress Verified ("Verification paused: details changed"), and if bookings were on, HCQ's approval switches them off. They stay off until HCQ checks again and switches them on.
  - A consultation-mode change changes neither.
  - Proposed wording (en): "When HCQ approves this change, your A-CureXpress Verified badge is paused and bookings are switched off until HCQ checks your details again." The current string says "pause", which is close but softer. **D3** asks you to confirm.
  - Consultation mode keeps "HCQ reviews this change before patients see it."
- Cancel and Send request. Focus returns to the row's button when the dialog closes.

## 9. Verification cell variants (copy for D2)

| State | Shows | Proposed copy (en) |
|---|---|---|
| verified, more than 2 months left | `VerifiedBadge`, "Valid until {date}", green bar, "{n} months left" | — |
| verified, 2 months or less | amber bar and icon, "Renewal due soon", "{n} months left" or "{n} days left" under a month | "Contact partner support to renew." |
| expired | `RegisteredBadge`, red bar, "Verification expired on {date}" | "Patients now see you as a Registered Doctor. Your listing and bookings do not change. Contact partner support to renew." |
| revoked | `RegisteredBadge`, "Verification revoked", HCQ's reason | "Patients see you as a Registered Doctor. Your listing and bookings do not change." |
| checks_lapsed | "Verification paused" | existing `explain.checks_lapsed` |
| credentials_changed | "Verification paused: details changed" | existing `explain.credentials_changed` (says bookings stay off until HCQ switches them on: true, because the approval switched them off) |
| registered (never verified) | `RegisteredBadge` | existing `explain.registered`, shortened |

- **Months left:** whole calendar months from today (IST) to `valid_until`. Under one month it shows days. The bar's fill is (today − `verified_on`) ÷ (`valid_until` − `verified_on`). It is a pure function in `packages/core` (tested).
- **E17:** expiry and revocation only remove the badge. No copy says bookings stop.
- **Bookings cell:**
  - on: "Switched on by HCQ";
  - off: "Not switched on (HCQ decides)".
  - The info popover says: "HCQ switches bookings on after checking you. Patients book you at clinics where you are linked and your timings are set."

## 10. States

- **Loading:** `loading.tsx` with a skeleton in the same layout (strip, 7/5 row, table). No layout shift.
- **Error:** the existing `GateUnavailableError` path. The page's error boundary shows "Could not load your profile" with Try again.
- **Dirty:** the existing `StickySaveBar`, plus a leave guard: `beforeunload`, and a capture-phase click guard on in-app links that asks "Leave without saving?" (`ConfirmDialog`). A "Saved" toast on success. Server errors map to fields as today.
- **Inline errors** only for rules the server enforces: biography length and wording, languages (count and length), years (0 to 70).
- **Pending, rejected and withdrawn** request variants.
- **Empty fallbacks:**
  - preview without a biography: "No biography yet";
  - no languages: hidden;
  - no clinic links: "You are not linked to a clinic yet", with a link to Linked clinics;
  - no online: hidden.
- **Sample workspaces:** keep `DoctorProfileForm` with sample data. Only the shell changes for them.

## 11. Components

| Component | Where | New or reused |
|---|---|---|
| Sidebar, switcher, top bar, bottom nav | partner `portal-shell` | restyled |
| `ContentGrid` (12 columns) | partner `portal-shell/ui` | new |
| `StatusStrip`, `StatusCell` | partner `portal-shell/ui` (reused later by dashboards) | new |
| `ChipsInput` (languages) | partner `portal-shell/ui` | new |
| `NumberStepper` | partner `portal-shell/ui` | new |
| `ProfilePreview` | partner `features/doctor-profile` | new (lookalike of the web card; apps may not import each other) |
| `CredentialsTable` | partner `features/doctor-profile` | new (replaces the list in `credential-changes.tsx`, same actions) |
| `FileDrop` | partner `portal-shell/ui` | restyle of `file-picker` |
| `LeaveGuard` | partner `portal-shell/ui` | new |
| `monthsLeft`, `verificationProgress` | `packages/core` | new, pure |
| Card, fields, form, save bar, confirm dialog, choice cards, badges, popover, dialog, toast | existing | reused |

No new dependency.

## 12. Strings (en and hi, same keys; Hindi first pass, marked TODO-review)

- **Changed:**
  - `portal.doctorProfile.title`: "My profile" / "मेरी प्रोफ़ाइल";
  - `portal.nav.doctorConsultations` and `navShort`: "Appointments" / "अपॉइंटमेंट";
  - `portal.appointments.pageTitle.doctor` and `portal.doctor.consultations.title`: "Appointments";
  - `portal.doctorChanges.endsVerified`: D3 wording.
- **New, under `portal.doctorProfile`:**
  - `strip.*` (identity, verification, bookings, agreement, monthsLeft, daysLeft, renewSoon, expiredOn, onFile, notOnFile);
  - `preview.*` (title, live, whereYouConsult, notLinked, onlineNotBookable, openPublic, noBiography);
  - `credentials.*` (columns, noPending, underReview);
  - `languages.add`, `languages.remove`;
  - `stepper.decrease`, `stepper.increase`;
  - `leave.*`;
  - `loadError`.
- **Moved:** `portal.shell.needHelp` and `portal.shell.supportPending` move to the Help page, and the footer gets `notEmergency`.

## 13. Tests

- **Before T1:** a baseline run. Unit tests (recorded 2026-12-27): web 469, partner 410, core 308, admin 265, db 116, ui 27, config 6, all passing. E2E and journeys are recorded at the start of T1. Counts must not drop.
- **New unit tests:**
  - `monthsLeft` and progress (boundaries: 61, 60 and 0 days left, expired, missing start);
  - status-strip variants (verified, expiring, expired, revoked, registered, bookings off);
  - credentials table (none pending, pending with date, rejected with reason, withdrawn);
  - live preview follows the form values;
  - dirty bar, discard and leave guard;
  - validation messages;
  - empty fallbacks;
  - no duplicate facts (the registration number appears once outside the preview);
  - token guard on the shell and doctor-profile folders;
  - en/hi parity (existing test).
- **Updated tests** (markup changed on purpose; each listed in the stage report):
  - shell `components.test.tsx` (help box removed, badge classes);
  - `nav.test.ts` labels;
  - profile tests that look for "Your profile" or the old list layout.
- **Accessibility:** axe on the page and on each dialog (journeys); keyboard order in the strip and table; focus returns after a dialog closes.
- **E2E (partner journeys):**
  - edit and save (biography, a language chip, years), then reload and see the values;
  - request a registration change with a proof file, see "Under review", withdraw;
  - shell smoke tests on shop and clinic workspaces at 375, 768 and 1280.
- **Screenshots** (in the git-ignored `test-results/`, before and after): doctor profile, doctor dashboard (shell only), a clinic page and a shop page at 375, 768 and 1280 in en and hi.

## 14. Regression

The shell is shared. Each stage checks:
- shop P1 pages, clinic pages, doctor pages;
- sample workspaces, the workspace chooser, the dashboard resolver;
- notifications, settings, help, legal pages;
- auth redirects, the language switch, the mobile drawer/sheet, the sidebar collapse cookie.

No route, action, loader or RPC changes. Server components stay server components. The only new client JS is the preview, the chips, the stepper and the leave guard (all inside the existing client editor).

## 15. Deviations from the references

| Reference | Built | Why |
|---|---|---|
| Clinic city in the preview | name only | no city in the data |
| "Dr." prefix | none | the public page has none |
| Reason select in the dialog | none | no reason field today |
| "Start renewal" | none | no renewal flow; contact support |
| "Choose at least one language" | none | the server allows none |
| "Patients can book you" | truthful bookings copy | `booking_enabled` alone does not guarantee bookability |
| Bell with a dot only | count stays | a dot alone loses information |
| Centred content in 0-current | left-aligned | as asked |
| Switcher initials "MA" for business "Cardio Home" | business initials ("CH") | see D1 |
| Page bg #F3F6FC and border #E3E8EF everywhere | page bg in the partner app only; border unchanged | web and admin unaffected; the border is visually identical |
| "Need help?" box | removed; support and emergency notice on Help, notice in the footer | as asked |

## 16. Risks

- **Shell restyle touches every partner page.** Mitigation: T1 alone, with screenshots across types and languages before anything else.
- **The left-aligned content changes every page's look on wide screens.** Mitigation: the screenshot review in T1.
- **Leave guard on client navigation:** Next has no official router-blocking API. The capture-phase link guard covers sidebar, top bar and in-page links. The browser Back button is covered only by `beforeunload` (on reload or close). This is stated as a known limit.
- **Hindi length in the four-cell strip at 1024.** Mitigation: cells wrap, and are tested.

## 17. Decisions (owner, 2026-12-27: all as recommended)

D1 keep both initials · D2 §9 copy · D3 §8 wording · D4 rename the dashboard wording too · D5 preview is the one repeat · D6 chips with suggestions · D7 references saved in the repo.


- **D1 Initials:**
  - Today the switcher shows the business's initials ("CH" for Cardio Home) and the top bar shows the signed-in person's ("MA"). Both already come from one function. In a doctor workspace the two can differ.
  - **Recommendation:** keep both as they are, because each tile names a different thing. The alternative is to show the person's initials in a doctor workspace's switcher.
- **D2 Verification copy:** confirm §9 (expiring, expired, revoked; E17 wording; bookings popover).
- **D3 Change-dialog note:** confirm the §8 wording, which states that bookings are switched off on approval.
- **D4 "Consultations" elsewhere:**
  - The dashboard KPI "Consultations today" and the "See consultations" links. **Recommendation:** rename them to "Appointments today" and "See appointments" in the same stage, for consistency.
  - The brief says label and page title only, so this needs your yes.
- **D5 Duplicate name:** accept the preview as the one place a fact repeats (recommended), or hide the name in the identity cell.
- **D6 Language suggestions:** chips with free text and a suggestion list of common Indian languages (no new rule). Alternatively, plain free-text chips with no suggestions.
- **D7 References in the repo:** save the four reference images to `docs/designs/partner-ui-r1/` (visual reference only), or keep them outside the repo.

## 18. Task split (stop and report after each)

- **T1 Tokens and shell:**
  - tokens, partner page-bg override;
  - dark sidebar, top bar, footer notice;
  - Help page support block;
  - `ContentGrid`, padding, left alignment;
  - menu label rename (plus D4 if approved);
  - mobile re-skin;
  - token guard;
  - before/after screenshots across shop, clinic and doctor, the chooser, settings, help and legal pages at 375, 768 and 1280 in en and hi.
- **T2 Profile structure:**
  - parser adds `verified_on`; `monthsLeft`/progress in core;
  - status strip, public profile card with chips and stepper;
  - live preview with clinic links;
  - credentials table;
  - loading and error states.
- **T3 Behaviour states and dialogs:** dirty bar and leave guard, toast, inline errors, verification and pending variants, restyled request dialogs and file drop, agreement upload states.
- **T4 Quality:** remaining tests, journeys, axe, docs (CLAUDE.md partner line, this spec's as-built notes), final screenshots and report.

## 19. As built

**T1 (2026-12-27), tokens and shell:**
- New tokens in `packages/ui` (additive): `--page-bg-partner`, `--sidebar`, tints, danger/warning/success lines, `--card-radius`, `--card-shadow`. The partner's `globals.css` points `--page-bg` at `--page-bg-partner`.
- The shell's 33 raw colour classes now use tokens with the same values.
- New guard `features/portal-shell/tokens.test.ts` (shell and doctor-profile folders). The existing `src/test/colour-literals` guard and its baseline are unchanged.
- Dark sidebar (light logo on one line, switcher with name, mode and reference in full, filled pill), no help box. "Not an emergency service" is in the footer; Help already had the contacts and the full notice.
- Content left-aligned (max 1280, 32 px from 1280). Bottom tab pill. Business tile brand blue.
- "Consultations" became "Appointments" in seven keys, en and hi (`dashboard.cards.consultations` is unused and unchanged).
- `ContentGrid` added (used from T2).
- Tests changed on purpose:
  - `components.test.tsx`: the sidebar logo test now checks one line and no help box;
  - the C7c journey expects the heading "Appointments".
- New journey `e2e-journeys/ui-r1-snapshots.spec.ts`: before/after captures, run only with `UI_R1_SNAPSHOT_DIR`.

**T2 (2026-12-27), profile structure:**
- `@acurexpress/core` `verificationPeriod(validUntil, today, verifiedOn?)`: months and days left, share left, and tone `ok`, `soon` (ends within two calendar months) or `expired`. Today is the IST date, read on the client only (`useSyncExternalStore`, so the server render and the first client render agree).
- The page also reads `loadDoctorTimings` (live clinic links with fees, online when offered) and `myListingStatus` (public link only when listed and `NEXT_PUBLIC_PATIENT_URL` is set). Both reads already existed; no new data. If the timings read fails, the preview says the clinics could not be loaded.
- New shell parts: `StatusStrip`/`StatusCell` (1 column, 2 × 2 from 640, 4 across from 1280), `NumberStepper` (44 px buttons), `ChipsInput` (comma or Enter makes a chip; the typed word already counts as the last value, so Save includes it; blur changes nothing), `buttonClass.ghost`, and an optional `skeleton` for `PortalPage` and `PortalForm` `className`.
- The doctor profile now has: the status strip (identity, verification, bookings with an info popover, agreement upload), "Public profile" (7 of 12 columns) beside "How patients see you" (5 of 12; a collapsed disclosure below 1024), and the credentials table (stacked rows below 768). The registration number and the reference each appear once. The preview has no Book button and shows online as "Not bookable yet".
- A loading skeleton in the page's layout (`features/doctor-profile/skeleton.tsx`, the route's `loading.tsx` and the `PortalPage` fallback). The error state is the existing workspace `error.tsx`.
- `badges` was added to the client message namespaces (the shared Verified/Registered badges now render in client components; the namespace guard only scans app files, so it could not catch this).
- Tests: `editor.test.tsx` (13: strip variants, months left, renewal note, expired and revoked copy, live preview, empty fallbacks, the public link, credentials states, each fact once, Discard, the biography rule, `verified_on`); `chips-input.test.tsx` (3); `verification-period.test.ts` (5). Journeys C3a (chips, stepper, preview, saved after reload, axe, no sideways scroll at 375 and 768) and C3b-2 (new wording) updated.

**T3 (2026-12-27), states and dialogs:**
- `LeaveGuard` (`portal-shell/ui/leave-guard.tsx`): while the profile form has unsaved changes, reload or tab close shows the browser's warning, and a click on an in-app link asks "Leave without saving?" (Stay, or Leave, which follows the same link). New tabs, downloads, modifier keys, other sites and same-page fragments are left alone. Strings under `portal.ui.leave` (shared, not `doctorProfile`).
- One Save at a time: `StickySaveBar` takes `inlineActions`, and hides while that row is on screen (IntersectionObserver; without it the bar shows). With unsaved changes the card footer says "Unsaved changes". The "Saved" toast is the existing `usePortalForm` one.
- Request a change is now a 520px dialog with:
  - the current value in a tinted panel;
  - the same fields and limits;
  - the proof as `FileDrop` (controlled; drop or choose; name, size and Remove; the same `uploadDoctorFile` flow);
  - consultation mode as `RadioCards`;
  - the D3 note in an amber callout (name, registration, qualifications), with the existing review note for consultation mode;
  - Cancel and Send.
  It stays open while sending. Focus starts on the first field (or the checked mode), moves to the first field to fix after a failed send, and returns to the row's button on close. The old inline form row is gone.
- `portal.doctorChanges.endsVerified` is now the D3 wording (en, hi). The profile route has its own `error.tsx` ("Could not load your profile", Try again).
- Not changed: validation rules, actions, upload flow, file checks (still at send time).
- Tests:
  - `editor.test.tsx` +9: the leave guard (Stay, Leave), the reload warning only while dirty, one Save at a time, dialog focus and errors, file drop and Remove, radio cards sending the chosen mode, focus return.
  - Journeys C3a (leave guard, Stay) and C3b-2 (dialog, file name, D3 note, axe with the dialog open).
  - The snapshot journey also captures the unsaved, leave, request, request-error and request-mode states.

**T4 (2026-12-27), quality:**
- An axe check that always runs: `ui-r1-snapshots.spec.ts` now checks the 12 shell pages (doctor, clinic, shop, chooser, legal) in en and hi at 375 and 1280 px. Each page must have no serious or critical axe findings and no sideways scroll, and a failure names the element that sticks out. Captures still need `UI_R1_SNAPSHOT_DIR`.
- That check found one bug from before UI-R1: the shop dashboard was 6 px too wide at 375. The cause was `FoldBody`'s grid column, which could not shrink below the checklist row. Fixed in `fold.tsx` with `minmax(0, 1fr)` and `minWidth: 0`, which applies to every foldable card.
- D4 completed: 13 more keys that name the booked-visits list now say "appointments" (en, hi). They cover the doctor and clinic dashboards' "See all" links, "Back to appointments", and the Appointments page intro, tabs and empty states. Words for the act itself stay: consultation mode, "In consultation", "Consultation finished", online consultation timings.
- New unit tests in `number-stepper.test.tsx` (5), covering NumberStepper limits, StatusStrip landmark and headings, and StickySaveBar.
- CLAUDE.md: a UI-R1 sentence on the partner row.
- Final captures: `~/acurexpress-ui-snapshots/ui-r1/final` (96), next to `before` (72).

**Follow-up (2026-12-27, owner):** the sidebar's workspace card was too tall (it wrapped to four lines). It now has two lines: the name, then the reference, whose DOC-, CLN- or SHP- prefix names the type. The full type, with a doctor's consultation mode, is in the card's tooltip and in the switcher list. The card is about 52 px tall. The capture spec now clears the remembered language before English pages (earlier "en" captures taken after Hindi ones came out in Hindi).
