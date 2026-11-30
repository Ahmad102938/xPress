# Goldfish Review Report: T5 Partner site screens

**Target:** `/Users/masum/Desktop/acurexpress/docs/specs/partner-t5-screens.md` (whole document, §0 to §16)
**Mode:** BRAINSTORM (multiple lenses, one instance per lens)
**Date:** 2026-11-27

## Reviewer status

| Reviewer                       | Role                                  | Status    |
| ------------------------------ | ------------------------------------- | --------- |
| `egm-design`                   | Skeptical Architect Brainstormer      | completed |
| `egm-codebase-details`         | Codebase Accuracy Brainstormer        | completed |
| `egm-zoom-out`                 | Simplicity and Scope Brainstormer     | completed |
| `egm-comprehension`            | Naive Reader Brainstormer             | completed |
| `egm-implementation-readiness` | Implementation Readiness Brainstormer | completed |
| `egm-structural`               | Document Structure Brainstormer       | completed |
| `egm-inventive-catalyst`       | Inventive Catalyst Brainstormer       | completed |

**After deduplication:** 8 blockers, 24 majors, 20 minors.

**Severity rule:** when reviewers rated the same finding differently, the report keeps the highest rating that has evidence behind it. The lower ratings are listed under "Contradictions between reviewers".

**Spot checks:** the synthesizer checked two claims against the code itself:

- `packages/ui/src/messages/en.json:5` reads `"registered": "Registered Doctor"`.
- `apps/web/src/features/auth/components/reverify-dialog.tsx:18` reads "Google re-verify is not offered (Step 0 result)".

`packages/core/src/log.ts:97-103` also confirms that the logger drops any outcome that is not on its allow-list.

**Owner decisions:** no finding asks to reverse a project-owner decision from the GoldfishContext. Where a finding touches one (T5-1, the gating in two places, the authUi namespace), it is about how the decision is carried out.

---

## Blockers

### T5-R01 The proxy gate is undefined, expensive and breaks server actions

- **Reviewers:** design (major), implementation-readiness (blocker), inventive-catalyst (blocker), comprehension (major)
- **Section:** §4 Gate, §5 Proxy pipeline
- **Problem:**
  - §4 says "the proxy redirects using the same function". The five steps in §5 have no gate step.
  - The spec never says which client runs `my_partner_state()` in the proxy, or whether `touch_last_seen()` (a row lock, `select ... for update`) runs there.
  - It never says what happens when the remote call (RPC) fails. If the code reads the missing fields as false, everyone goes to `/signup/finish`.
  - The patient proxy (`apps/web/src/proxy.ts`) deliberately makes no database call.
  - The matcher covers server-action POSTs and prefetches, and `partialPrefetching: true` is set. Autosave POSTs would therefore run through the gate, and a redirect breaks the action's response.
  - Pages and actions repeat the same calls. One navigation can cost five or more round trips.
- **Proposed fix:**
  - Add an explicit gate step to §5. It runs `my_partner_state()` only, only on GET page loads of private routes. It skips requests that carry a `Next-Action` header, prefetch and RSC requests, `/api`, `/auth`, `/legal` and `/`. It never calls `touch_last_seen()`.
  - Add an `unavailable` gate state. The proxy lets the request through and the page shows a retry error, with no redirect.
  - Wrap `partnerGate()` in React `cache()`, so the layout, the page and the Suspense children share one call.
  - Call `touch_last_seen()` once per page render, never from autosave.
  - State a call budget, for example at most 1 RPC in the proxy and 1 per page render.
  - Tests: a `Next-Action` POST is never redirected; an RPC failure produces `unavailable`.

### T5-R02 The gate table has no order and creates dead ends

- **Reviewers:** structural (major), comprehension (major), implementation-readiness (blocker), inventive-catalyst (major), design (major), codebase-details (blocker)
- **Section:** §4 gate table
- **Problem:**
  - Rows overlap: "no application, onboarding closed" against "no application", and `needs_step_up` against "no profile".
  - `finish_partner_signup` raises `onboarding_closed` (migration lines 669-671, 720). A new user while onboarding is closed is sent to `/signup/finish`, which can only fail.
  - An approved partner whose Terms version changes is sent to the same page.
  - A draft user while onboarding is closed can still save, because the update policy (lines 458-463) does not check whether onboarding is open. But `start_partner_document` and `submit` refuse, and nothing tells the user why.
  - `create_partner_application` raises `signup_incomplete` (line 815), which is not handled.
  - No row covers a signed-in user on `/login` or `/signup`, or `needs_step_up` with an empty `next`.
  - Unused fields: `has_partner_role`, `recent_sign_in`, `agreement_current`, `listing_current`.
- **Proposed fix:**
  - Number the rules so they are evaluated top-down, first match wins.
  - Check "onboarding closed" before the finish-sign-up and draft rows. Show a paused notice on finish, start and draft pages, and make documents and Submit read-only while closed.
  - Add rows for a signed-in user on `/login` and `/signup` (go to the gate destination) and for an approved partner with stale Terms.
  - `/dashboard` requires both `approved` and `has_partner_role` (fail closed).
  - Say what happens to every field the gate does not use.
  - The core test asserts the table exactly.

### T5-R03 Google re-verify before submit is unsafe and contradicts AUTH.md

- **Reviewers:** codebase-details (blocker), design (major), zoom-out (major)
- **Section:** §6 "Re-verify before submit"
- **Problem:**
  - `reverify-dialog.tsx:18` and `docs/AUTH.md:70-71` record that Google re-verify is not offered (Step 0 result).
  - `exchangeGoogleCode` (`packages/db/src/auth/google.ts:35-49`) never checks that the same user came back, and never revokes the old session. It calls `markRecentAuth` for whoever signs in, so a Google round trip could switch the applicant to another account in the middle of a submit.
  - The Google path also needs redirect-and-resume machinery that the spec never describes.
- **Proposed fix:**
  - Use one path for every account: an email code to the account's own email. Google accounts have a confirmed Google email, as on the patient site.
  - Build that step from the moved `email-step`, `otp-step` and `turnstile-widget` leaves, wired to the partner's `sendReverifyCode` and `verifyReverifyCode`.
  - If a Google path is still wanted, it needs a same-user check and session revocation in the shared helper, with its own Step 0 check.

