# Goldfish Review Report: T2 shared sign-in code

**Target:** `/Users/masum/Desktop/acurexpress/docs/specs/partner-t2-shared-auth.md` (lines 1-303)
**Mode:** BRAINSTORM, multi-lens
**Date:** 2026-11-26

No reviewer challenged an owner-fixed decision: the `@acurexpress/db/auth` subpath, the move scope, the two partner service-role calls, the logger move with a request id, the quota alert, the DB-side per-user limits, captcha and built-ins before sign-in, unique key kinds, a DB-verifiable recent sign-in, a green patient app, host-only cookies, and self-contained specs. Every finding is about the author's proposals (T2-2 to T2-11, move lists, request-id mechanism, alert, tests, contracts) or about gaps in how a fixed decision is carried out. Where a suggestion comes close to a fixed decision, the finding says so.

## Reviewer status

| Reviewer                       | Role title                            | Status    | Own severity counts                |
| ------------------------------ | ------------------------------------- | --------- | ---------------------------------- |
| `egm-design`                   | Skeptical Architect Brainstormer      | completed | 1 blocker, 5 major, 5 minor        |
| `egm-codebase-details`         | Codebase Accuracy Brainstormer        | completed | 3 blocker, 11 major, 10 minor      |
| `egm-zoom-out`                 | Simplicity and Scope Brainstormer     | completed | 2 blocker, 4 major, 6 minor, 2 nit |
| `egm-comprehension`            | Naive Reader Brainstormer             | completed | 3 blocker, 8 major, 7 minor        |
| `egm-implementation-readiness` | Implementation Readiness Brainstormer | completed | 2 blocker, 9 major, 8 minor        |
| `egm-structural`               | Document Structure Brainstormer       | completed | 0 blocker, 13 major, 11 minor      |
| `egm-inventive-catalyst`       | Inventive Catalyst Brainstormer       | completed | 1 blocker, 6 major, 2 minor        |

All seven completed on the first attempt, so none needed a retry. When reviewers gave the same issue different severities, the merged finding keeps the highest one and lists the spread. The synthesizer checked the key evidence against the repo:

- `request.ts:14` merges messages shallowly.
- `panel-ui.tsx:7` uses an `@/` import.
- `proxy.ts:55` and `rewrite.ts:24` already generate and set `x-request-id`.
- `recent-auth.ts:25` signs with the rate-limit secret.
- `AUTH.md:56` records a fresh `amr` on `phone_change`.
- `packages/db/package.json` has no `@acurexpress/core` dependency.
- `eslint.mjs:52-53` holds the boundary as one `no-restricted-imports` entry.

## Where the reviewers agree the spec is right

- The PO-56 scope correction holds: `auth-schemas`, `auth-errors`, `auth-methods`, `next-path` and `legal` are already in core.
- The current `KeyKind` values match `rate-limit.ts:22-31`.
- `admin.ts` lists exactly four uses.
- `complete_step_up_server(p_user_id, p_session_id)` is granted to `service_role` only (`identity.sql:532-573`). `my_auth_state` returns `json`.
- `packages/db` has `next` as a peer dependency. `packages/ui` has `next-intl` as a peer and `lucide-react` and `@acurexpress/core` as dependencies.
- No leaf component imports a server action.
- `apps/partner` already depends on core, db and ui, and `transpilePackages` lists all three.
- `docs/SUPABASE.md:175` is §8 rule 9.
- T2-3 (`"use server"` wrappers stay in each app) and T2-4 (`limiterKey(limitName, value)`) are sound. `LIMITS` in one shared table is the right home, because both sites share `rate_limits` and the secret.
- The service-role rationale for A and B in §7 is correct.

## Prioritized findings

### Blockers

#### T2-R01. Moving leaf strings under `auth` in `packages/ui` loses them at runtime, and `panel-ui.tsx` imports app code. Severity: Blocker

- **Reviewer lenses:** `egm-design`, `egm-codebase-details`, `egm-implementation-readiness`, `egm-zoom-out` (all blocker).
- **Affected scope:** §4 T2-9, §5.3, §5.4.
- **Discrepancy:**
  - Both apps and the web test renderer merge messages shallowly: `{ ...uiMessages[locale], ...appMessages }` at `apps/web/src/i18n/request.ts:14`, `apps/partner/src/i18n/request.ts:10` and `apps/web/src/test/render.tsx:8`.
  - `apps/web` keeps a top-level `auth` namespace for the orchestrators. It is used by `login-panel.tsx:75`, `step-header.tsx:22`, `login-drawer.tsx:10`, `header-auth.tsx:17`, `user-menu.tsx:24`, `finish-signup-step.tsx:25-26` (`auth.pending`) and `login/page.tsx:58`.
  - The app's `auth` therefore replaces the ui `auth` wholesale. Typecheck won't catch it, because the types are an intersection (`packages/ui/src/next-intl.d.ts`).
  - The §5.3 claim "checked: their imports are react, next-intl, …" is false. `panel-ui.tsx:7` imports `type messages from "@/i18n/messages/en.json"`, which the library lint forbids (`eslint.mjs:46-50`). `panel-ui.tsx:6` and `google-button.tsx:4` import `@acurexpress/ui`, which would become a self-import.
- **Recommendation:**
  - Give the shared strings their own top-level namespace, for example `authUi.{email,phone,otp,stepUp,errors,pending,google}`, and keep `auth.*` app-only. Duplicate keys where the orchestrators still need them. Alternatively, specify a deep merge at every merge site, with a test.
  - Retype `ErrorMessageKey` from `packages/ui/src/messages/en.json`.
  - Add tests: no top-level ui key collides with an app key, and each leaf renders with the merged app and ui messages.
  - Correct the §5.3 sentence and make the in-package imports relative.
  - List the app files that will import `ErrorNotice`, `SubmitButton`, `inputClass` and `TurnstileWidget` from `@acurexpress/ui/auth`: `finish-signup-step`, `contact-actions`, `reverify-dialog`.

#### T2-R02. `packages/db` does not depend on `@acurexpress/core`, but `db/auth` needs it. Severity: Blocker

- **Reviewer lenses:** `egm-codebase-details` (blocker), `egm-design` (major).
- **Affected scope:** T2-1, §5.2, §5.4.
- **Discrepancy:** `packages/db/package.json:21-28` lists only `@supabase/ssr`, `@supabase/supabase-js` and `zod`. The moved code needs core:
  - `maskEmail` (`auth-state.ts:2`) and `AuthMethodId` (`method-cookie.ts:1`);
  - the schemas, `mapSupabaseAuthError` and `safeReturnPath` (`actions.ts:5-17`);
  - `parseAuthMethods` and `hasPlaceholderLegalVersions`;
  - the new `LIMITS`.

  Under pnpm these imports fail to resolve. §5.4 says "no new dependency" only for the partner app.

