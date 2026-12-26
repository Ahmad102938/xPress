# Standing rules: payments, the mobile app, shared code and how the parts talk

Status: **approved by the owner 2026-12-21 (rev 2: adds §10, wider architecture decisions).** These are standing
rules, not a build spec. Every
payment, refund, settlement or mobile module still needs its own EGM design doc and Goldfish review (CLAUDE.md
workflow rule) and must follow this file. Where this file and `docs/ACureXpress_Product_Context.md` disagree, the
product context wins; tell the project lead.

Sources: product context §11 (payments), §24 (tech decisions 1–12), D3, D7, D14, D17, G2, G4, G7, G17, G18; the
existing C7a booking and C8a statements specs; and a read-only study of the BeyondBell Circle repo
(`/Users/masum/Desktop/beyondCircle/beyondweb/beyond-circle`, Flucks), which runs Razorpay orders and subscriptions
plus an Expo app on one Supabase backend. Section 9 lists what we copy from it and what we deliberately do not.

Words used here: **order** = our own record of something to be paid (a booking payment, a medicine order).
**Payment** = Razorpay's record of money moving. **Settle** = the single atomic step that marks our order paid and
writes the ledger. **Client** = any app a user holds (web browser, Android app, iOS app).

---

## 1. The ten principles (read these if you read nothing else)

1. **The database decides; apps only ask and show.** Prices, fees, slot holds, order state, ledger entries and
   refunds are changed only by Postgres functions (`SECURITY DEFINER`, explicit checks) called from a server. No
   React or React Native component computes money or state.
2. **Never trust the client about money.** The amount, currency, who pays and what is bought are read on the server
   from the database. A client sends only *what it wants* (an id), never *what it costs*.
3. **Money is settled exactly once.** One database function flips an order from `created` to `paid` with a single
   conditional `UPDATE … WHERE status = 'created'`. The checkout callback, the webhook and the nightly
   reconciliation all call that same function; the second caller gets "already settled" and does nothing.
4. **The webhook is the truth; the checkout callback is a shortcut.** Users close apps mid-UPI. An order that the
   app never confirmed must still be settled by the webhook, and one the webhook missed must be found by
   reconciliation.
5. **Ledger, not totals.** Money moves as append-only, double-entry ledger rows (§24 rule 6). No `UPDATE` or
   `DELETE` on ledger tables, enforced by a trigger and by grants. Every total on every screen is computed from the
   ledger.
6. **One backend, many clients.** Web, partner, admin, Android and iOS all use the same Supabase project, the same
   RLS and the same database functions. A rule written once in the database protects every client.
7. **Installed apps live for months.** Mobile versions cannot be recalled. Every database and API change must keep
   working for the oldest supported app version, and the server must be able to tell an old app to update.
8. **Secrets stay on servers.** Razorpay key secret, webhook secret, service role key and hook secrets never reach a
   browser, an app bundle, a log or a commit. Only the Razorpay **key id**, the Supabase URL and the anon key may be
   public.
9. **No health data leaves the database by accident.** No diagnoses, symptoms, prescriptions, specialties or
   reasons in payment notes, receipts sent to Razorpay, push text, logs, analytics or crash reports.
10. **Flags and prices come from the server.** A build-time switch in an app bundle cannot be turned off later. The
    app reads what it may show (flags, plan list, fees, minimum version) from the server at run time.

---

## 2. Repository layout (target, when mobile and payments arrive)

