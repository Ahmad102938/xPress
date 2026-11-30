# T1: Patient sign-up gate requires the patient role

* **Author:** Ahmad102938
* **Date:** 2026-11-26 (revision 2, after review round 1)
* **Status:** APPROVED by the project owner, 2026-11-26. §16 questions Q1–Q4 remain open; they do not block the build.
* **Review:** round 1 found 2 blockers, 19 majors and 13 minors (`t1_goldfish_review.md`, repo
  root, not for commit). §15 shows how each is handled.

---

## 0. Where T1 sits

Partner onboarding is split into five tasks (project-owner decision, 2026-11-26). Each task has its
own spec, review round and approval, and the next task starts only after the previous approval.

| Task | Spec | Scope | Status |
|---|---|---|---|
| **T1** | `docs/specs/partner-t1-patient-gate.md` (this file) | Patient sign-up gate requires the `patient` role | Approved 2026-11-26 |
| T2 | `docs/specs/partner-t2-shared-auth.md` | Move shared sign-in code into packages (no schema) | Draft |
| T3 | not written | Partner applications, statuses, review items, review function, `finish_partner_signup()` | Waits for T2 |
| T4 | not written | Partner documents and storage | Waits for T3 |
| T5 | not written | Partner app screens | Waits for T4 |

`docs/specs/partner-onboarding.md` is the earlier single spec. It is superseded by T1–T5 and must
not be built from (§12).

## 1. Glossary

| Term | Meaning in this spec |
|---|---|
| **project owner** | The project lead who approves this spec and decides open points. |
| **account** | One `auth.users` row. One person may use it on the patient site (acurexpress.com) and later on the partner site (partners.acurexpress.com). |
| **patient-side account** | An account with a `patient` row in `public.user_roles`. |
| **partner-first account** | An account that signs up on the partner site before ever finishing sign-up on the patient site. It has a `profiles` row and a granted `terms_privacy` consent at the current version, but no role. It's created by `finish_partner_signup()` in T3; in T1 it is simulated in tests. |
| **staff account** | An account holding a non-patient role (for example `admin`). None exists yet. |
| **gate** | `apps/web/src/features/auth/server/auth-state.ts`. It calls `touch_last_seen()` and then `my_auth_state()`, and `decideGate()` returns `signed_out`, `needs_finish`, `step_up` or `signed_in`. |
| **Finish sign-up** | The web screen for `needs_finish` (`apps/web/src/features/auth/components/finish-signup-step.tsx`): an 18+ and Terms box (required), a marketing box (optional) and the name. Its server action calls `finish_signup()`. |
| **self profile** | The `patient_profiles` row for the account holder, plus a `profile_access` row with `relationship = 'self'`. |
| **early path** | The branch of `finish_signup()` for an account that already has a `profiles` row and current Terms. |
| **full path** | The other branch: it creates or updates the profile and records Terms and marketing at the current versions. |
| **a marketing row** | Any `consents` row with `consent_type = 'marketing'` for the account, of any version and with either `granted` value. |

## 2. Problem

T3 adds `finish_partner_signup()`. Per the project owner's decisions, it creates the `profiles` row
and records the platform `terms_privacy` consent, but grants **no** role and creates **no**
patient profile. One account may hold both a patient side and a partner side.

Today the patient site counts an account as fully signed up when it has a profile and current Terms:

- `my_auth_state()` returns `has_profile = (a profiles row exists)` and `has_current_terms`
  (`supabase/migrations/20261123113137_identity.sql:227-256`; lines 257-259 are its comment and
  grants).
- `decideGate()` returns `needs_finish` only when one of the two is false (`auth-state.ts:27-32`).

So a partner-first account opening the patient site would be `signed_in` without the `patient`
role, without a self profile, and without a marketing choice. And if `finish_signup()` did run, it
would still not fix the account. Its early path only repairs the self profile and returns
(`supabase/migrations/20261124092147_patient_profiles.sql:789-794`):

- it never grants `patient`;
- it never records the marketing choice the screen just asked for.

Three more places assume "profile exists" means "patient":
- `record_consent()` (`identity.sql:363-404`, the Profile marketing toggle) accepts any account with
  a profile and current Terms;
- `ensure_self_profile()` (`patient_profiles.sql:277-309`) creates a self profile for any account
  with a profile;
