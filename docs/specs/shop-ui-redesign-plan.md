# Shop workspace UI redesign (S-UI1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every shop workspace (real and sample) the full reference layout, with real data where it exists, empty states with a call to action where it is empty, and labelled examples for features not built yet, responsive from 360 px.

**Architecture:** One layout per shop page. Each section takes real data or nothing; unbuilt sections render fixtures from a single example module inside an `ExampleSection` wrapper that shows the "Example" pill. Existing sample components (`RequestsView`, `KpiRow`, `EarningsSnapshotCard`, `PayoutCard`, `StatementsTable`, `ShopServicesForm`) are reused for examples; their actions already go through `useNotConnected()`, so nothing saves.

**Tech Stack:** Next.js 16 server components, next-intl, Tailwind 4, Vitest + Testing Library (`renderWithIntl`), Playwright + axe (partner journeys on the local stack).

**Spec:** `docs/specs/shop-ui-redesign.md` (approved 2026-12-15)

## Global Constraints

- UI only: no migration, no new table, no new server action.
- Example content lives only in `apps/partner/src/features/shop/examples.ts`; ids `EX-0001`…, bank "Example Bank", masked ending `0000`, round rupee values; no person names, no phone numbers.
- Every example section shows the pill text "Example — not your shop's data" (en) in its header; it is never shown on a section holding real data.
- Never on screen: delivery times, distances, statistics in tips, "Terminal", inspection schedules, regulatory claims, a health score not computed from the checklist.
- Stock information stays hidden (`medicineSales` off).
- Sample data source (`portal/data/sample.ts`) is never imported by real-data paths or by `examples.ts`, and vice versa.
- All strings in `apps/partner/src/i18n/messages/{en,hi}.json`, same keys; Hindi first-pass (TODO-review).
- Text contrast ≥ 4.5:1, touch targets ≥ 44 px, never colour alone, reduced motion respected.
- Grids use `minmax(0,1fr)` tracks; times and amounts `whitespace-nowrap`; KPI rows `grid-cols-2` below `lg`, `grid-cols-4` from `lg`.
- No git commits: the owner commits. Run tests on Node 22 (`. ~/.nvm/nvm.sh && nvm use 22`).

## Review Focus

- A real shop with zero notifications, zero documents and no hours set: every real section must show its empty state, never an example and never a crash. → Task 2 unit test `empty real data renders empty states`.
- Long shop name / long locality / Hindi strings at 360 px: no horizontal page scroll on any shop page. → Task 8 e2e overflow sweep (Hindi included).
- A sample workspace: must keep sample data and the sample strip, and must NOT show the Example pill. → Task 1 unit test + Task 8 e2e.
- Screen-reader user on an example section: the pill is read before the figures, so "₹4,800" is never announced as theirs. → Task 1 unit test (`aria-describedby`).
- Pressing an action inside an example (Accept, Update payout details, a service switch): nothing saves; the not-connected notice appears. → Task 6 unit test.

---

### Task 1: Example fixtures and the ExampleSection wrapper

**Files:**
- Create: `apps/partner/src/features/shop/examples.ts`
- Create: `apps/partner/src/features/portal-shell/ui/example-section.tsx`
- Modify: `apps/partner/src/i18n/messages/en.json`, `hi.json` (`portal.ui.examplePill`, `portal.ui.exampleNote`)
- Test: `apps/partner/src/features/shop/examples.test.tsx`