```
acurexpress/
├── apps/
│   ├── web/          Next.js: patient site + the public API for apps (/api/v1/*) + payment webhooks
│   ├── partner/      Next.js: doctors, clinics, shops (stays web-only, D14)
│   ├── admin/        Next.js: staff console, refunds, settlements, reconciliation views
│   └── mobile/       Expo + Expo Router: Android first, iOS later (D14). A real pnpm workspace member.
├── packages/
│   ├── core/         zod schemas, flags, constants, pure domain helpers. NO platform code (no DOM, no RN,
│   │                 no Node APIs) so web, mobile and servers can all import it.
│   ├── db/           generated database types; Supabase clients per platform (add a React Native client subpath
│   │                 when mobile starts); server-only helpers stay behind server-only subpaths.
│   ├── api-contract/ (new, when mobile starts) zod request/response schemas + a typed fetch client for /api/v1,
│   │                 used by the web pages that call the API and by the mobile app.
│   ├── payments/     (new, server-only, when online payments start) Razorpay wrapper, signature checks, the pure
│   │                 webhook handler. Used by apps/web (checkout, webhook) and apps/admin (refunds).
│   ├── ui/           web components only (Radix/shadcn cannot run in React Native). Mobile UI lives in
│   │                 apps/mobile until a second native app needs it.
│   └── config/       tsconfig, ESLint (the boundary rule must cover apps/mobile too), Prettier
└── supabase/         ONE database: migrations, pgTAP tests, Edge Functions, seed (synthetic only)
```

Rules:
- `apps/mobile` is a workspace member: one `pnpm-lock.yaml`, one install. **Never** a separate install with its own
  lockfile (`npm --prefix mobile`), because then shared packages cannot have dependencies and versions drift.
- Keep **one React major across all apps** so `packages/core` hooks and types work everywhere. Check Expo's
  supported React version before upgrading Next.js or Expo.
- Mobile database types come from `pnpm db:types` (the same generated file), never hand-written.
- Package boundaries from CLAUDE.md apply to mobile: it imports packages by public entry point, never from another
  app. Nothing in `packages/` imports from `apps/mobile`.
- Code shared with Supabase Edge Functions (Deno cannot import our workspace packages): keep the Edge Function
  copy minimal, and add a unit test that fails when the copy and the package version differ.

---

## 3. How the parts talk to each other

```
                 ┌─────────── reads with RLS (anon key + user's JWT) ───────────┐
 Web / Android / iOS                                                           ▼
        │── calls database functions for state changes (booking, cancel) ──► Postgres (RLS, SECURITY DEFINER fns)
        │                                                                      ▲    │
        │── POST /api/v1/* with Bearer JWT (mobile) or cookie (web) ──► apps/web ┘    │ triggers / pg_cron
        │      for anything needing a secret: create a Razorpay order,               ▼
        │      verify checkout, upload links, third-party calls          pg_net POST + secret header (Vault)
        │                                                                             │
        ◄── Realtime (row changes the user may see under RLS) ──────────────────────  ▼
        ◄── Push (Expo push service → FCM / APNs) ◄── notification sender (Edge Function or route)
                                                        ▲
 Razorpay ── signed webhook ──► apps/web /api/webhooks/razorpay ──► settle / refund functions
```

| Need | Path | Rule |
|---|---|---|
| Read data the user may see | Client → Supabase directly | RLS decides. Same policies for every client. |
| Change state with no secret involved (book, cancel, edit profile) | Client → database function (RPC) | The function checks the actor and the rules. No direct `INSERT/UPDATE` grants on business tables. |
| Anything needing a secret or a third party (payments, maps server key, SMS) | Client → `apps/web` `/api/v1/*` | Route authenticates (cookie **or** `Authorization: Bearer`), validates with the zod schema from `packages/api-contract`, then calls a database function. |
| Payment provider tells us something | Razorpay → webhook route | Signature first, then idempotency, then settle (§4.4). |
| Database must start async work (notify, recalc) | Trigger or `pg_cron` → `pg_net` → Edge Function or route | Secret header from Supabase Vault, checked on arrival. The trigger never fails the original write. |
| Live screen updates | Realtime | Only on tables whose RLS already limits rows to the viewer. Never broadcast health data on public channels. |
| Tell a user who is away | Push + an in-app notification row | Generic text only (hard rule). The tap target is a **web path** stored on the row; each client maps it to its own screen. |
| Admin acts on a partner or patient | Admin app → admin database function | Apps never call each other. Partner and patient apps see the result through the database. |