### T5-R04 Partner badge would read "Registered Doctor" for shops and clinics

- **Reviewers:** codebase-details (blocker)
- **Section:** §8 Dashboard
- **Problem:**
  - `RegisteredBadge` (`packages/ui/src/brand/verification-badge.tsx:30`) renders `badges.registered`, which is "Registered Doctor" (`packages/ui/src/messages/en.json:5`; checked).
  - For shops and clinics this is a false claim on screen, against the hard rule "never fabricate".
- **Proposed fix:**
  - Add a partner-neutral label as a prop or a new key, for example "Registered partner", with the per-type wording in `badges`.
  - Keep the plain grey outline.
  - Add a test that the badge never uses the Verified style.

### T5-R05 The partner sign-in action list is incomplete

- **Reviewers:** codebase-details (blocker), implementation-readiness (major)
- **Section:** §6 partner server actions
- **Problem:**
  - The gate sends `needs_step_up` users to `/login?step=step_up`, but §6 lists no step-up actions. The patient site has `completeStepUp`, `sendStepUpEmailOtp`, `verifyStepUpEmail` and `stepUpOptions` (`apps/web/src/features/auth/actions.ts:214-283`), plus `reverifyOptions` (line 492).
  - "The remembered method" for `finishPartnerSignup` comes from `sourceFor` (line 165) and `METHOD_COOKIE`. Both live only in `apps/web`, and the partner app cannot import them.
- **Proposed fix:**
  - Add a table of every exported partner action with its input, result and error keys: send/verify code, Google start, step-up (four actions), reverify (three), finish sign-up, sign out.
  - Move `sourceFor` into `@acurexpress/db/auth` instead of copying it.

### T5-R06 Partner log outcomes are silently dropped and lines cannot be traced to a request

- **Reviewers:** codebase-details (blocker), implementation-readiness (minor), design (minor)
- **Section:** §11 Logging
- **Problem:**
  - `createLogger` keeps only outcomes on its allow-list (`packages/core/src/log.ts:97,103`; checked). The following would all be dropped: `invalid_field:<column>`, `unknown`, `check_failed` and every `PARTNER_ERROR` key.
  - Log lines carry no `x-request-id`.
  - A browser upload that fails leaves only a `start` record, so drop-off cannot be measured.
  - There is no event for removing or discarding a document.
- **Proposed fix:**
  - Pass `outcomes: [...PARTNER_ERROR, "invalid_field", "unknown", "check_failed", "unavailable"]` to the logger.
  - Add the request id to every `partner.*` line.
  - Log `partner.upload` at start and `partner.finalize` with `upload_missing` or `upload_expired`.
  - Add `partner.discard`.
  - Use `count` for the number of missing items on `incomplete`.

### T5-R07 No Alternatives Considered and no Risks section

- **Reviewers:** structural (blocker), design (major), comprehension (note)
- **Section:** whole document (the feature-spec standard requires both; T2 §14/§17 and T3 §14/§19 have them)
- **Problem:**
  - §12 lists decisions but never names a rejected option.
  - No risks are recorded, although the spec has real ones:
    - loading package TypeScript from `next.config.ts`;
    - patient regressions from the two moves;
    - autosave across two tabs;
    - database writes on every gate call;
    - phone memory and HEIC limits;
    - `TODO_HCQ` values leaking into production;
    - the closed-onboarding experience;
    - what happens during an outage.
- **Proposed fix:**
  - Add "Alternatives considered", one row each with a concrete trade-off:
    - authUi against a deep message merge or per-app copies;
    - the gate in core against the gate in the app;
    - autosave against explicit saves;
    - re-encoding in the client against on the server;
    - proxy hints only against a database call in the proxy;
    - preview links made on click against made at render.
    - For T5-1, record what was rejected without reopening it.
  - Add "Risks and known limits", each risk with its mitigation and test.

### T5-R08 Shared `ErrorNotice` and the `authUi` key move force identical error text and are not specified

- **Reviewers:** codebase-details (blocker), design (minor), implementation-readiness (minor), inventive-catalyst (minor)
- **Section:** §6 Shared UI
- **Problem:**
  - `ErrorNotice` (`panel-ui.tsx:7,16`) reads the app's `auth.errors`. The patient `rate_limited` text is "Too many requests. Please wait a few minutes and try again." (`apps/web/src/i18n/messages/en.json:480`). §6 wants a different partner sentence.
  - Moving `errors` into `authUi` therefore changes one site's wording, which breaks "patient tests pass unchanged".
  - The spec does not list which keys move. The candidates are `auth.email`, `auth.otp`, `auth.phone`, `auth.pending`, `auth.stepUp`, `auth.errors` and the root keys `google-button` uses.
  - Keys shared with orchestrators that stay in `apps/web` (`finish-signup-step` uses `pending` and `errors`) are not addressed.
  - `packages/ui/package.json` has no `./auth` export.
- **Proposed fix:**
  - Decide one of two options:
    - leaves take an optional `messages` or `t` override for errors;
    - the partner site uses the patient wording.
  - List the keys that move and the keys that stay.
  - Make `authUi` own `pending` and `errors`.
  - Declare the `./auth` export.
  - Type `ErrorKey` from the package JSON.

---

## Majors

### T5-R09 The "Continue" button contradicts a static landing page

- **Reviewers:** comprehension, inventive-catalyst, design, implementation-readiness (major); codebase-details (minor)
- **Section:** §5, T5-2, G1
- **Problem:**
  - A static, indexable `/` cannot know whether the visitor is signed in.
  - `routeClass` returns `"home"` for `/`, and the partner class for `/` is undefined.
- **Proposed fix:**
  - `/` is class public and never reads cookies.
  - "Continue" (or "Login") is always a plain link to `/onboarding`, and the gate redirects from there. Signed-in visits to `/login` and `/signup` also go to the gate destination.
  - State that the static HTML is the same for everyone.

### T5-R10 Autosave is underspecified: ordering, lost saves, PAN/GSTIN resume, contract

