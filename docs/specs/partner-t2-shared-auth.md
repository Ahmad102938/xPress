# T2: Shared server-side sign-in code for the patient and partner apps

* **Author:** Ahmad102938
* **Date:** 2026-11-27 (revision 2, after review round 1 and Step 0)
* **Status:** APPROVED by the project owner, 2026-11-27, with the §15 answers recorded there.
* **Depends on:** T1 (`docs/specs/partner-t1-patient-gate.md`, approved 2026-11-26).
* **Schema:** none. T2 adds no migration. Its database-side counterparts are contracts on T3 (§13).
* **Review:** round 1 found 8 blockers, 22 majors and 10 minors (`t2_goldfish_review.md`, repo
  root, not for commit). §16 shows how each is handled.

---

## 0. Where T2 sits

| Task | Spec | Scope | Status |
|---|---|---|---|
| T1 | `docs/specs/partner-t1-patient-gate.md` | Patient sign-up gate requires the `patient` role | Approved 2026-11-26 |
| **T2** | this file | Move the **server-side** sign-in code, the rate-limit table and the logger into packages. No UI, no schema. | Approved 2026-11-27 |
| T3 | not written | Partner applications, statuses, review, `finish_partner_signup()`, `my_partner_state()`, the database recent-sign-in check | Waits for T2 |
| T4 | not written | Partner documents and storage | Waits for T3 |
| T5 | not written | Partner screens. **Also moves the leaf sign-in UI components into `@acurexpress/ui`** when the partner site first uses them, and adds the partner `proxy.ts`. | Waits for T4 |
| SEC-1 | not written | Close direct Auth API contact changes that skip the recent sign-in check | Approved in principle 2026-11-27; spec before any production launch |

Scope split (project-owner decision, 2026-11-27): the UI leaves move in T5, under CLAUDE.md's rule
"promote once a second app needs it".

## 1. Glossary

| Term | Meaning |
|---|---|
| **project owner** | The project lead who approves this spec. |
| **applicant** | A person registering a business on the partner site (T3 onwards). T2 has no applicant code. |
| **patient site / partner site** | `apps/web` (acurexpress.com) / `apps/partner` (partners.acurexpress.com). |
| **service-role call** | A call made with `SUPABASE_SERVICE_ROLE_KEY` through `@acurexpress/db/admin`. It bypasses RLS. |
| **wrapper** | An app's `"use server"` function, or route handler, that calls a shared function and then logs and redirects. |
| **limit kind** | The prefix in a rate-limit key, `HMAC(secret, "<kind>:<value>")`. It decides which counter a hit lands in. |
| **recent sign-in** | Proof that the current session started with a real sign-in or re-verify within `app_settings.recent_auth_minutes` (default 15, TODO_HCQ). |
| **contact change** | Adding or changing the account's phone or email, or linking Google. |
| **P17** | Project-owner decision: partner sign-up creates a `profiles` row and records platform Terms consent, but grants no role and creates no patient profile. |
| **Cross-task rules** | The project owner's rules for T1–T5 (2026-11-26). The ones T2 applies: per-user limits on state-changing work live in database functions (rule 2); recent sign-in is enforced in the database from a source it can check (rule 3); stale docs are fixed in the PR that makes them stale (rule 7). |
| **D23** | The next free Product Context decision number. It is reserved for T3's partner-onboarding block. T2 proposes none. |

## 2. Problem

The partner site must sign people in with the same rules as the patient site:
- Google first;
- email and phone codes behind `AUTH_METHODS`;
- Google and email are one identity when the email is verified the same;
- phone is separate;
- no message reveals whether an account exists before the person proves it;
- rate limits apply.

That code lives in `apps/web`, and apps may not import from each other. Copying it would give two
drifting copies of security-critical code. T2 moves the server-side parts into packages without
changing patient-site behaviour.

The earlier review register found that the first plan:
- moved more than needed: `auth-schemas`, `auth-errors`, `auth-methods`, `next-path` and `legal`
  are already in `@acurexpress/core`;
- undercounted the service-role calls;
- had no structured logging for the partner site;
- ignored the shared email quota.

## 3. Step 0 results (local stack, 2026-11-27)

Run with a probe script against the local Supabase stack (`127.0.0.1`). It used the fake test-OTP
numbers from `supabase/config.toml` and `@example.test` emails, and deleted the probe users
afterwards. Every call went straight to the Auth API with a session's token, as an attacker holding
a stolen session would make it.