- **Recommendation:** add `"@acurexpress/core": "workspace:*"` to `packages/db`. It is a workspace package, not a third-party one. State the direction (db may import core; core must never import db) and add a boundary test for it.

#### T2-R03. A partner-level `no-restricted-imports` rule would silently delete the workspace boundary rules. Severity: Blocker

- **Reviewer lenses:** `egm-codebase-details` (blocker), `egm-implementation-readiness` (major).
- **Affected scope:** §7 Enforcement, §11 service-role boundary row.
- **Discrepancy:**
  - `apps/partner/eslint.config.mjs:4` is `nextAppConfig()`, and the boundaries are one `no-restricted-imports` entry (`packages/config/eslint.mjs:52-53`). In flat config, a later entry for the same rule replaces its options, so "no app imports" and "no deep imports" would be lost.
  - `boundaries.test.mjs` lints only against exported configs, so it cannot assert a rule that lives in the app config.
- **Recommendation:**
  - Add an option in `packages/config/eslint.mjs`, for example `nextAppConfig({ extraRestrictedPaths: ["@acurexpress/db/admin"] })` or an exported `partnerBoundaryRule`, that merges into the same rule's `paths`.
  - Use it from `apps/partner`.
  - Test that the partner config rejects `@acurexpress/db/admin` and still rejects `@acurexpress/web` and `packages/*/src`.

#### T2-R04. `x-vercel-id` fails the spec's own request-id validator, and the spec ignores the plumbing that already exists. Severity: Blocker

- **Reviewer lenses:** `egm-comprehension`, `egm-zoom-out` (blocker); `egm-design`, `egm-codebase-details`, `egm-implementation-readiness`, `egm-inventive-catalyst` (major). Six of seven reviewers raised it.
- **Affected scope:** §4 T2-10, §8, G8.
- **Discrepancy:**
  - Vercel ids look like `bom1::iad1::<id>-<ms>-<hex>`. The `::` fails `^[A-Za-z0-9-]{8,64}$` (`apps/web/src/lib/log.ts:77`), so on Vercel every request id would be dropped. Reviewers took this format from their knowledge of Vercel, so confirm it against one real header.
  - Today `proxy.ts:55` already generates `crypto.randomUUID()`. `security/rewrite.ts:24` sets `x-request-id` and overwrites any value the client sent, and `profiles/actions.ts:233` reads it.
  - Switching the source is therefore a patient-side behaviour change, which G8 rules out.
- **Recommendation:**
  - Keep the generated UUID as the request id.
  - If Vercel correlation is wanted, log a separate allow-listed `vercelId` field with its own pattern, or normalise `:` to `-` and cap the length.
  - Rewrite §8 as "extend the existing proxy plumbing".

#### T2-R05. Session creation time may be fakeable by a stolen session, and there is no fallback. Severity: Blocker

- **Reviewer lenses:** `egm-inventive-catalyst` (blocker), `egm-design` (major).
- **Affected scope:** §4 T2-8, §10 Step 0, §12 C1, §16 last row.
- **Discrepancy:**
  - `docs/AUTH.md:56` and `docs/specs/signed-in-home.md:859` record that verifying a `phone_change` code writes a fresh `amr` timestamp. Amr is stored per session, so this strongly suggests `/verify` issues a new session.
  - `identity.sql:571` already relies on new sessions for email codes. The Google link callback uses `exchangeCodeForSession` (`callback/route.ts:65`).
  - `AUTH.md:60-64` concedes that someone holding stolen tokens can call `updateUser` directly. They can verify a phone or email they control, or link their own Google account, and get a "recent" session. That is the PO-58 bypass T2-8 is meant to close.
  - Step 0(c) has no `email_change` or `/reauthenticate` case. It also does not require the calls to go directly to the Auth API, so they could pass through the app's `requireRecentAuth` and miss the attack. If Step 0 fails, T3 is blocked.
- **Recommendation:**
  - Extend Step 0(c) to cover `email_change`, `reauthenticate` and identity linking, all as direct Auth API calls from an existing session, comparing `session_id` and `created_at` before and after.
  - Write a fallback into the spec now. Reviewers offered two:
    - (a) Inventive catalyst: send the existing signed `acx_recent` proof as a request header (`x-acx-recent`). `session_is_recent()` verifies it in SQL: the HMAC via pgcrypto with a Vault-held secret, the session id against `current_session_id()`, and the expiry. No service role is needed, and contact-change sessions never get a proof.
    - (b) Design: a definer `mark_recent_auth_server(user_id, session_id)` writes a per-session row. It is called from the existing `step-up.ts` service-role module.
  - (b) adds an RPC to the partner service-role surface, which conflicts with §16 and possibly with the owner-fixed limit of "limiter and completeStepUpServer". If chosen, the owner must confirm it. See Contradictions.

#### T2-R06. The moved functions have no signatures or result types, and they depend on app code the spec does not account for. Severity: Blocker

- **Reviewer lenses:** `egm-implementation-readiness` (blocker), `egm-codebase-details`, `egm-design` (major), `egm-comprehension` (minor).
- **Affected scope:** §5.2.
- **Discrepancy:** the only contract given is "plain async functions taking `{ locale, siteUrl, isMethodEnabled, safeNext }` … return result objects". Hidden dependencies:
  - `recent-auth.ts:4` imports `type ServerClient` from `profile-guard.ts`, which stays in the app.
  - `clearSessionCookies` (`actions.ts:296-300`) deletes `PROFILE_COOKIE` and `DISMISS_PROFILE_CARD_COOKIE` from `features/profiles`.
  - `verifyCode` (`actions.ts:150-195`) ends with the patient gate `authState()`, and on every email sign-in it calls `completeStepUpServer` (`:181-190`), so `otp.ts` depends on `step-up.ts`.
  - `sendCode` is reused with `shouldCreateUser: false` by re-verify (`:582`) and step-up (`:278`).
  - `fail()` logs inside every branch (`:65-73`).
  - `getAuthMethods` is used by three web pages and is not listed.
  - `readGate` has no return type, `AuthState` is patient-shaped, and the spec doesn't say whether the partner calls `touch_last_seen`.
- **Recommendation:** add a §5.2a that gives every exported symbol a TypeScript signature and result union, including the log event and outcome the wrapper needs and a `providerCode`. Move `ServerClient` to `@acurexpress/db/server`. Give `endLocalSession` an `extraCookies: string[]` argument. Have `verifyCode` take a `readState` callback, or return without a state and let the wrapper read it. List `getAuthMethods`.

