# Goldfish Review Report: T1 patient sign-up gate

**Target:** `/Users/masum/Desktop/acurexpress/docs/specs/partner-t1-patient-gate.md` (lines 1-354)
**Mode:** BRAINSTORM, multi-lens
**Date:** 2026-11-26

Owner-fixed decisions were not challenged by any reviewer. These are option (i) for `has_profile`, the additive `has_patient_role` key, no web deploy, the early-path grant, `ensure_self_profile` and the marketing write, idempotence, the invariant, P16 and P17. Every finding below is about the author's proposals (T1-2 to T1-8, pre-flight, deploy, rollback, tests) or about gaps around the fixed decisions.

## Reviewer status

| Reviewer                       | Role title                            | Status    | Own severity counts                                        |
| ------------------------------ | ------------------------------------- | --------- | ---------------------------------------------------------- |
| `egm-design`                   | Skeptical Architect Brainstormer      | completed | 1 blocker, 4 major, 6 minor                                |
| `egm-codebase-details`         | Codebase Accuracy Brainstormer        | completed | 0 blocker, 7 major (incl. 2 observability), 6 minor, 2 nit |
| `egm-zoom-out`                 | Simplicity and Scope Brainstormer     | completed | 0 blocker, 1 major, 4 minor, 4 nit                         |
| `egm-comprehension`            | Naive Reader Brainstormer             | completed | 0 blocker, 6 major, 8 minor                                |
| `egm-implementation-readiness` | Implementation Readiness Brainstormer | completed | 1 blocker, 7 major, 12 minor                               |
| `egm-structural`               | Document Structure Brainstormer       | completed | 1 blocker, 7 major, 8 minor                                |
| `egm-inventive-catalyst`       | Inventive Catalyst Brainstormer       | completed | 0 blocker, 4 major, 4 minor                                |

All seven completed on the first attempt. None needed a retry.

## Where the reviewers agree the spec is right

- The scope is right: one migration, three `create or replace` statements, no new objects, no change to production web code. Zoom-out calls it the smallest change that fits the fixed decisions.
- The line citations are accurate: `identity.sql:227-256/259`, `patient_profiles.sql:277-309`, `:746-842`, `:789-794`, `:845-846`, and `auth-state.ts:27-32`. No later migration redefines the three functions.
- `decideGate` already returns `needs_finish` for `has_profile=false`. The unknown key is ignored by the `MyAuthState` cast. Every gate consumer goes through `authState`: `profileGuard`, `requirePatient`, `/auth/session` and `/auth/callback`. Partner and admin do not call `my_auth_state`.
- Existing pgTAP files 01-05 keep passing. That includes 03:69-75 (repair), 03:82 (no profile) and 02:98-100 and 02:175-177 (no duplicates). Nothing asserts audit order, so T1-3 is safe.
- Audit payloads `{role}`, `{type}` and `{fields}` carry no PII. Audits are written only when a row is actually added, so idempotence and audit already fit together (inventive catalyst).
- `database.types.ts:246-247` types `my_auth_state` as `Json`, so `db:types` shows no diff. `06` is the next free test number. D21 and D22 are taken.
- T1-7 (a direct `user_roles` read) and leaving the name un-pre-filled in T1 are the simplest choices.

## Prioritized findings

### Blockers

#### T1-R01. The CI job that applies migrations to staging and production does not exist. Severity: Blocker

- **Reviewer lenses:** `egm-design`, `egm-implementation-readiness`. The synthesizer checked the evidence.
- **Affected scope:** §9 steps 3 and 6, §7.
- **Discrepancy:** §9 says "The existing GitHub Actions path applies M1 to staging". `ci.yml:141-147` is only a `TODO(deploy)` comment. `ci.yml:16` says "No remote credentials are used anywhere in this file". `DEPLOYMENT.md:3` says "Nothing here is set up yet". `DEPLOYMENT.md:78` and `:98` mark the `db push` job as TODO, to be enabled "once the first migration exists". The rule is that only CI applies migrations remotely, so nobody can carry out steps 3 and 6. It is also unclear whether a "deployed patient web app" exists at all yet.
- **Recommendation:** add a prerequisite to §9: the staging and production migration jobs and their GitHub environments must be enabled (DEPLOYMENT.md §5 and checklist line 98), and the spec names who enables them. Otherwise T1 merges but stays unapplied. Never fall back to the SQL editor. If no remote is live yet, say so and simplify §7 and §9.

#### T1-R02. The spec has no Alternatives Considered section. Severity: Blocker (document standard)