- the backfill comment (`patient_profiles.sql:845-846`) says accounts without a profile get
  nothing. T3 gives partner-first accounts a profile.

T1 fixes all of this in the database before any partner-first account can exist.

## 3. Goals and non-goals

**Goals**

| # | Goal |
|---|---|
| G1 | A partner-first account that opens the patient site lands on Finish sign-up. |
| G2 | Completing Finish sign-up there grants `patient`, creates the self profile, and records the marketing choice if the account has no marketing row. It records no new Terms row and never changes the stored name. |
| G3 | For every patient-side account, `my_auth_state()` returns the same values as before, plus one new key. |
| G4 | **No production web code changes.** The web build already deployed behaves correctly whether it is deployed before or after the migration. |
| G5 | A repeat call of `finish_signup()` adds no rows to `user_roles`, `profile_access`, `patient_profiles`, `consents` or `audit_log`. |
| G6 | Invariant **INV-1**: every active `profile_access` row belongs to an account holding `patient` (§6.6). |
| G7 | Only patient-side accounts can use the Profile marketing toggle (`record_consent()`). |

**Non-goals**

- Any partner table or function (T3), or any change to `has_role()` (T3).
- Pre-filling the Finish sign-up name (it needs a web change; queued for T5, §14).
- Revoking or blocking the `patient` role. No function removes it today, and blocking an account is
  a later admin feature (§11, risk K3).
- Storing the 18+ tick (not stored today either; §11, risk K5).

## 4. User journeys

**J1. Existing patient signs in (regression).** `my_auth_state()` returns `has_profile = true` as
before, plus `has_patient_role = true`, which the deployed build ignores. The gate says
`signed_in`. Nothing is written beyond what `touch_last_seen()` already writes.

**J2. Partner-first account opens the patient site.**
1. `my_auth_state()` returns `has_profile = false` and `has_patient_role = false`.
2. The deployed gate returns `needs_finish`, and the person sees Finish sign-up.
3. They tick Terms, optionally tick marketing, and type their name. The field is empty today (the
   form has a `defaultName` prop, but no caller passes it). The typed name is validated and then not
   used.
4. `finish_signup()` takes the early path. It grants `patient`, creates the self profile from the
   **stored** name, and records the marketing choice. Each write is audited with
   `path: 'early'` (§6.4).
5. The gate returns `signed_in`. The partner side is untouched.

**J3. The same person repeats Finish sign-up** (double click, back and re-submit, or a second
tab). Calls for the same account run one at a time (§6.4 lock). The second call takes the early
path and writes nothing.

**J4. New patient (regression).** Full path. The same rows are written as today; only the order of
two steps changes (§6.4).

**J5. Patient whose Terms version was bumped (regression).** Full path, as today: new Terms and
marketing rows, and the stored name is replaced by the typed name. Covered by the existing
`supabase/tests/02_identity.test.sql` "new Terms version" cases.

**J6. Partner-first account whose Terms version was bumped.** Full path. New Terms and marketing
rows, the `patient` role and the self profile are created. The stored name is **kept**, because
the account did not hold `patient` before this call (T1-5). The self profile copies the stored name.

**J7. Staff account opens the patient site.** Same as J2. Staff may use the patient site
(`docs/specs/auth.md`, Alternative E), and they become patient-side only by ticking Terms on Finish
sign-up themselves.

## 5. Decisions