- **Reviewers:** design, inventive-catalyst, implementation-readiness, comprehension (major); zoom-out (minor)
- **Section:** §7 Autosave
- **Problem:**
  - Saves from blur, "Save draft" and the debounce can overlap, and a response arriving out of order lets an older value overwrite a newer one.
  - A save still waiting in the debounce is lost on Continue or when the tab closes.
  - One `invalid_field` refusal fails the whole section save.
  - Two tabs overwrite each other.
  - Resume checks the saved row with zod, but `pan` and `gstin` can never be read back (only `*_last4` is exposed), so PAN always counts as incomplete.
  - Not stated:
    - whether saves go through a server action or the browser client;
    - the draft (partial) schemas;
    - "Continue";
    - errors other than `not_editable` (network, `onboarding_closed`, `rate_limited`);
    - how to edit a masked PAN (journey 6).
  - The single-page versus per-step layout is ambiguous.
- **Proposed fix:**
  - Write the `saveSection(id, section, values)` server action contract.
  - Add a draft schema per section where every field is optional.
  - Allow one save in flight per section, merging newer edits into the next save. Flush on Continue and on route change, and warn on `beforeunload`.
  - Optional: optimistic concurrency with `.eq("updated_at", loaded)` (`updated_at` is already in `PARTNER_APPLICATION_COLUMNS`).
  - Add a status line (saving / saved / error, per error kind).
  - Resume treats `pan_last4` and `gstin_last4` (GSTIN only when required) as proof the field was saved.
  - Describe how to replace PAN or GSTIN.
  - Send whole `type_details` objects (T3-C2).

### T5-R11 Upload pipeline: size check order, phone memory, PNG transparency, progress, contract

- **Reviewers:** design, implementation-readiness, comprehension (major); inventive-catalyst, codebase-details (minor)
- **Section:** §7 Documents, T5-4
- **Problem:**
  - "Over 5 MB refused before start" checks the raw file, which rejects most camera photos that would shrink below 5 MB.
  - Drawing a 12-50 MP photo onto a full canvas goes past the iOS Safari canvas limit (about 16.7 M px) and the memory of low-end Android phones.
  - Converting to JPEG flattens a transparent PNG logo.
  - A 2000 px long side can make certificate print hard to read.
  - The spec never says PDFs skip re-encoding.
  - `uploadToSignedUrl` has no progress callback, so the progress bar needs an XHR PUT.
  - Not defined:
    - the `startUpload` and `finalizeUpload` inputs, outputs and errors (`upload_expired`, `upload_missing`, `too_many_files`, `rate_limited`, `invalid_file`, `onboarding_closed`);
    - the remove action (`discard_partner_document(p_id, 'user')`);
    - what happens when `readFileHead` returns null.
  - "discard(…)" is not the real function name.
- **Proposed fix:**
  - Number the steps: type check, then re-encode images only, then the 5 MB check on the result.
  - Decode at reduced size with `createImageBitmap(file, {resizeWidth, resizeHeight})`, with staged downscaling as the fallback.
  - Keep PNG output for `logo` and for any PNG with alpha.
  - Set a longer long side for certificate types.
  - Set `accept="image/jpeg,image/png,application/pdf"` so iOS converts HEIC itself.
  - Choose the upload method.
  - Add an action contract table.

### T5-R12 Failed checks and retries permanently use up the 30-file limit

- **Reviewers:** inventive-catalyst (major)
- **Section:** §7 Documents flow
- **Problem:**
  - T4 counts discarded rows toward the lifetime limit of 30, and the only recovery is withdrawing.
  - Every `check_failed` discard, and every retry that calls `start` again after a network failure, uses a slot for good.
- **Proposed fix:**
  - Run the pure `detectFileType` in the browser on the first 16 bytes (`file.slice(0,16)`) before `startUpload`.
  - On an upload failure, retry `uploadToSignedUrl` with the same row and token (the link lasts 2 h, the pending window 3 h), then call `finalize`.
  - The server check stays authoritative.
  - Journey 3 needs a test-only way around the client check so the server rejection is still exercised.

### T5-R13 60-second preview links expire, and the CSP blocks thumbnails

- **Reviewers:** design, inventive-catalyst, implementation-readiness, codebase-details (major); comprehension (minor)
- **Section:** §7 Review, Documents; §5 CSP
- **Problem:**
  - `SIGNED_URL_TTL_SECONDS = 60` (`packages/db/src/storage.ts:13`), so links made at render are dead within a minute.
  - `img-src 'self' data: blob:` and `frame-src 'none'` (`apps/web/src/security/csp.ts:57,59`) block Supabase-origin previews.
- **Proposed fix:**
  - Create the link on click, through a server action or a `/api/partner/documents/[id]/preview` handler that calls `getUser()`, returns a 302 and sets `no-store` itself.
  - Open it in a new tab. Never put signed URLs in the HTML.
  - Fresh uploads use the in-memory `blob:` URL for their thumbnail.

### T5-R14 Private pages must render per request for the nonce CSP

- **Reviewers:** design (major)
- **Section:** §4, §5
- **Problem:**
  - Under `cacheComponents`, patient layouts use `instant = false` + `connection()` so that Next adds the nonce to its scripts.
  - T5 never requires this. A prerendered shell under a nonce CSP blocks its own scripts.
- **Proposed fix:**
  - The private route-group layout renders per request, as on the patient site.
  - Add an e2e check that the scripts carry the nonce.

### T5-R15 Two sources of truth for "recent sign-in"

- **Reviewers:** comprehension, inventive-catalyst (major)
- **Section:** §6, §7 Review
- **Problem:**
  - Submit is enabled by the `requireRecentAuth()` cookie, while `my_partner_state()` returns `recent_sign_in` (the database `session_is_recent`), which the spec calls authoritative.
  - The two can disagree.
  - "Google-only" is not defined, and the return path after Google re-authentication is not given.
- **Proposed fix:**
  - Enable Submit from `state.recent_sign_in`, with no cookie read on the partner site.
  - On `reauth_required`, show the email-code step (T5-R03).

### T5-R16 No list of allowed states per route and per action

- **Reviewers:** implementation-readiness, comprehension (major)
- **Section:** §4 `requirePartnerState(allowed)`, G5
- **Problem:**
  - Only `/dashboard` is given as an example.
  - Open questions:
    - Does `/onboarding/start` allow `rejected`?
    - What does `/signup/finish` allow?
    - What states does each action allow (create, save, startUpload, finalizeUpload, submit, withdraw, finishPartnerSignup)?
  - `requirePartnerState` is never related to `partnerGate()`.
