# C1: truthful clinic and doctor workspaces

Status: built and tested locally; migration pushed to xPress (2026-12-11, owner approved). Phase C1 of `docs/specs/clinic-discovery.md` (approved rev 5).

## 1. Why

An approved clinic or independent doctor has a real account but no real workspace data yet. Today:
- in development and Vercel preview it sees **sample data as if it were its own** (sample doctors,
  bookings, earnings, a "Live: patients can find you" banner and a mostly-done checklist), under only a
  generic "Sample data" strip;
- in production every page is "available soon", and even the L2 map card on `/clinic/profile` is
  unreachable;
- its reference is the first 8 characters of the application id, not its public `CLN-`/`DOC-` reference;
- a real doctor is always labelled "Online only", whatever mode they registered with;
- support contacts can show `TODO_HCQ` placeholders in preview builds;
- the patient Home promises "their doctors and visiting hours", which no clinic listing has.

C1 makes every real clinic and doctor screen true. No clinic record, no new features beyond a status card.

## 2. Scope

| # | Change | Where |
|---|---|---|
| S1 | A real (non-sample) workspace never reads sample data, in any environment. Its non-real methods use the empty source and record source `empty` (so no sample strip). Sample workspaces (`sample-*`) are unchanged. Real shop methods are unchanged. | `apps/partner/src/portal/data/{index,composite}.ts`, `portal-shell.tsx` (strip only for sample workspaces) |
| S2 | New owner read `my_listing_status(p_workspace uuid)`: for the caller's own **approved** application of any type (by application id or shop record id): `reference`, `type`, `listed`, `reasons` (the L1 `partner_listing_reasons` codes), `on_map` (shops and clinics: confirmed current pin). `not_found` for anything else (unknown, someone else's, not approved). Read-only, definer, `search_path = ''`, `authenticated` only. | migration `20261211120000_c1_listing_status.sql`, pgTAP `22_c1_listing_status.test.sql` |
| S3 | Guard: a real clinic/doctor workspace shows its listing reference (`CLN-…`/`DOC-…`); if the read fails, the guard keeps the old short reference rather than failing the page. A real doctor's mode label comes from the application: `online` → "Online only"; `at_clinic`/`both` → no mode label until clinic links exist (C4). | `apps/partner/src/portal/guard.ts` |
| S4 | Real clinic and doctor dashboards: identity header, a **"Patient directory" card** (Listed / Not listed, the reasons in partner wording with what to do, "On the map" / "Not on the map yet" for clinics), then the existing "available soon" panel. Built from existing portal UI (Card, Status). | `features/portal-shell/directory-status-card.tsx`, clinic and doctor dashboard pages |
| S5 | `/clinic/profile` for a real clinic: page header, the L2 location card, then "available soon" for the rest, in every environment. | clinic profile page |
| S6 | Inside a real workspace, `TODO_HCQ` placeholder contacts are never shown, in any environment ("Support details coming soon" instead). Sample workspaces and pre-approval pages keep the T5 rule. | `config/company.ts` (`displayValue` option), help page, `HelpCard`, portal shell |
| S7 | Web Home copy: "See clinics, their doctors and visiting hours." → "Find clinics near you and call them for timings." (en + hi, Hindi TODO-review). | `apps/web/src/i18n/messages/{en,hi}.json` |

Partner reason wording (S4):
| Code | Partner text |
|---|---|
| `not_approved` | Your registration is not approved, or is suspended. |
| `no_consent` | You have not agreed to be listed. Contact support to change this. |
| `deletion_requested` | You asked to delete your account, so you are not listed. |
| `hidden` | HCQ has hidden your listing. Contact support. |
| `registration_unverified` | HCQ is still checking your registration certificate. |
| `shop_state`, `licence_expired`, `licence_rejected` | (shops only; shops keep their P1 dashboard) |
| unknown code | Your listing is being checked. |

## 3. Not in scope
Clinic records, profile editing, hours, doctors, bookings, payments; any shop behaviour; the onboarding
status page; sample workspaces; adding a web URL to the partner app (the card names the reference, it does
not link to the public page).