- **Reviewer lens:** `egm-structural`.
- **Affected scope:** whole document, §5.
- **Discrepancy:** under the feature-spec standard, a spec that proposes a single path with no rejected alternatives fails. T1-1 cites "the reviewer disagreement" but does not link to it. T1-2, T1-4, T1-6 and T1-7 each pick one mechanism without naming an alternative.
- **Recommendation:** add an Alternatives section. Cover option (ii) for the gate and why it was rejected: skew, a fail-closed loop, a web deploy. Add one rejected alternative each for T1-2 (guard or trigger), T1-4 (any version or current version), T1-6 (row lock or advisory lock) and T1-7 (direct read or helper). Several items below (R04, R09, R10) supply that material. _This is a standards blocker, not a correctness blocker. No other lens raised it (see Contradictions)._

### Major

#### T1-R03. On the full path, a partner-first account with stale Terms has its stored name overwritten. Severity: Major

- **Reviewer lenses:** `egm-design`, `egm-zoom-out`, `egm-comprehension`, `egm-implementation-readiness`, `egm-inventive-catalyst` (5 of 7).
- **Affected scope:** §3 req 2, T1-5, §4 J5, §6.3, §13 PO-20.
- **Discrepancy:** T1-5 protects only the early path. Suppose `terms_privacy` is bumped after partner sign-up. The account then takes the full path, and `on conflict (id) do update set full_name = excluded.full_name` (`patient_profiles.sql:819`) replaces the partner-side name with the retyped one. `mirror_profile_name` (`:716-740`) and `ensure_self_profile` then spread it further. This is the PO-20 harm, yet §13 marks PO-20 closed for the patient side.
- **Recommendation:** decide this in T1, since T1 owns `finish_signup`. The preferred fix (design, implementation readiness, inventive catalyst) is to read `v_is_patient` before the upsert and rename only when the account already held `patient`. That keeps J5 and makes T1-5 true on both paths. The alternative (zoom-out) is to accept the rename explicitly and re-scope PO-20 to "current Terms only". Either way, add journey J6 and a pgTAP case: profile + stale Terms + no role leads to role, self profile, one Terms row, one marketing row, and the name kept or replaced as decided.

#### T1-R04. The lock is taken after the branch is chosen, covers only the early path, and locks nothing when there is no row. Severity: Major

- **Reviewer lenses:** `egm-design`, `egm-inventive-catalyst` (major); `egm-codebase-details`, `egm-zoom-out`, `egm-comprehension`, `egm-implementation-readiness` (minor).
- **Affected scope:** T1-6, §6.3 pseudocode, §4 J3, §3 req 5, §10.3.
- **Discrepancy:**
  - `has_current_terms` is read before the lock, which sits inside the early branch only.
  - Two concurrent full-path calls (a J4 double-click, or two J5 tabs) can both insert `terms_privacy` and marketing rows plus two `consent.recorded` audits (`:831-837`). Or they fail with 23505 on `profile_access_one_self_idx` (`:106-107`), which the web shows as "unavailable" (`actions.ts:247-252`). That breaks req 5.
  - `select ... for update` on a missing `profiles` row locks nothing.
  - The lock also serialises `ensure_self_profile`, but the spec does not say so. Without the lock, two early-path calls race on the self index.
- **Recommendation:** right after the argument and identity checks, and before choosing a path, take `pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0))`. Do not lock `auth.users`, which would block GoTrue. Then evaluate `has_current_terms`. Document the key-prefix convention and the reliance on READ COMMITTED plus VOLATILE. If the row lock is kept instead, give the exact statement (`perform 1 from public.profiles where id = v_uid for update;`), say it runs before every early-path read and write, and narrow J3 to the early path.

#### T1-R05. Current Terms with no `profiles` row leaves the gate looping on Finish sign-up. Severity: Major

- **Reviewer lenses:** `egm-codebase-details`, `egm-comprehension`, `egm-implementation-readiness` (major); `egm-design`, `egm-inventive-catalyst`, `egm-structural` (minor).
- **Affected scope:** §3 req 4, §6.3, T1-6.
- **Discrepancy:** the early path branches on `has_current_terms` alone. With no profiles row, the role is granted, `ensure_self_profile` returns at `:289`, `has_profile` stays false, and every submit takes the early path again. No current writer can produce this state, but T3 adds a new consent writer, and the state already exists in today's code. Req 4 says the gate must never loop.
- **Recommendation:** take the early path only when `has_current_terms(v_uid) and exists(profiles row)`, and fall through to the full path otherwise. The upsert creates the profile, and an extra Terms row is harmless. The alternative is to raise a closed P0001 error. Also state the precondition ("every terms_privacy writer creates profiles in the same transaction") as a contract for T3. Add a pgTAP case, and add a Q3 pre-flight count for this state.

#### T1-R06. The early path never reads or checks the marketing version. Severity: Major

- **Reviewer lenses:** `egm-codebase-details`, `egm-comprehension`, `egm-implementation-readiness` (major); `egm-zoom-out` (minor).
- **Affected scope:** §6.3 pseudocode, T1-4.
- **Discrepancy:** `v_marketing_version` and the `legal versions missing` (P0001) check sit after today's early return (`:796-800`). If the pseudocode's "current marketing version" is not read, the insert violates `document_version not null` (`identity.sql:88`) with 23502 instead of the closed P0001.
- **Recommendation:** move the `legal_versions` reads and the P0001 check above the branch, or do them inside the early branch only when a marketing row is needed. Write down which one.