- **Proposed fix:**
  - Add a table of route or action, allowed states and the redirect or error.
  - Core tests assert it.

### T5-R17 The partner security move rests on unproven assumptions and patient-only API

- **Reviewers:** codebase-details, implementation-readiness, comprehension (major); design, zoom-out, inventive-catalyst (minor)
- **Section:** §5, T5-1 (the move itself is approved; this is about how it is built)
- **Problem:**
  - `rewrite.ts` imports `next/server`, so the claim "only `process.env`" is false.
  - `apps/web/next.config.ts:4` imports `static-headers` by relative path. Loading package TypeScript from `next.config.ts` is not covered by `transpilePackages` and is unconfirmed.
  - Patient-only concepts would move with the code:
    - `routeClass` has the `"home"` class and `/home`;
    - `finalizeResponse` has `rewriteTo`;
    - `staticHeaders` hard-codes `geolocation=(self)`.
  - The partner private prefixes are never listed. A prefix match on `/signup` would class `/signup/finish` as public.
- **Proposed fix:**
  - Add a Step 0 check that `next build` loads the subpath from config in both apps, with a named fallback (a config-safe `.js` entry).
  - The shared `routeClass(path, privatePrefixes)` returns `public | private | auth`, and the patient wrapper maps `/` to `home`.
  - `staticHeaders` and `buildCsp` take per-site options.
  - List the partner prefixes exactly, most specific match first, with a test for `/signup` against `/signup/finish`.
  - Keep the subpath free of Supabase imports.

### T5-R18 Startup fingerprint log needs a runtime guard and logger changes

- **Reviewers:** codebase-details (major); design, implementation-readiness, comprehension, zoom-out (minor)
- **Section:** §5 "Server start", §11
- **Problem:**
  - `register()` runs in both the Node.js and edge runtimes, and the fingerprint helper uses `node:crypto`.
  - `hmacSecret` throws when `VERCEL=1` and the secret is unset (`packages/db/src/auth/rate-limit.ts:16`).
  - `auth.config` is not in `BASE_AUTH_EVENTS`.
  - A `fingerprint` field goes against the `log.ts:9` comment.
- **Proposed fix:**
  - Guard with `NEXT_RUNTIME === "nodejs"` and use a dynamic import.
  - Decide whether a missing secret fails the boot or is only logged.
  - List the event and field changes in core `log.ts`, with their tests.
  - Move the logging rules into §11.

### T5-R19 `?type=` cookie has no writer or options

- **Reviewers:** implementation-readiness (major); comprehension, inventive-catalyst (minor); zoom-out (alternative)
- **Section:** §4 `?type=`
- **Problem:**
  - Server components cannot set cookies.
  - The spec names no writer, gives no SameSite, Secure or httpOnly options, does not say whether the cookie survives the Google round trip, and does not say when it is cleared.
- **Proposed fix:**
  - Either the proxy sets it on `/signup` and `/login` after checking it against `PARTNER_TYPES`, with its options stated and cleared on create,
  - or drop the cookie and carry it as `next=/onboarding/start?type=clinic` (see C3).

### T5-R20 `safeReturnPath` has no allow-list argument today

- **Reviewers:** implementation-readiness (major); design, codebase-details (minor); zoom-out (alternative)
- **Section:** §4 Allowed `next` paths
- **Problem:**
  - The current signature is `safeReturnPath(input, locales)` (`packages/core/src/next-path.ts:57`).
  - The spec calls the allow-list argument "existing".
- **Proposed fix:**
  - Mark it as a change to core.
  - Give the signature, for example `allow?: (path) => boolean`, with a default so web callers are unchanged.
  - Give the matching rule: `/onboarding` or `/onboarding/...`, never `/onboardingX`.
  - Or leave core unchanged and check the prefixes in the partner app (C2).

### T5-R21 Split T5 into slices, each with its own build order and revert

- **Reviewers:** zoom-out, structural, implementation-readiness (major); implementation-readiness (minor, rollback)
- **Section:** whole spec, §15
- **Problem:**
  - One spec bundles a refactor of the patient site (the two moves) with partner plumbing and four product surfaces. A patient regression blocks every partner screen.
  - The claim "`git revert`, re-exports keep behaviour" only holds when the move PR is reverted as a whole.
- **Proposed fix:**
  - **T5a, extraction:** the security move, then the UI move with `authUi`, then the fingerprint line. Patient suites stay green.
  - **T5b, partner shell:** proxy, i18n, gate, sign-in, start, status and dashboard (journeys 1, 7, 8, 9).
  - **T5c, form and review:** journeys 2, 4, 5, 6.
  - **T5d, documents:** journey 3.
  - Landing can go anywhere.
  - Rollback is "revert in reverse order".

### T5-R22 No files-and-changes list

- **Reviewers:** structural, implementation-readiness (major); codebase-details (minor); implementation-readiness (minor, env)
- **Section:** missing (T3 §7 and T4 §6 have one)
- **Problem:** none of these are listed:
  - the `packages/ui` `./auth` export and the `packages/db` `./security` export;
  - the core logger and gate changes;
  - the web re-export shims;
  - the partner `[locale]` tree, `routing.ts`, `navigation.ts`, `instrumentation.ts` and `api/csp-report`;
  - the partner layout's current `messages={{}}`;
  - the existing `JoinCards` and `PartnerHeader` and the "A-CureXpress map" copy to modify or delete;
  - the `apps/partner/.env.example` update (`AUTH_METHODS`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `RATE_LIMIT_HMAC_SECRET`, `RECENT_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`);
  - the CLAUDE.md "Placeholder" row;
  - the `docs/AUTH.md` and `docs/DEPLOYMENT.md` updates.
- **Proposed fix:** add a table of files to create, modify and delete, grouped by packages, web, partner and docs.

### T5-R23 E2E setup cannot reuse the web helpers