| # | Decision | One-line reason |
|---|---|---|
| T1-1 | **`has_profile` now means "a `profiles` row exists and the account holds `patient`".** A new key, `has_patient_role`, is added. (Gate fix option (i), the project owner's choice; it settles the reviewers' disagreement on how to fix the gate.) | Every patient already holds the role, so their output is unchanged. The deployed build becomes correct without a deploy, so there is no version skew and no fail-closed loop. |
| T1-2 | `ensure_self_profile()` creates nothing for an account without `patient`. | It is the only function that creates self profiles, so this guards INV-1 for every future caller (T3, admin tooling), not only `finish_signup()`. |
| T1-3 | In the full path, the `patient` grant moves before `ensure_self_profile()`. | Otherwise T1-2 would skip the self profile for every new patient. |
| T1-4 | The early path grants `patient` (audited only when the row is added), calls `ensure_self_profile()`, and inserts a marketing row at the current version **only if the account has no marketing row**. | Records the screen's choice once. Later changes go through the Profile toggle, as today. |
| T1-5 | `finish_signup()` replaces `profiles.full_name` only for an account that **already held `patient` before the call** (J5). Otherwise the stored name is kept, on both paths (J2, J6). | A partner-first account's name was entered by the person on the partner site; the patient site must not overwrite it. A patient re-accepting Terms keeps today's behaviour. |
| T1-6 | `finish_signup()` takes `pg_advisory_xact_lock` on a key derived from the account id **before** choosing the path. | A row lock would cover only the early path and would lock nothing when there is no profile. The advisory lock serialises both paths, so two tabs can't duplicate consents or race the profile insert. |
| T1-7 | The early path is taken only when a `profiles` row exists **and** Terms are current. Current Terms without a profile take the full path. | Otherwise such an account would stay on `needs_finish` forever, because the early path never creates a profile. |
| T1-8 | Both legal versions are read and checked (P0001 if missing) **before** choosing the path. | Today the check sits after the early return. The early path's marketing insert needs the version. |
| T1-9 | `has_patient_role` and every new patient check read `user_roles` directly, not `has_role()`. | `patient` needs no `aal2`, and the gate must not change when T3 changes `has_role()`. |
| T1-10 | `record_consent()` also requires `patient`. Otherwise it raises the same `42501 'finish sign-up first'`. | Closes the side door: a partner-first account calling it directly would write a marketing row, and the early path would then drop the screen's choice. |
| T1-11 | No new tables, triggers or functions. INV-1 is enforced by the two functions that create grants (§6.6), not by a trigger. | A trigger on `user_roles` and `profile_access` would guard a role removal that no code performs today. When revocation is built (admin task), it must revoke grants first; that's contract C4. |
| T1-12 | No new Product Context decision. `D21` (`docs/specs/auth.md:618`) and `D22` (`docs/specs/signed-in-home.md:146`) are taken; **`D23` is reserved for T3's partner-onboarding block.** | T1 only enforces an existing rule (finishing sign-up grants `patient`) on new paths. |

## 6. Design

All four functions keep their signatures, `security definer`, `set search_path = ''` and
volatility. Each is redefined with `create or replace`, and its existing `revoke` and `grant` lines
are repeated unchanged.

### 6.1 `my_auth_state()`

```sql
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_is_patient boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  v_is_patient := exists (
    select 1 from public.user_roles ur where ur.user_id = v_uid and ur.role = 'patient'
  );
  return json_build_object(
    'has_profile', v_profile.id is not null and v_is_patient,
    'has_patient_role', v_is_patient,
    'has_current_terms', public.has_current_terms(v_uid),
    'full_name', v_profile.full_name,
    'last_seen_at', v_profile.last_seen_at,
    'needs_step_up', <copied verbatim from identity.sql:249-253>
  );
end;
```

Still `stable`. New comment:
> 'Gate state for the calling user. has_profile: a profiles row exists AND the user holds the patient role (legacy name: the patient site gate reads it as "finished patient sign-up"). has_patient_role, has_current_terms, full_name, last_seen_at, needs_step_up. Nothing else.'

### 6.2 `ensure_self_profile(uuid)`

One guard added after the existing ones:

```sql
if not exists (select 1 from public.user_roles where user_id = p_account and role = 'patient') then
  return;
end if;
```

New comment:
> 'Internal: idempotently creates the self patient profile and owner grant for an account that has a profiles row AND holds the patient role. Creates nothing for any other account (partner-first, staff). Called by finish_signup; the one-time backfill in 20261124092147 ran before partner accounts existed.'

That corrects the stale backfill comment. The backfill statement itself sits in an old migration and
is not edited.

### 6.3 `record_consent(boolean)`

The sign-up check becomes:

```sql
if not exists (select 1 from public.profiles where id = v_uid)
   or not exists (select 1 from public.user_roles where user_id = v_uid and role = 'patient')
   or not public.has_current_terms(v_uid) then
  raise exception 'finish sign-up first' using errcode = '42501';
end if;
```

Everything else is unchanged. The comment gains "Patient-side accounts only."

### 6.4 `finish_signup(text, boolean, consent_source)`

Unchanged:
- the argument checks;
- the name validation;
- the confirmed-identity check;
- the source-matches-identity check.

New order after those checks:

