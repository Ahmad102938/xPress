# T5: Partner site screens

* **Author:** Ahmad102938
* **Date:** 2026-11-27 (revision 2, after review round 1)
* **Status:** APPROVED by the project owner, 2026-11-27. Built in slices 5a–5e.
* **Depends on:** T1–T4 (built locally). **Schema:** none.
* **Review:** round 1 found 8 blockers, 24 majors and 20 minors (`t5_goldfish_review.md`, repo root,
  not for commit). §18 shows how each is handled.

---

## 0. Where T5 sits, and its slices

| Task | Spec | Status |
|---|---|---|
| T1–T4 | `docs/specs/partner-t1…t4-*.md` | Built locally (pgTAP 01–09 green; web e2e-auth 56/56) |
| **T5** | this file | Draft |
| SEC-1 | not written | Before production launch |

T5 is built in five slices. Each one leaves every suite green and can be reverted alone:

| Slice | Content | Patient-site risk |
|---|---|---|
| **5a** | Move the CSP and header helpers to `@acurexpress/db/security`, and the leaf sign-in UI to `@acurexpress/ui/auth`; move `sourceFor`; add the partner return-path allow-list in core | Yes: patient regression is the acceptance bar |
| **5b** | Partner routing (en/hi), proxy, gate, sign-in pages, Finish sign-up, instrumentation | No |
| **5c** | `/onboarding/start` and the sectioned form with autosave | No |
| **5d** | Documents (uploads) | No |
| **5e** | Review & submit, status pages, dashboard, landing page, SEO | No |

Contracts fulfilled:
- T2-C4: the UI move;
- T2-C5: the partner proxy and gate;
- T3-C2: explicit columns, `RETURNING id`, error mapping, logging refusals (all of it, §11);
- T2-14: the fingerprint;
- T4 §5.5 and §5.7: the document functions and helpers.

## 1. Glossary

| Term | Meaning |
|---|---|
| **project owner** | The project lead who approves this spec. |
| **visitor** | Anyone not signed in on the partner site. |
| **applicant** | A signed-in partner-site user, with or without an application yet. |
| **partner** | An applicant whose application is `approved` **and** who holds the `partner` role. |
| **gate state** | The result of `partnerGate()`: `getUser()` plus `my_partner_state()` (T3), or `unavailable` when either call fails. |
| **destination** | Where `resolvePartnerDestination(gateState)` sends the user (§4). |
| **orchestrator** | A component that sequences sign-in steps and calls server actions. Each site has its own. |
| **leaf component** | A sign-in step with no routing and no server-action import. |

## 2. Problem

`apps/partner` is a placeholder: a landing stub, a login stub, English only, no proxy, no security
headers. T1–T4 built the database and shared server code. T5 builds what visitors and applicants
use, without changing patient-site behaviour.

## 3. Goals and non-goals

**Goals**

| # | Goal |
|---|---|
| G1 | A static, indexable landing page with copy from config and no forbidden claims. |
| G2 | Sign-up and login pages: Google, then email; phone built but hidden until `AUTH_METHODS` includes `phone`. `?type=` is carried through. Partner Finish sign-up asks for name and Terms only. |
| G3 | Registration: type choice, the sectioned form with autosave, documents, review and submit. |
| G4 | Status pages for every status; a dashboard for partners. |
| G5 | Gating in `proxy.ts` **and** again on every page and in every action, with `getUser()` on the server. |
| G6 | Security headers as on the patient site: nonce CSP, `private, no-store`, `noindex` on authenticated pages. |
| G7 | English complete; Hindi for the landing and onboarding labels (flagged "needs native review"); `/hi/...` routing. |
| G8 | Unit, component, axe and Playwright journey tests against the local stack. |

**Non-goals:**
- the admin review UI, payouts, fees, roster, schedules, inventory, real earnings, the Verified
  badge, payments;
- any map, Maps loader or lat/lng (project-owner decision);
- assisted onboarding;
- `/auth/confirm`: all email flows use codes, never links.

## 4. Routes, gate states, and what each page and action allows

Locales: `localePrefix: "as-needed"`, as on the patient site. `/auth/*` is not prefixed.

| Route | Class | Allowed gate states (else redirect to the destination) |
|---|---|---|
| `/` | public (static, indexable) | any; links go to `/signup` and `/login` |
| `/signup`, `/login` | public, `noindex` | signed out; a signed-in user is redirected to their destination |
| `/legal/[slug]` | public, `noindex` | any |
| `/auth/callback` | auth | (route handler) |
| `/signup/finish` | private | signed in, needs profile or Terms, onboarding open |
| `/onboarding/start` | private | no active application (none, or the latest is rejected) |
| `/onboarding`, `/onboarding/documents`, `/onboarding/review` | private | `draft`, `needs_changes` |
| `/onboarding/status` | private | `submitted`, `under_review`, `rejected`, `suspended` |
| `/dashboard` | private | `approved` **and** `has_partner_role` |