#### T2-R07. The partner app has no `proxy.ts`, and the web proxy skips `/api/*`. Severity: Blocker

- **Reviewer lenses:** `egm-comprehension` (blocker); `egm-design`, `egm-codebase-details`, `egm-implementation-readiness` (major).
- **Affected scope:** §8, §5.4, §10 step 5, G5.
- **Discrepancy:**
  - `apps/partner/src` has only `global.d.ts`, `i18n/request.ts` and a messages test, so "read in each app's proxy.ts" has no partner target.
  - The web matcher (`proxy.ts:81`) excludes `/api`, so `/api/csp-report` and the cron see whatever `x-request-id` the client sent. The intl-redirect branch (`proxy.ts:45-49`) returns before headers are built.
  - Under C2, a client-supplied value would reach audit rows.
- **Recommendation:** decide one of these and state it in §5.4 and §11:
  - T2 adds a minimal partner `proxy.ts`: request id only, or request id plus `updateSessionWithClaims`.
  - Partner request ids start in T5.

  Either way, add `requestIdFrom(headers)`, which falls back to a fresh UUID, for `/api/*` handlers. Say what `createClient` does when there is no valid id.

#### T2-R08. C3 contradicts T1's C3 and is missing from the plan, goals and tests. Severity: Blocker

- **Reviewer lenses:** `egm-comprehension` (blocker), `egm-structural`, `egm-implementation-readiness` (major), `egm-design`, `egm-codebase-details`, `egm-zoom-out` (minor).
- **Affected scope:** §12 C3, §10 step 3, §5.2, §11, G8.
- **Discrepancy:**
  - T1 C3 (`partner-t1-patient-gate.md:462`) says "the web gate reads it". T2 says "`decideGate` unchanged", so the field is read for nothing.
  - §10 step 3, §5.2 and §11 never mention it.
  - T1 line 502 hands T2 a runtime log signal (R15), which T2 drops.
  - `has_patient_role` exists only after T1's migration, and T1's rollback (`:441-446`) removes it.
  - Adding a field conflicts with G8's "only import paths change".
- **Recommendation:**
  - Quote T1 C3 verbatim and state what "reads" means.
  - Use a tolerant check: `has_patient_role !== false`, never `=== true`, or a T1 revert sends every patient to Finish sign-up.
  - Add unit tests for the key present and true, present and false, and absent.
  - Either emit the R15 log outcome (`has_profile=false`, `has_patient_role=false`, profile row present) or record it as deferred.
  - Make T1 being deployed a prerequisite of step 3, and move C3 from "Contracts for later tasks" to "T1 contracts fulfilled here".
  - Zoom-out's alternative: drop C3 from T2 until a change actually uses it (see Contradictions).

### Major

#### T2-R09. The request id does not reach the admin client, the OTP sender or session revoke, so G5 overclaims. Severity: Major

- **Reviewer lenses:** `egm-structural`, `egm-comprehension`, `egm-design`, `egm-codebase-details`, `egm-implementation-readiness`, `egm-inventive-catalyst`.
- **Affected scope:** G5, §8, §11 request-id row.
- **Discrepancy:**
  - Only `createClient({ requestId })` changes. Service-role call B (`admin.ts:69-75`) writes the `step_up.completed` audit row (`identity.sql:568`), so C2 misses the one audit row T2 itself causes.
  - `createOtpSenderClient` (`server.ts:44-53`) and `revokeSessionByToken` (`session.ts:19-23`) are also left out.
  - There are more than 14 zero-argument `createClient()` call sites.
  - The `server.test.ts` mock of `next/headers` has only `cookies`.
  - None of the auth action log lines carry a `requestId` today: `fail()` and every `logAuthEvent` call in `actions.ts` omit it.
- **Recommendation:**
  - Have `createClient`, `createOtpSenderClient` and the admin helpers read and validate `x-request-id` from `headers()` themselves, with an optional override. Skip it outside a request. This needs no change at the call sites, because `server.ts` already awaits `cookies()`.
  - Have the shared wrapper stamp `requestId` on every log line.
  - Extend `server.test.ts` and `admin.test.ts` to match.
  - Otherwise narrow G5 to "user-scoped server clients".

#### T2-R10. Audit `request_id` comes from a header any direct PostgREST caller can set. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst`, `egm-design`, `egm-codebase-details` (major); `egm-structural` (minor).
- **Affected scope:** §4 T2-10, §12 C2.
- **Recommendation:**
  - Minimum: C2 documents `request_id` as an untrusted correlation hint, never evidence. Optionally name it `client_request_id`. When the header is missing or invalid, store null and let the audit write succeed.
  - Stronger (inventive catalyst): the proxy issues `<uuid>.<mac8>`, and `write_audit` stores the id only when the MAC verifies against a Vault-held secret.

#### T2-R11. The shared `RATE_LIMIT_HMAC_SECRET` also signs `acx_recent` and the `session:` prefix. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst` (major); `egm-design`, `egm-codebase-details` (minor).
- **Affected scope:** T2-5, T2-6, T2-11, §13 K3.
- **Discrepancy:**
  - `recent-auth.ts:25` signs with `hmacSecret()`, and `auth/session/route.ts:48` uses the `session:` prefix with the same secret.
  - T2-6 lets the partner project mint patient-site recent proofs. Someone who leaks the partner env and holds a victim's tokens can pass the patient recent check. T2-11's "session ids differ" argument fails, because the attacker chooses the session id.
  - Rotation must happen in both projects at once, and it invalidates every proof on both sites.
- **Recommendation:**
  - Use derived sub-keys, `HMAC(secret, "limiter:v1")` and `HMAC(secret, "recent:v1")`, and share only the limiter key. Or add a per-site `RECENT_AUTH_SECRET`: one more env var, no dependency.
  - State the one-time invalidation of 15-minute `acx_recent` cookies as a stated G8 deviation.
  - Reserve the `recent` and `session` prefixes in the kind-uniqueness test.
  - Document a rotation runbook.
  - Alternative (inventive catalyst): `rate_limit_hit_for(kind, value, window, max)` computes the HMAC in Postgres with a Vault secret, so no Vercel project holds the limiter secret. The cost: raw identifiers travel to the DB, so PostgREST and Postgres logs must never print RPC arguments.

#### T2-R12. K3's "no runtime check is possible" is wrong. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst` (major); `egm-design`, `egm-codebase-details` (minor).
- **Affected scope:** §13 K3, §10 Deploy.
- **Recommendation:** each site logs or serves a non-secret fingerprint, for example `HMAC(secret, "fingerprint:v1").slice(0, 8)` as an allow-listed field or on a health route. The owner compares the two as a deploy check, and the §9 alert channel can raise a mismatch.