| # | Check | Result |
|---|---|---|
| a | A phone code sign-in creates a new `auth.sessions` row | **Yes.** `amr` = `[{method: otp}]` |
| a2 | An email code sign-in creates a new row | **Yes** |
| b | A second sign-in on the same account (the re-verify path) creates a new session | **Yes** |
| c | A token refresh keeps the same `session_id` and `created_at` | **Yes** |
| c2 | **Phone change through the Auth API** (`PUT /auth/v1/user {phone}`, then `verify type=phone_change`) using only a session token | **Allowed (200), and it returns a NEW session** with a fresh `created_at` and a fresh `amr` `{method: otp}` |
| c3 | After c2, a code sign-in to the new phone | **Yes:** a new session, and the phone now belongs to whoever holds it |
| c4 | Email change through the Auth API | Allowed. It returns a new session, but `double_confirm_changes = true`, so codes go to **both** the old and new inbox; the change needs the old inbox too |
| c5 | Google linking through the Auth API (`linkIdentity`, manual linking enabled) | **Not tested locally** (needs a real Google client). Expected to follow the same pattern; to be checked in SEC-1 |
| d | A `security definer` function can read `auth.sessions.created_at` | **Yes** |

**What this means**

1. **"The session is younger than N minutes" can be faked.** c2 gives a fresh session without any
   sign-in, so T2-8 of revision 1 is rejected.
2. **Fake the proof, or skip it?** No proof source can be trusted while a stolen session can change
   the phone directly (c2/c3). Neither the existing `acx_recent` cookie, nor a session-age check,
   nor a server-signed header, nor a service-role "recent" row. After c3, the attacker can simply do
   a real code sign-in to their own phone and get every kind of proof honestly.
3. **This is an existing gap in the patient site**, not a partner issue. The patient site guards
   add-phone with `requireRecentAuth()` in the server action
   (`apps/web/src/features/auth/actions.ts:388, :418`), but the Auth API accepts the same change
   directly. The patient site is not in production yet (`docs/specs/auth.md:24`), so no real
   accounts are exposed today.
4. **Proposed task SEC-1** (before any production launch of either site): make Supabase refuse
   contact changes that don't come with a server-issued recent-sign-in proof. Candidate mechanisms
   for SEC-1's own spec and review:
   - the planned Send-SMS Auth hook refuses `phone_change` messages without a proof row;
   - for Google, disable manual linking at the Auth level and link only through a server flow.

   **SEC-1 is a decision for the project owner (§15 Q1).**
