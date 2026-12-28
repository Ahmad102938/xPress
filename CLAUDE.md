## Workflow rules (apply every session)
For any new module or schema change (booking, payments, ledger, RLS, prescriptions, status/badge rules), use the EGM plugin to write a design doc and get a goldfish review before writing code, and save the approved doc in docs/specs/. Skip EGM for small UI or copy changes.

# A-CureXpress: working rules for Claude Code

Healthcare platform for India (HCQ Care Private Limited, built by Flucks). Patient safety and privacy come first.

## Required reading (before any change)

1. `docs/ACureXpress_Product_Context.md`: product rules, hard rules, decisions D0–D20, open-point defaults (§23), tech decisions (§24), UI direction (§25), out of scope (§26).
   Precedence when sources disagree: §22 decisions → addendum → brief → §23 defaults.
2. `docs/SUPABASE.md`: database SOPs. Mandatory before touching `supabase/`, SQL, RLS or Supabase client code (`packages/db`).
3. `docs/TESTING.md`: what to test and how. `docs/DEPLOYMENT.md`: Vercel projects, env, migrate-then-deploy order.
4. `AGENTS.md`: Next.js 16 differs from older versions. Check `apps/web/node_modules/next/dist/docs/` before using an API you are unsure of.
5. `docs/specs/payments-and-mobile-rules.md`: standing rules for payments, refunds, ledger, the mobile app (Expo), app-facing APIs and how the parts talk, plus architecture patterns for every module (§10). Mandatory before any payment or mobile work; read §10 before any new module.

**Never silently edit `docs/ACureXpress_Product_Context.md`.** Propose changes to it (for example a new decision) in your report and let the project lead apply them. Other files in `docs/` change only when a command or path they describe changes; new files there are limited to `docs/rls-matrix.md`, `docs/specs/*` (approved EGM design docs), `docs/DEPLOYMENT.md` and `docs/AUTH.md` (owner-approved for sign-in, as was the one grants rule in `docs/SUPABASE.md` §7). `docs/designs/` holds Stitch exports: visual reference only, never copy their code.

## Stack

Turborepo + pnpm workspaces · Next.js 16 (App Router, `cacheComponents`, Turbopack) · React 19 · TypeScript strict (`noUncheckedIndexedAccess`) · Tailwind CSS 4 (tokens in `packages/ui/src/styles/tokens.css`) · shadcn/ui (radix) · next-intl (`en`, `hi`; on web English unprefixed, Hindi at `/hi/...`) · Supabase (`@supabase/ssr`) · zod · Vitest + Testing Library · Playwright + axe · pnpm 10 · Node 22 (`.nvmrc`).

## Repo layout