```text
perform pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0))   -- T1-6
read terms and marketing versions; if either is null -> P0001 'legal versions missing'  -- T1-8
v_was_patient := exists patient row for v_uid
v_has_profile := exists profiles row for v_uid

if v_has_profile and has_current_terms(v_uid):                       -- early path (T1-7)
    insert user_roles (v_uid,'patient') on conflict do nothing
        if a row was added: write_audit role.granted {role:'patient', path:'early'}
    perform ensure_self_profile(v_uid)
    if no marketing row for v_uid:                                     -- T1-4
        insert consents (v_uid,'marketing', v_marketing_version, p_marketing, p_source)
        write_audit consent.recorded {type:'marketing', path:'early'}
    return

-- full path
insert profiles (id, full_name, email, phone, avatar_url, last_seen_at) values (... as today ...)
on conflict (id) do update
  set full_name = case when v_was_patient then excluded.full_name
                       else coalesce(public.profiles.full_name, excluded.full_name) end   -- T1-5
insert user_roles patient ... audit role.granted {role:'patient'} when added      -- moved up (T1-3)
perform ensure_self_profile(v_uid)
insert Terms + marketing consents; audits {type:...} (unchanged)
```

`profiles.full_name` is `not null` (`identity.sql:13`), so the `coalesce` keeps the stored name.
`ensure_self_profile()` audits `patient_profile.created` as today. Audit payloads hold only `role`,
`type`, `path` or `fields`; never a name, email, phone or id beyond the subject.

New comment:
> 'Finish sign-up for the calling, confirmed user. Full path: profile (name replaced only for an existing patient), patient role, self profile, Terms and marketing at the current versions. Early path (profile and current Terms exist): patient role, self profile, marketing only if none exists; never changes the name. Serialised per user. Repeat calls add no rows.'

### 6.5 What does not change

- `has_role()`, `touch_last_seen()`, the step-up functions, every table, policy and grant.
- Production web code. `MyAuthState` in `auth-state.ts` does not read `has_patient_role`
  (contract C3 dropped); the extra key is ignored.
- `packages/db/src/database.types.ts`: `my_auth_state` returns `json` and no signature changes.
  `pnpm db:types` is run to prove there's no diff.

### 6.6 Invariant INV-1

**INV-1:** for every `profile_access` row with `revoked_at is null`, the account (`account_id`)
holds `patient`.

How it holds:
- **Self grants** are created only by `ensure_self_profile()` (T1-2 guard).
- **Dependent grants** are created only by `create_dependent()`, which requires an active self grant
  (`patient_profiles.sql:371-373`). So by the self-grant rule its caller holds `patient`.
- **Role removal:** no function deletes a `user_roles` row today (checked: no `delete from
  public.user_roles` in any migration). Contract C4 binds the future revoke function.

Checked by pgTAP (§10, test 9) and by the read-only query Q2 (§7).

## 7. Read-only check queries

Counts only, never ids or names. **They run only after contract C0 (§9) is met**; until then there
is no remote database to check. The project owner runs them in the Supabase SQL editor, which runs
as `postgres` and so can call internal helpers. The SQL editor is used **only** for these `select`
statements, never to apply the migration.

```sql
-- Q1: accounts the new gate sends to Finish sign-up, split by whether they hold another role.
select (exists (select 1 from public.user_roles r where r.user_id = p.id)) as has_other_role,
       count(*) as will_see_finish_signup
from public.profiles p
where public.has_current_terms(p.id)
  and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'patient')
group by 1;

-- Q2: INV-1 breaches.
select count(*) as invariant_breaches
from public.profile_access pa
where pa.revoked_at is null
  and not exists (select 1 from public.user_roles r where r.user_id = pa.account_id and r.role = 'patient');

-- Q3: accounts with current Terms but no profiles row (they take the full path, T1-7).
select count(*) as terms_without_profile
from public.consents c
join public.legal_versions lv on lv.consent_type = c.consent_type and lv.version = c.document_version
where c.consent_type = 'terms_privacy' and c.granted and c.user_id is not null
  and not exists (select 1 from public.profiles p where p.id = c.user_id);
```

Expected now: Q1 returns no rows, Q2 = 0, Q3 = 0. `finish_signup()` always writes profile, role and
Terms together.
- **Q1 above 0 before the migration:** those accounts see Finish sign-up on their next visit. The
  early path gives them the role and self profile, and records marketing only if they have none.