## 4. Database detail (S2)
- `create function public.my_listing_status(p_workspace uuid) returns jsonb`, `stable security definer
  set search_path = ''`. Steps: `auth.uid()` null → `not_authenticated`; find the listing where
  `application_id = p_workspace or partner_id = p_workspace`, joined to its application with
  `owner_user_id = auth.uid()` and `status = 'approved'`; none → `not_found` (same answer for every miss,
  so ids cannot be probed). Returns `{reference, type, listed: cardinality(reasons)=0, reasons,
  on_map: type <> 'independent_doctor' and partner_listing_pin_current(application)}`.
- No new tables, no grants beyond `execute` to `authenticated`; revoked from `public, anon, service_role`.
- Never returns staff names, hidden reasons text, PAN/GSTIN or contact data.
- Backward compatible: new function only; older app versions ignore it.
- pgTAP: owner of approved clinic gets reference/type/listed; doctor `on_map` false; shop by record id;
  other user `not_found`; anon cannot execute; unapproved (submitted) `not_found`; hidden listing lists
  `hidden`; reasons equal `partner_listing_reasons`.

## 5. Tests
- Unit (partner): composite routing (real clinic in sample env reads empty, sample workspace reads sample,
  real shop reads real); guard reference and mode mapping; `displayValue` real-workspace option; directory
  card wording per reason and unknown code; en/hi key parity.
- Unit (web): Home copy test updated if it asserts the old text.
- pgTAP as §4. Full baseline suites stay green (shop journeys, directory, `13_p1_legacy`).
- Journey (partner, local stack): an approved clinic's dashboard shows its `CLN-` reference, the
  "Patient directory" card and no "Sample data" strip; `/clinic/profile` shows the location card.

## 6. Risks
- Shop regression through `compositeData`: covered by the existing composite and shop journeys.
- An extra database read per real clinic/doctor request (guard + card): one indexed lookup; the guard read
  is cached per request.
- Remote push: one new migration, only with the owner's approval after a dry run.

## 7. Review decisions (rev 2)

- **S1 routing:** `compositeData(sampleBase: PartnerPortalData | null, empty: PartnerPortalData, real)`.
  Per method: a sample workspace uses `sampleBase` (only non-null when `isSampleEnv()`), a real shop's six
  methods use `real`, everything else uses `empty` and records source `empty`. `portal-shell.tsx`:
  `sampleMode = isSampleEnv() && ws.sample`. `composite.test.ts`/`data.test.ts` updated.
- **S2 narrowed:** clinics and independent doctors only, looked up by **application id** only (their
  workspace id). Shops get `not_found` (they keep `my_shop_dashboard`). Misses raise
  `not_found` (`P0001`), identical for unknown, foreign, unapproved, suspended. Reasons computed once.
  Result keys exactly `{reference, type, listed, reasons, on_map}`.
- **One cached reader** `apps/partner/src/portal/listing-status.ts` (`cache()`), shared by guard and card;
  returns `null` on `not_found` or any error, never throws.
- **S3:** `null` status → short reference (old behaviour). Doctor mode read from `type_details.consult_mode`
  (added to the guard's existing select): `online` → "Online only"; `at_clinic`, `both` or absent → no
  label. `features/doctor/dashboard.tsx` no longer falls back to "Online only" for `null`.
- **S4:** `null` status → card says "Your directory listing is being set up." with no listed/not-listed
  claim. `DashboardPlaceholder` gets an optional `before` slot for the card. `not_approved` text kept as a
  defensive fallback (the guard already refuses suspended workspaces).
- **S5:** the profile page branches on `!ws.sample` before `getProfile`.
- **S6 limited** to real clinic and doctor workspaces (`!ws.sample && ws.type !== "shop"`), so shops are
  unchanged. Signature `displayValue(value, env?, opts?: { realWorkspace?: boolean })`; call sites: help
  page, `HelpCard`, portal shell. Footer and onboarding status unchanged.
- **Grants:** `08_function_grants.test.sql` gets a C1 assertion; `pnpm db:types` regenerated.
- **Tests added:** pgTAP suspended application, foreign vs unknown identical error, exact keys, shop id
  `not_found`; journey checks a sample workspace still shows the strip.

## 8. Build notes
- Also applies to real **shops** (S1): in preview, a real shop's not-yet-built pages (requests, earnings)
  now show "available soon" instead of sample rows. Production is unchanged.
- Results: pgTAP 22 files / 1,344 tests pass (16 new); partner unit 25 files pass; partner journeys 31 pass
  (2 new); smoke e2e partner 13, web 121 pass; lint and typecheck pass.