#### T2-R13. The `@acurexpress/db/auth` exports can hand out service-role capability. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst`, `egm-codebase-details`.
- **Affected scope:** §7, G4, §11 service-role row.
- **Discrepancy:** the import-graph test guards which modules import admin, not what they export. Exporting `limiter` (with raw `hit` and `reset` for any key, window and max) or a passthrough `completeStepUpServer(userId, sessionId)` gives any partner module the capability through one allowed import.
- **Recommendation:**
  - Export only composite functions that run their checks first: `within(checks)`, a narrow `resetVerifyCounter(destination)`, and a step-up verify that takes the user and session from `getClaims()` after `verifyOtp` succeeds.
  - Add a test that pins the export names of `auth/index.ts` and rejects `limiter`, `rateLimitHit`, `rateLimitReset` and any signature that takes `userId` or a raw key.

#### T2-R14. Re-verify stays in `apps/web`, but C1 makes the partner app need it, and Google-only launch can't re-verify at all. Severity: Major

- **Reviewer lens:** `egm-design`.
- **Affected scope:** §5.2 "stay in apps/web", §12 C1, §15 Q1.
- **Discrepancy:**
  - C1 requires a recent session for `submit_partner_application`. The only way to get one without signing out is re-verify (`actions.ts:532-638`), which is security-critical (same-user check, mismatch sign-out, old-session revocation at `:629-635`). T5 would have to copy it.
  - With `AUTH_METHODS=google`, `reverifyOptions` filters out every channel (`:555`), and Google re-verify is deliberately not offered (`signed-in-home.md:860`). An applicant whose form takes more than 15 minutes must sign out and lose the form.
- **Recommendation:**
  - Move the re-verify core to `db/auth/reverify.ts` in T2.
  - In §15, decide between two options: a Google-only launch implies a fresh sign-in path that keeps form state, or email is enabled at partner launch.
  - Note: this widens the owner-fixed move list, so it needs the owner's sign-off.

#### T2-R15. The quota risk is project-wide and per server IP, but every control in the spec is per destination. Severity: Major

- **Reviewer lenses:** `egm-design`, `egm-codebase-details` (major); `egm-inventive-catalyst` (minor).
- **Affected scope:** §9, T2-7, T2-5.
- **Discrepancy:**
  - `createOtpSenderClient` sends from Vercel without forwarding the client IP. Supabase's built-in per-IP limit therefore counts Vercel egress IPs, which both apps share. T2-7's "real limits are … built-ins" is unproven for this design.
  - `LIMITS` has no site-wide budget. A distributed attack limited only by captcha burns the shared project quota.
  - T2-5 is presented as protecting the quota, but direct `/auth/v1/otp` calls skip it. The real protection is captcha plus the built-ins, which matches the owner's fixed decision.
- **Recommendation:**
  - Add a Step 0 item: find out which IP Auth sees for server-originated sends, and whether `X-Forwarded-For` is honoured.
  - Add a per-site send budget with its own kind (`sendPerSite`, kind `site-send`), deliberately not shared, so the partner site can use at most X% of the quota. It is UX-level, consistent with T2-7.
  - Put real numbers in §9: Auth email per hour, Brevo per day, expected partner peak.
  - Reword T2-5's rationale. Note that a Send-SMS or Send-Email hook (`foundation.sql:209`) is where per-destination limits would bind direct callers.

#### T2-R16. The `createLogger` API is unspecified. Severity: Major

- **Reviewer lenses:** `egm-implementation-readiness`, `egm-codebase-details` (major); `egm-inventive-catalyst`, `egm-structural`, `egm-comprehension` (minor).
- **Affected scope:** §5.1, §8, G5, §11 logger row.
- **Discrepancy:**
  - The shared `OUTCOMES` set mixes in patient-only values: `PATIENT_PROFILE_ERROR` and the home.rewrite outcomes (`log.ts:31-42`).
  - `auth.*` is a wildcard, but G5 and §8 promise a closed list.
  - Apps can add events but not outcomes, yet partner tasks will need outcomes.
  - The spec doesn't say whether `apps/web/src/lib/log.ts` stays as a wrapper. At least 6 files import `logAuthEvent`.
  - There is no `app` field, so the §9 alert can't tell patient load from partner load.
  - Failures are swallowed or go to bare `console.error`: limiter error logged as `unavailable` (`limiter.ts:18-20`), `completeStepUpServer` (`actions.ts:186-188`), the gate (`auth-state.ts:78`) and `finish_signup` (`actions.ts:250`).
- **Recommendation:**
  - Specify `createLogger({ app, events: { "auth.otp_send": [...outcomes], … } })`: a typed map from each event to its closed outcome list, with fields fixed globally.
  - Keep `apps/web/src/lib/log.ts` as a re-exporting wrapper, so no call site changes.
  - List the base events by name.
  - Add `limiter_error` and `step_up_attest_failed`, and route gate and RPC errors through the logger with an allow-listed `code`.

#### T2-R17. `provider_limited` is underspecified, too coarse, and still open. Severity: Major

- **Reviewer lenses:** `egm-structural`, `egm-codebase-details` (major); `egm-implementation-readiness` (minor), `egm-comprehension` (minor), `egm-zoom-out` (nit).
- **Affected scope:** §9 items 3-4, §15 Q2, §10, §11.
- **Discrepancy:**
  - `mapSupabaseAuthError` already maps `over_email_send_rate_limit`, `over_sms_send_rate_limit` and `over_request_rate_limit` to `rate_limited` (`auth-errors.ts:48-52, 94`). Only the log outcome is new, and the per-IP code is not a quota code.
  - No order step or test covers the outcome. Q2 is open, and the spec doesn't say what happens if the answer is no.
  - The alert has no threshold or owner. `DEPLOYMENT.md` has nothing on log drains.
- **Recommendation:**
  - Reword step 3 as "already mapped; add a log outcome".
  - Use separate outcomes, or one outcome plus a `cause` field, for email quota, SMS quota and per-IP.
  - Add a §10 step and a §11 test.
  - Give a starting threshold and an owner, or mark the Vercel alert explicitly deferred.
  - Zoom-out's option: ship only the Brevo alert now and add the outcome with the log-drain alert.

#### T2-R18. The Google callback route is missing from the move list. Severity: Major