- **Reviewers:** implementation-readiness (major); codebase-details (minor)
- **Section:** T5-6, §14
- **Problem:**
  - `apps/web/e2e-auth/local-db.ts` and `scripts/auth-e2e-env.sh` live in `apps/web`, and apps cannot import from each other.
  - Not stated:
    - the partner script name;
    - the Playwright config;
    - Mailpit (`MAILPIT_URL` is only on `test:e2e:auth`);
    - how `docs/dev-approve-partner.sql` is run;
    - whether the existing `pnpm test:e2e` smoke run on :3101 now needs Supabase env.
- **Proposed fix:**
  - Name the partner copies and the `test:e2e:auth` script, and declare its turbo env.
  - Keep the smoke e2e passing with no env.

### T5-R24 Test plan gaps and no goal-to-test map

- **Reviewers:** structural, implementation-readiness (major)
- **Section:** §14
- **Problem:** these have no tests:
  - G6, the partner proxy headers: no-store, noindex, nonce, the public CSP on `/` and `/legal`;
  - the partner route classes;
  - the gate inside the proxy;
  - G7, `/hi` routing;
  - G5, page and action gates rejecting the wrong state;
  - the csp-report route;
  - the fingerprint log;
  - the paused notice;
  - the HEIC message;
  - each upload error;
  - `reauth_required`;
  - `consent_version_mismatch`;
  - withdraw;
  - a rejected user starting again and hitting `rate_limited`;
  - highlights coming from the latest round only.

  Journey 3 also does not give the renamed file's extension. With `.png`, it fails at canvas decoding, not at the byte check.

- **Proposed fix:**
  - Add a goal-to-test table and the missing cases.
  - Use `.pdf` for the renamed HTML file.

### T5-R25 Contract and reference errors

- **Reviewers:** structural (major); codebase-details, comprehension (minor)
- **Section:** §0, §7, §9, T5-5
- **Problem:**
  - T3-C2 is claimed as fulfilled, but its column-list reads and whole-`type_details` saves are not covered.
  - The upload actions and re-encoding were handed over in T4 §4 Non-goals, which names `apps/partner/src/features/onboarding/`. T5 cites only §5.7 and never names the folder.
  - "T3 PO-54" and "T3 Q answer" do not exist in T3.
- **Proposed fix:**
  - Map each contract item to the T5 section that fulfils it.
  - Cite T4 §4 plus §5.7 and name the feature folder.
  - Link the real answer, or record it in T5 §16.

### T5-R26 The spec contradicts itself on earnings

- **Reviewers:** structural (major); comprehension (minor)
- **Section:** §3, §8, §9, §16 Q2
- **Problem:**
  - §3 lists earnings as a non-goal.
  - §9 promises "earnings statements", then says "no ... earnings".
  - §8 labels the card "Coming next", while Q2 fixes a different sentence.
- **Proposed fix:**
  - State the earnings card text once, using the Q2 sentence.
  - Decide whether "earnings statements" in the landing copy is allowed, and add it to the forbidden-words list if not.

### T5-R27 Review and submit: error handling and Submit enablement are inconsistent

- **Reviewers:** comprehension (major); codebase-details (minor)
- **Section:** §7 Review & submit, §14
- **Problem:**
  - §7 makes completeness the database's job (`incomplete`), but §14 tests that Submit is disabled until the document list is complete, which is a client check.
  - `incomplete` arrives as a JSON array sent as text (`to_jsonb(v_missing)::text`, line 891) and can contain `pending_uploads`, which is neither a section nor a document.
  - `consent_version_mismatch`, `onboarding_closed` and `not_editable` are not handled.
  - The listing consent reads as optional but is required.
- **Proposed fix:**
  - Say which check enables Submit: the consents client-side, completeness by the database.
  - Parse the JSON before calling `parseIncompleteKey`.
  - Show `pending_uploads` as its own message.
  - Map every submit error.
  - Mark the listing consent as required.

### T5-R28 Withdraw and "Start a new application" are underspecified

- **Reviewers:** comprehension (major)
- **Section:** §7 Withdraw, §8 rejected
- **Problem:**
  - Withdraw has no list of allowed statuses and no destination, and the spec never explains that withdrawn becomes `rejected` with `withdrawn=true`.
  - The rejected page's "Start a new application" calls `create_partner_application(p_type)` with no type. The gate does not let `rejected` users reach `/onboarding/start`.
- **Proposed fix:**
  - State the statuses that allow withdraw, where the user lands, and how a withdrawn application is shown.
  - Say whether "Start a new application" goes to `/onboarding/start` (and allow `rejected` there) or reuses the previous type.

### T5-R29 Re-verify UI must be built from the moved leaves

- **Reviewers:** zoom-out (minor); inventive-catalyst (minor); implementation-readiness (minor)
- **Section:** §6
- **Problem:** `reverify-dialog.tsx` imports `../actions`, so it is not a leaf and is not moved. The spec does not say what the partner's inline step is made of.
- **Proposed fix:** compose it from `email-step`, `otp-step` and `turnstile-widget`, with no new strings beyond a heading. Kept as a major because it closes T5-R03.

### T5-R30 Data sources missing for the dashboard and some section fields

- **Reviewers:** codebase-details, implementation-readiness (minor, raised together to major because the spec relies on them)
- **Section:** §7 Sections, §8
- **Problem:**
  - `my_partner_state` has no `full_name` and no `business_name`.
  - "Specialities (config list)" does not exist in core (`clinicDetailsSchema` accepts free strings).
  - The online-orders checkbox writes `requested_capabilities` with `online_medicine_orders`, but the spec never says so.
  - `DESCRIPTION_MIN_AT_SUBMIT` (20 characters) is not shown to the user.
  - Review items point at documents by document id, and flagged files are those with `review_state='needs_replacement'`.
- **Proposed fix:**
  - Name the dashboard select (`PARTNER_APPLICATION_SELECT`, a `profiles` select, `firstName` from core).
  - Add a specialities config or a free-text field.
  - Document the capability mapping and the minimum description length.
  - Highlight flagged files by `review_state`.

### T5-R31 Deploy dependencies missing: Turnstile hostnames and the Supabase redirect allow-list

- **Reviewers:** design (minor, kept as a major because staging breaks without it)
- **Section:** §15
- **Problem:** one Supabase project and one Turnstile site key serve both hosts.
- **Proposed fix:** note in §15 that the Turnstile widget lists both hostnames and that the Supabase redirect allow-list includes the partner `/auth/callback`.

