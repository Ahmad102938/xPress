# Shop workspace UI redesign (S-UI1)

Status: approved by owner 2026-12-15. UI only: no migration, no new table, no new
server action. EGM skipped per CLAUDE.md (UI change, no schema or business rule).

## 1. Intent

A medical shop partner's workspace looks dull and thin today. Real shops get a stripped-down layout
(screenshot 2026-12-15: a checklist, a today card and little else), while the full layout exists only
for sample workspaces. The owner wants every shop, real or sample, to get the full structure of the
six reference screens (dashboard desktop + mobile, shop profile, opening hours and holidays, customer
requests, earnings and settlements), and wants it to work at every viewport, fixing the places where
the references break.

Success: a newly approved shop opens its dashboard and sees a complete, inviting workspace. Every
section is either its own real data, an empty state that tells it how to fill the section, or a
clearly labelled example of a feature that is not built yet.

## 2. Goals, non-goals, anti-goals

Goals
- One layout per shop page, used by sample and real shops alike (owner pick: approach 1, §4).
- Every section takes "data or nothing": real data renders; nothing renders an empty state with a
  call to action, or a labelled example for features not built yet.
- Fully responsive at 360, 390, 768, 1024, 1280, 1440 and 1920 px. No horizontal page scroll, no text
  squeezed into one-word lines, tables become stacked cards below `md`.

Non-goals
- No new features: customer requests, services saving, earnings and payouts stay unbuilt for shops.
- No changes to clinic or doctor workspaces (they reuse shared blocks; those blocks must not regress).
- No copy of Stitch/reference code; the references are visual only.

Anti-goals (a failure even if it "works")
- A partner reads an example number as their own (₹ earnings, request counts, customers).
- Any fabricated claim on screen: delivery times, "85% of elderly…", "Terminal 04", inspection
  schedules, regulatory statements, health score figures not computed from real data.
- Stock information shown while `medicineSales` is off (flag-off UI is hidden, not greyed out).

## 3. Constraints

- Hard rules in CLAUDE.md: no fabrication (placeholders labelled on screen and in code), no health
  data, contrast ≥ 4.5:1, never colour alone, touch targets ≥ 44px, reduced motion, en/hi strings with
  the same keys.
- Sample data (`portal/data/sample.ts`) is not available in production (`sampleBase` is null unless
  `isSampleEnv()`), so examples on real shops need their own fixtures (§6.3).
- **Decision change:** clinic C1 says real workspaces never read sample data. This design keeps that
  (examples are separate fixtures, never the sample source) but does show labelled example content on
  real shops. Proposed decision for the product context (project lead to record): "Unbuilt partner
  modules may show a labelled example preview with fixed, obviously fake values and no working actions."

## 4. Approaches

1. **One layout for every shop (chosen).** The Seed 1 sample layout becomes the only layout. Each
   section receives `T | null` (or an `example` flag) and renders real content, an empty state or an
   example. One design to maintain; sections fill in automatically when their data source arrives.
   Cost: larger refactor, sample-workspace tests re-checked.
2. Restyle the real-shop screens separately. Lower risk to sample screens but two near-identical
   layouts that will drift. Rejected for that reason.
3. New parallel "v2" components with a switch. More code, same drift. Rejected.

## 5. Section states

Each section on each page is in exactly one state:

| State | When | What shows |
|---|---|---|
| Real | the data source exists and has rows | the data |
| Empty | the data source exists, no rows yet | illustration + one-line why + one primary action that fills it |
| Example | the feature is not built for shops | the reference layout with example fixtures, an "Example — not your shop's data" pill in the section header, content at reduced emphasis, no working buttons (actions show the existing "Soon" pattern) |
| Hidden | flag off (`medicineSales` → stock) | nothing |

Sample workspaces keep their sample data in every section (state "Real" from the sample source) and
the existing sample strip.

## 6. Pages

Source of truth per section (real shops). "P1" = already read from the database today.

### 6.1 Dashboard (`/w/<id>/shop`)

Order follows reference 3 (desktop) and 1 (mobile):