**Gate states and destination.** Rules are read **top to bottom, and the first match wins**
(R02). `resolvePartnerDestination` is a pure function in `@acurexpress/core`, tested for every row:

| # | Condition | Destination |
|---|---|---|
| 1 | `unavailable` (an RPC failed) | the error page ("We couldn't load your account. Try again."), no redirect loop |
| 2 | no user | `/login?next=<path>` for a private path; otherwise stay |
| 3 | `needs_step_up` | `/login?step=step_up&next=<path>` |
| 4 | no account profile or no current Terms, and onboarding **closed** | `/paused` ("Partner registrations are paused. Please check back later.") |
| 5 | no account profile or no current Terms | `/signup/finish` |
| 6 | no application, or the latest is `rejected`, and onboarding closed | `/paused` |
| 7 | no application | `/onboarding/start` |
| 8 | `draft`, `needs_changes` | `/onboarding` (a closed-onboarding banner shows when closed: saves still work, upload and submit are disabled, and the reason is shown) |
| 9 | `submitted`, `under_review`, `rejected`, `suspended` | `/onboarding/status` (rejected also offers "Start a new application" when onboarding is open) |
| 10 | `approved` and `has_partner_role` | `/dashboard` |
| 11 | `approved` without the role (only during the restore race) | `/onboarding/status` |

`/paused` is a public, `noindex` page.

**Where the gate runs (R01):**
- **Pages and actions:** `partnerGate()` is wrapped in React `cache()`, so a render or an action
  makes at most one `getUser()` and one `my_partner_state()` call. Each page calls
  `requirePartnerState(allowed)` inside its `<Suspense>`. Each action calls `requireActionState(allowed)`
  first and returns `not_allowed` instead of redirecting. `touch_last_seen()` runs only here
  (pages), never in the proxy.
- **Proxy:** only for GET document requests to a private path. It skips requests with a
  `Next-Action` header, `next-router-prefetch` or `purpose: prefetch`, and `/auth/*`. It calls the
  same cached gate and redirects to the destination when the page isn't allowed. If the gate is
  `unavailable`, the proxy lets the request through and the page shows its error state (a fail-safe
  render, never an open door: the page checks again).

**Return paths (R30):** a new pure `safePartnerReturnPath(path)` in core keeps only
`/signup/finish`, `/onboarding`, `/onboarding/start`, `/onboarding/documents`, `/onboarding/review`,
`/onboarding/status` and `/dashboard`, each optionally prefixed with `/hi`. `/onboarding/start` may
carry `?type=<partner type>`; any other query is dropped. Anything else becomes `/`.

**`?type=` (R29):** carried in `next`, not a cookie. The landing card links to
`/signup?next=%2Fonboarding%2Fstart%3Ftype%3Dclinic`; after sign-in the user lands on
`/onboarding/start?type=clinic`, which preselects the card. The value is checked against
`PARTNER_TYPES`.

## 5. Proxy and security headers

**Move (slice 5a, project-owner decision Q1):** `csp.ts`, `static-headers.ts`, `rewrite.ts` and
`route-class.ts` move from `apps/web/src/security/` into `packages/db/src/security/`, exported as
`@acurexpress/db/security`.
- Patient-only behaviour becomes options: `routeClass(path, locales, { privatePrefixes,
  homeRewrite })`, and the Permissions-Policy geolocation flag. `apps/web/src/security/*.ts`
  re-export with the patient values, so its tests and imports keep working.
- **Step 0 for 5a:** `next.config.ts` imports `staticHeaders` from the package as TypeScript source.
  If Next's config loader can't load it (R22), those two files ship as plain `.mjs` with JSDoc
  types in the same subpath. The result is recorded here before 5b.

**Partner private prefixes:** `/signup/finish`, `/onboarding`, `/dashboard`.

**`apps/partner/src/proxy.ts`:**
1. next-intl (skipped for `/auth/*`);
2. `updateSessionWithClaims`;
3. the route class;
4. the gate for private GET documents (§4);
5. a request id (UUID) on every request, and a nonce for private pages;
6. headers: private pages get the nonce CSP, `Cache-Control: private, no-store` and
   `X-Robots-Tag: noindex`; everything else gets the public CSP. The landing page and `/paused`
   are public.