- **Q2 above 0 before the migration:** stop. That's existing bad data, and T1 does not repair it
  silently.
- **Q2 above 0 after the migration:** the rollback trigger (§12).
- **After T3 deploys, Q1 is expected to grow** (partner-first accounts). From then on, Q2 = 0 is
  the hard check.

## 8. Migrations

| # | File | Contents |
|---|---|---|
| M1 | `supabase/migrations/<timestamp>_patient_gate_role.sql` | `create or replace` of `my_auth_state()`, `ensure_self_profile(uuid)`, `record_consent(boolean)` and `finish_signup(text, boolean, consent_source)`, their repeated revoke/grant lines, and four new `comment on function` statements (texts in §6). |

No new objects, no enum changes, no data changes.

## 9. Deploy order

**C0 (prerequisite, project owner): the CI migration jobs exist.** Today they don't.
`.github/workflows/ci.yml:141-147` is a `TODO(deploy)` comment, and `docs/DEPLOYMENT.md` says
nothing is set up yet. Migrations reach staging and production only through CI, so T1 can be
merged and run locally, but goes no further until the project owner sets up:
- the staging `supabase db push` job;
- the production job with manual approval;
- the GitHub environments and secrets that go with them.

If no remote database is live when T1 merges, steps 2–7 below simply run the first time C0 is met,
with T1 inside the first push.

1. **Local.** `pnpm db:reset`, `pnpm db:test`, `pnpm supabase db lint`, and `pnpm db:types` (no
   diff). Then `pnpm lint`, `pnpm typecheck`, `pnpm test`, and
   `pnpm --filter @acurexpress/web test:e2e:auth` after `apps/web/scripts/auth-e2e-env.sh`.
2. **Staging pre-check.** Q1–Q3 on staging. The project owner records the counts in the PR.
3. **Staging apply.** Merge to `main`; the CI staging job applies M1.
   - Vercel rebuilds `apps/web` because the PR touches `apps/web` test files. The build has no
     production code change and is correct in either order relative to the migration (G4).
4. **Staging check.** Q1–Q3 again. A known staging patient signs in and lands on the signed-in home
   (J1). A new staging sign-up completes (J4). J2 and J6 are proven locally only: creating a
   partner-first account on staging would mean writing to it with SQL, which we don't do.
5. **Production pre-check.** Take a PITR marker (note the time, `docs/SUPABASE.md` §14). Run Q1–Q3
   and record the counts in the release note for this deploy.
6. **Production apply.** The project owner approves the CI production job.
7. **Production check.** Q1–Q3 again, then one sign-in with a known patient account (J1).

T3 must not deploy to any environment before step 7 has passed there (contract C1).

## 10. Tests

### 10.1 pgTAP: new file `supabase/tests/06_patient_gate.test.sql`

**Fixture** (as `postgres`, before `plan`; fake ids and names in the style of
`02_identity.test.sql:12-25`):
- **P:** a confirmed email user plus an `email` identity; finishes sign-up normally (patient).
- **F:** a confirmed email user plus an identity, then rows inserted directly: a `profiles` row
  (`full_name = 'Stored Partner Name'`) and a granted `terms_privacy` consent at the current version
  with source `email`. No role, no marketing row. This is the partner-first account.
- **S:** a confirmed user plus an identity, with granted current Terms but no `profiles` row.
- **K:** like F, but its Terms row is at an old version (`'draft-old'`). This is J6.

Each call sets `request.jwt.claims` with `sub` and `"aal":"aal1"` under `set local role
authenticated`, as in `03_patient_profiles.test.sql:56-58`. The file declares `plan(N)` with the
final count.