- **Reviewer lens:** `egm-codebase-details`.
- **Affected scope:** §5.2.
- **Discrepancy:** `apps/web/src/app/auth/callback/route.ts:53-77` holds the PKCE exchange, link mode, the method cookie, `markRecentAuth` and the Google self step-up (`rpc("complete_step_up")`). The spec moves only the "`startGoogle` core".
- **Recommendation:** add `handleOAuthCallback({ client, code, isLink, decide })` to `google.ts`, returning a result object. Each app keeps a thin `route.ts` that builds the redirects.

#### T2-R19. `methods.ts` contradicts T2-2 and hard-wires the patient legal versions. Severity: Major

- **Reviewer lenses:** `egm-structural`, `egm-design` (major); `egm-comprehension`, `egm-zoom-out`, `egm-codebase-details`, `egm-implementation-readiness` (minor).
- **Affected scope:** T2-2, §5.2 `methods.ts` row.
- **Discrepancy:**
  - T2-2 says enabled methods are passed in as arguments, but `methods.ts` reads `AUTH_METHODS` from env inside the package.
  - It also embeds `hasPlaceholderLegalVersions()` (`config/auth-methods.ts:15`), which would block the partner app on patient legal versions.
- **Recommendation:** keep the roughly 10-line wrapper in each app, or put `getAuthMethods(env, { blockAll })` in core with `env` required. Drop the db row.

#### T2-R20. G8's "unchanged except import paths" can't hold, and the test moves are not listed. Severity: Major

- **Reviewer lenses:** `egm-implementation-readiness`, `egm-codebase-details` (major); `egm-structural` (minor).
- **Affected scope:** G8, §10 step 3, §11.
- **Discrepancy:**
  - `actions.test.ts:17,25,48,71,81` mocks `@acurexpress/db`, `/admin`, `/server`, `@/config/auth-methods` and `./server/auth-state`. Once the logic lives in the package, those mocks stop reaching it.
  - `csp-report/route.test.ts:5` and `profiles/actions.test.ts:17,24` mock `@/features/auth/server/limiter`.
- **Recommendation:**
  - Add a table mapping each test file and each `describe` block in `actions.test.ts` to its new home, either a package unit test with injected dependencies or an app wrapper test, and say what each mocks.
  - Reword G8: "patient behaviour unchanged; moved tests keep their assertions; mock seams change; `MyAuthState` gains `has_patient_role`".

#### T2-R21. There is no plan for how the leaf tests run inside `packages/ui`. Severity: Major

- **Reviewer lenses:** `egm-implementation-readiness` (major), `egm-codebase-details` (minor).
- **Affected scope:** §5.3, §11 UI row.
- **Discrepancy:**
  - The moved tests import `@/test/render` (`otp-step.test.tsx:3` and others).
  - `packages/ui/src/test/render.tsx` wraps only `uiMessages.en`.
  - `turnstile-widget.tsx:10` reads `process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY` when the module loads.
  - The `exports` entry, barrel contents and `"use client"` placement are not given.
- **Recommendation:**
  - Make in-package imports relative and switch the tests to `../test/render`.
  - Give `"./auth": "./src/auth/index.ts"` and the barrel contents.
  - Pass `siteKey` as a prop, which keeps ui free of env. Otherwise use `vi.stubEnv` before a dynamic import.

#### T2-R22. Rollback is one line, ignores the manual steps, and has no window. Severity: Major

- **Reviewer lenses:** `egm-structural`, `egm-implementation-readiness`.
- **Affected scope:** §10 Rollback.
- **Recommendation:**
  - Give rollback its own heading. Cover the partner Vercel env, the shared secret, the Brevo notification and the docs.
  - State: "revert T2 only while T3 is unmerged; after that, fix forward".
  - State that until T5 the partner site calls no limiter, so there is no mixed-version window.
  - Add a rule: any `LIMITS` value change ships to both projects in one release.

#### T2-R23. One PR carries work that T3 and T5 consume, so it should be split. Severity: Major

- **Reviewer lens:** `egm-zoom-out`.
- **Affected scope:** §10 Order of work, §5.2, §5.3, §8.
- **Discrepancy:**
  - After T2 the partner app "renders nothing new" (§3). The `ui/auth` leaves and the OTP, Google and session extraction have no user until T5, yet they are the riskiest part for the patient site.
  - `actions.ts` is about 680 lines with 25 actions.
  - `readGate` is generic over a partner RPC that doesn't exist yet. The Supabase `x-request-id` header has no consumer until T3's C2.
- **Recommendation:**
  - PR-A: `LIMITS` and the logger to core.
  - PR-B: `db/auth` with `rate-limit`, `limiter`, `step-up`, `recent-auth`, `method-cookie` and the minimal gate helpers, plus the partner lint ban and the §7 docs. This meets every fixed service-role decision.
  - PR-C: the leaves (in their own namespace) and the OTP, Google and session extraction, landed just before T5.
  - Move the Supabase header and Step 0 to T3.
  - The owner fixed what moves, not when, so splitting reverses no decision.

#### T2-R24. `readGate({ rpc })` is premature and untyped. Severity: Major

- **Reviewer lenses:** `egm-zoom-out` (major), `egm-structural` (minor).
- **Affected scope:** §5.2 `gate.ts` row.
- **Recommendation:** move only the reusable pieces (user read, `touch_last_seen`, step-up options) and let T3 add the abstraction once it has a second caller. If the abstraction is kept now, type `rpc` as a union of the known function names, or pass a typed function.

#### T2-R25. Step 0 is inconsistent and incomplete. Severity: Major

- **Reviewer lenses:** `egm-structural` (major); `egm-codebase-details`, `egm-comprehension`, `egm-implementation-readiness` (minor); `egm-zoom-out` (major, move it); `egm-design` (via R05).
- **Affected scope:** §10 Step 0, §13 K4.
- **Discrepancy:**
  - §10 says the results are due "before the code PR"; K4 says "before T3".
  - The failure clause covers (a)-(c) but not (d).
  - (d) is already proven: `complete_step_up` reads `auth.sessions.created_at` (`identity.sql:488-490`).
  - There is no case for a Google sign-in creating a session, and no place to record results.
- **Recommendation:**
  - Pick one deadline.
  - Cite (d) as proven, or extend the failure clause to (a)-(d).
  - Add (e) Google sign-in, plus the R05 and R15 cases.
  - Add an empty results table: check, method/SQL, expected, observed, date.
  - Zoom-out's option: move Step 0 to the start of T3 (see Contradictions).

#### T2-R26. Several internal cross-references are broken. Severity: Major

- **Reviewer lenses:** `egm-structural`, `egm-comprehension`.
- **Affected scope:** §8, §9, §10.
- **Discrepancy:**
  - §8 says "`createLogger` (T2-5 move)", but T2-5 is the decision on shared OTP counters.
  - §9 says "§11 Q1", but Q1 is in §15.
  - §9.4 says the Vercel alert is a "§10 manual step", but it isn't listed there.