**Private pages render per request (R10):** the private route group's layout sets
`export const instant = false` and calls `await connection()`, as the patient site does, so the
nonce CSP matches each response. The landing page stays static (no gate, no session read). A
signed-in visitor on the landing page sees the same static links, which take them to their
destination through the pages.

`next.config.ts` adds `staticHeaders()` and the partner CSP report route `/api/csp-report` (the
patient route's logic, the `cspReportPerIp` limit). Previews open as signed links in a new tab, so
the CSP needs no Supabase `img-src` (R27).

**Fingerprint (T2-14, R23):** `apps/partner/src/instrumentation.ts` (and the patient site's) runs
`register()` only when `process.env.NEXT_RUNTIME === "nodejs"`, and logs `auth.config` with a
`fingerprint` field. Both are added to the shared logger: `auth.config` in `BASE_AUTH_EVENTS`, and
`fingerprint` as a field allowing only `^[0-9a-f]{8}$`.

## 6. Sign-in

**UI move (slice 5a, T2-C4):** `google-button`, `email-step`, `phone-step`, `otp-step`, `panel-ui`,
`step-up-step` and `turnstile-widget` move to `packages/ui/src/auth/`.
- `@acurexpress/ui` gains the export `"./auth": "./src/auth/index.ts"`.
- Their strings move under the new namespace **`authUi`**. The exact key list is written in the 5a
  PR (every `t()` key those seven files use); a parity test checks EN and HI.
- **Error wording stays per site (R08):** `ErrorNotice` takes `messages: Record<ErrorKey, string>`
  from the orchestrator instead of reading app messages. The patient site passes its current strings
  unchanged, so patient tests and e2e text assertions don't change. The partner site passes its own.
- `panel-ui.tsx` no longer imports the app's message file.

**Partner actions** (`apps/partner/src/features/auth/actions.ts`), all `site: "partner"`, thin
wrappers over `@acurexpress/db/auth`:

| Action | Shared function | Notes |
|---|---|---|
| `sendEmailCode`, `sendPhoneCode` | `sendSignInCode` | phone only when enabled |
| `verifyCode` | `verifySignInCode` | then the partner gate |
| `startGoogle` | `startGoogleSignIn` | partner `siteUrl`, `safePartnerReturnPath` |
| (`/auth/callback`) | `exchangeGoogleCode` | then the gate; step-up for Google via `complete_step_up` |
| `sendStepUpCode`, `verifyStepUpCode`, `completeStepUp` | shared step-up | the `/login?step=step_up` screen |
| `sendReverifyCode`, `verifyReverifyCode` | `sendReverifyCode` / `verifyReverifyCode` | before submit (below) |
| `finishPartnerSignup` | RPC `finish_partner_signup` | source from `sourceFor`, which moves to `@acurexpress/db/auth` (R05) |
| `signOut` | `endLocalSession` | partner cookies |

**Pages:** full-page split layout, with the form on the left and a benefit panel on the right on
desktop, stacked on mobile.
- Button order: Google, email, phone (hidden unless enabled).
- Copy includes "Your partner account is separate from patient records."
- No message tells new from existing accounts.
- Finish sign-up asks for name, 18+ and Terms only.

**Re-verify before submit (R03):** one path for everyone. A code goes to the account's **own
confirmed email** (`sendReverifyCode`, channel `email`), entered in an inline step built from the
moved `OtpStep`. The shared function checks that the session belongs to the same user (`mismatch`
otherwise). Google re-authentication is not used: the exchange doesn't prove the same user came
back. **Recent sign-in comes from the database only (R11):** the review page reads
`my_partner_state().recent_sign_in`. A re-verify creates a new session, so it becomes true.
`submit` checks it again.

## 7. Registration

**Layout:** a top bar (logo, Help, avatar menu with Sign out); the page header with an icon,
"Congratulations! Your account is created. Let's get started" and "Fill the details for Business
Registration"; a white card with section rows (title and help on the left, fields on the right,
stacked on mobile).
- Required fields have a red asterisk plus visually hidden "required" text, under the note "All
  fields marked with * are required".
- The stepper reads Account (done), Business details, Documents, Review & submit.
- A sticky footer holds "Save draft" and "Continue".

**`/onboarding/start`:** three cards. The chosen card calls `create_partner_application(type)`.
Messages for `already_active`, `rate_limited` and `onboarding_closed`.

**Sections** (`PARTNER_SECTIONS`):

| Section | Fields |
|---|---|
| Tell us about your business | business name*, website, description* with a 0/500 counter ("shown to patients on your profile once approved"). The logo is uploaded **only** on the Documents step; this section links there (R44). |
| GSTIN | input and "Check format" (format and checksum); required only when `partner_gstin_required_<type>` = 1; caption "Format check only. HCQ verifies this during review." |
| PAN* | input `AAAAA9999A`; once saved it shows `XXXXXX` plus `pan_last4` and a "Change" button |
| Business address* | line 1*, line 2, landmark, city*, state* (36 codes), pincode* |
| Contact* | contact person, designation, business mobile (+91), business email |
| Type details | as in the T3 key table. Online medicine orders appear only when the `medicineSales` flag is on. Clinic "I am not the owner" sets `applicant_is_owner = false` (the Documents step then requires the authorisation letter). |

**Autosave (R12):**
- One save queue per section. The next save waits for the current one, so the newest values are
  always the last written; a superseded pending save is dropped.
- Saves happen on section blur and on "Save draft", debounced 1.5 s.
- Each save writes only that section's columns with `update(...).eq("id").select("id")`. No row
  returned means `not_editable`, and the page reloads into the status page.
- Leaving the page with an unsaved change shows the browser's "unsaved changes" prompt.

**Resume (R13):** the form opens at the first incomplete section, computed from the saved row with
the core zod schemas. **PAN counts as filled when `pan_last4` is set; GSTIN when `gstin_last4` is
set**, because the full values are never readable.

**`needs_changes`:**
- A banner shows `decision_reason`.
- Sections and documents in the latest round's review items are highlighted with their
  `partner_note`.
- Flagged documents show "Replace this file".

**Errors:** `invalid_field:<column>` maps to that field's message. PAN and GSTIN values are never
echoed back.

## 8. Documents (slice 5d)

One card per doc type (`docTypesFor`, required ones from `requiredDocTypes`), each marked required
or "Optional". Every card has drag and drop, a camera option on mobile, a progress bar, and
replace/remove while editable. Each card shows the remaining counts from the public cap settings.

**Client preparation (R14–R16):**

> **Superseded for images on 2026-12-25 (owner answer Q3, §20).** The image rules below were the
> original T5 behaviour. Images now follow two profiles: legal and verification documents are kept
> original, and display images are compressed. See §20 Q3. PDFs and the 5 MB check are unchanged.

- **Images (original T5 rules, superseded):**
  - decoded with `createImageBitmap(file, { resizeWidth/resizeHeight })`, so the browser
    downscales during decode, capping memory, to at most 2000 px on the long side;
  - **JPEG** inputs, and HEIC where the browser decodes it, are re-encoded as JPEG at 0.85, which
    strips EXIF;
  - **PNG** inputs stay PNG, which keeps transparency for logos, re-encoded through the canvas to
    strip metadata;
  - if decoding fails, the user sees "This photo format isn't supported. Choose JPG, PNG or PDF."
- **PDFs** are not changed.
- **The 5 MB check runs on the prepared file,** before `start`.

**Action contract (R17):**

| Action | Input | Output |
|---|---|---|
| `startUpload` | `{ applicationId, docType, mime, size }` | `{ ok: true, documentId, path, token, expiresAt }` or `{ ok: false, error }` |
| `finalizeUpload` | `{ documentId }` | `{ ok: true }` or `{ ok: false, error }` |
| `discardDocument` | `{ documentId }` | `{ ok: true }` or `{ ok: false, error }` |
| `previewDocument` | `{ documentId }` | `{ ok: true, url }` (60 s signed URL, created on click) or `{ ok: false, error }` |

- `startUpload`: zod, then `requireActionState(['draft','needs_changes'])`, then
  `start_partner_document`, then `createPartnerUploadUrl`.
- The browser runs `uploadToSignedUrl(path, token, file, { contentType: mime, upsert: false })`.
- `finalizeUpload`: `readFileHead`, then `detectFileType`. A mismatch gives
  `discard_partner_document(id, 'check_failed')` and `{ ok: false, error: "invalid_file" }`;
  otherwise `finalize_partner_document`.
- **Retries:**
  - a network failure during upload retries the same document id (no new row) until its pending
    time runs out;
  - `finalize` retries are harmless (idempotent in T4).

  So the 30-row total is used only by genuinely new files (R18). The cards show the remaining total.
- **Preview (R19):** the signed URL is made when the user clicks, then opened in a new tab.

## 9. Review & submit, status, dashboard (slice 5e)

**Review & submit:**
- A summary with an Edit link per section, PAN masked, and documents by type with Preview.
- Two checkboxes: the partner agreement (version shown, link to the TODO_HCQ text) and "List my
  business on A-CureXpress after approval" (version shown). The versions come from
  `LEGAL_VERSIONS`, the same values displayed and sent.
- If `recent_sign_in` is false, the inline email re-verify (§6) runs before Submit is enabled.
- Submit sends `submit_partner_application(id, agreementVersion, listingVersion)`.

Errors (R37):

| Error | UI |
|---|---|
| `incomplete` | the detail is parsed (`parseIncompleteKey`) into links to the sections and documents |
| `reauth_required` | the re-verify step |
| `consent_version_mismatch` | "The terms were updated. Please read and accept them again." and the page reloads |
| `onboarding_closed` | the paused banner |
| `not_editable` | reload to the status page |
| other | the generic retry message |

Submit is disabled while sending, and a double submit is harmless.

**Withdraw:** a secondary button. Its confirmation step names the business, then calls
`withdraw_partner_application`, which leads to `/onboarding/start`.

**`/onboarding/status`:**

| Status | Content |
|---|---|
| `submitted`, `under_review` | a timeline from `partner_decisions` (date and status), and "HCQ usually reviews applications within {partner_review_working_days} working days" (live setting) |
| `rejected` | the reason (none when withdrawn), the support contact, and "Start a new application" (`create_partner_application`; `rate_limited` and `onboarding_closed` messages) |
| `suspended` | the reason and the support contact; no new application |

**`/dashboard`:**
- a greeting from the first name of `profiles.full_name` (own row), plus the business name and type
  (`PARTNER_APPLICATION_COLUMNS` read of the approved application);
- a **"Registered partner" badge:** a new partner-neutral variant of the existing grey-outline
  Registered style, with no shield (R04). A test checks it never shares the Verified class or icon;
- cards labelled "Coming next": Profile, Appointments (plus Orders only when `medicineSales` is on),
  and **Earnings: "Your earnings will show here once you start receiving orders and
  appointments."** (project-owner answer Q2; no numbers, no dates).

## 10. Landing page (slice 5e)

Copy lives in `apps/partner/src/config/landing.ts` (message keys) and the messages files.
1. **Header:** "A-CureXpress Partners", EN/हिंदी toggle, Login, "Register your business".
2. **Hero:** a headline about reaching nearby patients and being listed on A-CureXpress; Get
   started (primary) and Login (outline); an illustrative card mock with no real people or names.
3. **Who can join:** three cards with three bullets each, each linking to
   `/signup?next=/onboarding/start?type=<type>` (encoded).
4. **How it works:** four steps.
5. **What you will need:** from `requiredDocTypes` and `PARTNER_DOC_TYPES`, including "ID proof (PAN
   card, voter ID or passport)".