**Interfaces:**
- Produces:
  - `EXAMPLE_KPIS: Kpi[]` (keys `newRequests`, `openRequests`, `completedWeek`)
  - `EXAMPLE_REQUESTS: RequestDetail[]` (4 rows, ids `EX-0001`…`EX-0004`, `customer: { firstNameInitial: "—", maskedPhone: "—" }`, `note: null`), `exampleRequests(now: Date): RequestDetail[]` (timestamps relative to `now`)
  - `EXAMPLE_EARNINGS_SNAPSHOT: EarningsSnapshot`, `EXAMPLE_EARNINGS: EarningsVM` (payout `{ maskedEnding: "0000" }`), `EXAMPLE_STATEMENTS: StatementDetail[]`
  - `EXAMPLE_SERVICES: ShopServicesVM`
  - `ExampleSection({ children, className }: { children: React.ReactNode; className?: string })` — renders a wrapper `div` with `data-example="true"`, a visible pill (`portal.ui.examplePill`) at the top with an `id`, and `aria-describedby` pointing at it; children at `opacity-90` (contrast still ≥ 4.5:1).
  - `ExamplePill()` for use inside card headers (`Card` `action` slot).

- [ ] **Step 1: Write the failing tests**

```tsx
it("example module has no names, phones or real-looking ids", () => {
  for (const r of EXAMPLE_REQUESTS) {
    expect(r.id).toMatch(/^EX-\d{4}$/);
    expect(r.customer.maskedPhone).toBe("—");
  }
  expect(EXAMPLE_EARNINGS.payout.maskedEnding).toBe("0000");
});
it("ExampleSection shows the pill and links it for screen readers", () => {
  renderWithIntl(<ExampleSection><p>₹4,800</p></ExampleSection>);
  const pill = screen.getByText("Example — not your shop's data");
  const box = pill.closest("[data-example]")!;
  expect(box.getAttribute("aria-describedby")).toBe(pill.id);
});
it("examples.ts and sample.ts never import each other", () => {
  const ex = readFileSync("src/features/shop/examples.ts", "utf8");
  const sa = readFileSync("src/portal/data/sample.ts", "utf8");
  expect(ex).not.toMatch(/data\/sample/);
  expect(sa).not.toMatch(/shop\/examples/);
});
```

- [ ] **Step 2: Run — expect FAIL** (`pnpm --filter @acurexpress/partner exec vitest run src/features/shop/examples.test.tsx`: module not found)
- [ ] **Step 3: Implement the fixtures and `ExampleSection` / `ExamplePill`; add the two strings (en: "Example — not your shop's data", "This section fills in when the feature goes live."; hi first-pass).** File header: `// EXAMPLE DATA — shown only inside sections labelled Example (docs/specs/shop-ui-redesign.md §6.7).`
- [ ] **Step 4: Run — expect PASS**, plus `src/i18n` key-parity test.

### Task 2: One dashboard layout

**Files:**
- Modify: `apps/partner/src/features/shop/dashboard.tsx` (merge `RealShopDashboard` into `ShopDashboard`)
- Modify: `apps/partner/src/features/shop/today-card.tsx` (one-line time, pill above at narrow widths)
- Modify: `apps/partner/src/features/shop/profile-state-banner.tsx` (reference banner: step count + progress bar inline; absorbs the directory line)
- Modify: `apps/partner/src/features/shared/dashboard-blocks.tsx` (`KpiRow` grid `grid-cols-2 lg:grid-cols-4`; `MessagesCard` empty state uses `EmptyState compact` with a link to notifications)
- Modify: `apps/partner/src/features/portal-shell/identity-header.tsx` (optional `publicListingHref?: string | null` → "View my public listing" outline link, `target="_blank" rel="noopener"`)
- Modify: `apps/partner/.env.example`, root `.env.example`, `turbo.json` (`NEXT_PUBLIC_PATIENT_URL`)
- Modify: `apps/partner/e2e-journeys/shop.spec.ts:89-90`
- Test: `apps/partner/src/features/shop/dashboard.test.tsx`

**Interfaces:**
- Consumes: Task 1 fixtures, `ExampleSection`, `ExamplePill`.
- Produces: `ShopDashboard({ ws, vm, illustrative })` (unchanged signature) and pure helper `shopDashboardSections(vm: ShopDashboardVM, real: boolean): { kpis: "real" | "example"; requests: "real" | "example"; earnings: "real" | "example" | "hidden"; messages: "real" | "empty" }` in `dashboard.tsx`, exported for tests. `completenessKpi(checklist: ChecklistItem[]): Kpi` (percent of required items done; key `completeness`).

