# Partner portal Seed 1: landing, workspace guard and data seam

* **Author:** Ahmad102938
* **Date:** 2026-12-02 (revision 2, after goldfish round 1)
* **Status:** APPROVED by the project owner, 2026-12-02. Scope: the M1 foundation. Pages (M2–M5) are UI on top
  of it and need no further EGM.
* **Depends on:** T1–T5 (built). **Schema:** none. No migration, RPC, RLS, grant, role or setting
  change. No change to `packages/core`, `packages/db`, `apps/admin`, `apps/web`.
* **Review:** round 1 (design + implementation readiness): 3 blockers, 8 majors, 8 minors. §13 shows
  how each is handled.

---

## 1. Goal

Turn `/dashboard` into the single post-login resolver. Add a signed-in **portal** under
`/w/[workspaceId]/…` with one shell and one nav config for three workspace types: shop, clinic and
doctor (doctor has two modes). Every module reads through one typed data seam, `PartnerPortalData`.
It is backed by **sample** data outside production and **empty** data in production. Seed 2 swaps in
Supabase-backed implementations without changing routes, components or nav.

Nothing is saved. Every save, status-change or destructive control calls one client-side
`notConnected()` handler (no network, no server action) that shows a toast.

## 2. Facts from the code (M0)

| # | Fact | Source |
|---|---|---|
| F1 | Application statuses are exactly `draft, submitted, under_review, needs_changes, approved, rejected, suspended`. **Withdrawn** = `rejected` + a withdrawn decision row, exposed only as `my_partner_state().application.withdrawn`. | `20261127090100_partner_enums.sql`, `…090300_partner_applications.sql` |
| F2 | Types are `shop, clinic, independent_doctor`. | same |
| F3 | One account holds **at most one** non-rejected application (`partner_applications_one_active_idx`). | `…090300:260` |
| F4 | Approve grants role `partner`; suspend revokes it. | `review_partner_application` |
| F5 | The existing gate decides every pre-portal state: signed out → `/login?next=` (only for grouped paths); step-up; `/signup/finish`; `/paused`; no application → `/onboarding/start`; draft/needs_changes → `/onboarding`; approved + role → `/dashboard`; everything else → `/onboarding/status`. | `packages/core/src/partner/gate.ts` |
| F6 | `my_partner_state().application` is the active application (else the latest rejected one). The owner can also select own `partner_applications` rows through RLS. | migration :747-788, policy :452 |
| F7 | There is no partner ID. The visible reference is `id.slice(0, 8).toUpperCase()`. | `onboarding/status/page.tsx` |
| F8 | The partner app's production signal is `VERCEL_ENV` (`config/company.ts`). | |
| F9 | The proxy gives every private prefix the session check (`getClaims`), nonce CSP, `private, no-store` and noindex. It redirects by group only for grouped paths. `routeClass` matches a prefix exactly or with `/…`, so `/w` does not match `/workspaces`. | `proxy.ts`, `packages/db/src/security/route-class.ts:34-36` |
| F10 | `postSignInPath()` keeps `next` only for allow-listed paths (`safePartnerReturnPath`); `/w/...` is not on the list. | `features/gate/continue.ts`, `core/partner/return-path.ts` |

## 3. Owner decisions (2026-12-02)

| # | Decision |
|---|---|
| O1 | Withdrawn = `rejected` + withdrawn flag. Never a workspace. |
| O2 | The resolver and chooser are **list-shaped** (table-tested with 0, 1 and 2+ workspaces). Under F3 a real account has at most one. "Add another business" is a dimmed **Soon** row. |
| O3 | **Suspended keeps today's behaviour**: the core gate sends it to `/onboarding/status`, which already shows the notice, the reason and support. The restricted shell state is built and shown only on the non-production sample `sample-suspended`. |
| O4 | This doc is the EGM gate for M1. |
| O5 | **Deep links into `/w/...` do not survive sign-in in Seed 1.** After sign-in the user lands on `/dashboard`, which resolves to their workspace (F10). Changing the allow-list is a `packages/core` change, deferred. |
| O6 | The "Your other application is {status}" notice from the brief is **dropped**. Under F3, the only "other" applications of an approved user are old rejected ones, so the notice would be permanent noise. |

## 4. Single source of truth

The **only** source for the real workspace is the cached gate: `partnerGate()` →
`gate.state.application` (F6). It is a real workspace when **all** of these hold:
`application.status === "approved"`, `gate.state.has_partner_role === true`, and the
`partner_type` is known. The resolver and the guard never query `partner_applications` to decide
access. One query fetches display data only, after access is decided:
`select("business_name").eq("id", application.id).maybeSingle()`.