#### T1-R07. The pgTAP partner-first fixture is incomplete. Severity: Major

- **Reviewer lenses:** `egm-codebase-details`, `egm-comprehension`, `egm-implementation-readiness`.
- **Affected scope:** §10.1 tests 2-3.
- **Discrepancy:** `finish_signup` raises 42501 without a confirmed email or phone (`:776-779`). It raises 22023 without an `auth.identities` row whose provider matches the source (`:782-787`). The spec lists only a profiles row and a Terms row.
- **Recommendation:** list the fixture exactly:
  - `auth.users` with `email_confirmed_at` set (`@example.test`);
  - `auth.identities` with provider `'email'` (style of 02:14-25 and 03:12-19);
  - `profiles` (name 2-80 characters);
  - `consents` with `terms_privacy`, `document_version` taken from `legal_versions`, `granted=true`, `source='email'`;
  - the `request.jwt.claims` shape;
  - the `plan(N)` count, with test numbers matching it.

#### T1-R08. The e2e `partner-first.spec.ts` cannot work as written. Severity: Major

- **Reviewer lenses:** `egm-codebase-details`, `egm-implementation-readiness` (major); `egm-design` (minor); `egm-zoom-out` (nit, placement).
- **Affected scope:** §10.2.
- **Discrepancy:**
  - `profiles.id` has a foreign key to `auth.users` (`identity.sql:12`), and an OTP user is created only at verify (`actions.ts:103`).
  - The identity and confirmation checks apply here as in R07.
  - `settledSignedIn` asserts the _typed_ name (`helpers.ts:112-122`), but T1-5 keeps the _stored_ name.
- **Recommendation:**
  1. Create the user with `admin().auth.admin.createUser({ email, email_confirm: true })`.
  2. Insert the profile and the current Terms row with `localSql`, reading the version from `legal_versions`.
  3. Sign in, type a different name, and assert `menuName(storedName)`. Do not reuse `signUpWithEmail` or `settledSignedIn` unchanged.
  4. Confirm that `purgeTestUsers` (`local-db.ts:54`) cleans up.
  5. Note that the spec also runs in the CI `e2e-auth` job (`ci.yml:112-131`).

  Optional (zoom-out): add it as a second test in `gate.spec.ts` instead of a new file.

#### T1-R09. The invariant's scope and enforcement are inconsistent. Severity: Major

- **Reviewer lenses:** `egm-design`, `egm-comprehension`, `egm-structural` (major); `egm-inventive-catalyst` (minor).
- **Affected scope:** §3 req 6, T1-2, §6.2, §7 Q2, §10.1 test 8.
- **Discrepancy:**
  - Req 6 and Q2 cover every active `profile_access` grant. T1-2 guards only the self grant.
  - Dependents are covered only transitively: `create_dependent` requires a self profile (`:371-374`, `:399-400`).
  - Planned writers (second guardian, carer, handover, `:5` and `:97`) and any future delete of the `patient` role in `user_roles` would break the invariant without any check catching it.
- **Recommendation:** define "active patient-profile grant" as "any relationship, `revoked_at is null`". State the transitive argument through `self_profile_id`, and state that any function that revokes the role must revoke grants first. Optionally (design) add a constraint trigger on `profile_access` and a delete guard on `user_roles`. Both are new objects, which conflicts with §8 "no new objects" (see Contradictions).

#### T1-R10. Other functions still treat "profiles row exists" as "finished sign-up", and `record_consent` is a side door. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst` (major); `egm-design`, `egm-codebase-details`, `egm-structural` (minor); `egm-zoom-out` (nit).
- **Affected scope:** §6.4, T1-4, T1-7.
- **Discrepancy:**
  - `record_consent` (`identity.sql:380`) is granted to `authenticated` and checks only profile + current Terms.
  - A partner-first account can call it over PostgREST and write a marketing row with source `'profile'`. T1-4 ("only if no marketing row of any version") then drops the choice made on the patient screen, which reopens PO-18.
  - `complete_step_up` (`:478-481`) and `touch_last_seen` (`:425-428`) use the same old test, but no harm follows there.
  - The "holds patient" predicate is now written by hand in four places.
- **Recommendation:** pick one and record it in Alternatives:
  - (a) add the patient-role check to `record_consent` in M1;
  - (b) add an internal helper `public.is_patient_account(uuid)` with no API grants, used everywhere (a new object);
  - (c) narrow T1-4 to "no marketing row whose source is not `'profile'`";
  - (d) accept and document that marketing consent is platform-wide.

  Note this for T3 in any case.

#### T1-R11. `has_profile` no longer means what its name says, and a sibling key will carry the old meaning. Severity: Major

