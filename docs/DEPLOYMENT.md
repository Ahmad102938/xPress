# Deployment (A-CureXpress)

How the three apps are hosted and released. Nothing here is set up yet: this is the plan the project lead follows when creating the Vercel projects. Read with `docs/SUPABASE.md` (migrations) and `CLAUDE.md` (rules).

---

## 1. Shape

| App | Package | Vercel project | Production domain | Dev port |
|---|---|---|---|---|
| Patient and public site | `@acurexpress/web` | `acurexpress-web` | `acurexpress.com` (+ `www` redirect) | 3000 |
| Partners (doctors, clinics, shops) | `@acurexpress/partner` | `acurexpress-partner` | `partners.acurexpress.com` | 3001 |
| HCQ staff console | `@acurexpress/admin` | `acurexpress-admin` | `admin.acurexpress.com` | 3002 |

- **One Vercel project per app**, all connected to the same GitHub repository.
- **One Supabase project per environment** (local, staging, production) shared by all three apps. One `supabase/` folder at the repo root holds the only set of migrations.
- Order is always: **migrate the database first, then deploy the apps.** Migrations must therefore be backward compatible with the app versions still running (see section 5).

## 2. Vercel project settings (same for each app, change the app name)

| Setting | Value |
|---|---|
| Framework preset | Next.js |
| Root Directory | `apps/web` · `apps/partner` · `apps/admin` |
| Include files outside the Root Directory in the Build Step | **On** (the app imports `packages/*` source) |
| Install Command | default (`pnpm install`; Vercel detects the pnpm workspace and the `packageManager` field) |
| Build Command | `pnpm turbo run build --filter=@acurexpress/web` (use the app's package name) |
| Output Directory | default (`.next`) |
| Ignored Build Step | `npx turbo-ignore` (skips the build when neither the app nor a package it depends on changed) |
| Node.js version | 22.x (matches `.nvmrc`) |
| Function region | Mumbai, `bom1` (Settings → Functions). Keeps functions next to the Supabase region (choose an India region for Supabase too) |
| Production branch | `main` |
| Remote cache | optional: Vercel Remote Cache for turbo (no secrets in the repo) |

No `vercel.json` is needed: every setting above lives in the project settings. Add one per app only if a later need (cron, headers that must live outside `next.config.ts`) requires it.

## 3. Environment variables

Set per project and per Vercel environment. The variable names are listed in the root `.env.example` (grouped by app) and in each `apps/<app>/.env.example`.

| Vercel environment | Supabase project | Keys | Notes |
|---|---|---|---|
| Development (`vercel env pull`) | local (`pnpm db:start`) | local keys from `pnpm supabase status` | Prefer the local stack; do not pull production keys to laptops |
| Preview (every PR / branch) | **staging only** | staging URL + anon key; service role only where a server action needs it | Preview must never see production keys |
| Production (`main`) | production | production URL + anon key; service role server-only | Set by the project lead |

- Feature flags (`FLAG_*`) are set per environment. All regulated flags stay `false` in production until HCQ Care clears the launch gate. Changing a flag needs a redeploy (public pages are prerendered).
- `SUPABASE_SERVICE_ROLE_KEY` is never `NEXT_PUBLIC_` and never set on a project that does not need it.
- **In-house staging on Vercel "Production"** (owner decision 2026-12-27, e.g. `acure.flucks.in`, `acure-partner.flucks.in`, `acure-admin.flucks.in` built from `main`): set `NEXT_PUBLIC_APP_ENV=staging` in all three projects. While legal versions are drafts, a Vercel production build hides sign-in; `staging` keeps it open, but only when `NEXT_PUBLIC_SITE_URL` is not `acurexpress.com` or a subdomain of it (`isStagingDeploy` in `packages/core/src/legal.ts`). Never set it on the real production projects.
- Signed-in experience (docs/specs/signed-in-home.md): `SESSION_IDLE_MINUTES` (optional, default 30). **`PATIENT_HOME_FIXTURES` is never set on Vercel** (a Vercel production build fails if it is, and production builds ignore it).
- The signed-in-home migrations (`*_patient_profile_enums`, `*_patient_profiles`, `*_account_security`) are additive and include a backfill of self patient profiles: migrate first, then deploy, as below. Before CI applies them to any remote, the project lead confirms which remotes already hold the existing two migrations (this checkout is linked to a remote project) and takes a PITR marker.
- Turbo only passes env vars declared in `turbo.json` (`FLAG_*`, `NEXT_PUBLIC_*`, `SUPABASE_*`). Add new variable names there, or the build will not see them.

## 4. Domains and DNS

| Record | Name | Points to |
|---|---|---|
| A / ALIAS (as Vercel shows) | `acurexpress.com` | web project |
| CNAME | `www` | web project (redirect to the apex) |
| CNAME | `partners` | partner project |
| CNAME | `admin` | admin project |

- Preview deployments use the generated `*.vercel.app` URLs. Turn on Vercel Deployment Protection for previews of all three projects, and for **production** of the admin project as an extra layer until staff auth with MFA ships.
- Admin project env (docs/specs/admin-foundation.md §9.8): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_ENV` (`production` hides the Staging tag), `AUTH_METHODS=email`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `RATE_LIMIT_HMAC_SECRET` (same as the other apps), `RECENT_AUTH_SECRET` (its own). The first Super Admin comes from `docs/bootstrap-super-admin.sql`. Production use waits for the A1 launch gates (staff MFA, the F7 virus scanner, two named Super Admins).
- The admin app sends `X-Robots-Tag: noindex, nofollow` and a disallow-all `robots.txt`; the partner app indexes only its landing page.

### Local hosts

Browsers resolve `*.localhost` to your machine, so no `/etc/hosts` change is needed:

- web: `http://localhost:3000`
- partner: `http://partners.localhost:3001`
- admin: `http://admin.localhost:3002`

Next.js already allows `localhost` subdomains in dev, so `allowedDevOrigins` is not needed for these.

## 5. Release order: migrations before apps

1. **Pull request.** CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests and builds (affected workspaces), plus Playwright per app. Once the first migration lands, the database job runs `supabase db reset`, `test db`, `db lint` and the types check against a local stack in the runner. Vercel builds Preview deployments against **staging**.
2. **Merge to `main`.** A GitHub Actions job (TODO, see the block at the end of `ci.yml`) runs `supabase db push` against **staging** using a GitHub environment secret. Only after it succeeds are the staging app deployments considered current.
3. **Production.** The project lead approves the GitHub `production` environment. The job runs `supabase db push` against production, **then** the app deployments are promoted.
   - Recommended Vercel setup for this order: in each project, turn off automatic assignment of production domains for `main` builds, and let the GitHub Actions job run `vercel promote` for each app after the migration succeeds (Vercel token stored as a GitHub environment secret, never in the repo).
4. **Backward compatible migrations (expand, then contract).** Because all apps share one database and deploy after it, every migration must work with the currently deployed code: add columns as nullable or with defaults, add new functions alongside old ones, backfill in a separate step, and remove old columns or functions only in a later release once no deployed app uses them.

Never run `db push` from a laptop against production. Never edit an existing migration (see `docs/SUPABASE.md`).

## 6. Rollback

- **App:** Vercel Instant Rollback in the affected project (Deployments → previous production deployment → Promote / Instant Rollback). Each app rolls back on its own. Because migrations are backward compatible, the previous app version still works with the current schema.
- **Database:** no down migrations. Fix forward with a new migration that reverses the change, run through the same CI path (staging first). For data damage, use Supabase point-in-time recovery (production plan) after the project lead decides; it affects all three apps.
- **Feature flag:** set the flag back to `false` in the Vercel project and redeploy (or Instant Rollback to the previous deployment).
- **Repository:** revert the merge commit on `main` with `git revert` (never force-push `main`).

## 7. Checklist for creating the projects (project lead)

- [ ] Create Vercel projects `acurexpress-web`, `acurexpress-partner`, `acurexpress-admin` from this repo with the settings in section 2.
- [ ] Set env variables per environment (section 3). Preview uses staging keys only.
- [ ] Add domains and DNS records (section 4); enable Deployment Protection.
- [ ] Create GitHub environments `staging` and `production` (production requires reviewer approval) with `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, project refs, and a Vercel token if `vercel promote` is used.
- [ ] Enable the TODO database and deploy jobs in `ci.yml` once the first migration exists.

## 8. Clinic booking switch (BP0a, docs/specs/booking-bp0a.md §5, §9)

Patients can book a clinic visit only when **both** are on: the env flag `FLAG_CLINIC_BOOKING` (set the same in
web, partner and admin) and the database switch `clinic_booking_open` (one row, shared by all three apps).

| Environment | `FLAG_CLINIC_BOOKING` | `clinic_booking_open` | How it is set |
|---|---|---|---|
| Local | `true` | 1 when you want to try booking | `pnpm db:booking-open` (or `close`) after `pnpm db:reset`. Local stack only, **not audited** |
| CI | `true` in the journey configs | per test, then reset | the tests |
| Staging | `true` | 1 | the owner: dry run, approved `db push`, set the flag in all three Vercel projects and redeploy, then press **Open booking** in admin `/clinics/appointments` (audited `staff.setting_changed`), then run §9. Repeat the button after any staging restore |
| Production | `false` | 0 | untouched until every box of the launch gate below is ticked. The admin Open button is hidden and refused while the admin app's own flag is false |

**Rollback of a switch-on:** close the admin switch (new bookings are refused at once; buttons disappear on the
next page load); optionally set the flags to false and redeploy. Existing bookings stay, and patients can still
cancel them.

**Production launch gate** (all required): pgTAP, all journeys and the harness green on `main` in CI; real legal
texts and support contact (no `TODO_HCQ` in the production build); HCQ's answers to the booking questions (Verified
expiry, front-desk booking); a decision on launching with in-app notices only (no email or SMS today); Hindi booking
copy reviewed; production env flags confirmed here; the switch-on rehearsed on staging with §9 signed.

**Sample doctors (DP1).** `pnpm db:sample` loads clearly marked sample doctors and clinics into the local stack.
For staging, run the same file once with `psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/sample/doctor-profile.sql`,
only after the owner approves it. It refuses to run unless the Vault secret `app_environment` is `local` or
`staging`. To take the samples off staging, hide them in admin `/listings`.

**DP1 order:** database, then admin, then partner, then web. Never partner before admin: an older admin app cannot
show an education request, which would then block verification.

**DP3 order:** database, then web. Admin and partner need no new version. The daily `auth-cleanup` cron also removes
ended slot holds.

**DP4 order:** database, then admin, then partner, then web. Admin first, so that HCQ can decide a review before patients can
send one. Against a database without the DP4 functions the apps show no reviews, and Save answers with an error message.

**OF1 order:** database, then partner and admin, then web. Offers stay off until all three show a reduced price: `FLAG_OFFERS`
in each app, and the database switch `offers_open` (admin, audited). At least two active Super Admins are needed: large budgets
and every payment to a clinic take a second person. **Rollback:** close `offers_open` first (stops new uses at once; booked visits keep
their price). While this query returns a row, do not take the partner app below its OF1 version, or the clinic would collect the full fee:
`select count(*) from public.appointments a join public.offer_uses u on u.appointment_id = a.id where a.status in ('confirmed', 'checked_in');`
Do not take admin below its OF1 version while a statement with `due_to = 'partner'` is `issued`.

**VID1 order (online video consultations, docs/specs/consult-video-livekit.md):** database, then web and partner, then admin.
1. Env in the web **and** partner projects, server only: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (the same LiveKit
   project) and `FLAG_ONLINE_CONSULTATION` (`true` on staging, `false` in production until the launch gate). Admin needs none of
   them. Never set `VIDEO_PROVIDER` on Vercel.
2. LiveKit Cloud, project settings: turn **off** "Automatically create rooms on participant join", and add the webhook
   `https://<patient site>/api/webhooks/livekit`, signed with the same API key. Vercel Deployment Protection must let it through.
3. `vercel.json` ends leftover rooms once a day (`/api/cron/consultation-rooms`, `CRON_SECRET`); where the plan allows, run it more often.
4. One sample booking on staging, only after the owner approves it: `psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -v patient_email=…
   -v doctor_email=… -f supabase/sample/online-consultation.sql`. Then hold one real call over 3 minutes and check admin `/consultations`.

**Rollback:** set the flag to false and redeploy (joining stops; a call in progress is still recorded and can be ended).

## 9. Clinic booking smoke test (by hand, local or staging, synthetic accounts only)

Accounts: a test patient, a test clinic owner, a test doctor and a Super Admin with MFA. Check-in opens 60 minutes
before a visit; complete and no-show need its start to have passed, so book one visit about 70 minutes ahead.

1. **Set-up:** HCQ approves the clinic and the doctor, verifies the doctor's registration certificate and approves
   the clinic profile; the clinic requests a link, the doctor accepts, HCQ approves; the clinic sets hours and
   proposes timings, the doctor accepts and sets the clinic fee; HCQ switches the doctor's bookings on; HCQ opens
   booking at `/clinics/appointments`. The block says **Database switch: open**, and the doctor page panel "Can
   patients book this doctor?" says **patients can book** for that clinic.
2. **Book:** as the patient, open the clinic page: "Book a visit" and "Pay at the clinic for this visit." show for
   this doctor. Confirm a time: you see a reference and "Pay ₹… at the clinic". Home shows it under Up next.
3. **Both sides see it:** the clinic under Appointments (plus a "New booking" notice); the doctor under
   Consultations.
4. **Reschedule:** the patient changes the time; the clinic gets a "moved" notice.
5. **Status changes:** within 60 minutes of the start the clinic presses **Arrived**; after the start,
   **Completed**. A second visit, after its start, is marked **No-show**. Only the buttons the server allows show.
6. **Cancel:** the patient cancels a third visit; the clinic cancels a fourth with a reason, and the patient sees
   the update.
7. **Not bookable:** HCQ switches the doctor's bookings off. The Book button disappears on reload, and the doctor
   panel shows "HCQ has not switched on this doctor's bookings."
8. **Audit:** `/audit` filtered to "Visit booked" shows the rows with the actor "Patient" and no names or phones.
9. **Close:** HCQ closes booking. On reload the buttons are gone and `/book/...` says booking is not open yet.
   Existing visits can still be cancelled.