### T5-R32 The logo appears in two places

- **Reviewers:** implementation-readiness (minor, raised because it changes the document count and journey 3)
- **Section:** §7
- **Problem:** the logo upload sits in the Business section, and `docTypesFor` also returns `logo` for the Documents page.
- **Proposed fix:** show it in one place only, and say whether the Documents page skips it.

---

## Minors

| Id     | Section  | Finding and fix                                                                                                                                                                                                                                                                                                                       | Reviewers                                 |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| T5-R33 | §1       | Undefined terms: P17, SEC-1, HCQ, `TODO_HCQ`, D9, DLT, T2-C/T3-C, T3-26, "launch gate", "UX check", "remembered method", "existing test-only helpers". Fix: add them to the glossary or link T2 §1 and T3 §1.                                                                                                                         | structural, comprehension                 |
| T5-R34 | whole    | Section order differs from T2 to T4 and §7 uses bold labels, so parts of it cannot be cited. Fix: numbered H3s and a Step 0 section (next.config loading, HEIC decoding, T4 Step 0 j carry-over), in the order Problem, Goals, Step 0, Decisions, Journeys, Design, Files, Tests, Deploy, Risks, Alternatives, Contracts, PO answers. | structural                                |
| T5-R35 | §7 to §9 | The `medicineSales` rule is stated three times. `{partner_review_working_days}` should use the field `review_working_days`. T5-5 repeats the §9 FAQ. Fix: one Flags subsection and the RPC field name.                                                                                                                                | structural                                |
| T5-R36 | missing  | No "Contracts for later tasks" section. Fix: add T5-C items covering admin reuse of `db/security` and `authUi`, and the scanner launch gate.                                                                                                                                                                                          | structural                                |
| T5-R37 | §5       | The csp-report text says both "its own limit kind" and "shared `cspReportPerIp`". Fix: pick shared. Move `parseViolations` and the size and type checks into the security subpath instead of copying the 80-line route.                                                                                                               | comprehension, zoom-out, codebase-details |
| T5-R38 | §4       | `/legal/[slug]` adds a route and never lists its slugs. Fix: reuse the patient `config/stub-pages.ts` pattern, or link the patient legal pages through config.                                                                                                                                                                        | zoom-out, comprehension                   |
| T5-R39 | §7       | The GSTIN "Check format" button repeats the inline zod validation. Fix: drop it and keep the caption.                                                                                                                                                                                                                                 | zoom-out                                  |
| T5-R40 | §7, §8   | The status timeline from `partner_decisions`, the remaining-count display and the `pending_expires_at` problems are extras. Fix: defer them, and show the cap only when start is refused.                                                                                                                                             | zoom-out                                  |
| T5-R41 | §13 j10  | The axe matrix is about 28 runs. Fix: run English on all pages at both widths, and Hindi on landing plus one onboarding page.                                                                                                                                                                                                         | zoom-out                                  |
| T5-R42 | §4       | `resolvePartnerDestination` has one consumer, so it belongs in `apps/partner/src/features/gate/` under CLAUDE.md's "promote when a second app needs it" rule. See C2.                                                                                                                                                                 | zoom-out                                  |
| T5-R43 | G7, §10  | Hindi covers "landing and onboarding labels" but the parity test needs every key. Fix: say what status, dashboard and error keys contain in `hi.json`, and whether `_meta` is also in `en.json`.                                                                                                                                      | comprehension                             |
| T5-R44 | §7       | "Congratulations! Your account is created" shows on every visit, including resume and `needs_changes`. Fix: show it on first entry only.                                                                                                                                                                                              | comprehension                             |
| T5-R45 | §9       | "Amber only for warnings" conflicts with §25, which uses amber for deals and highlight buttons. Fix: reword to match §25.                                                                                                                                                                                                             | codebase-details                          |
| T5-R46 | T5-6     | The e2e script name and how it relates to the existing partner `test:e2e` on :3101 are not given. Fix: name both (overlaps T5-R23).                                                                                                                                                                                                   | comprehension                             |
| T5-R47 | §11      | `auth.config` is not in the closed list. Fix: add it, or say that `auth.*` covers it.                                                                                                                                                                                                                                                 | comprehension, zoom-out                   |
| T5-R48 | §5, T5-1 | Readers expect `@acurexpress/db` to hold Supabase clients only. Fix: one sentence on why a separate `@acurexpress/security` package was rejected (feeds T5-R07).                                                                                                                                                                      | comprehension                             |
| T5-R49 | §7       | Re-encoding to JPEG at 0.85 and a 2000 px long side may make small print unreadable for reviewers. Fix: state a minimum resolution per document type (overlaps T5-R11).                                                                                                                                                               | inventive-catalyst, design                |
| T5-R50 | §7       | Autosave debounce on blur is unnecessary machinery. See C1; folded into T5-R10.                                                                                                                                                                                                                                                       | zoom-out                                  |
| T5-R51 | §9       | The forbidden-words list does not cover "earnings statements" or the existing "A-CureXpress map" copy. Fix: check the list against the current landing copy (overlaps T5-R26, T5-R22).                                                                                                                                                | codebase-details, structural              |
| T5-R52 | §6       | The partner rate-limit sentence differs from the patient one for no stated reason. Fix: use the patient wording unless HCQ asks otherwise (folded into T5-R08).                                                                                                                                                                       | design, codebase-details                  |

---

## Contradictions between reviewers

**C1. Autosave timing**

- zoom-out: drop the 1.5 s debounce; save on blur, Save draft and Continue, one request in flight.
- design, inventive-catalyst and implementation-readiness: keep frequent saves and add a queue, sequence numbers and `beforeunload`.
- Synthesis: both agree on one save in flight per section with merge-and-flush, and with no timer the race goes away. T5-R10 adopts this.

**C2. Where the gate logic and the allow-list live**

- The spec, implementation-readiness and design put `resolvePartnerDestination` in core and extend `safeReturnPath` with an optional allow-list.
- zoom-out keeps both in `apps/partner` and leaves `safeReturnPath` unchanged, citing CLAUDE.md's rule to promote only when a second app needs it.
- The owner has to choose.

**C3. Carrying `?type=`**