| # | Case | Assertion |
|---|---|---|
| 1 | J1 | For P, `my_auth_state()` keys are exactly {`has_profile`, `has_patient_role`, `has_current_terms`, `full_name`, `last_seen_at`, `needs_step_up`}, and `has_profile = true`, `has_patient_role = true`, `has_current_terms = true`, `full_name = P's name`. |
| 2 | J2 gate | For F: `has_profile = false`, `has_patient_role = false`, `has_current_terms = true`. |
| 3 | J2 finish | F calls `finish_signup('Typed Other Name', true, 'email')`. Exactly one new row in each of: `user_roles` (`patient`), `profile_access` (self), `patient_profiles`, and `consents` (marketing, `granted = true`, current version). No new `terms_privacy` row. Audit: `role.granted` with payload exactly `{"role":"patient","path":"early"}`, `consent.recorded` with exactly `{"type":"marketing","path":"early"}`, and `patient_profile.created` ×1. `profiles.full_name` and the self profile's `full_name` are both `'Stored Partner Name'`. `has_profile` is now true. |
| 4 | J3 | F calls it again: row counts in `user_roles`, `profile_access`, `patient_profiles`, `consents` and `audit_log` unchanged. |
| 5 | marketing false | An F-like account calling with `p_marketing = false` stores one marketing row with `granted = false`. |
| 6 | existing marketing row | P calls `finish_signup(…, true, …)` while its row says `false`: no new marketing row. The early path ignores the choice by design; the Profile toggle changes it. |
| 7 | T1-7 | S calls `finish_signup`. The full path runs: profile, role, self profile, and both consents are created, and `has_profile` is true afterwards. |
| 8 | J6, T1-5 | K calls `finish_signup('Typed Other Name', true, 'email')`. The full path runs, and `profiles.full_name` stays `'Stored Partner Name'`. |
| 9 | INV-1 | `ensure_self_profile(F's id)` before F finishes creates nothing. After all cases, Q2 returns 0. |
| 10 | J4 | A brand-new confirmed user on the full path gets exactly one `patient` row and one self grant. |
| 11 | T1-10 | F, before finishing, calls `record_consent(true)` → `42501`. P can still call it. |
| 12 | catalog | For each of the four functions: `prosecdef = true`, `proconfig = '{search_path=""}'`, and the same volatility as before (`my_auth_state` is `s`). `authenticated` can execute `my_auth_state`, `finish_signup` and `record_consent`. No API role (`anon`, `authenticated`, `service_role`) can execute `ensure_self_profile`. `anon` can execute none of them. |

Existing files `01`–`05` must pass unchanged. That's the regression proof for J1, J4 and J5.

### 10.2 Web (test files only)

- `apps/web/src/features/auth/server/auth-state.test.ts`: one case in `describe("authState")`. A
  raw RPC payload `{has_profile:false, has_patient_role:false, has_current_terms:true}` gives state
  `needs_finish`. `decideGate`'s table already covers `hasProfile: false` (lines 42-45); this case
  pins the RPC contract the deployed build relies on.
- `apps/web/e2e-auth/gate.spec.ts`: one new test, "partner-first account is sent to Finish sign-up".
  1. Create a confirmed email user with the existing e2e admin helper (`auth.admin.createUser`
     with `email_confirm: true`; local stack only).
  2. With `localSql` (`apps/web/e2e-auth/local-db.ts:29`), insert its `profiles` row with a known
     stored name and a current `terms_privacy` consent.
  3. Sign in by email code, expect Finish sign-up, and submit with a different typed name.
  4. Expect the signed-in home showing the **stored** name in the menu.
  5. Sign in again and expect no Finish sign-up.

  It runs in the existing local-only e2e-auth job.

### 10.3 Goal-to-test map

| Goal | Tests |
|---|---|
| G1 | 10.1-2, 10.2 web unit, 10.2 e2e |
| G2 | 10.1-3, 10.1-5, 10.1-6, 10.1-8, e2e |
| G3 | 10.1-1, existing 01–05 |
| G4 | 10.2 web unit (contract), deploy step 3 |
| G5 | 10.1-4, e2e second sign-in |
| G6 | 10.1-9, Q2 |
| G7 | 10.1-11 |

### 10.4 Not tested

True concurrency (J3 from two tabs) can't be driven reliably from pgTAP. The advisory lock (T1-6)
is checked in code review, and test 4 covers the sequential repeat.

## 11. Risks

| # | Risk | Handling |
|---|---|---|
| K1 | `has_profile` no longer means what its name says. A future reader may use it as "profile exists". | Legacy-name comment (§6.1), a `docs/rls-matrix.md` note, and contract C2 (T3 must not reuse the name). |
| K2 | Staff accounts with a profile and current Terms but no `patient` become patients when they finish sign-up on the patient site. | Accepted: staff may use the patient site (`docs/specs/auth.md`, Alternative E), and it takes their own explicit Terms tick. Q1 reports them separately (`has_other_role`). |
| K3 | If a `patient` role is ever removed, re-ticking Terms restores it. | Role removal is not a blocking tool. Contract C4: a future block feature uses its own flag, checked by `finish_signup()`. |
| K4 | Rollback after T3 lets partner-first accounts into the patient site without the role. | Rollback is allowed only while no partner-first account exists in that environment (§12). |
| K5 | The early path stores no new Terms row and doesn't store the 18+ tick. The first platform Terms consent (given on the partner site) covers both sites. | Matches today's behaviour. **Flag for HCQ/legal:** confirm that one platform Terms and Privacy document covers both sites (§14). |
| K6 | The Finish sign-up name is typed and then ignored on the early path. | Same as today's repeat call. Pre-filling it is queued for T5 (§14). |