- **Reviewer lenses:** `egm-inventive-catalyst`, `egm-structural` (major); `egm-comprehension`, `egm-implementation-readiness`, `egm-design` (minor).
- **Affected scope:** T1-1 (fixed, not challenged), §4 J2 step 5, §6.1, §6.4.
- **Discrepancy:** only a sentence in a journey step keeps T3 from misreading the key. `partner-onboarding.md:342` plans `my_partner_state()` with its own `has_profile` meaning "profile exists". The shared-auth extraction makes that collision a lasting source of bugs.
- **Recommendation:** keep option (i) exactly as fixed. Have the `comment on function` and the `rls-matrix.md` row call `has_profile` a patient-scoped legacy name. Optionally add an accurately named alias such as `patient_signup_complete` or `profile_exists`, with a pgTAP check that the alias equals `has_profile`. Add a T3 contract that the partner gate uses a distinct key, and make updating `MyAuthState` a named T2 obligation, not "may add later".

#### T1-R12. The sibling `partner-onboarding.md` contradicts T1 and is not updated. Severity: Major

- **Reviewer lenses:** `egm-structural` (major); `egm-implementation-readiness`, `egm-codebase-details` (minor).
- **Affected scope:** §12; sibling §4 F2(a)-(c) (`:100-102`), §17, §19 (`:614`).
- **Discrepancy:**
  - Sibling F2(a) puts the check `has_profile and has_current_terms and has_patient_role` in the web gate, which is a web change.
  - Sibling F2(c) describes a window that T1 removes.
  - Sibling §19 proposes D21, but T1-8 says D21 is taken and reserves D23.
  - The F2 test in sibling §17 duplicates T1 §10.1 tests 2-3.
- **Recommendation:** in the T1 PR (per PO-63), mark sibling F2 "superseded by T1-1", change the sibling's D-number to D23, point its F2 test at T1, and add a split note to the sibling header.

#### T1-R13. As written, the rollback migration fails CI and leaves its own limits unstated. Severity: Major

- **Reviewer lenses:** `egm-implementation-readiness` (major); `egm-structural` (minor); `egm-zoom-out` (nit).
- **Affected scope:** §11.
- **Discrepancy:**
  - CI runs `pnpm db:test` on every PR (`ci.yml:107`). After the revert, `06_patient_gate.test.sql` fails, so the revert PR cannot pass the only allowed path.
  - The copied bodies at `identity.sql:227` and `patient_profiles.sql:277` use `create function`.
  - The revert drops `has_patient_role`, so rollback is also blocked once any code reads that key, not only after T3.
  - The spec gives no trigger criteria and names no decider.
- **Recommendation:** the revert PR also reverts `06` and the `auth-state.test.ts` case, and every `create function` becomes `create or replace`. Prove the revert locally (reset, then 01-05 pass). Widen the blocked condition to "T3 deployed, or any deployed code reads `has_patient_role`". Name the trigger (for example, J1 fails or Q2 > 0 after apply) and who decides. Zoom-out would write the revert only when needed (see Contradictions).

#### T1-R14. "No web deploy" is stated more strongly than the facts allow. Severity: Major

- **Reviewer lenses:** `egm-design` (major); `egm-implementation-readiness` (minor).
- **Affected scope:** §3 req 4, §6.4, §9, §12.
- **Discrepancy:** the PR changes files under `apps/web` (a test and an e2e spec). The Vercel Ignored Build Step is `npx turbo-ignore` on `main` (`DEPLOYMENT.md:29,32`), so merging rebuilds web. The deployed build may not exist yet (`DEPLOYMENT.md:3`).
- **Recommendation:** restate req 4 as: "No production web code change. The gate is correct in either order, migration before or after any web build. A rebuild is harmless." The owner-fixed intent is unchanged. Alternatively, move the web test changes to a follow-up PR.

#### T1-R15. You can't tell the early path from the full path, and nothing signals a gate loop. Severity: Major

- **Reviewer lens:** `egm-codebase-details` (observability).
- **Affected scope:** §6.3, §7, §9.
- **Discrepancy:**
  - `finish_signup` returns void.
  - The web logs only `auth.finish_signup outcome ok` (`actions.ts:255`).
  - `role.granted {role: patient}` looks the same on both paths, so on-call cannot count partner-first conversions or confirm that Q1 is falling.
  - A success that leaves the gate at `needs_finish` returns `{ok:true, state:'needs_finish'}` and is not flagged.
- **Recommendation:** add the non-PII key `path: 'early'` to the `role.granted` metadata, and post-check its count. Add a read-only Q3 for two states: profile + Terms + role with no self grant, and current Terms with no profile. Expect 0. Queue a T2 web outcome `still_needs_finish`. List the new early-path error codes (P0001, 23505) for support.

#### T1-R16. A user can restore a revoked `patient` role by re-ticking Terms. Severity: Major