Layout order (spec §6.1): identity header → profile state / listing banner → checklist (8) + today (4) → KPI row (3 example tiles inside one `ExampleSection` + real completeness tile) → recent requests (8, example on real shops) + earnings snapshot (4, example on real shops) → messages / documents / help (3 cols from `lg`) → emergency line. Sample shops: same order, sample data, no pills.

- [ ] **Step 1: Write the failing tests**

```ts
it("real shop: requests, earnings and request KPIs are examples", () => {
  expect(shopDashboardSections(realVm, true)).toEqual({
    kpis: "example", requests: "example", earnings: "example", messages: "empty",
  });
});
it("sample shop: every section is real", () => {
  expect(shopDashboardSections(sampleVm, false)).toMatchObject({ kpis: "real", requests: "real" });
});
it("completeness counts required items only", () => {
  expect(completenessKpi([{ key: "a", state: "done", href: "" },
    { key: "b", state: "needs_setup", href: "" },
    { key: "photo", state: "needs_setup", href: "", required: false }]).value).toBe(50);
});
it("empty real data renders empty states", () => { /* realVm with notifications: [], documents: [] → messages "empty" */ });
```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement.** `publicListingHref` = `${NEXT_PUBLIC_PATIENT_URL}/shops/${reference}` only when `profile.directory?.listed` and the env var is set. The example requests card uses `EXAMPLE_REQUESTS` rows with the existing row markup and "Open" links replaced by `ExamplePill` (no navigation).
- [ ] **Step 4: Update `shop.spec.ts:89-90`**: expect "Recent customer requests" visible **and** the example pill visible in that card; keep `/sample/i` count 0.
- [ ] **Step 5: Run unit tests — expect PASS**; `pnpm --filter @acurexpress/partner typecheck`.

### Task 3: Shop profile page

**Files:**
- Modify: `apps/partner/src/features/shop/profile-form.tsx` (`RealShopProfileForm`: lettered section cards A Basic, B Contact, C Address and location, D Licence and registration; services link card)
- Create: `apps/partner/src/features/shop/profile-aside.tsx` (`PatientPreviewCard`, `CompletenessCard`)
- Modify: `apps/partner/src/app/[locale]/(portal)/w/[workspaceId]/shop/profile/page.tsx` (two-column grid `lg:grid-cols-12`, main 8 / aside 4, aside `xl:sticky xl:top-20`; below `lg` the aside renders first, collapsed in a `<details>`)
- Test: `apps/partner/src/features/shop/profile-aside.test.tsx`

**Interfaces:**
- Consumes: `getDashboard(ws)` (checklist, today), `completenessKpi` (Task 2).
- Produces: `PatientPreviewCard({ name, locality, logoUrl, openNow, from, to, listed })`, `CompletenessCard({ percent, open }: { percent: number; open: { label: string; href: string }[] })`.

- [ ] **Step 1: Failing tests:** preview shows name, "Open now" + `9:00 AM – 9:00 PM` from props and no text matching `/km|mins|delivery/i`; completeness lists only open required steps as links.
- [ ] **Step 2: Run — FAIL.** **Step 3: Implement** (no "Need audit guidance" card; sample `ShopProfileForm` gets the same section letters, nothing else). **Step 4: Run — PASS**, and the existing `p1-forms.test.tsx` still passes.

### Task 4: Opening hours and holidays page

**Files:**
- Modify: `apps/partner/src/features/shop/hours-form.tsx` (weekday rows stack below `md`; special-days list as cards below `md` via `DataTable` card mode; side preview without distance/delivery; tips rewritten)
- Modify: `en.json`/`hi.json` `portal.shop.hours.tips*` (three tips, no numbers: plan festival closures ahead; use breaks for planned gaps; use Temporarily closed instead of changing weekly hours)
- Test: `apps/partner/src/features/shop/p1-forms.test.tsx` (add cases)