## 12. Rollback

- **Trigger:** after M1, patients loop on Finish sign-up in J1 checks, or Q2 > 0.
- **Decider:** the project owner.
- **Window:** only while no partner-first account exists in that environment, which in practice
  means before T3 is applied there (K4).
- **How:** a new migration, `<timestamp>_patient_gate_role_revert.sql`, uses `create or replace`
  to restore the previous bodies and comments of the four functions:
  - `my_auth_state`: `20261123113137_identity.sql:227-259`;
  - `record_consent`: `20261123113137_identity.sql:363-404`;
  - `ensure_self_profile`: `20261124092147_patient_profiles.sql:277-309`;
  - `finish_signup`: `20261124092147_patient_profiles.sql:746-842`.

  The original texts say `create function`, which would fail on functions that already exist, so the
  revert must use `create or replace`. The same PR removes `06_patient_gate.test.sql` and the two web
  test additions, because they assert T1 behaviour. The revert is run through `pnpm db:reset` and
  `pnpm db:test` locally first.
- **Data:** rows T1 wrote (`patient` roles, self profiles, marketing consents) are valid under the
  old code and stay.

## 13. Contracts for later tasks

| # | Contract | Owner | Check |
|---|---|---|---|
| C0 | CI staging and production migration jobs exist before any T1 deploy | project owner | §9 |
| C1 | T3 does not deploy to an environment before T1 step 7 has passed there | T3 deploy order | T3 spec §deploy |
| C2 | T3's `my_partner_state()` does not use the key `has_profile`; it uses `has_account_profile` (a `profiles` row exists) | T3 | T3 review |
| C3 | Dropped (project owner, 2026-11-27): the web gate keeps reading `has_profile` only; T1-1 already makes it correct, and a strict `has_patient_role` read would send every patient to Finish sign-up if T1 were reverted. | — | — |
| C4 | Any future function that removes `patient` revokes the account's `profile_access` rows first; any future block feature uses its own flag, which `finish_signup()` checks | admin task | Q2 / that task's pgTAP |
| C5 | `finish_partner_signup()` (T3) never overwrites an existing `profiles.full_name` and creates no role or patient profile | T3 | T3 pgTAP |

## 14. Files changed and the superseded spec

- `supabase/migrations/<timestamp>_patient_gate_role.sql` (new)
- `supabase/tests/06_patient_gate.test.sql` (new)
- `apps/web/src/features/auth/server/auth-state.test.ts` (one case)
- `apps/web/e2e-auth/gate.spec.ts` (one test)
- `docs/rls-matrix.md`: the `my_auth_state()` row (line 46), both `finish_signup(...)` rows (47 and
  61), the `record_consent` row and the internal-helpers row that lists `ensure_self_profile` (62).
  They gain the new `has_profile` meaning, the early-path writes, the patient checks and INV-1.
- `docs/AUTH.md`: the "Gate" bullet (lines 17-19) changes "no profile" to "no profile or no
  patient role".
- `docs/specs/partner-onboarding.md`: a superseded banner at the top pointing to T1–T5, with no
  other edit, **if the project owner agrees** (§16 Q2). Its F2(a) web-gate change and its "D21"
  proposal are void.

## 15. Review round 1: how each finding is handled

PO-xx ids refer to the earlier review register (`concepts_brief.md`, uncommitted). Each is glossed
here so this table stands alone.