- **Reviewer lens:** `egm-codebase-details`.
- **Affected scope:** T1-4 (fixed early-path grant, not challenged), §5.
- **Discrepancy:** `user_roles` is meant for "admin functions later" (`identity.sql:68`). Any future admin "remove patient" action is undone by the next Finish sign-up.
- **Recommendation:** record in §5 that removing the role is not a valid way to block a patient: use an auth ban or a separate block flag. Or make the early path refuse when a block flag exists. Note it for T3 and the admin app.

#### T1-R17. The typed name is silently dropped, and J2 contradicts §6.3. Severity: Major

- **Reviewer lenses:** `egm-comprehension` (major); `egm-codebase-details`, `egm-design`, `egm-inventive-catalyst`, `egm-structural` (minor).
- **Affected scope:** §4 J2 step 3, §6.3, §14.
- **Discrepancy:** J2 says the name is "pre-filled or retyped", but `login-panel.tsx:281` passes no `defaultName`, so in T1 the field is always empty. The user types a name, it is ignored, and the header shows the stored name, which looks like a bug.
- **Recommendation:** change J2 to "retyped; validated, then ignored". In §14, add the owner question of whether this user-facing mismatch is acceptable until T2/T5. Note that `FinishSignupStep` already accepts `defaultName` (`finish-signup-step.tsx:18,23,28`, tested) and that `my_auth_state().full_name` already feeds `auth.fullName`. The follow-up is then only one prop and needs no database change.

#### T1-R18. Traceability depends on a file that is never committed. Severity: Major

- **Reviewer lenses:** `egm-structural` (major); `egm-comprehension` (minor).
- **Affected scope:** header, T1-1, §13, §14.
- **Discrepancy:** every PO-xx ID, P16, P17 and "the reviewer disagreement" resolve only to `concepts_brief.md`, which is "not for commit". The §13 row for PO-03 claims "no reference to the original brief" while the header references the working file.
- **Recommendation:** add a one-line gloss for each PO-xx and P-item, or commit a trimmed register (for example under `docs/specs/reviews/`). Record owner decisions through a committed reference.

#### T1-R19. The T1-T5 split has no index, and T1's contracts on later tasks are scattered in prose. Severity: Major

- **Reviewer lens:** `egm-structural` (two findings merged).
- **Affected scope:** header, J2 step 5, T1-4, §6.3, §9 last line, §11.
- **Discrepancy:** no document defines T2-T5, and "T2 or T5" is not a home. T1 places at least five contracts on later tasks, enforced only by prose:
  1. do not read `has_profile` as "profile exists";
  2. do not deploy before §9 step 7;
  3. `finish_partner_signup` writes no marketing row;
  4. `finish_partner_signup` writes no `profile_access` row;
  5. the rollback block is "recorded in T3's rollback section", which does not exist.
- **Recommendation:** add a parent task index, either in the sibling or in a new `docs/specs/` file (allowed under `docs/specs/*`). Add a "Contracts for later tasks" section that pairs each contract with its check, for example a T3 pgTAP test. Name one task for the name pre-fill.

#### T1-R20. There is no Risks section, and staff accounts are missing from the analysis. Severity: Major

- **Reviewer lenses:** `egm-structural` (major); `egm-comprehension` (minor).
- **Affected scope:** missing section; §6.2 mentions "staff", §7 Q1, §14.
- **Discrepancy:** a staff account with a profile, current Terms and no `patient` role is `signed_in` today. After T1 it is sent to Finish sign-up and, on submit, becomes a patient. §7 says "They lose nothing", and nothing addresses giving such an account a patient side it never had.
- **Recommendation:** add a Risks section. Cover staff accounts (split Q1 by other roles held, and ask the owner), the concurrency race (R04), the rollback window (R13), the key-name hazard (R11) and predicate drift (R10). Add "staff account" to the glossary.

#### T1-R21. §10.1 test 1 ("equal to before") cannot be implemented. Severity: Major (highest reported)

- **Reviewer lenses:** `egm-implementation-readiness` (major); `egm-codebase-details`, `egm-comprehension`, `egm-design`, `egm-structural` (minor).
- **Affected scope:** §10.1 test 1.
- **Discrepancy:** pgTAP runs after M1 is applied, so there is no "before" to compare against.
- **Recommendation:** assert literal values instead: `has_profile = true`, `has_patient_role = true`, `has_current_terms = true`, `full_name` = the typed name, `last_seen_at is not null`, `needs_step_up = false`. Also assert that `json_object_keys` returns exactly those six keys.

### Minor