Server actions (used by our web apps) cannot be called from a native app. When mobile needs an action that today is a
server action, add a thin `/api/v1/...` route that calls **the same** server function. The logic is not copied.

**One auth helper.** The cookie-or-Bearer logic lives once in `packages/db` (server subpath). BeyondBell copied it
into every route; we do not.

**API versioning.** Routes for apps live under `/api/v1/`. A breaking change gets `/api/v2/` while `v1` keeps working
until the minimum app version (§5.6) has moved past every build that uses it.

---

## 4. Payments

### 4.1 Provider and money facts
- Razorpay (with Route for split settlements, §24) unless HCQ decides otherwise (G2). Test-mode keys outside
  production; **separate** key pair and webhook secret per environment.
- All amounts are **integers in paise** (`bigint`), currency `INR`. No floats anywhere in money code.
- Fees, commissions, platform charges, cancellation and refund rules are **settings in the database** (D3), never
  constants in code. Placeholder rates in testing.
- Prices shown to the user come from the same server data that the order is created from. A unit test fails if a
  rupee amount is hard-coded in a component (copy BeyondBell's `price-consistency.test.ts` idea).

### 4.2 Data model (each table gets RLS, allow and deny tests, in the migration that creates it)
- `payment_orders`: our order. `id`, `purpose` (`booking`, `medicine_order`, …), `reference_id`, `payer_id`,
  `amount_paise`, `status` (`created` → `paid` | `failed` | `expired` | `cancelled`), `provider_order_id` (unique),
  `provider_payment_id` (unique, set once), `idempotency_key` (unique), timestamps. Clients may read their own rows;
  nobody writes except database functions.
- `payment_events`: every webhook event, raw payload, `event_key` (unique), `processed`, `error`, timestamps. Staff
  read only.
- `ledger_entries`: append-only, double-entry (each movement is balanced debit and credit rows sharing a
  `transaction_id`). A trigger refuses `UPDATE` and `DELETE`; no grants to `authenticated` or `anon`.
- `refunds`: linked to the original payment; amount, reason (required), status, provider refund id (unique), who
  asked, who approved.
- Settlement statements (C8a) read from the ledger once online payments exist.

### 4.3 Checkout flow (same for web and mobile)
1. **Create** (`POST /api/v1/payments/orders`): the client sends what it is paying for (for example a booking hold
   id) and an idempotency key. The server checks the user owns it and it is still payable (the slot hold is alive,
   D7), reads the amount from the database, creates the Razorpay order, stores `payment_orders` (`created`) and
   returns `{order id, amount, key id}`. The same idempotency key returns the same order, never a second one.
2. **Pay**: the client opens Razorpay Checkout. While the payment is pending the slot hold is extended (D7).
3. **Verify** (`POST /api/v1/payments/verify`): the server checks the HMAC signature of `order_id|payment_id` with a
   constant-time compare, checks **the order belongs to the caller** (a valid signature alone is not enough), then
   calls the settle function. "Already settled" is a success, not an error.
4. **Settle** (database function, the only writer): claims `created → paid` once, checks the paid amount equals the
   order amount (a mismatch is flagged for staff, never settled), writes the ledger entries, confirms the booking or
   order, and queues the notification. All in one transaction.
5. **Show**: the client never shows "paid" from the checkout result alone; it shows "payment received, confirming"
   and re-reads the order from the server.

### 4.4 Webhook contract
- One route in `apps/web`; logic in a pure, unit-tested handler in `packages/payments` (no framework imports), so
  tests run the exact production code.
- Order of work: **raw body → signature (401 if missing or wrong; 500 if the secret is not set) → parse (400) →
  record event with a unique key (duplicate of a processed event → 200) → process → mark processed → 200.**
- Razorpay retries any non-2xx for about 24 hours and then **disables the webhook**. So: a retryable failure answers
  500; an event already being processed answers 409; a failure that retrying cannot fix, or one still failing after
  about 20 hours, answers 200 with the error kept on the event row for staff.
- Events can arrive late and out of order. Store the provider time of the last event applied and never let an
  older event overwrite a newer state.
- Every handler is idempotent; the webhook may race the verify route and the reconciliation job.
- Answer fast. Slow follow-up work (emails, pushes) is queued, not done inside the webhook.

### 4.5 Reconciliation (a scheduled job, from day one of online payments)
- Orders `created` but older than the hold window: ask Razorpay. Paid there → settle here. Not paid → expire the
  order and release the slot hold.
- Paid there but never settled here (missed webhook): settle and flag.
- Compare our ledger with Razorpay settlement reports daily; differences go to a staff queue, never auto-fixed.
- If the job cannot prove its keys can see the account (wrong or rotated keys make every id look "unknown"), it does
  nothing destructive (BeyondBell lesson).

### 4.6 Refunds, cancellations, payouts
- A refund always links to the original payment and to a ledger reversal; amount ≤ what is left refundable.
- Reason is required (product context §10). Manual refunds and payouts need two people (G18).
- Refund requests to Razorpay carry our own idempotency key so a retry cannot refund twice.
- Rules (who gets what on doctor cancel, no-show, G7, G17) are database settings applied by functions.

### 4.7 What may go to Razorpay
- Order `notes` and `receipt`: our ids only (order id, booking reference). No patient name, doctor specialty,
  symptoms or anything that hints at a condition. Receipt is at most 40 characters.
- Prefill (name, email, phone) only from the payer's own account and only when they are the payer.

### 4.8 Taxes and invoices
- GST, invoice numbering and who issues the invoice (HCQ or the provider) are **HCQ and their CA's decision**.
  Until decided, no tax invoice is generated. When built, amounts are integers and invoice numbers come from a
  database sequence per financial year.

---

## 5. The mobile app (Android first, iOS later)

### 5.1 Stack
Expo (current SDK) + Expo Router + TypeScript strict + the same Supabase project. Data fetching with one query
library. Hindi and English from the same message keys as web (a test enforces matching keys). Every new native
dependency needs owner approval (CLAUDE.md "Ask first") and must be supported by Expo config plugins.

### 5.2 Sign-in and session
- Same Supabase account as web; same sign-in methods (docs/AUTH.md). OAuth uses the PKCE flow through the app's
  deep link.
- The session is stored **encrypted on the device** (Keychain/Keystore through `expo-secure-store`; for a session
  larger than its size limit, store an encryption key there and the encrypted session in AsyncStorage). Plain
  AsyncStorage is not acceptable for a health app.
- Token refresh only while the app is in the foreground. Sign-out clears the session, query caches and any cached
  health data.
- The app sends `Authorization: Bearer <access token>` to `/api/v1`; on a 401 it refreshes once and retries once.

### 5.3 Payments in the app
- Doctor visits, consultations and medicines are real-world services and physical goods, which the app stores allow
  to be paid with Razorpay instead of in-app purchase (Apple 3.1.3(d)/3.1.5, Google Play's physical-goods
  exemption). **Re-check the current store rules before launch.** Anything that is a digital good or subscription
  unlocked inside the app (for example a paid AI feature) may require Apple and Google billing; that needs its own
  decision before it is built.
- Start with Razorpay Standard Checkout inside a WebView (BeyondBell's approach: no extra native SDK). UPI and bank
  app links are handed to the operating system. A native Razorpay SDK is a later, approved dependency.
- The app follows §4.3 exactly; it has no payment logic of its own.

### 5.4 Configuration
- Only public values in the bundle: Supabase URL, anon key, API base URL, Razorpay key id. They are inlined at build
  time from `EXPO_PUBLIC_*` variables set per EAS profile.
- Feature flags (`nativeAppFeatures`, `medicineSales`, …), plans, fees and the minimum app version are fetched from
  the server at start, with safe defaults (off) when offline. Never a build-time on/off switch for a feature.

### 5.5 Notifications and links
- Push through Expo's push service (FCM on Android, APNs on iOS). Tokens are stored per device in a table with RLS;
  removed on sign-out and when the push service reports them invalid.
- Push text is generic ("You have an update about your appointment"). Details load after the user opens the app and
  is signed in. Quiet hours for non-urgent messages.
- Notification rows store a **web path** (`/appointments/<id>`). The app maps web paths to its screens; unknown paths
  open a safe default. The same links open the app when installed (Android App Links, iOS Universal Links on
  acurexpress.com) and the website otherwise.

### 5.6 Versions and updates
- Store builds with EAS Build (profiles `development`, `preview`, `production`; version numbers managed remotely and
  auto-incremented). Store uploads with EAS Submit.
- JavaScript-only fixes may ship with EAS Update, on a channel per profile, with the runtime version tied to the
  native fingerprint so an update never reaches an incompatible build.
- A server table holds the **minimum supported version** per platform. Below it, the app shows only an "Update the
  app" screen. Raise it before removing any API or column an older build uses.

### 5.7 Store and privacy obligations
- Store accounts (Apple Developer organisation account, Google Play organisation account), signing keys and the
  Expo project belong to **HCQ Care**, not to Flucks or a developer (product context production handover).
- In-app account deletion is required by both stores. Build it before the first store submission (BeyondBell
  shipped without it).
- Apple privacy labels and Play Data safety forms match what the app actually collects; health data is declared.
- Minimal permissions; ask at the moment of use with a plain reason. Block permissions the app never uses.
- No health data in crash reports or analytics.

### 5.8 Parity
Each mobile module ships with a parity table (web feature → app screen → status), as BeyondBell does in
`docs/principal-desk-mobile-parity.md`, inside that module's spec. A feature missing on mobile says so on screen; it
never silently differs.

---

## 6. Deployment

| Part | Where | When |
|---|---|---|
| Database migrations | Supabase (`supabase db push`, owner approval each time, dry run first) | **First** |
| Edge Functions and their secrets | Supabase CLI (`supabase functions deploy`, `supabase secrets set`); Vault secrets for database-to-function calls | After migrations |
| web, partner, admin | Vercel (one project each; region close to India) | After the database |
| Mobile | EAS Build → Play Console (internal → closed → production); iOS later through TestFlight | After the API it needs is live |
| Mobile JS fix | EAS Update on the matching channel | Any time, if no native change |

Order is always **database → functions → web apps → mobile**. A mobile release that needs a new API waits until
that API is deployed. Payment webhooks are registered in Razorpay per environment, each with its own secret.

---

## 7. Testing (adds to docs/TESTING.md)

- **Database (pgTAP):** settle twice gives one ledger transaction; amount mismatch refuses; ledger refuses UPDATE
  and DELETE; RLS allow and deny on every payment table; refund cannot exceed the payment.
- **Unit:** webhook handler with a fake database and fake Razorpay (signature missing or wrong, duplicate, in-flight
  409, permanent error 200, give-up 200, out-of-order event); verify route (bad signature, someone else's order,
  already settled); reconciliation decisions; no hard-coded prices.
- **End to end:** Razorpay test mode against the local stack, including closing checkout mid-payment and letting
  the webhook settle.
- **Mobile:** unit tests for pure logic run in CI; device smoke flows before every store build. CI runs mobile
  typecheck and tests (BeyondBell's CI did not).

---

## 8. Checklist for every future session touching payments or mobile

1. Read this file, product context §11 and §24, `docs/SUPABASE.md` and the module's spec.
2. Payments and mobile modules need an EGM design doc and Goldfish review before code (CLAUDE.md).
3. Is any amount, fee or state decided outside a database function? Move it.
4. Can the same request, webhook or tap run twice? Prove it cannot double-charge, double-settle or double-refund.
5. Does an older installed app still work after this change? If not, raise the minimum version first.
6. Does any text leaving the database (notes, push, logs, analytics) carry health data? Remove it.
7. Is any secret reachable from a client bundle, a log or a commit? Remove it.
8. New dependency, new store account, new Razorpay webhook or key, any remote push? Ask the owner first.
9. For any module (not only payments or mobile): does it hold a scarce thing, run in the background, send a
   notification or sit behind a flag? Apply §10.1, §10.2, §10.3 or §10.5.

---

## 9. From BeyondBell: what we copy and what we avoid

**Copy:**
- Settle through one database function that flips `created → paid` once; checkout callback and webhook both call it.
- Verify the checkout signature **and** that the order belongs to the caller.
- Webhook response contract (401 / 409 / 500 retry / 200 permanent or given up), event table for idempotency,
  out-of-order guard, handler kept pure so tests run production code.
- Reconciliation of abandoned and missed payments, with the "prove the keys work before trusting 'unknown'" rule.
- Ledger tables protected from UPDATE and DELETE by triggers and revoked grants.
- A single source for prices plus a test that fails on hard-coded prices.
- One Supabase backend; mobile calls the web app's API with a Bearer token; the server forwards it so RLS runs as the
  user.
- Database → function calls with a Vault secret header; notification copy shared and generic; notification rows hold
  web paths that the app maps to screens.
- EAS profiles, remote version numbers, secrets files (for example `google-services.json`) as EAS environment files,
  not committed.
- Razorpay Checkout inside a WebView instead of an extra native SDK; UPI links handed to the OS.
- A web-to-app parity table per module.

**Avoid:**
- Mobile as a separate install with its own lockfile; shared code that cannot have dependencies.
- Different React versions between web and mobile.
- Hand-written database types in the app.
- The cookie-or-Bearer helper copied into every route.
- Feature switches baked into the app at build time (`EXPO_PUBLIC_TOPUP_ENABLED`).
- Session stored unencrypted in AsyncStorage (acceptable for BeyondBell, not for health data).
- Shipping without in-app account deletion.
- CI that ignores the mobile app.
- App and store accounts owned by the developer instead of the client.

---

## 10. Wider architecture decisions from BeyondBell that we keep

From a second pass over BeyondBell: `docs/PROD_READINESS_SECURITY.md`, `docs/schema_decisions.md`,
`docs/NOTIFICATION_SYSTEM_CONTEXT.md`, `docs/PUSH_NOTIFICATIONS_SETUP.md`, `src/lib/credits/server.ts`, the CI
workflow and the Edge Functions. Each one either matches what A-CureXpress already does (**keep**) or is new and we
adopt it (**adopt**). The adopted ones apply to all future modules, not only payments and mobile.

### 10.1 Holding scarce things: hold → confirm → release (adopt as the one pattern)
BeyondBell reserves credits **before** the work, charges them **after** success, and releases the hold in `finally`.
A hold left by a crashed request expires by itself after a time limit (TTL). A plain "check the balance, then
deduct" let two parallel tabs both pass the check.

For us, every scarce thing uses this one pattern: appointment slots (D7: a 10-minute hold, extended while payment is
pending), medicine stock (batch reservation), limited offers, and refund amounts. Rules:
- Take the hold atomically in the database, so it counts against what is available at once.
- Confirm it in the same transaction as the state change it guards.
- Release it on failure, and give it an expiry that a scheduled sweep enforces. A crashed request never keeps a slot
  or stock forever.
- **Never retire the old thing before the new one is paid.** BeyondBell SEC-18: an upgrade cancelled the current
  plan before the new payment went through. For us, a reschedule keeps the old slot until the new one is confirmed.

### 10.2 Jobs that run in the background: claim with a lease (adopt)
BeyondBell's sweeper claims each job with a conditional `UPDATE … SET lease_until = now() + interval` that only
succeeds when no live lease exists. A user action takes the same claim, so a job never runs twice at once, and the
lease is longer than the longest run.
- In-memory locks and in-memory rate limits **do not work** on serverless (SEC-33). Locks, limits and counters live
  in Postgres (our sign-in limits already do).
- Every scheduled job guards against stale work. After an outage it must not send "starts in 1 hour" for an
  appointment that already started, or an empty digest.
- Retries have a budget. After N failures the job marks the item failed, so a person or the screen can see it.

### 10.3 Notifications: one dispatcher (adopt when notifications are built)
Everything goes through **one** dispatch function, never one-off sends from each feature. It handles:
- the user's preferences and quiet hours (urgent booking or payment updates are exempt; reminders are not);
- dedupe, with both a short-window check and a **unique index** on (recipient, type, reference), so a trigger retry
  cannot notify twice (if the in-app insert hits the unique index, the push is skipped too);
- never notifying people about their own action, and no notifications to suspended or deleted accounts;
- sending in batches, and removing push tokens the provider reports as dead;
- templates that cope with empty fields (no "Dr  at  confirmed"), and generic text (hard rule: no health data).

Clients re-fetch notifications when Realtime reconnects (Indian mobile networks drop often). A tap on a
notification whose target is gone shows "no longer available", never a crash.

### 10.4 Code shaped for testing (adopt)
- Handlers that talk to outside systems (webhooks, Edge Functions, cron routes) are **pure functions with their
  dependencies passed in**. They use a small interface for the database client and fakes in tests; the entry file
  only wires real clients. Tests then run the exact production code.
- When Deno code must mirror a workspace package, a test fails if the copies differ.
- **Guard tests** for rules that people break by accident: no hard-coded prices, no health words in notification
  templates, no service-role import in client code, matching en/hi keys (we already have this one).
- **Known bugs as expected failures.** A bug that is known but not yet fixed gets a test marked as an expected
  failure (`it.fails`, pgTAP `todo`) tagged with its ID. CI stays green today and turns red when the bug is fixed
  (so the marker gets removed) or when a new regression appears.

### 10.5 Failing safely (adopt)
- **A flag that only hides a button is not a gate.** Every flag-off feature is also refused on the server (route
  and database function). This applies to `medicineSales`, `onlinePrescribing`, `aiConsultant` and
  `nativeAppFeatures`.
- **Fail closed on permission and money checks.** If the check cannot run, the answer is no. (BeyondBell treats
  credit bookkeeping *after* the user got their output as best-effort. We do not copy that for payments: settlement
  is never best-effort; a failure is retried and flagged.)
- **Never return raw provider or database errors to clients** (SEC-35). Map them to a known message and a code;
  keep the detail in server logs, with no health data.
- An app with no backend configured boots and says so, instead of crashing (the mobile `isConfigured` pattern).
- Cap the size of every user input that costs money or compute (SEC-21). This applies to AI prompts, uploads and
  search.

### 10.6 Security lessons from BeyondBell's review (keep; we already do most)
BeyondBell's security review found these real holes. Each is a standing check for us:

| BeyondBell finding | Our rule | Status here |
|---|---|---|
| Default grants let anyone call any table or function through the HTTP API (the anon key is public) | Revoke defaults; grant per table and function; `auto_expose_new_tables = false` | Keep (SUPABASE.md §7) |
| `SECURITY DEFINER` functions callable by anyone | `revoke execute from public, anon`; check the caller inside; `search_path = ''` | Keep |
| Users could make themselves admin or paid by updating their own row | Sensitive columns (role, status, verification, badges) change only through functions; no direct `UPDATE` grant on them | Keep; check on every new table |
| A service-role key stored in a table without RLS | Secrets only in env vars or Vault, never in tables | Keep |
| Edge Functions with default JWT checks accept the public anon key | Functions called by the database check their own secret header; user-facing functions check the user's identity themselves | Adopt with the first Edge Function |
| Debug routes using the service role with no auth | No debug routes in deployed code | Keep |
| Anyone could insert notifications for anyone (phishing) | Notification rows are written only by the dispatcher | Adopt (§10.3) |
| Every user could read everyone's email and phone | Personal columns are not readable across users; public profiles go through limited views or functions | Keep (directory reads) |
| "Private" storage bucket was public; no file-type limits | Private buckets, short-lived signed URLs, type and size limits | Keep (60 s signed URLs) |
| Server-side request forgery (SSRF) in a link-preview route | No server fetch of user-supplied URLs; if ever needed, an allow-list | Keep |
| Stored XSS through `javascript:` links | Only `https:`, `mailto:` and `tel:` links in user content | Adopt |
| No security headers | CSP with nonces and strict headers | Keep (security/ in each app) |
| A public demo route was a free AI proxy | Every AI route signed in, rate-limited and size-capped | Adopt (Phase 3) |
| Webhook HMAC compared with `===` | Constant-time compare | Adopt (§4.3) |

### 10.7 Records and process (adopt)
- **Numbered security register before launch.** Every finding gets an ID (`SEC-n`), a priority band, a verification
  level (traced in code / needs a live check) and a "how to test". Commits name the ID. Live checks run only on
  staging or a throwaway account.
- **A deploy-order note in every spec that touches more than one place** (migration → Vault secrets → function
  secrets → functions → web → mobile), including what happens if the order is wrong.
- **Decisions are added, never deleted.** BeyondBell's `schema_decisions.md` keeps every past decision with the
  problem, the choice and the migration. Our equivalent is the product context decisions plus each spec's revision
  notes. A reversed decision is marked superseded, not removed.
- **Empty means NULL.** Optional text defaults to `NULL`, not `''`, so "has the user filled this in" is simply
  `IS NOT NULL` (BeyondBell decision 1). Completeness checks never rely on `''`.
- **Auth-owned fields stay with Auth.** The sign-in phone or email belongs to Supabase Auth. A contact number for
  reminders is a separate profile column (BeyondBell decision 3).
- **Count before you denormalise.** Use an indexed `COUNT` until a measured need appears; add a trigger-maintained
  counter only then (decision 2).

### 10.8 AI features, later (adopt when `aiConsultant` work starts)
- Model choice per tool is **measured, not guessed**: replay real (synthetic, no patient data) requests on each
  candidate, review quality, record the cost per call, and write the result into the spec.
- Pin exact model ids. Never use a bare alias that can resolve to a more expensive tier (BeyondBell's bot ran on the
  most expensive tier by mistake, about 20× the cost).
- Per-tool env overrides for model and effort, listed in DEPLOYMENT.md.
- Any medical answer goes through a second, independent check before it is shown, the way BeyondBell double-checks
  answer keys. The clinical rules themselves are HCQ's decision.

---

## 11. Proposed additions to the product context (for the project lead; not applied)

- **D-new-1 (payments):** settle-once function, webhook as source of truth, nightly reconciliation, double-entry
  append-only ledger, idempotency keys on order creation and refunds (makes §24 rules 6–7 concrete).
- **D-new-2 (mobile):** `apps/mobile` is an Expo workspace member of this monorepo; one React major across apps;
  `/api/v1` for app-facing routes; server-held minimum app version.
- **D-new-3 (stores):** HCQ owns the Apple, Google and Expo accounts and signing keys; in-app account deletion
  before first submission.
- **D-new-4 (holds):** slots, stock and other scarce things all use one hold → confirm → release pattern, with an
  expiry swept by a scheduled job (generalises D7).
- **D-new-5 (flags):** a flag-off feature is refused on the server as well as hidden in the UI (extends the flags
  hard rule).
- **Open point for HCQ:** confirm Razorpay for consultations and medicines satisfies current App Store and Play
  rules; decide GST and invoice ownership.