## 5. Landing resolver

### 5.1 Pure function: `src/portal/resolve.ts`

```ts
export type WorkspaceType = "shop" | "clinic" | "doctor";
export interface GateApplication { id: string; partnerType: string; status: string; withdrawn: boolean }
export interface LandingInput {
  gate: PartnerGateInput;                       // existing core input
  application: GateApplication | null;          // from my_partner_state (one item today)
  extraApplications?: readonly GateApplication[]; // always [] in Seed 1; exists so tests cover 2+
}
export type LandingDestination =
  | { kind: "redirect"; href: string }          // locale-free
  | { kind: "workspace"; id: string; type: WorkspaceType }
  | { kind: "chooser" }
  | { kind: "unavailable" };                     // caller throws GateUnavailableError
export function resolveLanding(input: LandingInput): LandingDestination;
export function workspaceTypeOf(partnerType: string): WorkspaceType | null;
```

Rules, top to bottom; the first match wins; fail closed:

1. `d = resolvePartnerDestination(gate, "/dashboard")`. If `d !== "/dashboard"` → `redirect d`. This
   keeps every existing state (F5) unchanged, including suspended and approved-without-role (O3).
2. Workspaces = `[application, ...extraApplications]` filtered to `status === "approved"`,
   `!withdrawn` and `workspaceTypeOf(partnerType) !== null`, and only when `gate.hasPartnerRole`.
3. 0 workspaces → `unavailable`. Rule 1 says the user should have one, so the data disagrees. The
   caller throws `GateUnavailableError` (private error boundary with retry). It **never** redirects
   to `/onboarding/status`: that page would send the user straight back here.
4. 1 → `workspace`.
5. 2 or more → `chooser`.

### 5.2 Resolver table (unit test rows)