| Path | Package | What lives there |
|---|---|---|
| `apps/web` | `@acurexpress/web` | Patient and public site, acurexpress.com (dev :3000) |
| `apps/partner` | `@acurexpress/partner` | Doctor, clinic and shop partners, partners.acurexpress.com (dev :3001): landing, sign-in, business registration, documents, status, dashboard shell (docs/specs/partner-t1…t5-*.md). P1 (docs/specs/shop-partner-p1.md §14): a real shop workspace is its shop record (`/w/<shop id>/shop`), read from the database through `portal/data/composite.ts`; profile, hours, change requests, documents and notifications save through `features/shop/actions.ts`. C1 (docs/specs/clinic-c1-truthful-workspace.md): real workspaces never read sample data in any environment; a real clinic or doctor dashboard shows its directory status from `my_listing_status` (`portal/listing-status.ts`). C2a (docs/specs/clinic-c2a-record-and-team.md): approved clinics have a record (`partners`, CLN- listing reference), a profile and a team (`partner_members`: owner and clinic admins, one login each); members reach `/dashboard` through `my_team_state` (`features/gate/team.ts`), team and profile actions in `features/clinic-team`. S-UI1 (docs/specs/shop-ui-redesign.md): every shop uses one layout; sections not built for shops (requests, earnings, payout, services) show fixtures from `features/shop/examples.ts` inside `ExampleSection` (labelled "Example — not your shop's data", nothing saves). S-UI1b/S-UI1c (docs/specs/shop-logo-preview.md, docs/specs/shop-logo-everywhere.md): shop and clinic logos load as bytes from the same-origin route `/api/logo/<shop|clinic>/<workspace id>?v=<file id>` (the user's own session through `createReadOnlyClient`; `features/shop/logo.ts` builds the URLs, `WorkspaceTile` shows them); storage images stay allowed in the partner CSP only on the clinic profile (`isLogoPreviewPath`). C3-C10 (`docs/specs/clinic-c*.md`): doctor profile and verification, clinic-doctor links, timings and fees, at-clinic booking, appointments, statements, pause/close. BP0a (`docs/specs/booking-bp0a.md`): booking copy follows `features/booking/open.ts` (flag AND `booking_open()`); sample-only menu items (`sampleOnly` in `portal/nav.ts`, enforced once by `PortalPage`'s `navKey`); appointment buttons come from the database's `can_*` keys. UI-R1 (`docs/specs/partner-ui-r1-doctor-profile.md`): dark sidebar shell on partner tokens (`--page-bg-partner`, `--sidebar`, tints, `--card-radius`/`--card-shadow`; no raw hex in `portal-shell` or `doctor-profile`, `tokens.test.ts`); shell parts `ContentGrid`, `StatusStrip`, `ChipsInput`, `NumberStepper`, `FileDrop`, `LeaveGuard`; the doctor's My profile is a status strip, the form beside a live preview, a credentials table and request-a-change dialogs (UI only, same actions). UI-R2 (`docs/specs/partner-ui-r2-clinic.md`): the clinic dashboard is the doctor dashboard's layout (`PartnerDashboard`, parts in `features/dashboard/doctor-home.tsx` take `side`), and the clinic profile follows the doctor's (status strip, form beside a live preview, photos panel, registered-details table with request dialogs). Shared `@acurexpress/ui` components used in client components need their message namespace in `CLIENT_NAMESPACES`. C11 (`docs/specs/clinic-c11-tags-and-photos.md`): clinics add their own facility and accessibility tags (the database's `clinic_tags_clean` is the only content check) and up to 8 photos, both shown to patients at once; photos are re-encoded in the browser to a JPEG of at most 2 MB, checked again on the server (`features/clinic-team/photo-actions.ts`, `photos-panel.tsx`), and shown to members through `/api/photo/clinic/<workspace id>/<photo id>` |
| `apps/admin` | `@acurexpress/admin` | HCQ staff console, admin.acurexpress.com (dev :3002), `noindex`, English only. A1 (docs/specs/admin-foundation.md): invite-only staff sign-in by email code, staff roles and permissions as data (`has_permission()` in the database), staff management, audit viewer. First Super Admin: `docs/bootstrap-super-admin.sql`. P1 (docs/specs/shop-partner-p1.md §13): shop profiles, change requests and shop files at `/shops`, `/shops/changes`, `/shops/[id]` (`features/shops`). L1 (docs/specs/listing-l1-public-directory.md §5): directory pins and hide/show at `/listings`, `/listings/[reference]` (`features/listings`; Geocoding via the server-only `GOOGLE_MAPS_SERVER_KEY`). S-UI1c: the shop page header shows the shop's current approved logo from `/api/shops/[id]/logo` (staff session, `admin_shop_logo`, not audited). BP0a: booking events in the audit viewer (patient actors shown as "Patient"), the booking switch shows the database state and refuses to open while the admin flag is off, and `/doctors/[id]` answers "Can patients book this doctor?" (`admin_doctor_booking_state`). C11: `/clinics/[id]` has a Clinic photos card (no thumbnails; Open is audited and gives a 60 s link; mark reviewed, hide, hide and delete, show again) and a Facilities card (remove a clinic's own tag with a reason); new photos raise the `clinic_photos_new` alert |
| `packages/config` | `@acurexpress/config` | tsconfig bases, ESLint flat configs (with the boundary rule), Prettier options |
| `packages/ui` | `@acurexpress/ui` | shadcn primitives, brand components (badges, rating, logo), `cn`, design tokens, their `badges`/`rating` strings; `@acurexpress/ui/maps` loads Google Maps on demand (no npm dependency) |
| `packages/db` | `@acurexpress/db` | Supabase clients (`/client`, `/server`, `/middleware`, server-only `/admin`), server-only `/session` (revoke one session by its token), server-only `/directory` (L1 public directory reads, service role behind a per-visitor limit), `/storage` (60 s signed URLs, partner upload links), `/auth` (shared server-side sign-in, limiter, recent sign-in) and `/security` (CSP, headers, route classes), cookie options and generated types. Every client times its calls (`src/timing.ts`: `[db] rpc:<name> <ms>` per call in dev, only calls over 800 ms in production; names only, never values); `createClient()` is shared per request |
| `packages/core` | `@acurexpress/core` | Feature flags, constants, zod schemas, pure domain helpers and types |
| `supabase/` | (root) | ONE database for all apps: migrations, pgTAP tests, functions, `seed.sql` (synthetic only) |
| `docs/` | (root) | Product context, SOPs, `specs/` for approved design docs |