| Finding | Sev. | Handling |
|---|---|---|
| R01 CI migrate path missing | B | C0 prerequisite (§9). §7 queries wait for it. |
| R02 no Alternatives section | B | §17. |
| R03 full-path rename of partner-first account | M | T1-5, J6, test 8. |
| R04 lock placement | M | T1-6 advisory lock before the branch. |
| R05 Terms without profile loops | M | T1-7, test 7, Q3. |
| R06 marketing version unchecked | M | T1-8. |
| R07 pgTAP fixture incomplete | M | §10.1 fixture, `plan(N)`. |
| R08 e2e setup impossible | M | §10.2: createUser, then `localSql`, then assert the stored name. |
| R09 invariant scope | M | §6.6 scope and argument, C4, T1-11. |
| R10 `record_consent` side door | M | T1-10, §6.3, test 11. |
| R11 `has_profile` name | M | §6.1 comment, K1, C2. |
| R12 sibling spec contradicts | M | §0, §14 banner (owner question Q2). |
| R13 revert would fail | M | §12: `create or replace`, test removal, window, trigger, decider. |
| R14 "no web deploy" wording | M | G4 "no production web code change"; §9 step 3. |
| R15 paths indistinguishable | M | `path:'early'` in audit (§6.4), Q3. A runtime log signal is T2's (its §8). |
| R16 re-tick restores a revoked role | M | Non-goal, K3, C4. |
| R17 name "pre-filled or retyped" | M | J2 step 3, K6, §16 Q3. |
| R18 references to an uncommitted register | M | §15 glosses each finding. |
| R19 no task index, no contracts | M | §0, §13. |
| R20 no Risks, staff accounts | M | §11 (K2), Q1 split. |
| R21 "equal to before" untestable | M | Test 1 literal values and key set. |
| R22–R27, R29–R33 | m | Catalog asserts (test 12); test 10 restated; cases 5, 6 and payload shape; exact §6 texts; "a marketing row" defined (§1); T1-2 reason; §9 db lint, PITR, record location, known patient; exact doc rows; K5; goals/non-goals and the goal-to-test map; `describe("authState")`. |
| R28 Q1 after T3 | m | §7 last bullet. |
| R34 scans fine at scale | m | No action. |
| PO-18 (early path drops marketing) | M | T1-4. |
| PO-19 (gate needs patient role, no skew) | M | T1-1. |
| PO-20 (sign-up must not rename the other side) | M | T1-5 (patient side); C5 (partner side, T3). |
| PO-21 (stale backfill assumption) | m | T1-2, §6.2 comment. |
| PO-01/03/04/06/07/09/63 (every-spec rules) | — | §8, §9 and §12; §3 inline requirements; §1 glossary; rules stated once in §5; T1-12; exact names; §6 comments plus §14 docs. |
| PO-36 (policy helpers need EXECUTE grants) | B | Not triggered: T1 adds no policy helper. The catalog test lands in T3. |

## 16. Open questions for the project owner

- **Q1. C0.** T1 can merge and run locally now, but reaches no remote database until the CI
  migration jobs exist. Set those up as a separate task before T1 deploys, or let T1 wait inside the
  first push?
- **Q2. Superseded spec.** Add a superseded banner to `docs/specs/partner-onboarding.md` (one-line
  edit), or delete the file (it was never approved)?
- **Q3. Name on the early path** (K6). Accept "typed name ignored, stored name kept" for now, with
  pre-filling in T5?
- **Q4. Legal (K5),** for HCQ: one platform Terms and Privacy document covers both sites.

## 17. Alternatives considered

| Alternative | Why not |
|---|---|
| Gate option (ii): keep `has_profile`, make the web gate read `has_patient_role` | Needs a web deploy, and creates version skew: an old build with a new database, or the reverse, either lets partner-first accounts in or loops patients. Rejected by the project owner. |
| Grant `patient` to every account automatically (trigger on `profiles`) | Breaks the project owner's decision that a partner account holds no patient role or records unless the person signs up on the patient site. |
| A row lock on `profiles` instead of the advisory lock (T1-6) | Locks nothing when there's no profile, and doesn't cover the full path. |
| Record the marketing choice on every early-path call (T1-4) | Duplicates the Profile toggle, and a repeat Finish sign-up could silently change a later choice. |
| Read the role through `has_role('patient')` (T1-9) | Ties the gate to `has_role()`'s MFA rules, which T3 changes. |
| Triggers on `user_roles` / `profile_access` to enforce INV-1 (T1-11) | They guard a role removal that nothing performs; C4 binds the future revoke function instead. |
| Leave `record_consent()` as is (T1-10) | A partner-first account could write a marketing row through it, and the screen's later choice would be dropped. |