1. Identity header — real (name, type, reference, Registered partner / Verified on). Add "View my
   public listing" link when `directory.listed` (opens the patient listing page in a new tab). The
   partner app has no patient-site URL today: add `NEXT_PUBLIC_PATIENT_URL` (`.env.example`,
   `turbo.json`); the link is hidden when it is unset (builder's call).
2. Profile state banner — real (existing `ProfileStateBanner`), restyled to the reference's banner
   with the step count and progress bar inline; the directory line merges into it.
3. Set up your shop (checklist, 8 cols) + Today's operations (4 cols) — real. Today card fixes the
   squeezed time: time on one line (`whitespace-nowrap`), status pill above it at narrow widths.
4. Activity KPIs (4 tiles): New requests, Open requests, Completed this week — **Example**;
   Profile completeness — **Real** (computed from the required checklist, same number as the
   checklist). Mobile: 2×2 grid, not the reference's overflowing row.
5. Customer requests (8 cols) — **Example** (3–4 rows, tabs non-working). Earnings snapshot (4 cols)
   — **Example** with the bar chart.
6. Messages from HCQ — real (notifications) / Empty ("No messages yet"). Documents & verification —
   real. Help & support — real (company config; placeholders stay hidden in production).
7. Emergency line — real.

### 6.2 Shop profile (`/shop/profile`)

Reference 2. Main column: Basic details, Contact details, Address and location (+ existing map
panel), Licence and registration — real (existing `RealShopProfileForm` fields and change-request
flow, restyled into lettered section cards A–F). Services offered — a compact link card to the Services page,
not a second copy of the services cards (avoids two places for one thing; builder's call).
Stock information — Hidden.

Side column (sticky from `xl`): "How patients see you" live preview built from the real profile
(name, open-now from real hours, locality, photo or initials, directory status; no fake distance or
delivery claim); "Profile completeness" — real (from the checklist), listing the open required steps
as links. Drop the reference's "Need audit guidance?" card (fabricated schedule).

Below `xl` the side column moves under the header as a collapsible preview.

### 6.3 Opening hours and holidays (`/shop/hours`)

Reference 4. Weekly hours, special days table, temporarily closed — real (existing `HoursForm`).
Side: Today's status + patient search card preview — real (from hours and profile; no distance or
delivery line). Hours tips — static guidance rewritten without statistics or penalties (e.g. "Add
festival closures ahead of time so patients don't make a wasted trip").
Responsive: each weekday row stacks (toggle + day on one line, from/to on the next) below `md`; the
special-days table becomes a card list below `md`.

### 6.4 Services (`/shop/services`)

Not built for real shops (no DB). **Example**: the four service cards in the reference layout with
switches disabled and the Example pill; a short note that HCQ will switch this on. Sample shops
unchanged.

### 6.5 Customer requests (`/shop/requests`)

Not built. **Example**: filter bar (search, type, date, status chips), table and side panel with
example rows using obviously fake ids (`EX-0001`…) and no customer names or phone numbers (the
reference's "Rahul S. +91 98765…" is dropped; the panel shows "Customer details appear when requests
go live"). Below `lg` the side panel becomes a bottom sheet; below `md` the table becomes cards.

### 6.6 Earnings and settlements (`/earnings`, shop only)

Not built for shops. **Example**: 4 KPI tiles, weekly bar chart, payout account card (bank name
"Example Bank", masked `•••• 0000`), statements table and itemised breakdown, all labelled Example;
"Update payout details" shows Soon. Statements table scrolls inside its card on `md`–`lg` and becomes
cards below `md`. Clinic and doctor earnings unchanged.

### 6.7 Fixtures

`apps/partner/src/features/shop/examples.ts`: one typed module, header comment "EXAMPLE DATA — shown
only inside sections labelled Example", values plainly fake (ids `EX-…`, round numbers). Not imported
by the sample source and never by any real-data path. A unit test asserts every example section
renders the Example pill.

## 7. Responsive rules (all pages)

- Grid: one column below `lg`; 8/4 split from `lg`; side columns sticky only from `xl`.
- Minimum widths: `minmax(0,1fr)` on every grid track; long ids and emails `break-words`.
- Times and money: `whitespace-nowrap` on each value, wrap between values.
- Tables: `data-table` gets a card mode below `md`; horizontal scroll only inside the card on `md`–`lg`.
- KPI rows: `grid-cols-2` below `lg`, `grid-cols-4` from `lg`; never a horizontal strip.
- Save bar follows the sidebar width (done in the collapsible-sidebar change).
- Verified at 360 / 390 / 768 / 1024 / 1280 / 1440 px with Playwright screenshots + axe.

## 8. Strings

New keys under `portal.shop.*` and `portal.ui.example*` in en and hi (Hindi first-pass, TODO-review).
Existing keys keep their meaning; no key is reused with new meaning.

## 9. Tests

- Unit: each section renders Real / Empty / Example / Hidden per input; example sections carry the
  pill; no example module import from data paths (import test).
- e2e (journeys): real shop dashboard shows real checklist + example sections labelled; viewport
  screenshots at 360 and 1280 have no horizontal overflow (`scrollWidth <= clientWidth`); axe zero
  critical/serious.
- Sample-workspace e2e still pass.

## 10. Left to the builder

Exact spacing, icon choices, illustration per empty state, component split inside `features/shop`
and `features/shared`, and the order of work (suggested: shared primitives → dashboard → profile →
hours → requests → earnings → services).