Inside `apps/web/src`:
- `app/[locale]/(public)`: visitor pages. `[...slug]/page.tsx` serves "Coming soon" stubs; a real page at the same path wins. `login/page.tsx` is the page version of the sign-in panel.
- `app/[locale]/(patient)`: signed-in pages (docs/specs/signed-in-home.md): `/home` (internal: the proxy rewrites "/" here for a verified session; a direct `/home` redirects to "/"), `/profile` (one person), `/account` (the login: sign-in methods, security, consent, family), `/book/[clinic]/[doctor]` (UI-P1, below), `/appointments`, `/appointments/[id]` (PA1, docs/specs/patient-appointment-detail.md: one visit from `my_appointment_detail`, its timeline from the database history, Google Maps directions; server components inside the page's Suspense take the `locale` as a prop), `/support`. Every page calls `requirePatient()` or `requirePatientContext()` (`features/auth/server/require-patient.ts`) inside its own `<Suspense>`; the layout holds no auth logic but renders per request (`instant = false` + `connection()`) for the nonce CSP. Both groups render `components/layout/site-shell.tsx` (`variant="patient"` for the signed-in group).
- `features/profiles` (family profiles: actions, selected-profile cookie, components), `features/patient-home` (home data contract, sources incl. the dev-only fixtures, outline, sections), `features/session` (idle timer, sign-out, Back-after-sign-out guard, device-only recent searches), `security/` (route classes, CSP builder, static headers, proxy response helpers). `e2e-auth/local-db.ts` runs test-only SQL on the LOCAL database container.
- `features/auth`: sign-in (docs/AUTH.md, docs/specs/auth.md): server actions, the gate (`server/auth-state.ts`), rate limits, panel components. `app/auth/callback` and `app/auth/session` are not locale-prefixed; `app/api/cron/auth-cleanup` is the daily Vercel cron.
- UI-P1 (`docs/specs/patient-ui-p1-clinic-and-booking.md`): the clinic page is its own component, `features/directory/clinic/clinic-page.tsx` (`components/details-page.tsx` serves only shops and doctors); what a doctor card offers is decided in `clinic/card.ts`, times in `clinic/time.ts`; the map loads only near Location. Booking (`features/appointments/booking-form.tsx`, parts in `booking/`): when, who, check; the day and time live in the address; every refusal has a way forward in `booking/errors.ts`; the confirmation is `?booked=<visit id>`, shown only when `booking/confirmed.ts` allows it; signed-out visitors get a sign-in card, and a visit id never travels in `?next=`. A page's own phone bar sets `html[data-action-bar]`, which hides the bottom menu. `/book` is a private route class (no-store, noindex, nonce CSP).
- `features/directory` (docs/specs/listing-l1-public-directory.md): the public directory at `/shops`, `/clinics`, `/doctors` and `/<type>/[reference]` (per-request nonce CSP with the Google Maps hosts, data cached 60 s, read through `@acurexpress/db/directory`), `app/api/directory` for load-more and the Home rows; `app/api/directory/logo/[reference]` serves the approved logo of a listed clinic or shop (S-UI1c; shops only while `shopNetwork` is on); `app/api/directory/photo/[reference]/[photoId]` serves a visible clinic photo (C11: its own per-IP limit, `private, max-age=60`), shown in the clinic page's gallery with the clinic's own tags. The daily `app/api/cron/photo-purge` job (Vercel cron, `CRON_SECRET`) deletes the files of removed and "hidden and deleted" photos. Distance is computed on the device only.
- `features/location`: delivery location (default Bhopal 462001, browser location on first visit, "Deliver to" sheet). Saved on the device only; lookups go through `app/api/geo/*` and `lib/geo.ts` (India Post, OpenStreetMap Nominatim).
- The web app is patient-only: partner wording and links appear ONLY in the footer partner band (`components/footer/partner-band.tsx`, switch `showPartnerBlock`, base URL `NEXT_PUBLIC_PARTNER_URL`); admin is never mentioned or linked. `e2e/patient-only.spec.ts` enforces this. Footer links live in `config/footer-links.ts`, company details in `config/company.ts` (`TODO_HCQ` placeholders are hidden in production), stub routes in `config/stub-pages.ts`.
- `components/ui` (app-specific primitives such as `section-header`, `banner-carousel`), `brand` (cards, chips), `layout` (header, footer, nav, search), `home` (Home sections).
- `lib/mock` (typed SAMPLE data), `config/` (page config), `i18n` (routing + messages).

## Package boundaries (enforced by ESLint `no-restricted-imports`, tested in `packages/config`)

- Apps import only from packages, **never from each other**. Packages **never import from apps** (and never use the app-only `@/` alias).
- Import a package by name through its public entry points (`index.ts`, or a subpath declared in its `package.json` `exports`). No deep imports into `src/`.
- Shared things go in `packages/`. Partner-only code stays in `apps/partner`, admin-only code in `apps/admin`. When unsure, keep it in the app and promote it once a second app needs it.
- **No business rules in React components.** Rules (doctor status, badges, booking, payments, ledger) live in Postgres functions/RLS and server actions; components only render.
- Packages ship TypeScript source (no build step). Each app lists them in `transpilePackages` in `next.config.ts`.
- A new shared component that uses strings brings its own messages (see `packages/ui/src/messages`); apps merge them into their next-intl messages.

## Commands (run from the repo root)

| Command | What it does |
|---|---|
| `pnpm dev` | All apps in dev (web :3000, partner :3001, admin :3002). One app: `pnpm dev --filter=@acurexpress/web` |
| `pnpm build` / `pnpm start` | Production build / serve (turbo, cached) |
| `pnpm lint` · `pnpm typecheck` · `pnpm format` | ESLint per workspace · `next typegen` + tsc per workspace · Prettier (whole repo) |
| `pnpm test` | Unit tests (Vitest) in every workspace |
| `pnpm test:e2e` | Per app: builds, starts (web :3100, partner :3101, admin :3102), runs Playwright + axe. `pnpm --filter @acurexpress/web exec playwright install chromium` once |
| `pnpm turbo run <task> --filter=<package>` | Any task for one workspace (and its dependencies) |
| `pnpm db:start` / `db:stop` / `db:reset` / `db:test` / `db:types` | **Local** Supabase only (Docker). `db:start` first creates the git-ignored `supabase/signing_keys.json` (`pnpm db:keys`). `db:types` writes `packages/db/src/database.types.ts` |
| `pnpm --filter @acurexpress/web test:e2e:auth` | Sign-in e2e against the local stack (port 3200, build folder `.next-auth`). Run `apps/web/scripts/auth-e2e-env.sh` first |
| `pnpm --filter @acurexpress/partner test:e2e:journeys` | Partner journeys against the local stack (port 3300, build folder `.next-partner-e2e`). Run `apps/partner/scripts/journeys-env.sh` first |
| `pnpm --filter @acurexpress/admin test:e2e:journeys` | Admin journeys against the local stack (port 3400, build folder `.next-admin-e2e`). Run `apps/admin/scripts/journeys-env.sh` first |
| `pnpm db:booking-open [open\|close]` | **Local** stack only: open or close clinic booking (`clinic_booking_open`) directly, not audited. Staging and production use the audited admin switch (docs/DEPLOYMENT.md §8) |

Run the local journeys with Node 22 (`.nvmrc`); CI runs them in the `e2e-auth`, `journeys-partner` and `journeys-admin` jobs.

Env files are per app: copy `apps/<app>/.env.example` to `apps/<app>/.env.local` (the root `.env.example` lists them grouped by app). Sign-in adds `AUTH_METHODS`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `RATE_LIMIT_HMAC_SECRET` and `CRON_SECRET` (docs/AUTH.md). Point local development at the local stack only. Turbo only passes declared env vars to tasks; add new ones to `turbo.json`.

If styles look stale after editing CSS, `rm -rf apps/<app>/.next` (Turbopack's build cache can miss CSS changes).

## Hard rules

- **No secrets** in code, commits, logs or output. Only `.env.example` files are tracked. The service role key is server-only and never `NEXT_PUBLIC_`.
- **No real patient data** anywhere outside production. Mocks and seeds use obviously fake names and numbers.
- **Never fabricate** doctors, counts, reviews, locations or "online now" claims. Placeholders are labelled on screen and in code.
- **RLS on every table**, enabled in the same migration that creates it, with allow and deny tests.
- **Remote database (owner decision 2026-11-27, until CI exists):** migrations may be applied to the linked remote project with `supabase db push`, but **only after the owner approves each push**. First show the `db push --dry-run` list; push only if it lists exactly the approved new files. Test locally first (`pnpm db:reset`, `pnpm db:test`). Never run `db reset`, `db pull`, `migration repair` or destructive SQL against the remote.
- **Never edit an existing migration.** Add a new one. Migrations must stay backward compatible with the app versions still deployed (all three apps share one database).
- **Feature flags** (`packages/core/src/flags.ts`): `medicineSales`, `onlinePrescribing`, `aiConsultant`, `nativeAppFeatures` default **false**; `shopNetwork` (Phase 1, not regulated) defaults true; `clinicBooking` defaults false (true in development and staging; patients book only when the database switch `clinic_booking_open` is also on, docs/specs/booking-bp0a.md). Components read flags, never hard-code them. Flag-off UI is hidden, not greyed out.
- **No health data** in logs, analytics events, notification text or migrations.
- Doctor status and badge logic live on the server/database, never only in UI. "A-CureXpress Verified" (shield icon) and "Registered Doctor" (plain grey outline) must never look alike (`packages/ui/src/brand/verification-badge.tsx`).
- **Admin app:** never indexed; every admin page needs server-side auth, a role guard and TOTP MFA (AAL2) before it ships.
- Never convey meaning by colour alone. Text contrast ≥ 4.5:1, visible focus, touch targets ≥ 44px, mobile first (360px), respect reduced motion. Phones use one compact scale in all three apps (docs/specs/patient-ui-p1-clinic-and-booking.md §18): 20 px page titles, 16 px section titles, 13 to 14 px body, 12 to 16 px gaps and padding, nothing under 13 px; desktop sizes return at `md:`.
- All UI strings go in the app's `src/i18n/messages/{en,hi}.json` (or a package's `messages/`), same keys in both (a unit test enforces this per workspace). Hindi is first-pass and marked TODO-review.
- No `any`. Types for DB tables come from `pnpm db:types`.

## Payments and mobile (summary of docs/specs/payments-and-mobile-rules.md)

- The database decides money and state; apps only ask and show. The server reads amounts from the database, never from the client. Amounts are integer paise.
- One settle function flips an order `created → paid` exactly once; the checkout verify route, the Razorpay webhook and reconciliation all call it. Verify the signature **and** that the order belongs to the caller.
- The webhook is the source of truth: signature first, an event table for idempotency, out-of-order guard, and the documented 401/409/500/200 response contract. Reconciliation runs on a schedule.
- The ledger is append-only and double-entry (trigger plus revoked grants). Refunds link to the original payment, need a reason, and use our own idempotency key.
- No health data in Razorpay notes or receipts, push text, logs or analytics.
- `apps/mobile` (Expo) is a pnpm workspace member: one lockfile, one React major, generated DB types, and the same Supabase backend and RLS. App-facing routes live under `/api/v1` (cookie or Bearer, one shared helper). They are never removed while an installed app still uses them, and the server holds a minimum app version.
- Mobile sessions are stored encrypted on the device. Flags and prices come from the server at run time. HCQ owns the store, Expo and signing accounts. In-app account deletion ships before the first store submission.
- Deploy order: database → Edge Functions → web apps → mobile build.
- For every module (§10 of that file): scarce things (slots, stock) use hold → confirm → release with an expiry. Background jobs claim work with a database lease (no in-memory locks or limits). All notifications go through one dispatcher (preferences, quiet hours, a unique-index dedupe, no self-notify). A flag-off feature is refused on the server, not only hidden. Permission and money checks fail closed. Raw provider or database errors never reach clients. Pure handlers take their dependencies as arguments so tests run production code.

## Definition of done

From the root: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` (axe: zero critical/serious) all pass; new behaviour has tests in the workspace it lives in; DB changes follow the `docs/SUPABASE.md` PR checklist; docs and this file are updated when behaviour or commands change.

## Ask first

Ask before adding any new dependency, before any destructive action (deleting files or data, dropping or renaming DB objects, rewriting git history, force pushes), and before anything that touches a remote environment (Supabase, including every `db push`, Vercel, DNS, GitHub settings). Do not push unless asked.