- **Recommendation:**
  - Change the §8 reference to "(§5.1, G5)", or add a logger decision T2-12.
  - Change "§11 Q1" to "§15 Q1".
  - Add the Vercel alert as manual step 4, or mark it deferred with an owner.

#### T2-R27. The spec is not self-contained: undefined IDs and clashing contract numbers. Severity: Major

- **Reviewer lenses:** `egm-comprehension`, `egm-structural`.
- **Affected scope:** §1 Glossary, §12, §14.
- **Discrepancy:**
  - These are never defined in T2: PO-nn and the review register, which is uncommitted; cross-task rules 2, 3 and 7; P17 (only in `partner-onboarding.md:67`); D23 (only in T1-12); step-up and re-verify; `KeyKind`; Turnstile; Brevo; `acx_recent`; `x-vercel-id`; and the B/M/m legend.
  - C2, C3 and C5 mean different things in T1 and T2.
  - The §14 row "PO-01/03/04/06/07/09/63" can't be mapped to individual findings.
  - Smaller terms also need one line each: `decideGate`, `MyAuthState`, `touch_last_seen`, "90-day step-up", `requireRecentAuth`, `current_session_id()`.
- **Recommendation:**
  - Add glossary rows and quote the three cross-task rules.
  - Link the register, or say it is `concepts_brief.md`, uncommitted.
  - Prefix contracts per spec (T1-C3, T2-C1).
  - Split the bundled §14 row and add a severity legend.

#### T2-R28. Wrapper drift: two sets of `"use server"` wrappers can map results differently. Severity: Major

- **Reviewer lens:** `egm-structural`.
- **Affected scope:** T2-3.
- **Recommendation:** package functions return closed result types. A shared contract test in `packages/db` lists the allowed result-to-error mappings, which must keep the "no message reveals an account" rule, and each app's wrapper test runs it.

#### T2-R29. G7 and the §9 title promise SMS quota handling that the body never delivers. Severity: Major

- **Reviewer lens:** `egm-structural`.
- **Affected scope:** G7, §9.
- **Recommendation:** name the SMS provider, its quota source and its alert, or drop SMS from G7 and the title. Replace "a limit setting" with the exact item.

#### T2-R30. The mapping from limit to kind and the call-site switch are not shown. Severity: Major

- **Reviewer lenses:** `egm-comprehension` (major); `egm-implementation-readiness`, `egm-codebase-details` (minor); `egm-zoom-out` (nit).
- **Affected scope:** §4 T2-4, §10 steps 1 and 3, §11 key row.
- **Discrepancy:**
  - The 9-row `LIMITS`-to-kind table is missing: `ip`, `dest`, `resend`, `verify`, `user`, `profile-ip`, `reverify-user`, `csp-ip`, `profile-write-user`.
  - `limiter.reset(limiterKey("verify", …))` appears at `actions.ts:118, 396, 451`.
  - `within([{ limit, key }])` still lets a key be paired with the wrong limit.
  - `LIMITS` moves at step 1 but `limiterKey` moves at step 3.
  - Patient-only limits (`profile*`, `reverify`, `csp`) move to core without a stated reason, alongside the owner rule that per-user state-changing limits move to DB functions later.
  - `rate-limit.test.ts:79-94` already covers part of the uniqueness test.
- **Recommendation:**
  - Add the table.
  - Use `within([{ limit, value }])` and `resetLimit(limit, value)` so the key is computed inside.
  - Name the step and the call sites that switch: `actions.ts`, `csp-report/route.ts:60`, `profiles/actions.ts:47`, `auth/session/route.ts:6`.
  - Cover reset keys in the "keys unchanged" test.
  - Optionally tag each limit's scope (`shared | web | partner`) to back C4.

### Minor

#### T2-R31. The `turbo.json` change is a no-op. Severity: Minor

- **Reviewer lenses:** `egm-zoom-out`, `egm-design`, `egm-codebase-details`, `egm-implementation-readiness`.
- **Affected scope:** §5.4.
- **Discrepancy:** task env is global (`turbo.json:10-24, 30-43`) and already lists every variable named. The `test` task (`:72`) lacks `AUTH_METHODS`, `RATE_LIMIT_HMAC_SECRET` and `VERCEL`.
- **Recommendation:** replace the bullet with "no change needed". Require package tests to pass env explicitly or use `vi.stubEnv`.

#### T2-R32. The cookie claims in §6 are inaccurate, and the no-domain test already exists. Severity: Minor

- **Reviewer lenses:** `egm-codebase-details`, `egm-implementation-readiness`, `egm-zoom-out`.
- **Affected scope:** §6, §11.
- **Discrepancy:**
  - `acx_recent` and `acx_auth_method` use `recentCookieOptions` (`recent-auth.ts:84-92`) and `methodCookie` (`method-cookie.ts:10-22`), not `cookies.ts`.
  - There are no idle-timer cookies; idle state uses `acx:` storage keys.
  - `cookies.test.ts:11-18` already asserts the exact options.
- **Recommendation:** point the test at the two moved cookie helpers. Add one sentence: both sites share one Supabase project, so the cookie names match, and host-only scope keeps them apart.

#### T2-R33. The import-graph test mechanism is unspecified. Severity: Minor

- **Reviewer lenses:** `egm-implementation-readiness`, `egm-zoom-out`.
- **Affected scope:** §7, §11.
- **Recommendation:** either an `fs` scan of `src/auth/*.ts` for `../admin` or `@acurexpress/db/admin` that asserts exactly `{limiter.ts, step-up.ts}` and says whether re-exports in `index.ts` count, or (zoom-out) an ESLint override in `packages/db` with exceptions for those two files, tested in `boundaries.test.mjs`.

#### T2-R34. The partner wiring test is either redundant or needs a node environment. Severity: Minor

- **Reviewer lenses:** `egm-zoom-out`, `egm-implementation-readiness`, `egm-codebase-details`.
- **Affected scope:** §5.4, §11.
- **Recommendation:** drop it (zoom-out), or add `// @vitest-environment node` or make it a type-only import, because `db/auth` pulls in `next/headers` and `node:crypto`.

#### T2-R35. Partner Turnstile setup and CSP are missing. Severity: Minor

- **Reviewer lenses:** `egm-design`, `egm-implementation-readiness`.
- **Affected scope:** §10 manual steps, §12.
- **Recommendation:** add the manual step "add `partners.acurexpress.com` to the Turnstile widget's hostnames"; Supabase holds one captcha secret per project. Add a T5 contract that the partner CSP allows `challenges.cloudflare.com`.