| Case | Expected |
|---|---|
| logged out | `redirect /login?next=%2Fdashboard` |
| gate unavailable | `redirect /error` |
| step-up needed | `redirect /login?step=step_up&next=%2Fdashboard` |
| no profile/terms, onboarding open | `redirect /signup/finish` |
| no application | `redirect /onboarding/start` |
| draft | `redirect /onboarding` |
| needs_changes | `redirect /onboarding` |
| submitted / under_review | `redirect /onboarding/status` |
| rejected / withdrawn (rejected + flag) | `redirect /onboarding/status` |
| suspended | `redirect /onboarding/status` (O3) |
| approved without partner role | `redirect /onboarding/status` (status page "being finalised") |
| approved shop / clinic / independent_doctor | `workspace` with type shop / clinic / doctor |
| approved, unknown partner_type | `unavailable` |
| approved + role, application null (data disagrees) | `unavailable` |
| two approved (via `extraApplications`) | `chooser` |
| approved + extra rejected | `workspace` (the rejected one is ignored) |
| patient-only user (no partner data) | same as "no application" (today's behaviour) |
| invalid `next` (e.g. `//evil.com`) | covered by the existing `postSignInPath` tests; resolver test asserts it never echoes `next` |

### 5.3 `/dashboard` page

`(private)/dashboard/page.tsx` keeps `requirePartnerState("dashboard", "/dashboard")` inside its
`<Suspense>`. The proxy gate and the page gate are therefore unchanged. Then it calls `resolveLanding`:
`redirect` → locale-aware `redirect` from `@/i18n/navigation`; `workspace` →
`/w/{id}/{type}`; `chooser` → `/workspaces`; `unavailable` → `throw new GateUnavailableError()`.

## 6. Workspaces and the guard

### 6.1 Workspace

```ts
export interface Workspace {
  id: string;               // opaque: the approved application uuid, or a sample id
  type: WorkspaceType;
  doctorMode: "online_only" | "clinic_linked" | null;  // doctor only; real → "online_only"
  businessName: string;     // real: business_name; fallback i18n "Your business" if null
  reference: string;        // F7; samples "SAMPLE-01"…
  state: "active" | "restricted";   // restricted only for sample-suspended (O3)
  role: "owner";            // D3; nav items may carry requiredCapability (unused now)
  sample: boolean;
}
```

### 6.2 `getAuthorizedWorkspace(workspaceId, expectedType?)`: `src/portal/guard.ts`, server-only

The access check is `loadWorkspace(workspaceId)`, wrapped in `React.cache` and keyed by id only. The
type check runs outside the cache, so a layout and page with different `expectedType` share one lookup.

`loadWorkspace(id)`:

1. `gate = await partnerGate()`.
   - `unavailable` → throw `GateUnavailableError`.
   - `signed_out` → `redirect /login?next=%2Fdashboard` (explicit; never `resolvePartnerDestination`
     with a `/w` path, which would return the same path, F5/F9).
2. **Sample id** (`id.startsWith("sample-")`):
   a. `!isSampleEnv()` → `notFound()`. This happens before any other work, so the response is
      identical to an unknown id.
   b. `input = gateInput(gate)`. If `input.needsStepUp`, or the profile or terms are missing →
      `redirect resolvePartnerDestination(input, "/dashboard")`. Any other signed-in user (applicant,
      approved partner, staff tester) may view samples. Samples need no approved application, read no
      table and write nothing.
   c. `const { sampleWorkspace } = await import("./data/sample")`. Unknown id → `notFound()`.
3. **Real id**: `requirePartnerState("dashboard", "/dashboard")`. It needs approved + role and redirects
   every other state as today (with `/dashboard` as the path, so it can't redirect to itself).
4. `app = gate.state.application`. If `id !== app?.id` → `notFound()`. The id is compared **before any
   query**. No user-supplied id is ever sent to the database, so there is no enumeration surface. A
   foreign id, an unknown id and a non-UUID take the same path to the same response.
5. Build the workspace from `app` (type via `workspaceTypeOf`; unknown → throw
   `GateUnavailableError`). Fetch `business_name` by `app.id` (display only; an error → throw
   `GateUnavailableError`).

`getAuthorizedWorkspace`: `ws = await loadWorkspace(id)`; if `expectedType && ws.type !== expectedType`
→ `redirect /w/{id}/{ws.type}`; return `ws`.

The guard never reads cookies (other than the Supabase session), localStorage, query params or path
segments for authorisation. `ctx` (doctor clinic context) is a display filter validated against the
view model; it never grants anything.

### 6.3 `/workspaces` guard

- In a sample env: the same rule as step 2b (any signed-in user, not stepping up, with
  profile and terms). Real workspaces are listed only if the gate yields one; samples follow.
- In production: `requirePartnerState("dashboard", "/dashboard")`, then the real list. With F3 this is
  one card. The page does not auto-redirect (the user asked for the list).

### 6.4 Rendering, streaming and status codes

Under `cacheComponents` the portal layout is per request (`connection()`, `instant = false`). Like
every existing private page, the guard runs **inside `<Suspense>`**: the shell skeleton is the fallback.
A `notFound()` or `redirect()` thrown after streaming starts arrives as HTTP 200 with the not-found UI
(noindex meta) or a meta refresh. This matches today's `requirePartnerState` pages. Tests assert the
rendered not-found UI and the final URL, never the status code. Imports: `redirect` from
`@/i18n/navigation` (locale-aware), `notFound` from `next/navigation`.

## 7. Routes and files

A new route group `(portal)` with its own layout, so the existing `(private)` `AppBar` is not stacked
on the portal shell. Typed routes drop groups (`LayoutProps<"/[locale]/w/[workspaceId]">`); run
`next typegen` after adding files.

```
app/[locale]/(portal)/layout.tsx                 connection(), instant=false, <main> wrapper only
app/[locale]/(portal)/workspaces/page.tsx        chooser (§6.3)
app/[locale]/(portal)/w/[workspaceId]/layout.tsx guard (no expectedType) → PortalShell
app/[locale]/(portal)/w/[workspaceId]/page.tsx   redirect to /w/{id}/{type}
app/[locale]/(portal)/w/[workspaceId]/not-found.tsx       in-shell not-found UI
app/[locale]/(portal)/w/[workspaceId]/[...rest]/page.tsx  notFound()  (unmatched sub-paths)
app/[locale]/(portal)/w/[workspaceId]/loading.tsx, error.tsx
…/w/[workspaceId]/shop/layout.tsx       guard(expectedType "shop")
…/shop/page.tsx (dashboard), shop/profile, shop/hours, shop/services, shop/requests
…/clinic/layout.tsx  + page, profile, doctors, schedule, appointments, services
…/doctor/layout.tsx  + page, profile, availability, consultations, fees, clinics
Shared (no expectedType): earnings, documents, settings, help, notifications
```

Each segment folder has `loading.tsx`; the `w/[workspaceId]` level has `error.tsx` (reset and retry).
Route files stay thin. Logic lives in `src/portal/` (resolve, guard, env, nav, data) and the UI in
`src/features/{portal-shell,shop,clinic,doctor,shared}/`. New generic components go in
`packages/ui` additively.

### 7.1 Proxy (apps/partner only)

- `PARTNER_PRIVATE_PREFIXES` gains `/w` and `/workspaces` (session check, nonce CSP, no-store, noindex).
- The `my_partner_state` proxy RPC runs only when `group` is non-null (today it runs for every private
  GET and is unused when there is no group). Existing grouped paths behave exactly as before.
- `pageGroupForPath` in core is unchanged. The page guard decides access for `/w` and `/workspaces`.

## 8. Navigation config

`src/portal/nav.ts`, the only source for sidebar, tablet rail, bottom nav and More sheet:

```ts
interface NavItem {
  key: string;                    // i18n key portal.nav.<key>
  segment: string;                // path after /w/{id}: "shop", "shop/profile", "earnings"…
  icon: LucideIcon;
  badge?: "newRequests" | "pendingDoctors" | "consultationsToday";  // count from the view model
  requiredCapability?: string;    // D3: unset for every item in Seed 1
}
interface NavConfig { items: NavItem[]; bottom: [string, string, string, string]; } // + "More"
export const NAV: Record<WorkspaceType, NavConfig>;
export function activeItem(type: WorkspaceType, segment: string): NavItem | null;
```

The items per type follow brief §8 (shop 9, clinic 10, doctor 10). The bottom nav has 4 keys plus
More, so 5 items. Tests:
- every `segment` has a `page.tsx` under the route tree (fs glob);
- every route `page.tsx` under `w/[workspaceId]` except `[...rest]` and the bare redirect is reachable
  from some type's config;
- exactly one active item per route;
- no item appears in another type's list unless it is a shared segment.

## 9. Data seam

`src/portal/data/`:

- `types.ts`: the view-model types and `interface PartnerPortalData` with `getDashboard,
  getProfile, getHours, getServices, getRequests, getRequest, getRoster, getSchedule,
  getAppointments, getAvailability, getConsultations, getFees, getLinkedClinics, getEarnings,
  getStatement, getDocuments, getNotifications, getSettings`. Each takes `(ws: Workspace, …args)` and
  returns `Promise<VM>`. Workspaces come from the guard, not the seam, so `getWorkspaces` is not on
  the interface (avoids two sources, §4).
- `empty.ts`: honest empties (no numbers, empty lists, `available: false`).
- `sample.ts`: begins `import "server-only"`. Holds the fixtures **and** the sample `Workspace`
  descriptors (`sampleWorkspace(id)`, `SAMPLE_WORKSPACES`).
- `index.ts`: `getPartnerData(env = process.env)` → `isSampleEnv(env) ? (await import("./sample")).sampleData : emptyData`.

There is no static import of `sample.ts` anywhere (a test greps `src/`). The dynamic chunk is **emitted**
in the production server build (it is fake data and server-only), but it is **never evaluated** there.
`server-only` is not a dependency. Next aliases it in builds; Vitest gets
`resolve.alias["server-only"] = "next/dist/compiled/server-only/empty.js"` (no new dependency).

### 9.1 `src/portal/env.ts`: `isSampleEnv(env)`

`true` only when `env.VERCEL_ENV` is exactly `"preview"` or `"development"`, or when `VERCEL_ENV` is
unset or empty **and** `env.NODE_ENV === "development"`. Everything else is production: `next start`
without `VERCEL_ENV`, `"production"`, `"Production"`, or unknown values. This is stricter than
`company.ts` on purpose: placeholders hide only on a Vercel production deploy, while samples show only
where we are sure we're not in production. Test rows cover every case above. Note: a Vercel
"production" deployment serving staging does not show samples.

### 9.2 Fixture rules

Obviously fictional names ("Sample Medical Shop", "Sample Clinic", "Dr. Sample Doctor"), phones
`+91 00000 00000`, emails `@example.com`, ids like `REQ-0001`, `BK-0001`, `STMT-0001`. No real brands,
places beyond city names, health details (symptoms, medicines, prescriptions), registration or
licence numbers (shown as `SAMPLE-LIC-0001`), bank names, fee percentages or tax terms. Patient
names only as first name + initial, in doctor views only.

### 9.3 Real vs sample vs empty

Real: business name, workspace type, application status, reference, the user's own name and email.
Everything else: sample (non-production) or empty (production). Real workspaces show
"Registered partner" only, never "Verified". In sample mode a fixed, non-dismissible strip reads
"Sample data. This is a layout preview, not your real information."

## 10. Not-connected controls

`notConnected()` (client, `src/features/portal-shell/not-connected.tsx`) pushes a message into a
`role="status" aria-live="polite"` toast region mounted in the shell. Tests:
- render each form, spy on `globalThis.fetch`, click every save, destructive and status button, and
  assert no fetch and that the toast text appears;
- a source scan asserts that no file under `src/features/{shop,clinic,doctor,shared,portal-shell}`
  imports an `actions` module or `"use server"`.

## 11. Tests (M1)

- `resolve.test.ts`: the §5.2 table.
- `guard.test.ts`, with mocks for `@/features/gate/gate` (`partnerGate`, `requirePartnerState`),
  `@acurexpress/db/server` (`createClient`), `next-intl/server` (`getLocale`), `@/i18n/navigation`
  (`redirect`) and `next/navigation` (`notFound`), each throwing a tagged error. Rows:
  - foreign uuid, unknown uuid and non-UUID → the same `notFound` and **no** `createClient` call;
  - wrong type → redirect to own type;
  - `sample-*` → `notFound` in production; allowed in preview;
  - signed out → `/login?next=%2Fdashboard`;
  - valid claims but `getUser` fails (gate `signed_out`) → login, never the same path;
  - unavailable → `GateUnavailableError`;
  - business_name query error → `GateUnavailableError`.
- `env.test.ts`, `nav.test.ts`, `data.test.ts`: production → empty and no static import of
  `sample.ts`.
- `copy-scan.test.ts`: case-insensitive scan of `apps/partner/src` (excluding itself) for HIPAA,
  DISHA, NABH, ISO 27001, NMC Verified, Verified Partner, dispatch, 194H, TDS, Form 16A, technology
  fee, platform fee, Tier 1, Toggle Duty, Instant Teleconsult, health score, SKU, Rx fulfil, Live sync,
  auto-transfer, HDFC, Bluedart, guaranteed. Matching is case-insensitive substring. Words that
  contain a term (e.g. "TDS" inside another word) are checked with word boundaries for the short terms
  (TDS, SKU).
- E2E: the partner journeys config (`playwright.journeys.config.ts`) passes `VERCEL_ENV=preview` to
  its build and start. Journeys cover: an approved shop user lands on `/w/{id}/shop`; `/w/{id}/clinic`
  redirects to `/shop`; a foreign id shows not-found; the mobile More sheet is keyboard-operable.
  Production rejection of samples is covered by unit tests.

## 12. Security and privacy

- Data read: only `my_partner_state()` (already called) plus own `business_name` by own id.
- No personal data in URLs. No authorisation state in localStorage or readable cookies. Sign-out uses
  the existing `signOut()`.
- CSP unchanged; no external scripts, fonts, images, iframes or map embeds.

## 13. Round 1 findings and how they are handled

| Finding | Handling |
|---|---|
| Design B1 / Readiness B2: self-redirect for signed-out on `/w` | §6.2 step 1: explicit login with `next=/dashboard`; §6.2 step 3 uses the `/dashboard` path; O5 |
| Design B2: `/dashboard` ↔ `/onboarding/status` loop | §5.1 rule 3 → `unavailable` (error boundary) |
| Readiness B1: brief not in the repo | Resolver rows (§5.2), seam methods (§9), fixture rules (§9.2), forbidden words (§11), nav format (§8) are now inline |
| Design M1: two sources of truth | §4: the gate's application only; id compared before any query |
| Design M2: `/workspaces` unguarded | §6.3 |
| Design M3 / Readiness m1: sample descriptors in production; "never shipped" wording | §9: descriptors in `sample.ts`; emitted-not-evaluated stated; static-import test |
| Readiness M1 / Design m2: `withdrawn` source, "other application" notice | Gate field only; notice dropped (O6) |
| Readiness M2: route tree, double header | §7: `(portal)` group, exact files |
| Readiness M3: nested not-found | §7: `[...rest]/page.tsx` + `not-found.tsx` |
| Readiness M4: notFound/redirect under streaming | §6.4 |
| Readiness M5: `server-only` | §9: Vitest alias, no dependency |
| Readiness M6: e2e env | §11: journeys config passes `VERCEL_ENV=preview` |
| Design m1: proxy RPC on ungrouped paths | §7.1 |
| Design m3 / Readiness m2: cache keying | §6.2: `loadWorkspace(id)` cached; type check outside |
| Design m4: env signals | §9.1 |
| Readiness m3: sample rule vague | §6.2 step 2b |
| Readiness m4: test mocks, scan method, toast region, nav format | §11, §10, §8 |

## 14. Out of scope

Staff and team roles, persistence, real module data, notification delivery, maps, deep links
through sign-in (O5), changes to the suspended routing rule (O3), and any change to the existing
onboarding, sign-in and landing pages.