- implementation-readiness and inventive-catalyst keep the cookie and name the proxy as its writer.
- zoom-out drops the cookie and carries the type through `next=/onboarding/start?type=...`, which Google already round-trips.

**C4. Severity of the `authUi` error-text clash (T5-R08)**

- codebase-details: blocker, because it breaks "patient tests unchanged".
- design, implementation-readiness and inventive-catalyst: minor.
- The report keeps blocker, because it decides whether a fixed contract can be met.

**C5. How to fix Google re-verify (T5-R03)**

- zoom-out and design: send the email code to the Google account's own email, as AUTH.md does today.
- codebase-details: a Google-only applicant adds and verifies an email first.
- design, second option: a same-user check plus revocation in the Google callback.
- Synthesis: follow AUTH.md, which already sends the code to the Google email.

**C6. Document previews (T5-R13)**

- design: never put signed URLs in `<img>`; document any CSP change as a decision.
- implementation-readiness: either open previews in a new tab or add the Supabase origin to the private `img-src`.
- inventive-catalyst: use `blob:` thumbnails for fresh uploads.
- Synthesis: links made on click that open in a new tab, `blob:` for fresh uploads, no CSP change.

**C7. RPC failure in the proxy (T5-R01)**

- design: an explicit `unavailable` state, the page shows a retry error.
- implementation-readiness: fall through to the page gate.
- These fit together: the proxy lets the request through, and the page renders `unavailable`.

**C8. The `auth.config` log event**

- codebase-details and design: add it to `BASE_AUTH_EVENTS`.
- zoom-out: each app opts in, so the base list does not grow.
- Minor; the author decides.

**C9. Slicing shape (T5-R21)**

- zoom-out slices by product surface.
- structural and implementation-readiness give a phase order (security, UI, proxy and i18n, sign-in, onboarding, e2e).
- They fit together: the phases are the build order inside slices T5a and T5b.

---

## Findings table