#### T2-R36. The partner app has no production env guard. Severity: Minor

- **Reviewer lens:** `egm-codebase-details`.
- **Affected scope:** §5.4.
- **Recommendation:** mirror `apps/web/src/config/env-check.ts:8-15` without `CRON_SECRET`, or move the check into a package. Otherwise a missing secret only shows up at runtime (`rate-limit.ts:38`).

#### T2-R37. Effects across sites are undocumented. Severity: Minor

- **Reviewer lens:** `egm-design`.
- **Affected scope:** §6.
- **Discrepancy:** `signOutEverywhere` (`scope: "global"`, `actions.ts:648`) also ends partner sessions. `last_seen_at` and `step_up_cleared_session` are per user (`identity.sql:188-197`), so activity on one site clears staleness for the other.
- **Recommendation:** document both in §6 and `docs/AUTH.md`, or scope them per site in T3.

#### T2-R38. The shared `sendPerIp` and `"unknown"` buckets now span both sites. Severity: Minor

- **Reviewer lens:** `egm-design`.
- **Affected scope:** T2-5.
- **Recommendation:** clinic NAT traffic on the partner site will eat the patient allowance of 10 per hour (`rate-limit.ts:50-54`). Consider a per-site kind for `sendPerIp` while keeping the destination counters shared.

#### T2-R39. Cleanup runs only from the web cron. Severity: Minor

- **Reviewer lens:** `egm-design`.
- **Affected scope:** §7, §13.
- **Recommendation:** make `pg_cron` the primary cleanup and the web cron the secondary (`foundation.sql:205`), and add a row-count alert on `rate_limits`.

#### T2-R40. Structure and format. Severity: Minor

- **Reviewer lens:** `egm-structural`.
- **Affected scope:** whole document.
- **Recommendation:**
  - Put Alternatives straight after Decisions, and Risks before Plan.
  - Add checks to order steps 5-7.
  - Use full paths and one target per row in the §5.2 table.
  - In §16, replace "the owner prefers" with the technical reason.
  - Add alternatives for T2-10 (for example `traceparent`) and T2-6.
  - List the four `admin.ts` uses (A, B, cron, e2e) with the same names in §7, the `admin.ts` note and the rule 9 text. The rule 9 list omits the e2e helpers.

## Contradictions between reviewers

1. **Scope of T2.**
   - Zoom-out: shrink T2 to PR-A and PR-B, and defer the leaves, OTP extraction, `readGate`, the Supabase header, Step 0 and C3.
   - Design (R14): grow it by moving re-verify too.
   - Implementation readiness and codebase details: specify everything in full now.
   - Synthesizer note: the two directions are compatible if T2 is split, with re-verify going into the PR that serves T3 (PR-B), because C1 is a T3 need.
2. **Step 0 timing.**
   - Structural and comprehension: before the T2 code PR.
   - Zoom-out: at the start of T3, because no T2 code depends on it.
   - Design and inventive catalyst: whatever the timing, write the fallback into the spec now.
3. **Fallback for recent sign-in (R05).**
   - Inventive catalyst: a server-signed header proof verified in SQL, with no service role.
   - Design: a service-role `mark_recent_auth_server` RPC in `step-up.ts`.
   - Design's option adds a service-role RPC, which §16 rejects and which may exceed the owner-fixed partner service-role limit. The owner must decide.
4. **How the request id reaches Supabase.**
   - Zoom-out, codebase details and inventive catalyst: `createClient()` reads `headers()` itself.
   - The spec, and implementation readiness as one option: explicit `createClient({ requestId })`.
   - Inventive catalyst notes the trade-off: the self-read creates a hidden dependency on the proxy, so routes outside the matcher must generate an id themselves.
5. **Partner `proxy.ts`.**
   - Design and codebase details: add a minimal one in T2.
   - Zoom-out: that is T5 work, so defer the partner request id.
6. **C3.**
   - Comprehension, implementation readiness and design: make it explicit, tolerant and tested in T2.
   - Zoom-out: drop it from T2 until a change uses the field.
7. **`provider_limited`.**
   - Codebase details: split it into three outcomes now.
   - Zoom-out: defer it until a log drain exists; Brevo alone meets the fixed "add an alert".
8. **Service-role enforcement test.**
   - Implementation readiness: a hand-written `fs` import scan.
   - Zoom-out: an ESLint override plus a boundary test.
   - Inventive catalyst and codebase details: the export surface matters more than imports (R13).
9. **Secret separation (R11).**
   - Inventive catalyst: major.
   - Design and codebase details: minor.
   - Kept at major, because the recent-proof signing key is security-relevant.

## Findings table