- [ ] **Step 1: Failing test:** tips text contains no digit and no `%` (`expect(tips.textContent).not.toMatch(/\d|%/)`); the preview card contains no `/km|mins|delivery/i`.
- [ ] **Step 2: FAIL. Step 3: Implement. Step 4: PASS.**

### Task 5: Services page (example for real shops)

**Files:**
- Modify: `apps/partner/src/app/[locale]/(portal)/w/[workspaceId]/shop/services/page.tsx`
- Modify: `apps/partner/src/features/shop/services-form.tsx` (`example?: boolean` → switches `disabled`, wrapped in `ExampleSection`, note `portal.ui.exampleNote`)

- [ ] **Step 1: Failing test** (in `examples.test.tsx`): `<ShopServicesForm vm={EXAMPLE_SERVICES} example />` renders 4 switches, all disabled, and the pill.
- [ ] **Step 2: FAIL. Step 3:** page: when `isRealShop(ws)` render the example form instead of `ModulePlaceholder`. **Step 4: PASS.**

### Task 6: Customer requests page (example for real shops)

**Files:**
- Modify: `apps/partner/src/app/[locale]/(portal)/w/[workspaceId]/shop/requests/page.tsx`
- Modify: `apps/partner/src/features/shop/requests-view.tsx` (`example?: boolean`: pill above the filter bar; panel customer block replaced by `portal.shop.requests.customerLater`; Accept/Decline/Complete stay on `useNotConnected()`)
- Test: `apps/partner/src/features/shop/requests-view.test.tsx`

- [ ] **Step 1: Failing tests:** with `example`, the panel for `EX-0001` shows "Customer details appear when requests go live" and no `maskedPhone`; clicking Accept calls the not-connected notice (spy on `useNotConnected` like `components.test.tsx`) and nothing else.
- [ ] **Step 2: FAIL. Step 3:** page: real shop → `<RequestsView rows={exampleRequests(new Date(nowMs()))} example … />`. **Step 4: PASS.**

### Task 7: Earnings page (example for shops)

**Files:**
- Modify: `apps/partner/src/app/[locale]/(portal)/w/[workspaceId]/earnings/page.tsx` (real shop → same layout as the sample branch with `EXAMPLE_EARNINGS` / `EXAMPLE_STATEMENTS`, each card inside `ExampleSection`; clinic and doctor untouched)
- Modify: `apps/partner/src/features/shared/payout-card.tsx` (`example?: boolean` → bank label "Example Bank", update button stays not-connected)
- Modify: `apps/partner/src/features/shared/statements-table.tsx` (table scrolls inside its card on `md`–`lg`: wrapper `overflow-x-auto`; card mode below `md` comes from `DataTable`)

- [ ] **Step 1: Failing test:** `<PayoutCard maskedEnding="0000" example />` shows "Example Bank" and the pill. **Step 2: FAIL. Step 3: Implement. Step 4: PASS.**

### Task 8: Responsive sweep, e2e, docs

**Files:**
- Modify: `apps/partner/e2e-journeys/shop.spec.ts` (new test `S-UI1: every shop page fits 360–1440 px and passes axe`)
- Modify: `CLAUDE.md` partner row (one sentence: S-UI1 example sections, `docs/specs/shop-ui-redesign.md`)

- [ ] **Step 1: Write the e2e** — for widths `[360, 390, 768, 1024, 1280, 1440]` and pages `shop`, `shop/profile`, `shop/hours`, `shop/services`, `shop/requests`, `earnings` (en, plus `hi` at 360): `expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)`; axe zero critical/serious; on a sample workspace the pill count is 0.
- [ ] **Step 2: Run** `apps/partner/scripts/journeys-env.sh` then `pnpm --filter @acurexpress/partner test:e2e:journeys -g "S-UI1|J-P1"` — fix any overflow found.
- [ ] **Step 3: Full check from the root:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm --filter @acurexpress/partner test:e2e` — all pass.
- [ ] **Step 4: Report** to the owner, including the proposed product decision (spec §3) for the project lead.