| Id     | Severity | Section         | Finding                                                                                                               | Proposed fix                                                                                                                         | Reviewers                                                             |
| ------ | -------- | --------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| T5-R01 | blocker  | §4, §5          | Proxy gate undefined; runs on actions and prefetches; repeats DB calls; no failure path                               | Explicit GET-only gate step, skip `Next-Action`/prefetch, `unavailable` state, `cache()`, call budget, no `touch_last_seen` in proxy | design, impl-readiness, catalyst, comprehension                       |
| T5-R02 | blocker  | §4              | Gate table unordered; closed-onboarding dead ends; missing rows                                                       | Ordered rules, closed checked first, signed-in /login and stale-Terms rows, dashboard requires role                                  | structural, comprehension, impl-readiness, catalyst, design, codebase |
| T5-R03 | blocker  | §6              | Google re-verify unsafe (no same-user check) and contradicts AUTH.md                                                  | One email-code path for all accounts, from moved leaves                                                                              | codebase, design, zoom-out                                            |
| T5-R04 | blocker  | §8              | Registered badge says "Registered Doctor" for shops and clinics                                                       | Partner-neutral label, grey outline, never-Verified test                                                                             | codebase                                                              |
| T5-R05 | blocker  | §6              | Partner action list leaves out step-up, reverify and the consent source                                               | Full action table; move `sourceFor` into `db/auth`                                                                                   | codebase, impl-readiness                                              |
| T5-R06 | blocker  | §11             | Partner outcomes dropped by logger allow-list; no request id; upload drop-off invisible                               | Pass `outcomes`, add request id, log start/finalize/discard                                                                          | codebase, impl-readiness, design                                      |
| T5-R07 | blocker  | whole           | No Alternatives or Risks sections                                                                                     | Add both with concrete trade-offs and mitigations                                                                                    | structural, design, comprehension                                     |
| T5-R08 | blocker  | §6              | Shared `ErrorNotice` forces identical error text; key move and `./auth` export unspecified                            | Error override prop or shared wording; key list; declare export                                                                      | codebase, design, impl-readiness, catalyst                            |
| T5-R09 | major    | §5, T5-2        | "Continue" contradicts static landing; class of `/` undefined                                                         | Static plain link to `/onboarding`; gate redirects                                                                                   | comprehension, catalyst, design, impl-readiness, codebase             |
| T5-R10 | major    | §7              | Autosave races, lost saves, PAN/GSTIN resume, no contract                                                             | One save in flight, flush, draft schemas, `*_last4` resume, action contract                                                          | design, catalyst, impl-readiness, comprehension, zoom-out             |
| T5-R11 | major    | §7, T5-4        | Upload: size check order, phone memory, PNG alpha, progress, contract                                                 | Re-encode then 5 MB check, `createImageBitmap` resize, keep PNG for logo, action table                                               | design, impl-readiness, comprehension, catalyst, codebase             |
| T5-R12 | major    | §7              | Failed checks and retries burn the 30-file limit                                                                      | Client `detectFileType` before start; retry same token                                                                               | catalyst                                                              |
| T5-R13 | major    | §7, §5          | 60 s previews expire; CSP blocks thumbnails                                                                           | Link made on click, new tab; `blob:` for fresh uploads                                                                               | design, catalyst, impl-readiness, codebase, comprehension             |
| T5-R14 | major    | §4, §5          | Private pages not required to render per request for nonce                                                            | `instant=false` + `connection()` in private layout; e2e nonce check                                                                  | design                                                                |
| T5-R15 | major    | §6, §7          | Two recent-sign-in sources (cookie and DB)                                                                            | Use `state.recent_sign_in` only                                                                                                      | comprehension, catalyst                                               |
| T5-R16 | major    | §4, G5          | No allowed-states table per route and action                                                                          | Add table; core tests assert it                                                                                                      | impl-readiness, comprehension                                         |
| T5-R17 | major    | §5, T5-1        | Security move: `next/server` import, config TS loading, patient-only API, prefixes unlisted                           | Step 0 build check, per-site options, partner prefixes listed, most-specific match                                                   | codebase, impl-readiness, comprehension, design, zoom-out, catalyst   |
| T5-R18 | major    | §5, §11         | Fingerprint log needs Node.js runtime guard and logger changes                                                        | `NEXT_RUNTIME` guard, dynamic import, list event and field                                                                           | codebase, design, impl-readiness, comprehension, zoom-out             |
| T5-R19 | major    | §4              | `?type=` cookie has no writer or options                                                                              | Proxy writes it with options, or carry it in `next`                                                                                  | impl-readiness, comprehension, catalyst, zoom-out                     |
| T5-R20 | major    | §4              | `safeReturnPath` allow-list argument does not exist                                                                   | New signature with default, or keep check in app                                                                                     | impl-readiness, design, codebase, zoom-out                            |
| T5-R21 | major    | whole, §15      | One spec bundles patient refactor and partner product; rollback claim too broad                                       | Slices T5a to T5d with ordered steps; revert in reverse order                                                                        | zoom-out, structural, impl-readiness                                  |
| T5-R22 | major    | missing         | No files-and-changes list (exports, shims, partner tree, .env.example, docs)                                          | Create/modify/delete table by workspace                                                                                              | structural, impl-readiness, codebase                                  |
| T5-R23 | major    | T5-6, §14       | Partner e2e cannot import web helpers; env and script unstated                                                        | Partner copies, named script and turbo env; smoke e2e with no env                                                                    | impl-readiness, codebase                                              |
| T5-R24 | major    | §14             | Test gaps (headers, routing, gates, errors) and no goal-to-test map                                                   | Goal-to-test table and missing cases; `.pdf` in journey 3                                                                            | structural, impl-readiness                                            |
| T5-R25 | major    | §0, §7, T5-5    | T3-C2 partly covered; wrong T4 section; PO-54 does not exist                                                          | Map contracts to sections; cite T4 §4; fix references                                                                                | structural, codebase, comprehension                                   |
| T5-R26 | major    | §3, §8, §9, §16 | Earnings contradicted across sections                                                                                 | Single card text from Q2; settle landing wording                                                                                     | structural, comprehension                                             |
| T5-R27 | major    | §7, §14         | Submit enablement inconsistent; `incomplete` is JSON text; errors unmapped                                            | Define enablement, parse JSON, map errors, mark listing required                                                                     | comprehension, codebase                                               |
| T5-R28 | major    | §7, §8          | Withdraw and "Start a new application" underspecified                                                                 | Allowed statuses, destination, type source, gate row                                                                                 | comprehension                                                         |
| T5-R29 | major    | §6              | Partner re-verify UI composition unstated                                                                             | Build from moved leaves, no new component                                                                                            | zoom-out, catalyst, impl-readiness                                    |
| T5-R30 | major    | §7, §8          | Dashboard name and business have no source; specialities list missing; capability mapping and minimum length unstated | Name selects and configs; document mappings                                                                                          | codebase, impl-readiness                                              |
| T5-R31 | major    | §15             | Turnstile hostnames and Supabase redirect allow-list not in deploy steps                                              | Add both to §15                                                                                                                      | design                                                                |
| T5-R32 | major    | §7              | Logo listed in both Business section and Documents                                                                    | One place only                                                                                                                       | impl-readiness                                                        |
| T5-R33 | minor    | §1              | Undefined terms                                                                                                       | Glossary or links                                                                                                                    | structural, comprehension                                             |
| T5-R34 | minor    | whole           | Section order and headings unlike T2-T4; no Step 0                                                                    | Reorder, numbered H3s, Step 0                                                                                                        | structural                                                            |
| T5-R35 | minor    | §7-§9           | Flags repeated; wrong RPC field name                                                                                  | Flags subsection; `review_working_days`                                                                                              | structural                                                            |
| T5-R36 | minor    | missing         | No contracts for later tasks                                                                                          | Add T5-C items                                                                                                                       | structural                                                            |
| T5-R37 | minor    | §5              | csp-report limit text contradicts itself; route copied                                                                | Shared limit; share `parseViolations`                                                                                                | comprehension, zoom-out, codebase                                     |
| T5-R38 | minor    | §4              | `/legal/[slug]` new route, slugs unlisted                                                                             | Reuse stub-pages pattern or link                                                                                                     | zoom-out, comprehension                                               |
| T5-R39 | minor    | §7              | GSTIN "Check format" button is redundant                                                                              | Drop it, keep caption                                                                                                                | zoom-out                                                              |
| T5-R40 | minor    | §7, §8          | Timeline, counts, expiry UI are extras                                                                                | Defer                                                                                                                                | zoom-out                                                              |
| T5-R41 | minor    | §13             | Axe matrix too large                                                                                                  | English everywhere; Hindi on two pages                                                                                               | zoom-out                                                              |
| T5-R42 | minor    | §4              | Partner gate in core has one consumer                                                                                 | Keep in partner app (C2)                                                                                                             | zoom-out                                                              |
| T5-R43 | minor    | G7, §10         | Hindi scope against parity test unclear                                                                               | State hi.json contents and `_meta` placement                                                                                         | comprehension                                                         |
| T5-R44 | minor    | §7              | Welcome header on every visit                                                                                         | First entry only                                                                                                                     | comprehension                                                         |
| T5-R45 | minor    | §9              | "Amber only for warnings" conflicts with §25                                                                          | Reword                                                                                                                               | codebase                                                              |
| T5-R46 | minor    | T5-6            | e2e script name unstated                                                                                              | Name it                                                                                                                              | comprehension                                                         |
| T5-R47 | minor    | §11             | `auth.config` not in closed list                                                                                      | Add it or note `auth.*`                                                                                                              | comprehension, zoom-out                                               |
| T5-R48 | minor    | §5, T5-1        | Reason for `db/security` over a new package thin                                                                      | One sentence, in Alternatives                                                                                                        | comprehension                                                         |
| T5-R49 | minor    | §7              | Resolution may be too low for certificates                                                                            | Per-type minimum resolution                                                                                                          | catalyst, design                                                      |
| T5-R50 | minor    | §7              | Debounce on blur unnecessary                                                                                          | Folded into T5-R10                                                                                                                   | zoom-out                                                              |
| T5-R51 | minor    | §9              | Forbidden-words list does not cover current copy                                                                      | Check against existing landing copy                                                                                                  | codebase, structural                                                  |
| T5-R52 | minor    | §6              | Partner rate-limit sentence differs for no reason                                                                     | Use patient wording (T5-R08)                                                                                                         | design, codebase                                                      |