| ID     | Severity | Section          | Finding                                                                                                 | Proposed fix                                                                                                            | Reviewers                                                    |
| ------ | -------- | ---------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| T2-R01 | Blocker  | T2-9, §5.3       | Shallow message merge wipes the ui `auth` namespace; `panel-ui.tsx:7` imports `@/`                      | Own namespace (`authUi.*`) or deep merge; retype `ErrorMessageKey`; collision and merged-render tests; relative imports | design, codebase, impl, zoom-out                             |
| T2-R02 | Blocker  | T2-1, §5.2       | `packages/db` has no `@acurexpress/core` dependency                                                     | Add the workspace dependency; state db→core only; boundary test                                                         | codebase, design                                             |
| T2-R03 | Blocker  | §7               | A partner `no-restricted-imports` rule replaces the boundary rules                                      | Merge the option into `nextAppConfig`; test both bans                                                                   | codebase, impl                                               |
| T2-R04 | Blocker  | T2-10, §8        | `x-vercel-id` fails the regex; existing UUID plumbing ignored                                           | Keep the UUID; optional separate `vercelId` field                                                                       | comprehension, zoom-out, design, codebase, impl, inventive   |
| T2-R05 | Blocker  | T2-8, Step 0, C1 | A stolen session can mint a fresh session via contact change or link; no fallback                       | Direct-API Step 0 cases; pre-commit a fallback (signed header proof or owner-approved RPC)                              | inventive, design                                            |
| T2-R06 | Blocker  | §5.2             | No signatures; hidden app dependencies (`ServerClient`, profile cookies, `authState`, `getAuthMethods`) | §5.2a with signatures and results; inject dependencies                                                                  | impl, codebase, design, comprehension                        |
| T2-R07 | Blocker  | §8, §5.4         | Partner has no proxy; `/api` gets client-set ids                                                        | Decide partner proxy now or in T5; `requestIdFrom()` fallback                                                           | comprehension, design, codebase, impl                        |
| T2-R08 | Blocker  | §12 C3           | Contradicts T1 C3; not in plan or tests; revert hazard                                                  | Quote T1; tolerant `!== false`; tests; R15 log or defer; T1 prerequisite                                                | comprehension, structural, impl, design, codebase, zoom-out  |
| T2-R09 | Major    | G5, §8           | Request id misses the admin, OTP-sender and revoke clients                                              | Factories read `headers()`; stamp logs; tests                                                                           | structural, comprehension, design, codebase, impl, inventive |
| T2-R10 | Major    | T2-10, C2        | Audit `request_id` is spoofable                                                                         | Label it untrusted, null on invalid; optional MAC-signed id                                                             | inventive, design, codebase, structural                      |
| T2-R11 | Major    | T2-6, T2-11      | Shared secret also signs `acx_recent` and `session:`                                                    | Derived sub-keys or `RECENT_AUTH_SECRET`; reserve prefixes; rotation runbook                                            | inventive, design, codebase                                  |
| T2-R12 | Major    | K3               | A runtime secret check is possible                                                                      | Compare non-secret fingerprints at deploy                                                                               | inventive, design, codebase                                  |
| T2-R13 | Major    | §7, G4           | `db/auth` exports can leak service-role capability                                                      | Export only composite functions; pin-exports test                                                                       | inventive, codebase                                          |
| T2-R14 | Major    | §5.2, C1, Q1     | Re-verify stays in web; Google-only partner can't re-verify                                             | Move the re-verify core (owner sign-off); decide Q1 consequence                                                         | design                                                       |
| T2-R15 | Major    | §9, T2-7         | Built-in IP limits see Vercel egress; no per-site budget                                                | Step 0 IP check; `sendPerSite` kind; real quota numbers                                                                 | design, codebase, inventive                                  |
| T2-R16 | Major    | §5.1, §8         | `createLogger` API unspecified; patient outcomes in core; no `app` field; swallowed errors              | Typed event→outcomes map with `app`; keep web wrapper; new outcomes                                                     | impl, codebase, inventive, structural, comprehension         |
| T2-R17 | Major    | §9, Q2           | `provider_limited` coarse, untested, open                                                               | Split by cause; add step and test; threshold and owner or defer                                                         | structural, codebase, impl, comprehension, zoom-out          |
| T2-R18 | Major    | §5.2             | Google callback route not moved                                                                         | `handleOAuthCallback()` in `google.ts`; thin app routes                                                                 | codebase                                                     |
| T2-R19 | Major    | T2-2, §5.2       | `methods.ts` reads env, against T2-2; patient legal check                                               | Keep per app or `getAuthMethods(env, opts)` in core                                                                     | structural, design, comprehension, zoom-out, codebase, impl  |
| T2-R20 | Major    | G8, §11          | Mock seams break; test moves unlisted                                                                   | Test-move table; reword G8                                                                                              | impl, codebase, structural                                   |
| T2-R21 | Major    | §5.3             | No plan for leaf tests in `packages/ui`                                                                 | Relative imports; ui render helper; `siteKey` prop; exports and barrel                                                  | impl, codebase                                               |
| T2-R22 | Major    | §10 Rollback     | One line; no manual steps; no window                                                                    | Own section; revert only before T3; `LIMITS` change rule                                                                | structural, impl                                             |
| T2-R23 | Major    | §10 Order        | One PR carries T3 and T5 work                                                                           | Split into PR-A, PR-B, PR-C                                                                                             | zoom-out                                                     |
| T2-R24 | Major    | §5.2 gate        | `readGate` premature, `rpc` untyped                                                                     | Move only the pieces, or a typed `rpc` union                                                                            | zoom-out, structural                                         |
| T2-R25 | Major    | Step 0, K4       | Deadline mismatch; (d) already proven; cases and results table missing                                  | One deadline; add (e) and the R05/R15 cases; results table                                                              | structural, codebase, comprehension, impl, zoom-out          |
| T2-R26 | Major    | §8, §9, §10      | Broken cross-references (T2-5, §11 Q1, missing alert step)                                              | Fix the references; add the alert step                                                                                  | structural, comprehension                                    |
| T2-R27 | Major    | §1, §12, §14     | Undefined PO, P17, D23, cross-task rules; contract ID clash                                             | Glossary; quote the rules; prefix contracts; split §14 row                                                              | comprehension, structural                                    |
| T2-R28 | Major    | T2-3             | Per-app wrappers can drift on enumeration-safe errors                                                   | Closed results plus a shared mapping contract test                                                                      | structural                                                   |
| T2-R29 | Major    | G7, §9           | SMS quota promised, not covered                                                                         | Add the SMS provider and alert, or drop SMS                                                                             | structural                                                   |
| T2-R30 | Major    | T2-4, §11        | Limit→kind table, reset and call-site switch missing                                                    | Add the table; `within({limit,value})` and `resetLimit`; name the step                                                  | comprehension, impl, codebase, zoom-out                      |
| T2-R31 | Minor    | §5.4             | `turbo.json` change is a no-op                                                                          | "No change needed"; explicit test env                                                                                   | zoom-out, design, codebase, impl                             |
| T2-R32 | Minor    | §6, §11          | Cookie claims wrong; test already exists                                                                | Test the moved cookie helpers; explain shared names                                                                     | codebase, impl, zoom-out                                     |
| T2-R33 | Minor    | §7, §11          | Import-graph test mechanism unspecified                                                                 | `fs` scan spec or ESLint override                                                                                       | impl, zoom-out                                               |
| T2-R34 | Minor    | §5.4, §11        | Partner wiring test redundant or wrong environment                                                      | Drop it or use the node environment                                                                                     | zoom-out, impl, codebase                                     |
| T2-R35 | Minor    | §10, §12         | Turnstile hostname and partner CSP missing                                                              | Manual step plus a T5 contract                                                                                          | design, impl                                                 |
| T2-R36 | Minor    | §5.4             | No partner production env guard                                                                         | Mirror `env-check.ts`                                                                                                   | codebase                                                     |
| T2-R37 | Minor    | §6               | Global sign-out and shared step-up state cross sites                                                    | Document or scope per site in T3                                                                                        | design                                                       |
| T2-R38 | Minor    | T2-5             | Shared `sendPerIp` spans both sites (NAT)                                                               | Per-site IP kind                                                                                                        | design                                                       |
| T2-R39 | Minor    | §7, §13          | Cleanup only via the web cron                                                                           | `pg_cron` primary plus a row-count alert                                                                                | design                                                       |
| T2-R40 | Minor    | whole doc        | Order, step checks, table format, missing alternatives, `admin.ts` use list                             | Restructure per R40                                                                                                     | structural                                                   |