| ID     | Finding (short)                                                                                                                                                                                                                                                                                                                                                              | Reviewers                  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| T1-R22 | §10.1 test 9 should also assert `prosecdef`, `proconfig = {search_path=""}` and `provolatile='s'` for `my_auth_state`. `create or replace` drops any SET clause the new text omits, and no test checks `proconfig` today. It should also say that it adds `anon` and `service_role` on top of 03:50.                                                                         | design, impl-readiness     |
| T1-R23 | §10.1 test 7 does not prove ordering. Restate it as "a new user on the full path gets exactly one self grant and one `patient` role" (under T1-2 that proves the order).                                                                                                                                                                                                     | impl-readiness             |
| T1-R24 | Missing test cases: the early path with `p_marketing=false` stores `granted=false`; an existing marketing row with `p_marketing=true` adds no row (documented as intended ignored input); audit payloads contain only `{role}`, `{type}` or `{fields}`; name the existing file that covers J5's rename.                                                                      | impl-readiness, structural |
| T1-R25 | §6.1 needs exact text: replace `<unchanged expression>` with "copy `identity.sql:249-253` verbatim", declare `v_is_patient boolean`, and give the exact `comment on function` text for all three functions.                                                                                                                                                                  | impl-readiness             |
| T1-R26 | T1-4 and the §6.3 pseudocode should define "a marketing row" as any version and either granted value, with the audit firing only on insert.                                                                                                                                                                                                                                  | comprehension              |
| T1-R27 | The T1-2 rationale "makes a rerun of the backfill safe" protects nothing, because applied migrations never rerun. Justify the guard as protection against future callers (T3, admin) and match the comment text.                                                                                                                                                             | zoom-out                   |
| T1-R28 | §7 "Q1 can only fall" holds only until T3. After T3, Q1 is expected to grow, and Q2 = 0 is the hard check.                                                                                                                                                                                                                                                                   | inventive                  |
| T1-R29 | §9 gaps: add `pnpm supabase db lint` (SUPABASE.md §6.5, ci.yml:108); take a PITR marker before the production apply (SUPABASE.md §14, DEPLOYMENT.md:50); say where production counts are recorded after merge; give the action if Q2 > 0 after apply; the J1 production check assumes the project owner's account holds `patient`, so name a known patient account.          | impl-readiness, structural |
| T1-R30 | §12 docs: `rls-matrix.md` lists `finish_signup` twice (lines 47 and 61) and keeps `ensure_self_profile` in a grouped row (62), so name the rows to edit. `AUTH.md` has no "§Gate" heading (the gate is a bullet at 17-19). Optionally annotate `docs/specs/auth.md:314` ("nothing else").                                                                                    | codebase, impl-readiness   |
| T1-R31 | The early-path Terms tick writes no row. State that one platform `terms_privacy` document and version covers both sites, and that the 18+ tick is not stored, as today. Flag this for HCQ/legal confirmation.                                                                                                                                                                | comprehension, design      |
| T1-R32 | Document hygiene: split §3 into Goals and Non-goals; add a requirement-to-test table; state each normative rule once (the name rule appears 5 times, "no web deploy" 5 times); explain the line range 227-256 vs 227-259; align terms with the sibling ("partner-only user", "owner"); give full paths for `local-db.ts`, the e2e-auth directory and the workflow job names. | structural, comprehension  |
| T1-R33 | §10.2: put the new `auth-state.test.ts` case in `describe("authState")` with a raw payload; the `decideGate` table already has a `hasProfile:false` row (lines 42-45).                                                                                                                                                                                                       | impl-readiness             |
| T1-R34 | Q1 and Q2 do full scans, and the gate adds one PK lookup per call. Fine at current scale, so no action. Recorded for completeness.                                                                                                                                                                                                                                           | design                     |

## Contradictions between reviewers

1. **How much pre-flight.** Zoom-out (R-minor) would cut Q1/Q2 to one informational production run: both are 0 by construction, and M1 writes no data. Codebase details and implementation readiness want more: a Q3 for the loop and orphan states, Q2 as a CI smoke query, and Q1 split by staff roles (structural). Synthesizer view: Q3 targets a real new failure mode (R05) and is cheap. The repeated staging and production before/after runs are the part worth trimming.
2. **How to enforce the invariant (R09).** Design wants constraint triggers on `profile_access` and `user_roles`. Zoom-out and the spec's §8 ("no new objects") favour the single guard. Comprehension and structural accept documenting the transitive argument. This is an owner call, and the Alternatives section (R02) should record it.
3. **A shared predicate helper (R10).** Inventive catalyst and structural propose `is_patient_account(uuid)`. Zoom-out calls T1-7's direct read the simplest choice. The helper conflicts with "no new objects".
4. **`record_consent` (R10).** Zoom-out calls it harmless, saying it "makes the T1-4 rule skip correctly". Inventive catalyst, design and codebase details say it silently drops the choice made on the patient screen, which reopens PO-18. These lead to opposite conclusions about the same behaviour, so the owner must decide whether marketing consent is platform-wide.
5. **Full-path rename (R03).** Zoom-out offers "accept the rename" as an equal option. Design, implementation readiness and inventive catalyst prefer the conditional rename. Owner decision.
6. **Rollback artifact (R13).** Zoom-out says to write the revert only if needed. Implementation readiness says to pre-write it and prove it locally, because it must pass CI.
7. **Concurrency testability (R04).** The spec (§10.3) and implementation readiness accept code review only. Design says a two-session test (dblink, or two `localSql` sessions) is feasible.
8. **Scope of the `finish_signup` fix.** Inventive catalyst proposes replacing both branches with one convergent, lock-serialised reconciler, which fixes R03, R04 and R05 together. The other reviewers propose targeted patches to the existing two-branch shape. The reconciler is a larger diff, and it needs 01-05 to prove J4 and J5 unchanged.
9. **Traceability rows.** Zoom-out wants the T1-8 and §13 process rows cut to one line. Structural wants them expanded and backed by a committed register (R18).
10. **Missing Alternatives section as a blocker (R02).** Only structural raised it, as a standard-compliance blocker. No correctness reviewer treats it as gating.
11. **Placing the e2e test (R08).** Zoom-out says add it to `gate.spec.ts`. The spec and implementation readiness keep a separate `partner-first.spec.ts`.