6. **What you get:** appointments, medicine orders (shops; only when `medicineSales` is on), a
   partner dashboard, earnings statements. No percentages, fees, earnings or settlement timelines.
7. **FAQ:** review time as static text from `config/company.ts` (project-owner decision; signed-out
   pages don't read the database); documents are private; more than one business: not yet; contact
   (TODO_HCQ).
8. **Footer:** legal placeholders and the support contact. `TODO_HCQ` values are hidden in
   production.

**SEO:** metadata, Open Graph tags and a canonical URL from `NEXT_PUBLIC_SITE_URL`; `robots.ts`
allows only `/` and `/hi`; `sitemap.ts` lists only those two.

**Forbidden-words test:** it fails if landing copy (EN and HI `landing.*`, plus `config/landing.ts`)
contains: guaranteed, 100%, assured income, earn ₹, ISO, NABH, certified by, number-one, best,
lakh patients, discount.

Tokens are the patient site's, with no purple; amber is for warnings only. Mobile first at 360 px,
targets at least 44 px, visible focus, no meaning by colour alone, reduced motion respected.

## 11. Logging (R06)

The partner logger is `createLogger({ events, outcomes })` with:
- **events:** `partner.create`, `partner.save`, `partner.upload_start`, `partner.upload_finalize`,
  `partner.upload_discard`, `partner.submit`, `partner.withdraw`, `partner.gate`;
- **outcomes:** `ok`, every `PARTNER_ERROR` key, `invalid_field`, `check_failed`, `not_allowed`,
  `unavailable`.

Every line carries `requestId` from the incoming `x-request-id`. Upload failures in the browser are
reported by the next server action's outcome: start, finalize or discard. Values never include ids,
names, PAN, GSTIN, file names or paths.

## 12. i18n

- Partner messages: `apps/partner/src/i18n/messages/{en,hi}.json` (parity test).
  `_meta.needsNativeReview: true` marks the Hindi file.
- `authUi` lives in `packages/ui/src/messages`.
- A completeness test fails if any key of `PARTNER_DOC_TYPES`, `PARTNER_SECTIONS`, `PARTNER_ERROR`
  or `TYPE_DETAILS_KEYS` lacks an EN or HI label.

## 13. Decisions

| # | Decision | Reason |
|---|---|---|
| T5-1 | Security helpers move to `@acurexpress/db/security` (project owner, Q1). | One copy of CSP and header logic. |
| T5-2 | No "/" rewrite on the partner site; the landing page is static. | Static and indexable; the pages route signed-in users. |
| T5-3 | No `/auth/confirm`. | Codes only. |
| T5-4 | Canvas re-encoding with `createImageBitmap` resize, and no library. | No new dependency; bounded memory. |
| T5-5 | The landing page uses the static review time; status pages use the live setting. | Signed-out pages don't read the database. |
| T5-6 | Partner e2e on port 3300, build folder `.next-partner-e2e`, local stack only. Its test helpers (`local-db`, mail code, users) are **copied** into `apps/partner/e2e/` (test code only, because apps can't import each other). | Same pattern as the patient e2e-auth suite. |
| T5-7 | The gate and return-path logic live in core as pure functions. The partner app holds only the server wiring. (Settles reviewer disagreement C1.) | Testable without Next; the proxy and pages share them. |
| T5-8 | `?type=` travels in `next`, not a cookie (C2). | One fewer cookie; it reuses the allow-list. |
| T5-9 | Re-verify by email code only (C4). | The shared function proves it's the same user; the Google exchange doesn't. |

## 14. User journeys (= the e2e list)

1. The landing page's "Register as Clinic" leads to email sign-up, then Finish sign-up, then
   `/onboarding/start` with Clinic preselected.
2. A shop applicant fills every section with autosave, reloads, and resumes at the first incomplete
   section (PAN counted as filled through `pan_last4`).
3. The shop applicant uploads all five required documents. A PNG logo keeps its transparency. An
   HTML file renamed to `.pdf` is refused with `invalid_file`.
4. Review & submit with both consents leads to the status page; a second click does nothing.
5. With an expired recent sign-in, the applicant re-verifies by email code, then submits.
6. `docs/dev-approve-partner.sql` (local) sets `needs_changes` on PAN and the ID proof. The applicant
   sees the highlights, fixes the PAN, replaces the ID proof, and resubmits.
7. After approval, `/dashboard` shows the "Registered partner" badge and the Earnings card text.
8. An applicant without approval opening `/dashboard` is sent to their destination.
9. A signed-out visitor opening `/onboarding` is sent to `/login?next=%2Fonboarding`.
10. With onboarding closed, a new applicant reaches `/paused`; a draft applicant sees the banner
    with upload and submit disabled.
11. Accessibility: axe on every page at 1280 and 360, EN and HI, with zero critical or serious
    issues; keyboard-only through sign-in and one form section.

## 15. Tests and goal map

| Goal | Tests |
|---|---|
| G1 | landing unit tests (forbidden words, "What you will need" equals `requiredDocTypes`), e2e 1, axe |
| G2 | action wrapper tests (mocked `@acurexpress/db/auth`), `safePartnerReturnPath` tests, e2e 1, 5 |
| G3 | component tests (required errors, conditional fields, counter, autosave queue, `not_editable`, PAN mask, upload preparation decisions with a mocked canvas), e2e 2–4, 6 |
| G4 | component tests (status per state, badge never like Verified), e2e 7 |
| G5 | `resolvePartnerDestination` for every row; proxy tests (skip action and prefetch, unavailable fail-safe); page guard tests; e2e 8–10 |
| G6 | header tests per route class, as on the patient site |
| G7 | parity and completeness tests, e2e in HI |
| G8 | everything above; plus the patient regression after 5a: web unit, e2e and e2e-auth unchanged |

Checks per slice: `pnpm lint`, `typecheck`, `test`, `build`, `test:e2e` (both apps) and `db:test`.

## 16. Risks

| # | Risk | Handling |
|---|---|---|
| K1 | The 5a move breaks the patient site. | Re-exports keep paths; the patient suites are the acceptance bar; 5a reverts alone. |
| K2 | `next.config.ts` can't load package TypeScript. | 5a Step 0, with the `.mjs` fallback. |
| K3 | Large phone photos run out of memory. | `createImageBitmap` resize at decode. |
| K4 | A gate RPC outage loops redirects. | The `unavailable` state renders an error page; the proxy lets it through. |
| K5 | Recent sign-in can be faked through a direct phone change until SEC-1. | Known (T2 §3); launch gate. |

## 17. Deploy and rollback

- No schema. The partner Vercel project gets no production domain until the launch gate (T3-26,
  T4 §5.9, SEC-1).
- **Staging steps for the project owner:**
  - the env vars from T2 §12 and the Vault secrets from T3 §8;
  - the Supabase Auth redirect allow-list gains the partner staging URL `/auth/callback`;
  - the Turnstile site key's allowed hostnames gain the partner host.
- **Rollback:** `git revert` per slice. 5a also restores the patient site's local security files.

## 18. Review round 1: handling

| Finding | Sev. | Handling |
|---|---|---|
| R01 proxy gate undefined, repeated calls, no failure state | B | §4 "Where the gate runs", `unavailable`, `cache()`. |
| R02 unordered table, closed onboarding, missing rows | B | §4 ordered table, `/paused`, role check. |
| R03 Google re-verify | B | §6, T5-9. |
| R04 "Registered Doctor" badge | B | §9 "Registered partner" variant. |
| R05 missing actions, `sourceFor` | B | §6 action table; `sourceFor` moves. |
| R06 logger drops outcomes | B | §11. |
| R07 no Alternatives or Risks | B | §13 decisions with reasons, §16 risks, §19 alternatives. |
| R08 shared error wording | B | §6: messages passed per site; key list in 5a; `./auth` export. |
| R09 Continue on a static page | M | §5: static links. |
| R10 per-request rendering | M | §5. |
| R11 two recent sign-in clocks | M | §6: database only. |
| R12 autosave races | M | §7 queue. |
| R13 resume and PAN/GSTIN | M | §7 resume rule. |
| R14–R16 size check order, memory, PNG transparency | M | §8 preparation. |
| R17 action contract | M | §8 table. |
| R18 retries use up the cap | M | §8 retries. |
| R19 previews and CSP | M | §8 preview on click; §5 no `img-src` change. |
| R20–R23 security move: config loading, patient-only behaviour, prefixes, fingerprint runtime | M | §5. |
| R24 allowed states per page and action | M | §4 table. |
| R25 no files list / slices | M | §0 slices. Each slice PR lists its files. |
| R26 test gaps, goal map | M | §15. |
| R28 wrong contract references | M | §0 references corrected. "PO-54" is a finding in the earlier register (`concepts_brief.md`), not in T3. |
| R29 `?type=` writer | M | §4, T5-8. |
| R30 `safeReturnPath` allow-list | M | §4 new pure function. |
| R31 e2e helpers | M | T5-6. |
| R32 earnings wording | M | §9, one text. |
| Minors | m | Folded in: submit error table, withdraw, re-verify UI, dashboard data, deploy steps, logo in one place. |

## 19. Alternatives considered

| Alternative | Why not |
|---|---|
| Copy the security helpers into each app | Two copies of CSP logic would drift (project owner chose the move). |
| Gate only in pages, not in the proxy | The project owner requires both; the proxy runs the same cached function on document GETs only. |
| A `?type=` cookie | An extra cookie and writer; `next` already carries an allow-listed path. |
| Google re-authentication for re-verify | It doesn't prove the same user came back. |
| An image library (e.g. HEIC decoders) | A new dependency; browser decoding covers most phones, with a clear message otherwise. |
| One big T5 PR | Too risky for the patient site; the slices revert independently. |

## 20. Project-owner answers (2026-11-27)

- **Q1.** Approved: the CSP and header helpers move to `@acurexpress/db/security` (T5-1).
- **Q2.** Approved: the dashboard shows the Earnings card with the text "Your earnings will show
  here once you start receiving orders and appointments." (no numbers, no dates).
- **Q3 (2026-12-25).** Approved: images get one of two profiles, chosen by each upload site
  (`prepareFile(file, allowed, profile)` in `apps/partner/src/features/documents/prepare-file.ts`).
  - **Evidence** (every document HCQ reads to verify a partner: ID proof, GST certificate, drug
    licence, shop and clinic registration, name-board photo, authorisation letter, medical
    registration and qualification certificates, doctor credential changes): a JPEG or PNG is kept
    pixel for pixel. Only its metadata is removed, losslessly, by `image-bytes.ts`: EXIF, XMP, IPTC
    and comments in JPEG; text, EXIF and time chunks in PNG. The EXIF orientation is kept, and so
    are the JFIF header, the ICC colour profile and the Adobe segment. Re-encoding happens only when
    the original can't be stored as is (HEIC or WebP, or over 5 MB). The steps are 4000 px at 0.92,
    then 3200 px at 0.9, then 2400 px at 0.88; if none fits, the upload is refused as too large.
  - **Display** (logos; later shop and medicine photos): the long side is at most 1024 px, saved as
    JPEG at 0.82. A PNG stays PNG only when it has transparent pixels. If the original is already
    1024 px or less, the smaller of the original (metadata removed) and the re-encode is uploaded.
  - **Unchanged:** PDFs, the server's type (magic bytes) and size checks, and the bucket's types
    (JPEG, PNG, PDF). WebP output was considered and deferred; see the 2026-12-25 build note.

## 21. Build notes

**Slice 5a (2026-11-27):**
- **Step 0, confirmed:** Next's own config loader (`next/dist/server/config`) loads
  `apps/web/next.config.ts` with `staticHeaders` coming from `@acurexpress/db/security` as
  TypeScript source. The patient headers are unchanged (`geolocation=(self)`). No `.mjs` fallback
  was needed.
- `packages/db/src/security/` holds `csp.ts`, `rewrite.ts`, `route-class.ts` (now taking
  `privatePrefixes`), `static-headers.ts` (a `geolocation` option, off by default) and tests.
  `apps/web/src/security/*` re-export with the patient values.
- `packages/ui/src/auth/` holds the seven leaf components, namespace `authUi`. The leaf-only keys
  moved out of the patient messages: email, phone and otp labels and buttons, and the step-up
  question and choices. The keys the patient orchestrator still uses stay.
- `AuthErrorTextProvider` takes per-site error wording. The patient site mounts
  `PatientAuthErrorText` once in its locale layout and in its test render helper, and adds `authUi`
  to `CLIENT_NAMESPACES`.
- `sourceFor` moved to `@acurexpress/db/auth`. `safePartnerReturnPath` and `partnerTypeParam`
  are in core. The logger has `auth.config` and the `fingerprint` field.
- Test-only change: `contact-actions.test.tsx` waits up to 10 s instead of 3 s. It timed out only
  under turbo's parallel load, never on its own.

**Slices 5b–5e (2026-11-27):**
- Screens built: landing, `/signup`, `/login`, `/paused`, `/legal/[slug]`, `/signup/finish`,
  `/onboarding/start`, `/onboarding`, `/onboarding/documents`, `/onboarding/review`,
  `/onboarding/status`, `/dashboard`. Each private page calls `requirePartnerState` inside its own
  `<Suspense>`; each action calls `requireActionState` first.
- Client navigation uses the locale-aware `useRouter` from `@/i18n/navigation`. `/auth/continue`
  is a route handler, so the one helper `lib/continue.ts` loads it in full and puts the `/hi`
  prefix into `next`.
- `/auth/continue` now sends a user who still has to finish sign-up to
  `/signup/finish?next=<target>`, so `?type=` from a landing card survives Finish sign-up (J1).
- The "Registered partner" wording moved out of `@acurexpress/ui` into the partner messages
  (`dashboard.badge`, `dashboard.badgeHint`). `RegisteredPartnerBadge` takes `label` and `hint`.
  Reason: the patient site merges the shared UI strings, and its no-partner-copy test failed on them.
- The header logo link lost its `aria-label`. The visible "Partners" text is `sr-only` below
  `sm`, so the accessible name matches the visible text (axe `label-content-name-mismatch`).
- Deviation from §5: a rejected application with onboarding closed goes to `/onboarding/status`
  (its reason and timeline), not `/paused`. "Start a new application" is hidden while closed.
- Tests: `config/landing.test.ts` (forbidden words, no figures, landing type links, label
  completeness for doc types, partner types, sections, errors and type fields in en and hi) and
  `registration-form.test.tsx`. e2e: `e2e/smoke.spec.ts` (public pages, en and hi, 360 and
  1280 px, axe) and `e2e-journeys/` (J1–J10 against the local stack, port 3300).

**Per-type dashboards and the error page (2026-11-27, owner request):**
- `/dashboard` shows one dashboard per partner type. The card list comes from
  `partnerDashboardCards(type, flags)` in `@acurexpress/core`. Shop: shop profile, opening hours,
  services, customer requests, Orders (only with `medicineSales`), earnings. Clinic: clinic
  profile, doctors, schedules and fees, bookings, earnings. Independent doctor: professional
  profile, availability, appointments, consultations (only with `onlinePrescribing`), fees,
  earnings. All are "Coming next" with no counts.
- `/error` now exists (it was a 404). The gate sends a signed-in user there when
  `my_partner_state()` cannot be read; "Try again" re-runs `/auth/continue`.
- `scripts/journeys-env.sh --dev` writes `.env.local` from the local stack for `pnpm dev`.

**Image profiles (2026-12-25, Q3):**
- **WebP output deferred.** At the same quality it would make display images about 25–35% smaller.
  For logos, that is tens of kilobytes on images that are already about 98% smaller after resizing.
  The costs:
  - a new migration to allow `image/webp` in the bucket and in the upload functions;
  - WebP support in the magic-byte checks and in the three logo routes (web, partner, admin);
  - a JPEG fallback for browsers that can't encode WebP, such as Safari.
  Revisit it with the medicine and shop photo module, where many images show on one page.