5. **For T2 and T3:** the database recent-sign-in check (T3) uses **session creation time**
   (`auth.sessions.created_at` for the JWT's `session_id`). It's the simplest source the database
   can check, it needs no secret and no service role, and Step 0 shows it is exactly as strong as
   every alternative. Once SEC-1 closes c2, it becomes sound. Recorded as T2-8 and contract T2-C1.

## 4. Goals and non-goals

**Goals**

| # | Goal |
|---|---|
| G1 | One copy of the server-side sign-in logic, used by both apps, in the subpath `@acurexpress/db/auth`. |
| G2 | `LIMITS` moves to `@acurexpress/core`. Each limit names its own kind, a unit test fails if two limits share one, and live counter keys are unchanged. |
| G3 | The partner site makes exactly two kinds of service-role call, each from one module, with the exports pinned and a lint ban on any other path (§7). |
| G4 | The allow-list logger moves to `@acurexpress/core` as `createLogger`. Each server-side Supabase client the shared code creates carries the request id (§8). |
| G5 | The database recent-sign-in source is named and its limit stated (§3, T2-8). |
| G6 | The shared email and SMS quota risk is written down, with a per-site budget, a logged signal and an alert (§9). |
| G7 | The patient site behaves the same: same limits, messages, cookies, redirects, request ids and keys. Its suites pass, with test mocks updated to the new import paths (§11). |

**Non-goals**
- UI components (T5), partner routes and the partner `proxy.ts` (T5), and any schema (T3).
- Changing any patient-site limit value, message, cookie name or redirect.
- Fixing the contact-change gap (SEC-1).
- Moving the patient gate (`authState`, `decideGate`), `profileGuard` and `requirePatient`. They
  are patient-specific. The partner gate is written in T5 from T3's `my_partner_state()`.

## 5. Decisions

| # | Decision | One-line reason |
|---|---|---|
| T2-1 | Server helpers go in the subpath `@acurexpress/db/auth` (project-owner preference). `packages/db` gains `@acurexpress/core: workspace:*` as a dependency. Core never imports db. | `db` already holds the server-only clients, `next` as a peer, and `/admin`. It needs core for `LIMITS`, error mapping and schemas. |
| T2-2 | `@acurexpress/db/auth` never reads app config or `process.env` for app settings. Enabled methods, site URL, locale, return-path rules and legal-document lists are arguments. Only the secrets it owns (`RATE_LIMIT_HMAC_SECRET`, `RECENT_AUTH_SECRET`) are read from env, inside the package. | Keeps the package app-neutral (boundary rule) and testable. |
| T2-3 | Server actions and route handlers stay in each app as thin wrappers. | `"use server"` exports become public endpoints, so each app's endpoint list stays explicit. |
| T2-4 | `LIMITS` becomes `{ [name]: { kind, windowSeconds, max } }` in `packages/core/src/auth-limits.ts`. `limiterKey(limitName, value)` replaces `limiterKey(kind, value)`. The kind values equal today's (§6.1), so live keys don't change. | Removes the free-standing `KeyKind` union, where two limits could share a counter silently. |
| T2-5 | The sign-in code limits are one definition used by both sites, so one counter per destination and per IP across both. | They protect one shared resource, the Supabase Auth email/SMS quota. |
| T2-6 | `RATE_LIMIT_HMAC_SECRET` has the same value in both Vercel projects, and is used **only** for limiter keys. | T2-5 needs the same key for the same destination. |
| T2-7 | The recent-sign-in cookie (`acx_recent`) is signed with a new, **per-site** `RECENT_AUTH_SECRET`, different in each project. The patient site falls back to `RATE_LIMIT_HMAC_SECRET` only while `RECENT_AUTH_SECRET` is unset, which keeps today's behaviour. That project must set it **before** the shared secret is copied into the partner project (§12 step order). | Otherwise whoever holds the shared limiter secret could mint patient-site proofs. |
| T2-8 | The database recent-sign-in source is session creation time (§3, point 5). The app-side `requireRecentAuth()` cookie check stays as the UX check. | It needs no secret and no service role, and is as strong as any alternative until SEC-1. |
| T2-9 | Limits counted in server actions protect traffic **through our server**. Direct Auth API calls are limited by Supabase's captcha and per-IP built-ins, which see the caller's real IP on direct calls. Calls through our server reach Supabase from Vercel's IP, so our own per-IP limit (`sendPerIp`, real client IP) covers that path. | Both paths are limited; neither limit alone is enough. |
| T2-10 | Request id: keep the existing proxy UUID (`apps/web/src/proxy.ts:55`, set as `x-request-id` by `security/rewrite.ts:24`). Shared code reads the incoming `x-request-id` with `headers()`, validates it as `^[0-9a-f-]{36}$`, and sends it on **every** client it creates (cookie client, OTP sender client, admin client, session revoke). If it's missing or invalid (for example on `/api/*`, which the proxy skips), it generates a new UUID. | No patient-side change, and one id per request across log lines and audit rows. A client can set this header on paths the proxy skips, so database consumers treat it as an **untrusted correlation id** (T2-C2). |
| T2-11 | `@acurexpress/db/auth` exports wrapped operations only (§6.2), never the raw limiter, `rateLimitHit` or `completeStepUpServer`. A test pins the export list. | Prevents service-role capability from leaking through an allowed import. |
| T2-12 | One error-mapping function (`toPublicAuthError`, built on core's `mapSupabaseAuthError`) is used by both apps' wrappers. A test checks that no output says whether an account exists. | Wrappers in two apps would otherwise drift on the no-enumeration rule. |
| T2-13 | Re-verify (send and verify a code to the account's own contact, then revoke the replaced session and mark recent) moves too. | The partner site needs it before submitting an application. |
| T2-14 | Each site logs, at server start, a non-secret fingerprint: the first 8 hex characters of `HMAC(RATE_LIMIT_HMAC_SECRET, "fingerprint")`. The project owner compares the two sites' values after setup. | Catches a mismatched shared secret (T2-6) without either site knowing the other's value. |

## 6. What moves

### 6.1 `@acurexpress/core`: `auth-limits.ts`

| Limit | kind (unchanged) | Window | Max | Used by |
|---|---|---|---|---|
| `sendPerIp` | `ip` | 3600 s | 10 | code send (both sites) |
| `sendPerDestination` | `dest` | 3600 s | 5 | code send |
| `resendCooldown` | `resend` | 30 s | 1 | code send |
| `verifyPerDestination` | `verify` | 600 s | 5 | code verify, re-verify, add contact |
| `profileAddPerUser` | `user` | 86 400 s | 5 | patient add contact |
| `profileAddPerIp` | `profile-ip` | 86 400 s | 20 | patient add contact |
| `reverifyPerUser` | `reverify-user` | 3600 s | 5 | re-verify send |
| `cspReportPerIp` | `csp-ip` | 3600 s | 60 | CSP report route |
| `profileWritePerUser` | `profile-write-user` | 3600 s | 60 | patient profile writes |
| `sendPerSiteHour` **(new)** | `site-send` | 3600 s | config, TODO_HCQ (start: 300 for the partner site, 1000 for the patient site) | code send, keyed by site id (§9) |

Call sites change from `limiterKey("dest", x)` to `limiterKey("sendPerDestination", x)` in
`apps/web/src/features/auth/actions.ts` (lines 95-97, 118, 156, 374-375, 396, 421, 451, 475,
578, 601), `apps/web/src/features/profiles/actions.ts` and
`apps/web/src/app/api/csp-report/route.ts`.

### 6.2 `@acurexpress/db/auth` (new `exports` entry `"./auth": "./src/auth/index.ts"`)

Public functions. Every one takes a `ctx: AuthContext` and returns a result, never throws to the
caller, and never redirects:

```ts
interface AuthContext {
  site: "web" | "partner";
  locale: "en" | "hi";
  siteUrl: string;                        // NEXT_PUBLIC_SITE_URL of the calling app
  isMethodEnabled(m: AuthMethodId): boolean;
  safeNext(path: string | null | undefined): string;   // the app's return-path rule
}
type SendResult = { ok: true } | { ok: false; error: PublicAuthError };
type VerifyResult = { ok: true; userId: string; sessionId: string | null } | { ok: false; error: PublicAuthError };

sendSignInCode(ctx, { method: "phone" | "email", destination, captchaToken?, shouldCreateUser }): Promise<SendResult>
verifySignInCode(ctx, { method, destination, code }): Promise<VerifyResult>   // marks recent; email also attests step-up (call B)
sendStepUpEmailCode(ctx): Promise<SendResult>                                  // address from the session
verifyStepUpEmailCode(ctx, { code }): Promise<VerifyResult>
sendReverifyCode(ctx, { userId, contact }): Promise<SendResult>               // reverifyPerUser + send
verifyReverifyCode(ctx, { userId, contact, code }): Promise<VerifyResult | { ok: false; error: "mismatch" }>
startGoogleSignIn(ctx, { next, flow?: "link" }): Promise<{ ok: true; url: string } | { ok: false; error: PublicAuthError }>
exchangeGoogleCode(ctx, { code }): Promise<VerifyResult>                       // core of app/auth/callback
endLocalSession(ctx, { extraCookies: string[] }): Promise<boolean>             // app passes its own cookie names
requireRecentAuth(): Promise<{ ok: true } | { ok: false; reason: "reauth_required" }>
toPublicAuthError(error, phase): PublicAuthError                               // T2-12
METHOD_COOKIE, RECENT_COOKIE
```

The gate is not in the list. Each wrapper calls its own app's gate after `verify*` returns. That
removes today's `authState()` call inside `verifyCode`.

Moved from `apps/web` (tests move with them):

| From | To `packages/db/src/auth/` |
|---|---|
| `features/auth/server/rate-limit.ts` | `rate-limit.ts` (internal) |
| `features/auth/server/limiter.ts` | `limiter.ts` (internal; call A) |
| `features/auth/server/recent-auth.ts` | `recent-auth.ts` (T2-7 key) |
| `features/auth/server/method-cookie.ts` | `method-cookie.ts` |
| `features/auth/actions.ts`: `sendCode`, `verifyCode`, step-up email, `clearSessionCookies`/`endLocalSession`, `startGoogle`, re-verify send/verify | `otp.ts`, `step-up.ts` (internal; call B), `session.ts`, `google.ts`, `reverify.ts` |
| `app/auth/callback/route.ts`: code exchange, method cookie, mark recent | `google.ts` (`exchangeGoogleCode`) |

These stay in `apps/web`:
- `config/auth-methods.ts` (it reads `AUTH_METHODS` env and is passed in as `isMethodEnabled`);
- `lib/site-url.ts`;
- the gate, `profileGuard`, `requirePatient`;
- the profile-only actions (add phone/email, connect Google, marketing, sign out everywhere,
  deletion), which call the shared functions.

### 6.3 `@acurexpress/core`: `log.ts`

```ts
createLogger<E extends string>(config: { events: readonly E[]; outcomes?: readonly string[] }):
  { log(event: E, fields?: AuthLogFields): void; sanitize(event: E, fields: AuthLogFields): Record<string, string | number> }
BASE_AUTH_EVENTS  // auth.otp_send, auth.otp_verify, auth.oauth_callback, auth.finish_signup, auth.link_identity,
                  // auth.contact_change, auth.step_up, auth.sign_out, auth.reverify, session.idle_sign_out, csp.report
```

The patient site builds its logger from `BASE_AUTH_EVENTS` plus its own events (`auth.cleanup`,
`auth.sign_out_all`, `account.deletion_request`, `profile.*`, `home.rewrite`) and its outcome
list. The allowed fields and their checks stay exactly as today. An app list can add events and
outcomes, never fields. The shared OTP code logs through a logger passed in `ctx`.

## 7. Service-role calls on the partner site

| # | Call | Module | Why the user's session can't do it |
|---|---|---|---|
| A | `rate_limit_hit`, `rate_limit_reset` | `packages/db/src/auth/limiter.ts` (internal) | Code sends happen before sign-in, with no user token. An `anon` grant would let anyone fill `rate_limits` with junk. Touches no user rows. |
| B | `complete_step_up_server(user_id, session_id)` | `packages/db/src/auth/step-up.ts` (internal) | The server attests that the email code was verified for this session. A user who could call it could clear their own 90-day step-up without a code. |

Patient-site only: the daily cleanup cron (`rateLimitsCleanup`, `unconfirmedUsersOlderThan`,
`deleteAuthUser`) and the e2e helpers.

**Enforcement**
1. `nextAppConfig` in `packages/config/eslint.mjs` gains an option `restrictedImports` that adds
   patterns to the **existing** `no-restricted-imports` entry, so the boundary patterns are merged,
   not replaced. `apps/partner/eslint.config.mjs` passes `@acurexpress/db/admin`.
   `packages/config/boundaries.test.mjs` asserts both the ban and that the boundary patterns are
   still present.
2. `packages/db/src/auth/exports.test.ts` pins the export list of `@acurexpress/db/auth` (T2-11).
3. `packages/db/src/auth/admin-imports.test.ts` reads the files in `src/auth/` and fails if any
   file other than `limiter.ts` and `step-up.ts` imports `../admin`.

**Docs in the same PR** (cross-task rule 7):
- `packages/db/src/admin.ts` header: the four uses stay, plus a note that A and B are reached only
  through `src/auth/`;
- `docs/AUTH.md`: a "Service-role calls per site" list;
- `docs/SUPABASE.md` §8 rule 9 gains: "Exceptions (server-only): `rate_limit_hit` /
  `rate_limit_reset` (shared limiter), `complete_step_up_server` (email step-up), the daily cleanup
  job."

## 8. Request ids

- Generated in the patient site's `proxy.ts` (unchanged). The partner site gets its own `proxy.ts`
  in T5. Until then the shared code generates one per call (T2-10).
- `packages/db/src/server.ts` `createClient()` and `createOtpSenderClient()`, and
  `packages/db/src/admin.ts` `createAdminClient()`, read `x-request-id` via `headers()` (or take
  it as an argument where `headers()` isn't available) and set `global.headers['x-request-id']`.
  `revokeSessionByToken` sends it as a header too.
- Every log line from the shared code includes `requestId`, which is already an allow-listed field.
- T2-C2: T3's `write_audit` copies the header into the audit payload as `request_id`, stored only
  if it matches the UUID pattern and documented as untrusted.

## 9. Shared email and SMS quota

**Risk:** both sites send codes through one Supabase Auth project. The per-hour email and SMS limits
in Auth settings, the Brevo SMTP quota (`docs/AUTH.md`), and later the MSG91 SMS quota (DLT
pending) are shared. A partner recruitment push or abuse on one site can stop codes on the other.

**Handling**

1. T2-5: the same destination and IP counters on both sites.
2. `sendPerSiteHour` (new limit, kind `site-send`, key = site id): a per-site hourly budget for
   sends **through our server**, so one site can't use up the other's share. Values are config
   (§6.1), TODO_HCQ until quota numbers are known. Direct API sends are bounded by Supabase's own
   limits.
3. When Supabase returns its send-rate error, `toPublicAuthError` maps it to the existing
   `rate_limited` key. The wrapper logs `auth.otp_send` with the new outcome `provider_limited` and
   the existing `method` field (`email` or `phone`), which separates email from SMS.
4. **Alert** (project-owner setup):
   - a Brevo daily-quota and low-credit notification;
   - an alert on `provider_limited` count once a log drain exists. `docs/DEPLOYMENT.md` doesn't set
     one up yet: TODO(deploy).
5. **Partner launch setting (project owner, 2026-11-27):** `AUTH_METHODS=google,email` in the
   partner project. The phone-code UI is built in T5 like the patient site's, and stays hidden until
   `phone` is added to `AUTH_METHODS` once DLT registration is done. The per-site budget (item 2)
   and the alert (item 4) carry the email load.
6. The project owner records the current Auth email and SMS rate settings in `docs/AUTH.md`.

## 10. Cookies and sessions per site

`packages/db/src/cookies.ts` sets no `domain` attribute, so every cookie is host-only:
- `sb-<ref>-auth-token`, `acx_recent`, `acx_auth_method`, and the idle cookies;
- the same account signed in on both sites has two separate Supabase sessions.

Tests:
- `packages/db/src/cookies.test.ts` asserts there is no `domain` field;
- `recent-auth.test.ts` asserts that a token signed for `site: "partner"` fails on
  `site: "web"` (T2-7).

## 11. Tests

| What | File | Assertion |
|---|---|---|
| Kinds unique | `packages/core/src/auth-limits.test.ts` | No two limits share `kind`; kinds match `^[a-z-]+$`; the §6.1 table is the exact content. |
| Keys unchanged | `packages/db/src/auth/rate-limit.test.ts` (moved) | `limiterKey("sendPerDestination", x)` equals `HMAC(secret, "dest:" + x)`, the formula used today; same for every limit. |
| Logger | `packages/core/src/log.test.ts` (moved from `apps/web/src/lib/log.test.ts`) | Existing cases; an app list can't add fields; an unknown event is dropped; `provider_limited` is accepted. |
| Exports pinned | `packages/db/src/auth/exports.test.ts` | Exact export list (T2-11). |
| Service-role imports | `packages/db/src/auth/admin-imports.test.ts`; `packages/config/boundaries.test.mjs` | §7 enforcement 1–3. |
| No enumeration | `packages/db/src/auth/errors.test.ts` | Every Supabase error code we know maps to a key from `AUTH_ERROR`; none of them is "user not found" or "already registered" wording. |
| Recent proof per site | `packages/db/src/auth/recent-auth.test.ts` (moved) | Existing cases; a cross-site token fails; the fallback secret is used only when `RECENT_AUTH_SECRET` is unset. |
| Request id | `packages/db/src/server.test.ts`, `admin.test.ts`, `session.test.ts` | A valid incoming id is forwarded; an invalid one is replaced by a fresh UUID. |
| Host-only cookies | `packages/db/src/cookies.test.ts` | No `domain`. |
| Fingerprint | `packages/db/src/auth/fingerprint.test.ts` | 8 hex characters; never the secret itself. |
| Patient regression | `apps/web`: `actions.test.ts`, `auth-state.test.ts`, `require-patient.test.ts`, `app/auth/callback/route.test.ts`, the profile actions tests | Same behaviour. Their `vi.mock` targets change from `./server/limiter` and the like to `@acurexpress/db/auth`. That's the only change to them. |
| Patient e2e | `pnpm test:e2e`, `pnpm --filter @acurexpress/web test:e2e:auth` | Pass unchanged. |
| Partner wiring | `apps/partner/src/test/auth-imports.test.ts` | Importing `@acurexpress/db/auth` compiles; the lint ban fires on a fixture `db/admin` import. |

## 12. Plan, order, deploy and rollback

**Order of work** (one PR, no migration; each step leaves the patient suites green):
1. `packages/db` depends on `@acurexpress/core`. Move `LIMITS` (T2-4) and update the call sites
   (§6.1). Add the kind test.
2. Move the logger (`createLogger`), with the patient site on its own list.
3. Move the server helpers (§6.2) and their tests. The patient wrappers and the callback route call
   them. Update the test mocks.
4. Recent-sign-in key per site (T2-7) with the fallback.
5. Request-id plumbing (§8).
6. `sendPerSiteHour` and `provider_limited` (§9).
7. The ESLint option, the partner ban, the pinned exports and the import-graph test (§7). Partner
   wiring test.
8. Docs (§7, §9).

**Checks before done:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`
(axe zero critical/serious), `pnpm --filter @acurexpress/web test:e2e:auth`.

**Deploy:**
1. Before merge, in the patient Vercel project, the project owner sets `RECENT_AUTH_SECRET` to a
   new random value. Existing `acx_recent` cookies stop validating, so patients re-verify once for
   sensitive actions within the next 15 minutes. That's the only user-visible effect.
2. Merge; both apps rebuild. There is no migration and no ordering issue.
3. Only after step 1: copy `RATE_LIMIT_HMAC_SECRET` (the same value) into the partner project, set
   the partner's own `RECENT_AUTH_SECRET`, and compare the fingerprints (T2-14).

**Rollback:** `git revert` of the T2 PR, within any time window, since no data or schema is involved.
If it is reverted after deploy step 1, the patient site ignores `RECENT_AUTH_SECRET` again (the
old code doesn't read it), so cookies signed with it stop validating once more. Same one-time
re-verify, no other effect. The partner env values can stay.

**Manual steps for the project owner**
1. Patient project: set `RECENT_AUTH_SECRET` (deploy step 1).
2. Partner project: `SUPABASE_SERVICE_ROLE_KEY` (server only, calls A and B),
   `RATE_LIMIT_HMAC_SECRET` (same as patient), `RECENT_AUTH_SECRET` (its own), `AUTH_METHODS`,
   `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. Add the same names to `turbo.json`
   task env.
3. Compare the fingerprints (T2-14).
4. Brevo quota notification; record the Auth email and SMS rate settings in `docs/AUTH.md`.

## 13. Contracts for later tasks

| # | Contract | Owner |
|---|---|---|
| T2-C1 | T3 adds `session_is_recent()`: a definer function with execute for `authenticated`, which reads `auth.sessions.created_at` for `current_session_id()` against `recent_auth_minutes`. `submit_partner_application` calls it, and T3's spec states the SEC-1 dependency (§3). | T3 |
| T2-C2 | T3 redefines `write_audit` to add `request_id` from `current_setting('request.headers', true)::json ->> 'x-request-id'`, only if it is a UUID, labelled untrusted in the function comment. | T3 |
| T2-C3 | Partner per-user limits (create, upload, save) live in T3/T4 database functions, not in `LIMITS`. | T3, T4 |
| T2-C4 | T5 moves the leaf sign-in components to `@acurexpress/ui` under a **separate message namespace** (`authUi`). The shallow message merge in `apps/web/src/i18n/request.ts:14` would otherwise drop them. It also removes `panel-ui.tsx`'s import of the app message file. | T5 |
| T2-C5 | T5 adds `apps/partner/src/proxy.ts` (request id, nonce CSP, session refresh) and the partner gate from `my_partner_state()`. | T5 |
| T2-C6 | SEC-1 (if approved) closes Step 0 c2/c5 before production launch of either site. | SEC-1 |

## 14. Risks

| # | Risk | Handling |
|---|---|---|
| K1 | Moving code breaks the patient site in a way the tests miss. | Ordered steps, each with the patient suites green; no value, message or cookie change except the one-time re-verify. |
| K2 | A package later imports app code. | Existing boundary lint and test; T2-2. |
| K3 | The shared limiter secret differs between projects. | Fingerprint check (T2-14). |
| K4 | The recent-sign-in proof can be obtained after a direct phone change. | §3; SEC-1 (T2-C6). |
| K5 | The per-site budget is tuned wrong and blocks honest sign-ins. | Values are config; `provider_limited` and `rate_limited` logs show it; TODO_HCQ numbers. |

## 15. Project-owner answers (2026-11-27)

- **Q1. SEC-1:** approved in principle ("go ahead"). Its spec is written and reviewed before any
  production launch of either site.
- **Q2. Partner sign-in methods:** Google and email at launch. The phone-code UI is built (T5) and
  turned on later through `AUTH_METHODS` after DLT registration.
- **Q3. `sendPerSiteHour` start values:** 300 (partner), 1000 (patient), as config, TODO_HCQ until
  real quota numbers exist.

## 16. Review round 1: how each finding is handled

| Finding | Sev. | Handling |
|---|---|---|
| R01 shared strings lost in the shallow merge; `panel-ui` imports app messages | B | UI moves in T5 with a separate namespace (T2-C4). |
| R02 `db` lacks a `core` dependency | B | T2-1. |
| R03 partner lint rule would replace the boundary rules | B | §7 enforcement 1 (merge option and test). |
| R04 `x-vercel-id` format; proxy already sets a UUID | B | T2-10: keep the proxy UUID. |
| R05 session time fakeable | B | Step 0 confirmed it (§3 c2); T2-8 kept as the least-bad source with SEC-1 (T2-C6). |
| R06 no signatures; hidden app dependencies | B | §6.2 signatures; the gate is called by wrappers; app config is passed in `ctx`. |
| R07 no partner proxy; `/api/*` skipped | B | T2-C5; T2-10 fallback and "untrusted" label. |
| R08 C3 contradiction | B | C3 dropped in T1 and here (project owner, 2026-11-27). |
| R09 request id doesn't reach every client | M | §8: all four clients. |
| R10 request id spoofable | M | T2-10, T2-C2: untrusted, UUID-only. |
| R11 shared secret signs `acx_recent` | M | T2-7. |
| R12 runtime secret check possible | M | T2-14. |
| R13 raw limiter or step-up exported | M | T2-11, pinned exports. |
| R14 re-verify stays in the patient site | M | T2-13. A Google-only partner launch re-verifies by Google sign-in (the existing Google path marks recent). |
| R15 built-in per-IP limits see the Vercel IP; no per-site budget | M | T2-9, §9 item 2. |
| R16–R17 logger API; `provider_limited` too coarse | M | §6.3; §9 item 3 (the method field splits email and SMS); §11 test. |
| R18 Google callback missing | M | §6.2 `exchangeGoogleCode`. |
| R19 `methods.ts` reads env; legal check hard-wired | M | T2-2: `isMethodEnabled` and legal lists are passed in. |
| R20–R22 mocks; test moves; UI test plan; rollback | M | §11 table; UI tests move in T5; §12 rollback. |
| R23–R24 split T2; `readGate` premature | M | Split as decided (§0); no shared gate. |
| R25 Step 0 timing and results | M | §3, run before this revision. |
| R26–R27 broken references; undefined terms; contract-id clash | M | §1 defines P17, D23 and the cross-task rules; contracts prefixed `T2-C`. |
| R28 wrappers drift on no-enumeration | M | T2-12. |
| R29 SMS quota | M | §9. |
| R30 limit-to-kind table and call sites | M | §6.1. |
| Minors | m | Folded into the sections above. |
| PO-15, PO-50, PO-52, PO-53, PO-56, PO-58 (earlier register) | B/M/m | §7; §8; §9; T2-9; §6; §3 and T2-C1. |

## 17. Alternatives considered

| Alternative | Why not |
|---|---|
| A new package `@acurexpress/auth` | Duplicates `packages/db`'s server setup; project-owner preference for a subpath. |
| Move the UI leaves now | No consumer until T5, and the message merge needs its own design (T2-C4). |
| A shared gate helper (`readGate`) | Each site's gate differs; nothing would share it in T2. |
| A server-signed recent-sign-in header checked in SQL (Vault secret) | Defeated by the same direct phone change (§3 point 2), and adds a secret in two places. |
| A third service-role call that records recent sign-ins | Same weakness, and exceeds the two-call limit. |
| Separate code-send counters per site | Doubles what can be sent to one inbox against a shared quota (T2-5). |
| Reuse `x-vercel-id` as the request id | Changes patient-site behaviour and fails the existing id check. |

## 18. Build notes (2026-11-27)

Built as specified, with these differences:

- **Request ids (§8):** sent on the cookie client (`createClient`) and the code sender
  (`createOtpSenderClient`), which make every call that can write an audit row through the user's
  session. **Not yet** on the admin client or `revokeSessionByToken`: their calls (limiter, step-up
  attestation, logout) write no user audit rows except `complete_step_up_server`. Follow-up item.
- **Fingerprint (T2-14):** `limiterSecretFingerprint()` exists and is tested. Nothing logs it at
  server start yet, because neither app has an `instrumentation.ts`. It is logged from the partner
  site's server start in T5.
- **Recent sign-in secret (T2-7):** `RECENT_AUTH_SECRET` with the fallback, as specified. Added to
  `turbo.json` env for build, start and dev.
- **Site send budget:** `SITE_SEND_BUDGET` in core (web 1000, partner 300 per hour, TODO_HCQ). It
  sits next to `LIMITS` instead of inside it, so `LIMITS` keeps exactly its pre-move entries.
- **Moved and removed from `apps/web/src/features/auth/server/`:** `rate-limit.ts`, `limiter.ts`,
  `recent-auth.ts`, `method-cookie.ts` and their tests (now in `packages/db/src/auth/`). The web
  actions, the Google callback, the CSP report route and the profile actions call
  `@acurexpress/db/auth`.
- **Checks:** `pnpm lint`, `typecheck`, `test` are green across all workspaces. One web component
  test (`contact-actions`, "adds a phone after the code") timed out once under turbo's parallel load,
  then passed on two re-runs and in the full web run. The web sign-in e2e result is recorded in the
  task report.