## Findings table

| ID     | Severity           | Section                       | Finding                                                                                                              | Proposed fix                                                                                                                                   | Reviewers                                                              |
| ------ | ------------------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| T1-R01 | Blocker            | §9 steps 3, 6; §7             | The CI migration-apply path does not exist (`ci.yml:141-147` TODO; `DEPLOYMENT.md:3,78,98`)                          | Make enabling the staging and production `db push` jobs a named prerequisite; never use the SQL editor; restate §7 and §9 if no remote is live | design, impl-readiness                                                 |
| T1-R02 | Blocker (standard) | whole doc, §5                 | No Alternatives Considered section                                                                                   | Add one: gate option (ii), plus one rejected alternative each for T1-2, T1-4, T1-6 and T1-7                                                    | structural                                                             |
| T1-R03 | Major              | T1-5, J5, §6.3, §13 PO-20     | Partner-first account with stale Terms takes the full path and is renamed (`:819`)                                   | Rename only if the account already held `patient`, or accept explicitly; add J6 and a pgTAP case                                               | design, zoom-out, comprehension, impl-readiness, inventive             |
| T1-R04 | Major              | T1-6, §6.3, J3, req 5, §10.3  | Lock taken after the branch, early path only, no-op without a row; the full path can duplicate consents or hit 23505 | Per-account `pg_advisory_xact_lock` before choosing the path; or give the exact row-lock statement and narrow J3                               | design, inventive, codebase, zoom-out, comprehension, impl-readiness   |
| T1-R05 | Major              | req 4, §6.3                   | Current Terms with no profiles row loops on `needs_finish`                                                           | Early path only if a profiles row exists, else the full path (or P0001); a T3 precondition contract; pgTAP case; Q3                            | codebase, comprehension, impl-readiness, design, inventive, structural |
| T1-R06 | Major              | §6.3, T1-4                    | Marketing version not read or checked on the early path; 23502 instead of P0001                                      | Read `legal_versions` and raise P0001 before the branch, or inside it when needed                                                              | codebase, comprehension, impl-readiness, zoom-out                      |
| T1-R07 | Major              | §10.1 tests 2-3               | pgTAP fixture lacks the confirmed user, identity row, JWT claims and plan count                                      | List every fixture row (02:14-25 / 03:12-19 style) and `plan(N)`                                                                               | codebase, comprehension, impl-readiness                                |
| T1-R08 | Major              | §10.2                         | e2e setup impossible (FK to `auth.users`, identity checks); helper asserts the typed name                            | `createUser(email_confirm)`, then `localSql` inserts, then assert the stored name; CI job note; optionally put in `gate.spec.ts`               | codebase, impl-readiness, design, zoom-out                             |
| T1-R09 | Major              | req 6, T1-2, §6.2, Q2, test 8 | Invariant covers all grants but is enforced only on self grants; role removal unguarded                              | Define the scope, state the transitive argument and the revoke-first rule; optionally add triggers (new objects)                               | design, comprehension, structural, inventive                           |
| T1-R10 | Major              | §6.4, T1-4, T1-7              | `record_consent` and others still use "profile exists"; side door drops the screen's marketing choice                | Patient check in `record_consent`, or an internal helper, or narrow T1-4 by source, or document platform-wide consent                          | inventive, design, codebase, structural, zoom-out                      |
| T1-R11 | Major              | J2 step 5, §6.1, §6.4         | `has_profile` name versus meaning; `my_partner_state` plans the same key with a different meaning                    | Legacy-name comment and matrix note; optional accurate alias; T3 distinct-key contract; named T2 `MyAuthState` task                            | inventive, structural, comprehension, impl-readiness, design           |
| T1-R12 | Major              | §12; sibling F2, §17, §19     | Sibling spec contradicts T1 (web gate change, D21)                                                                   | Mark sibling F2 superseded, change D21 to D23, point its test at T1, add a split note, all in the same PR                                      | structural, impl-readiness, codebase                                   |
| T1-R13 | Major              | §11                           | Revert fails CI (`06` test); `create function` copies; blocked window too narrow; no trigger                         | Revert `06` and the web test too; use `create or replace`; prove locally; widen the blocked condition; name trigger and decider                | impl-readiness, structural, zoom-out                                   |
| T1-R14 | Major              | req 4, §6.4, §9, §12          | "No web deploy" is false as stated (turbo-ignore rebuilds on `apps/web` changes)                                     | Restate as "no production web code change; correct in either order"                                                                            | design, impl-readiness                                                 |
| T1-R15 | Major              | §6.3, §7, §9                  | Early path and full path indistinguishable; no loop signal                                                           | `path:'early'` in audit metadata; Q3 post-check; T2 `still_needs_finish` log; error-code list                                                  | codebase                                                               |
| T1-R16 | Major              | T1-4, §5                      | User can restore a revoked `patient` role by re-ticking Terms                                                        | Document that role removal is not a block mechanism (use a ban or block flag); note for T3 and admin                                           | codebase                                                               |
| T1-R17 | Major              | J2 step 3, §6.3, §14          | "Pre-filled or retyped" is wrong; typed name silently ignored                                                        | J2 "retyped, ignored"; owner question in §14; cite the existing `defaultName` prop and `full_name` key                                         | comprehension, codebase, design, inventive, structural                 |
| T1-R18 | Major              | header, T1-1, §13             | PO, P and disagreement references resolve only to the uncommitted `concepts_brief.md`                                | Inline one-line glosses or commit a trimmed register                                                                                           | structural, comprehension                                              |
| T1-R19 | Major              | header, J2, §9, §11, §6.3     | No T1-T5 index; contracts on later tasks only in prose                                                               | Task index plus a "Contracts for later tasks" section, each with its check                                                                     | structural                                                             |
| T1-R20 | Major              | missing; §6.2, §7 Q1          | No Risks section; staff accounts would be made patients                                                              | Add Risks; split Q1 by other roles; owner question; glossary entry                                                                             | structural, comprehension                                              |
| T1-R21 | Major              | §10.1 test 1                  | "Equal to before" untestable                                                                                         | Literal expected values plus an exact key set                                                                                                  | impl-readiness, codebase, comprehension, design, structural            |
| T1-R22 | Minor              | §10.1 test 9                  | No catalog checks for `prosecdef`, `proconfig`, volatility                                                           | Add catalog assertions; note the added roles                                                                                                   | design, impl-readiness                                                 |
| T1-R23 | Minor              | §10.1 test 7                  | Assertion does not prove ordering                                                                                    | "Exactly one self grant and one role for a new user"                                                                                           | impl-readiness                                                         |
| T1-R24 | Minor              | §10.1                         | Missing cases: `p_marketing=false`, ignored choice, audit payload shape, J5 file                                     | Add the cases; name the J5 test file                                                                                                           | impl-readiness, structural                                             |
| T1-R25 | Minor              | §6.1                          | Placeholder expression, missing declaration, no comment text                                                         | Copy `identity.sql:249-253`; declare `v_is_patient`; give the comment text                                                                     | impl-readiness                                                         |
| T1-R26 | Minor              | T1-4, §6.3                    | "Marketing row" not defined precisely                                                                                | Any version, either granted value; audit only on insert                                                                                        | comprehension                                                          |
| T1-R27 | Minor              | T1-2                          | Backfill-rerun rationale is moot                                                                                     | Justify as protection against future callers; fix the comment                                                                                  | zoom-out                                                               |
| T1-R28 | Minor              | §7                            | "Q1 can only fall" holds only until T3                                                                               | Qualify; Q2 = 0 is the hard check after T3                                                                                                     | inventive                                                              |
| T1-R29 | Minor              | §9                            | Missing `db lint`, PITR marker, where counts are recorded, Q2 > 0 action, named J1 account                           | Add each step                                                                                                                                  | impl-readiness, structural                                             |
| T1-R30 | Minor              | §12                           | Wrong or ambiguous doc anchors (`rls-matrix` rows, AUTH.md heading, auth.md:314)                                     | Name the exact rows and lines to edit                                                                                                          | codebase, impl-readiness                                               |
| T1-R31 | Minor              | J2, req 2                     | Shared Terms document and the unstored 18+ tick not stated                                                           | State the assumption; flag for HCQ/legal                                                                                                       | comprehension, design                                                  |
| T1-R32 | Minor              | structure                     | Goals/Non-goals, requirement-to-test map, repeated rules, range note, terminology, full paths                        | Restructure as proposed by structural                                                                                                          | structural, comprehension                                              |
| T1-R33 | Minor              | §10.2                         | Placement of the new unit case not given                                                                             | `describe("authState")` with a raw payload                                                                                                     | impl-readiness                                                         |
| T1-R34 | Minor              | §7, §6.1                      | Cost and quota                                                                                                       | None needed at current scale                                                                                                                   | design                                                                 |
