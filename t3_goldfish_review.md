# Goldfish Review Report: T3 partner applications, statuses and review

**Target:** `/Users/masum/Desktop/acurexpress/docs/specs/partner-t3-applications.md` (lines 1-624)
**Mode:** BRAINSTORM, multi-lens
**Date:** 2026-11-27

No reviewer asked to reverse a (PO) decision or any of the other fixed points in the GoldfishContext. Where a finding comes from a fixed decision (for example the dropped status history, the single `partner` role, or one active application), it reports the consequence and suggests a way to handle it inside the decision.

## Reviewer status

| Reviewer                       | Role title                            | Status    | Own severity counts                                             |
| ------------------------------ | ------------------------------------- | --------- | --------------------------------------------------------------- |
| `egm-design`                   | Skeptical Architect Brainstormer      | completed | 1 blocker, 11 major, 9 minor                                    |
| `egm-codebase-details`         | Codebase Accuracy Brainstormer        | completed | 7 blocker, 14 major, 15 minor (+2 major, 2 minor observability) |
| `egm-zoom-out`                 | Simplicity and Scope Brainstormer     | completed | 0 blocker, 5 major, 6 minor, 2 nit                              |
| `egm-comprehension`            | Naive Reader Brainstormer             | completed | 0 blocker, 14 major, 16 minor                                   |
| `egm-implementation-readiness` | Implementation Readiness Brainstormer | completed | 3 blocker, 16 major, 11 minor                                   |
| `egm-structural`               | Document Structure Brainstormer       | completed | 1 blocker, 11 major, 12 minor                                   |
| `egm-inventive-catalyst`       | Inventive Catalyst Brainstormer       | completed | 1 blocker, 8 major, 6 minor                                     |

All seven reviewers completed on the first attempt, so none needed a retry.

**How severities were merged.** A merged finding normally keeps the highest severity any reviewer gave it, and the spread is listed. There is one exception. The codebase-details persona rates every "doc contradicts code" item as a blocker. Where the fix is only a text correction (J9, the §10.2 helper claim, the `hasPlaceholderLegalVersions` description), the synthesizer lowered the item to major or minor and says so in the finding.

**What the synthesizer checked in the repo:**

- `supabase/tests/03_patient_profiles.test.sql:194` asserts that `authenticated` sees exactly 1 `app_settings` row.
- `write_audit` is `language sql` with no request-id handling (`foundation.sql:102-116`).
- `config.toml:341-343` has TOTP `enroll_enabled = false` and `verify_enabled = false`. `[db.vault]` is commented out (`:62-63`).
- Only `actable_profile_ids` appears in a policy. `can_act_for` does not (`patient_profiles.sql:211-221`).
- `hasPlaceholderLegalVersions(versions = LEGAL_VERSIONS)` takes a record of versions (`legal.ts:20-24`).
- The existing `has_role` comment says "Any role other than patient also requires an aal2 (MFA) session" (`identity.sql:160`). The `app_role` comment says the same (`foundation.sql:25`).
- `app_settings` is "Written by migrations only" (`patient_profiles.sql:26`).
- Test 06 belongs to T1, so 07/08 is the right numbering.

## Where the reviewers agree the spec is right

- Putting enums in their own migration (M1) before M2 is correct and safe. A failed M2 leaves only unused enum values.
- The `has_role` redefinition is small and matches `identity.sql:142-162`.
- T3-20, which reuses T1's advisory lock, resolves the name and Terms race. Only the exact expression needs quoting (R33).
- The transition table in §6.10 is coherent.
- Raising `invalid_field:<column>` from the trigger with no value and no detail is the right design for PAN and GSTIN.
- T3-21, which checks list values only in the app, is a visible and harmless trade-off. Its wording about "states" is wrong (R01).
- The 08 policy-helper grant test is cheap and catches a real class of mistakes. It needs widening (R01, R40).
- `my_partner_state()` as the single routing call is the right contract shape.

---

## Blockers

### T3-R01. The `state_code` CHECK calls a function `authenticated` cannot execute (Blocker)

- **Reviewers:** design (B), implementation-readiness (B), zoom-out (minor, T3-21 contradiction).
- **Sections:** §6.2, §6.9, T3-21.
- **Finding:**
  - §6.2 makes every non-PAN/GSTIN rule a CHECK, including `state_code` in `partner_state_codes()`. §6.9 gives `partner_state_codes()` no grant.
  - Postgres checks EXECUTE on a function in a CHECK expression against the calling role. Trigger functions are not checked when they fire, which is why `set_updated_at` works with no grant.
  - So every direct applicant UPDATE would fail with 42501. §10.2 only inspects policies, so CI would not catch it.
  - The code set is not named: GST numeric `01`-`38`, or ISO letters.
  - T3-21 says states are checked only "by length and type in SQL", which contradicts §6.2.
- **Fix:**
  - Validate `state_code` in `partner_applications_validate`, or put a literal array in the CHECK. Never call a function from a CHECK.
  - Name the code set and list the codes.
  - Reword T3-21 to "state medical councils".
  - Extend 08 so it fails on any CHECK constraint or column default that depends (via `pg_depend`) on a `public` function `authenticated` cannot execute.

### T3-R02. The redefined `write_audit` can break every audited patient write (Blocker)

- **Reviewers:** inventive-catalyst (B), implementation-readiness (B), design (M), comprehension (M).
- **Sections:** T3-16, §6.9 `write_audit`, §10.1 Request id.
- **Finding:**
  - T2-C2's expression `current_setting('request.headers', true)::json ->> 'x-request-id'` raises on `''`, which a pooled connection can return after an earlier local set. It also raises on malformed JSON from a non-PostgREST caller.
  - `write_audit` runs inside `finish_signup`, `record_consent`, the step-up functions, every patient-profile writer and `sync_contacts_from_auth`.
  - `sync_contacts_from_auth` swallows the exception (`identity.sql:611-615`), so contact sync would stop with only a warning, and nobody would see it.
  - Today the function is `language sql` and cannot catch errors.
- **Fix:**
  - Give the exact body in plpgsql: `nullif(current_setting('request.headers', true), '')`, with the parse inside `begin ... exception when others then null`.
  - Add the key only when the value matches a stated UUID regex. Otherwise leave the metadata byte-identical, because T1 tests assert exact payloads.
  - Use `create or replace` with the same parameter names and repeat the revoke.
  - Add pgTAP cases for an unset header, `''`, `'{bad'` and a missing key, plus a regression check that a contact change still syncs.

### T3-R03. The dev-approve script's guard turns off in production at launch (Blocker)

- **Reviewers:** structural (B), codebase-details (B), design (M), implementation-readiness (M), comprehension (M), inventive-catalyst (M), zoom-out (M).
- **Sections:** §11, T3-17, §8 step 4, T3-19.
- **Finding:**
  - The script runs when `partner_onboarding_env_enabled = 'yes'`. Production must get exactly that secret to open onboarding at launch.
  - From that day, a documented script grants `partner_reviewer` and forges `"aal":"aal2"` in production. That contradicts T3-2, T3-19 ("no break-glass") and the MFA rule for reviewers.
  - Locally, `db reset` wipes Vault, so the script also refuses on local unless someone re-creates the secret.
- **Fix:**
  - Guard on a marker production never gets, for example a Vault secret `environment_name in ('local','staging')`, failing closed when it is absent. Never reuse the kill-switch secret.
  - Also require that both the reviewer's and the applicant's `auth.users.email` end in `@example.test`.
  - Add a pgTAP case: marker absent → the guard block raises.

### T3-R04. Running the dev script on staging writes through the SQL editor, which contradicts T1 (Blocker)

- **Reviewers:** codebase-details (B), structural (M), design (M), implementation-readiness (M), inventive-catalyst (M), zoom-out (M, move to T5).
- **Sections:** §11, §8 step 3, G11, §10.4.
- **Finding:**
  - T1 §7 says the SQL editor "is used only for these select statements". T1 §9 step 4 says "writing to it with SQL, which we don't do". The constraints also route remote changes through CI.
  - §11 inserts into `user_roles` with no `role.granted` audit row and changes status from the editor.
  - The script is underspecified. It does not say:
    - how `<id>` is found;
    - that `set local` needs `begin ... commit`;
    - the full claims JSON (`sub`, `role`, `aal`, `session_id`);
    - how the staging reviewer account is created;
    - whether the reviewer role is revoked afterwards.
  - G11 can only run after T5 exists, so in T3 it is dead weight.
- **Fix (project owner chooses):**
  - (a) Make the script local-only. The staging proof waits for the admin task, and pgTAP is the proof until then.
  - (b) Record a (PO) exception in §4 that names this script as the only allowed staging SQL write.
  - Either way:
    - write the full script text into the spec;
    - look up the application by applicant email;
    - audit the grant through `write_audit`;
    - revoke the role at the end;
    - consider moving G11 and §11 to T5 (zoom-out).

### T3-R05. pgTAP cannot read `supabase/tests/fixtures/partner-keys.json` (Blocker)

- **Reviewers:** implementation-readiness (B), codebase-details (B), zoom-out (M), structural (M), comprehension (M).
- **Sections:** §10.3, §6.4, T3-7.
- **Finding:**
  - `supabase test db` runs inside the DB container. The repo is not mounted there, and `pg_read_file` needs superuser and a path on the server.
  - No test reads a repo file today.
  - "The validator's key list" has no SQL accessor.
  - The column grants versus `PARTNER_APPLICATION_COLUMNS`, the error keys and the state codes have no drift test at all.
- **Fix:**
  - In 07, put literal lists in `results_eq` against `partner_section_keys()` and a new `partner_type_details_keys()` (type, key, json_type, required).
  - Have Vitest compare the zod and core tables with the same literals, either by parsing `07_partner_applications.test.sql` or by keeping the JSON and parsing both sides.
  - Add `information_schema.column_privileges` against `PARTNER_APPLICATION_COLUMNS`. Cover the error keys and state codes the same way.
  - See Contradiction C5 for the choice of single source.

### T3-R06. New public settings break an existing patient test the spec doesn't list (Blocker)

- **Reviewers:** codebase-details (B), structural (M), inventive-catalyst (M), design (M).
- **Sections:** §6.6, §6.7, §10.
- **Finding:**
  - `03_patient_profiles.test.sql:194` asserts `count(*) = 1` visible `app_settings` rows. M2 adds 5 public rows, so the count becomes 6.
  - §6.7 lists only `01_foundation.test.sql:87-91` and `legal.test.ts` as updated, and T1 treats 01-05 passing unchanged as the patient regression proof.
- **Fix:**
  - Add `03:194` to the files changed.
  - Rewrite it so it doesn't depend on the count: either the exact set of public keys via `results_eq`, or "every visible row has `is_public`" plus "`max_dependents_per_account` is not visible".
  - Update `plan()`.

---

## Majors

### T3-R07. Decision reasons are lost (a consequence of the dropped status history)

- **Reviewers:** zoom-out, structural, design, implementation-readiness, codebase-details, comprehension (all M).
- **Sections:** §6.9 submit and review, §10.1 Audit, T3-9, T3-18.
- **Finding:**
  - `decision_reason` is a single column. Submit clears it, restore overwrites the suspension reason, and a later reject overwrites the needs_changes reason.
  - Audit rows must not carry reason text, and `partner_status_history` is dropped (PO). After a restore, nobody can say why the partner was suspended.
  - This conflicts with Product Context §20 ("log every status change with ... reason") and SUPABASE.md §9 ("old state, new state, reason").
- **Fix (project owner chooses, without reversing the PO decision):**
  - (a) Write one append-only `partner_review_items` row per decision holding the reason (`target_type 'decision'`, added in M1, or a reserved `target_key`).
  - (b) A reviewer-only append-only decisions table that T3 writes and the admin task reads.
  - (c) A recorded waiver of the §20 and §9 reason rule in D23, until the admin task.
  - Add it to §17.

### T3-R08. The CHECK-safety rationale is wrong for definer paths and casts

- **Reviewers:** comprehension, design, implementation-readiness, codebase-details (all M).
- **Sections:** §6.2 ("safe because those columns hold no sensitive values"), T3-5, K5.
- **Finding:**
  - A CHECK or NOT NULL failure produces "Failing row contains (...)".
  - For a direct API write, Postgres omits that detail because RLS applies to the caller. See Contradiction C4.
  - Inside `submit_`, `withdraw_` and `review_`, which run as the table owner, the detail includes `pan` and `gstin` in full, which is the PO-48 leak.
  - Casts in the validator, such as `(...->>'drug_licence_expiry')::date`, raise "invalid input syntax ... "<value>"" with the value in the message.
- **Fix:**
  - Rewrite the rationale.
  - Either move all format validation into the BEFORE trigger, or require every definer write path to pre-validate what it writes.
  - Use regex pre-checks or exception-wrapped casts.
  - Widen K5 Step 0 to three cases: a PATCH that fails a CHECK, a CHECK failure inside a definer function, and a bad `type_details` date. Add the definer case to pgTAP "Sensitive validation".

### T3-R09. `service_role` gets table-wide SELECT, including PAN and GSTIN

- **Reviewers:** inventive-catalyst, implementation-readiness, codebase-details (M, minor).
- **Section:** §6.3.
- **Finding:**
  - `grant select on public.partner_applications to service_role` lets any service-key code read PAN with no audit row. That leaves the deferred "audited PAN reader" (T3-C3) with nothing to protect.
  - `partner_review_items` grants per role are not stated, although §10.1 tests service_role.
- **Fix:**
  - Give service_role an explicit column list without `pan` and `gstin`.
  - State the grants on `partner_review_items`.
  - Add `column_privs_are` / `has_column_privilege` assertions.

### T3-R10. `finish_partner_signup` is outside the kill switch

- **Reviewers:** inventive-catalyst, comprehension, design, codebase-details (all M).
- **Sections:** T3-17, §6.9, §8 step 4, T1 §12 and K4.
- **Finding:**
  - Only create and submit check `partner_onboarding_open()`. Any confirmed production account can become partner-first through the public anon key, which closes T1's rollback window.
  - Codebase-details corrects the T3-17 rationale: production `enable_signup` is off today (`docs/AUTH.md:154`). The risk arrives when patient sign-up opens, not "as soon as M2 lands".
- **Fix:**
  - Gate `finish_partner_signup` on `partner_onboarding_open()` (`onboarding_closed`), or state that T1's rollback window ends when T3 deploys.
  - Correct the rationale.

### T3-R11. No per-user bounds: the create → withdraw → create loop is unbounded

- **Reviewers:** inventive-catalyst, comprehension, design (all M).
- **Sections:** §16 PO-51 and PO-16, T3-14, T2-C3.
- **Finding:**
  - T2-C3 assigns per-user create and save limits to T3/T4 database functions.
  - The partial unique index bounds active rows, not total rows. Each loop adds a `rejected` row and 2-3 audit rows, which are never deleted.
  - The throttle bounds audit rows, not UPDATEs.
- **Fix:**
  - Add `partner_max_applications_per_day` (for example 5) to `app_settings`, checked in create under a per-user advisory lock, raising `limit_reached`.
  - Optionally add an in-row save counter (design).
  - State a client autosave debounce in T3-C2, or record a PO waiver of T2-C3.

### T3-R12. The T3-14 section-audit throttle loses edits and is underspecified

- **Reviewers:** structural (M), comprehension (M), implementation-readiness (M), inventive-catalyst (M), zoom-out (minor), codebase-details (minor).
- **Sections:** T3-14, §6.2, §6.6, §10.1 Audit, K3.
- **Finding:**
  - Pending fields are never flushed in two cases: the reviewer moves `needs_changes` → `rejected`, or the draft is abandoned.
  - `BEFORE UPDATE OF` fires for columns in the SET list even when their values are unchanged.
  - The flush stamps the flush time and request id, not those of the edit.
  - `audit_flushed_at default now()` makes the first-save behaviour unclear.
  - `now()` is constant within a pgTAP transaction, so the "two quick saves" test needs backdating, and the spec doesn't say so.
  - Audit plumbing columns sit on the domain row.
- **Fix:** see Contradiction C2 for the options.
  - Minimum: compare each column with `IS DISTINCT FROM`.
  - Use one internal `partner_flush_section_audit(id)` called by every status-changing function, review included.
  - Write the trigger in pseudo-code.
  - Backdate `audit_flushed_at` in the test.
  - Assert "no pending fields after any status change".

### T3-R13. The kill switch's shape and scope

- **Reviewers:** zoom-out (M), design (minor), comprehension (minor), implementation-readiness (minor), codebase-details (minor).
- **Sections:** T3-17, §6.6, §6.9, §17 Q1.
- **Finding:**
  - The global row defaults to 1 and only changes by migration. It never separates environments, and it is the slower emergency path (PR plus CI) compared with deleting the Vault secret.
  - The row is public, so TypeScript reading it shows "open" in production.
  - Submit checks the switch, so an applicant mid-review in `needs_changes` can't resubmit while it is off.
  - Direct autosave UPDATEs on existing drafts continue while it is off. This is not stated.
- **Fix:**
  - Decide Q1 with these facts. See Contradiction C1.
  - Either way: make the row non-public, or name `my_partner_state().onboarding_open` as the only source.
  - Name Vault deletion as the fast off path.
  - Decide whether resubmit is exempt, and state that withdraw and review ignore the switch.

### T3-R14. Vault is assumed but not set up, locally or in tests

- **Reviewers:** comprehension (M), codebase-details (M), design (minor), implementation-readiness (minor), inventive-catalyst (minor).
- **Sections:** T3-17, §8 step 2, §10.1.
- **Finding:**
  - `pnpm db:reset` wipes Vault, so local onboarding and T5 e2e are always closed, and no local step is documented.
  - `[db.vault]` is commented out, and no migration asserts `supabase_vault`. A `language sql` function reading `vault.decrypted_secrets` fails at creation if Vault is absent.
  - "Secret created inside the test transaction" clashes with an existing secret of the same name.
- **Fix:**
  - Create the local secret in `supabase/seed.sql` (local only), or document a command.
  - Make `partner_onboarding_open()` plpgsql, returning closed when the vault schema or the secret is missing.
  - Give the exact query.
  - In the test, delete or upsert the secret inside the transaction, and add a catalog check that the extension exists.

### T3-R15. No real `aal2` session is possible with today's Auth config

- **Reviewers:** codebase-details, implementation-readiness, inventive-catalyst, design (all M).
- **Sections:** T3-2, §6.9 review, §8, T3-C3, T3-19/D23.
- **Finding:** `config.toml:341-348` disables TOTP and phone MFA. `partner_reviewer` and `admin` can pass `has_role` only through forged claims (pgTAP or the dev script).
- **Fix:**
  - Add "enable TOTP MFA locally and in each remote project" as a named prerequisite in T3-C3 and the D23 launch gate.
  - State in §8 that review is test-only until then.

### T3-R16. The validation trigger re-checks the whole row on every UPDATE

- **Reviewers:** design, implementation-readiness (both M).
- **Section:** §6.2 `partner_applications_validate`.
- **Finding:**
  - Status-only updates by the reviewer re-validate every field.
  - When a later migration narrows `type_details` keys or tightens a format, existing rows fail. Reviewers can't suspend or approve them, and applicants can't save any field.
- **Fix:**
  - Validate a column only on INSERT or when `new.col IS DISTINCT FROM old.col`. Leave whole-row checks to strict completeness at submit.
  - Add a migration rule for removed or renamed keys.

### T3-R17. "Common required fields" at submit are never listed

- **Reviewers:** comprehension, implementation-readiness (both M).
- **Sections:** §6.2, §6.9 submit.
- **Finding:**
  - The spec doesn't say whether `pan` is required for every type, or whether `description`, `website`, `contact_designation`, `address_line2` and `landmark` are required.
  - Without that, the SQL check, zod and the `incomplete` keys cannot agree.
- **Fix:**
  - Add a per-type "required at submit" column to §6.2.
  - Fix the DETAIL order to the §6.4 order, so the test is deterministic.

### T3-R18. Write-time `type_details` rules and a size bound are unstated

- **Reviewers:** implementation-readiness (M), comprehension (M, part).
- **Sections:** §6.5, T3-7.
- **Finding:**
  - The spec doesn't say whether lengths, enum values, integer checks and real dates apply on every write or only at submit.
  - Nothing caps size, so a direct UPDATE can store megabytes.
- **Fix:**
  - Non-strict mode enforces types, enum values, max lengths, array sizes and a safe date parse, plus `pg_column_size(type_details) <= 8192`.
  - Strict mode adds only the required keys and `expiry > ist_today()`.

### T3-R19. GSTIN rule not executable as written

- **Reviewers:** implementation-readiness (M), comprehension (minor).
- **Section:** §6.2 `gstin`, `state_code`.
- **Finding:**
  - The spec gives no regex, no checksum algorithm and no test vectors.
  - It doesn't say whether the embedded PAN (characters 3-12) must equal `pan`, or whether the state digits must match `state_code`.
- **Fix:**
  - Give the regex and the mod-36 weighted checksum.
  - Give two valid and two invalid vectors, shared by SQL and zod.
  - Give a yes/no on both cross-field checks, and say where a mismatch is raised.

### T3-R20. Error contract gaps and a second error channel

- **Reviewers:** comprehension (M), implementation-readiness (M), codebase-details (M), structural (minor).
- **Section:** §6.9 error list, §6.2, T3-C2.
- **Finding:**
  - Create's "needs a profile and current Terms" has no key. `invalid_input` is assigned to no case.
  - Return types are missing for submit, withdraw, review, `finish_partner_signup` and `my_partner_state` (json or jsonb). J3 says "gets `ok`".
  - Existing functions raise 42501 `'not authenticated'` (`identity.sql:239`), but T3 lists P0001 `not_authenticated`.
  - Field errors arrive as CHECK 23514 and as trigger 22023, and T3-C2 maps only the latter.
  - It is not said whether submit re-checks Terms after a version bump.
- **Fix:**
  - Add `signup_incomplete` and map `invalid_input` to cases.
  - Give full signatures with `returns`.
  - Keep 42501 for unauthenticated.
  - Use one field-error channel: either the trigger does it all, or constraint names follow a pattern that T3-C2 maps.
  - Export the closed error list from core with a drift test.
  - Reuse or generalise `raise_profile_error`.

### T3-R21. `finish_partner_signup` profile columns and `last_seen_at` are undefined

- **Reviewers:** design, codebase-details, implementation-readiness (all M); inventive-catalyst, comprehension, structural (minor).
- **Sections:** §6.9 `finish_partner_signup`, `my_partner_state`.
- **Finding:**
  - `finish_signup` copies the confirmed email and phone, `avatar_url` and `last_seen_at = now()` (`patient_profiles.sql:807-819`). `sync_contacts_from_auth` only fires on a later change.
  - If `last_seen_at` is null, step-up never triggers.
  - If it is set and the partner gate never calls `touch_last_seen()`, `needs_step_up` becomes true permanently after 90 days.
- **Fix:**
  - List the inserted columns (same as `finish_signup`) and use `normalise_person_name()`.
  - Add a T5 contract that the partner gate calls `touch_last_seen()` first.
  - Test the copied contacts.

### T3-R22. Two meanings of "current consent", and a same-timestamp tie

- **Reviewers:** design (M), implementation-readiness (M), codebase-details (M); zoom-out, structural, inventive-catalyst (minor).
- **Sections:** T3-12, §6.9 `has_current_consent`, §10.1 Submit.
- **Finding:**
  - `has_current_consent` means "the latest row is granted at the current version". `has_current_terms` means "any granted row at the current version" (`identity.sql:202-219`). `my_partner_state` returns values computed both ways.
  - "Latest" orders by `created_at default now()`. A withdrawal and a re-grant in one pgTAP transaction tie, and 02:157-158 already records that flakiness.
  - No function writes listing-withdrawal rows.
- **Fix:**
  - Order by `created_at desc, id desc`, and backdate the withdrawal row in the fixture or use `clock_timestamp()`.
  - Document the difference in both function comments.
  - Name the owner of listing withdrawal in §13.

### T3-R23. Per-transition column effects of `review_partner_application` are unspecified

- **Reviewer:** implementation-readiness (M).
- **Sections:** §6.9 review, §6.10.
- **Finding:**
  - The spec doesn't say whether `under_review`, or an approval with no reason, keeps or clears the previous `decision_reason`.
  - It doesn't say whether `role.granted` is audited only when a row is inserted.
  - The audit subject and actor for role rows are not given.
- **Fix:** add columns to §6.10 for the `decision_reason` effect (set, keep or null), `reviewed_*`, the role effect, and the audit rows with subject and actor.

### T3-R24. One status cannot express D2's "two separate approvals"

- **Reviewers:** structural, comprehension, codebase-details (M), design (minor).
- **Sections:** T3-8, §15 D23, Product Context D2/G12.
- **Finding:** `shop_kind = 'both'` with one status and one role cannot record "approved as shop, not as pharmacy".
- **Fix:**
  - State in D23 that approval is registration-level and covers every kind in `shop_kind`. Pharmacy and dispensing approval is a later per-capability grant.
  - Add a §13 contract that names its owner.

### T3-R25. Rollback is destructive by default, and M2 bundles shared and partner objects

- **Reviewers:** structural (M), design (M), inventive-catalyst (M); comprehension and implementation-readiness (minor); zoom-out (nit, shrink it). See Contradiction C8.
- **Sections:** §12, §7.
- **Finding:**
  - The only rollback drops tables through a CI migration.
  - The most likely cause of a patient regression is the redefined `has_role` or `write_audit`, which are bundled in M2 with the partner objects, against SUPABASE.md §7 ("one concern per migration").
  - The rollback omits several things:
    - reverting `legal.ts`, `legal.test.ts`, `01`, `03`, the generated types and 07/08;
    - the dev-granted `partner_reviewer` rows;
    - that consents, audit rows and partner-first profiles stay, because they are append-only or guarded.
- **Fix:**
  - Split M2 into M2a (`has_role`, `write_audit`, `session_is_recent`, `has_current_consent`) and M2b (settings, legal rows and partner objects).
  - Tier 1 rollback, not destructive: `create or replace` the previous bodies (`identity.sql:142-162`, `foundation.sql:102-118`), close the switch, and delete approval-granted `partner` roles with audit.
  - Tier 2 drop only with explicit PO approval and only where no rows exist.
  - List the code and test reverts.

### T3-R26. No files-changed or docs list, and stale comments

- **Reviewers:** structural, implementation-readiness, codebase-details (M); comprehension, design (minor).
- **Sections:** §7, §13 (cross-task rule 7, SUPABASE.md §8 and §15).
- **Finding:**
  - There is no list like T1 §14.
  - `docs/rls-matrix.md` lines 17, 19, 20, 45 and 63 go stale, and SUPABASE.md §9's append-only list omits `partner_review_items`.
  - SUPABASE.md §12 says doctors use TOTP, which conflicts with partner doctors skipping MFA.
  - These comments become wrong and are missing from M2's comment list:
    - `consent_source` (`foundation.sql:32`);
    - `user_roles` (`identity.sql:68`);
    - `legal_versions` (`foundation.sql:229`);
    - `app_role` (`foundation.sql:25`, "Non-patient roles require MFA").
- **Fix:**
  - Add a "Files changed" section: migrations, tests 01/03/07/08, `legal.ts`/`legal.test.ts`/`index.ts`, `auth-methods.ts`, `database.types.ts`, the dev script, rls-matrix rows, SUPABASE.md and AUTH.md.
  - Add the comments above to M2.

### T3-R27. J9 and §6.11 patient-isolation claims don't match the code (lowered from blocker: the fix is a text edit)

- **Reviewers:** codebase-details (B and M), comprehension (minor).
- **Sections:** J9, §6.11, §10.1 Patient isolation.
- **Finding:**
  - No "no self profile" error exists. `create_dependent` and the address functions raise `not_found`, and only `record_consent` raises 42501.
  - These functions succeed for a partner-only user by design: `touch_last_seen`, `complete_step_up`, `my_auth_state`, `request_account_deletion`, `cancel_account_deletion` and `record_sign_out_everywhere`.
  - `account_deletion_requests` is own-account, not a patient table, so "0 rows" is wrong after a request.
  - `profile_access` is filtered by `account_id`, not by the helper.
- **Fix:** rewrite J9 and §6.11 as a per-function and per-table list, and have §10.1 assert exactly that list.

### T3-R28. The `hasPlaceholderLegalVersions` change is a breaking API change to a patient production file (lowered from blocker)

- **Reviewers:** codebase-details (B), implementation-readiness (M), comprehension (minor), design (minor).
- **Section:** §6.7, §8.
- **Finding:**
  - Today the function takes a versions record with a default (`legal.ts:20-24`), and `legal.test.ts:18-23` passes records.
  - Widening `LegalDocument` to four keys while leaving the default means any caller with no argument hides patient sign-in in production.
  - The change touches `apps/web`, which needs a web deploy, but §8 doesn't mention one. It overlaps T2-2's legal-list arguments.
- **Fix:**
  - Give the exact signature, for example `(documents: readonly LegalDocument[], versions = LEGAL_VERSIONS)`, with no default list.
  - Export per-app constants.
  - Rewrite the test cases.
  - Add the web deploy step and the merge order with T2.

### T3-R29. T4 will have to copy-redefine large functions

- **Reviewer:** structural (M).
- **Sections:** T3-C1, §6.9, §6.10.
- **Finding:** `create or replace` of long plpgsql bodies across tasks is how checks get dropped silently. The transition table exists only as control flow.
- **Fix:**
  - Factor internal helpers that T4 extends, for example `partner_submit_problems(id) returns text[]` and `partner_transition_allowed(from, to, actor)` as an immutable lookup.
  - Add a pgTAP case over every from × to × actor pair.

### T3-R30. Future partner modules will couple to `partner_applications`

- **Reviewer:** structural (M).
- **Sections:** T3-1, §13.
- **Finding:**
  - Every later module will need "approved and of type X" and will query a table that holds sensitive and audit columns.
  - No contract says what an approved row means after approval.
- **Fix:**
  - Add an internal `approved_partner_type(uuid)` helper for future policies (covered by 08).
  - Add T3-C5: "an approved application row is frozen evidence; live data lives in module tables".

### T3-R31. The review function's signature won't hold for the admin task

- **Reviewer:** zoom-out (M).
- **Sections:** §6.9 review, T3-18, T3-C3.
- **Finding:**
  - The admin task adds internal notes, but the signature has no slot, so it must drop and recreate the function or add an overload. Both are easy places to make grant mistakes.
  - Reviewers also can't SELECT what they decide on until the admin task, and suspend and restore have no production caller.
- **Fix:**
  - Add `p_internal_note text default null` (rejected as `invalid_input` until the admin task), or state in T3-C3 that the admin task replaces the function under a new name.
  - State that suspend and restore have no production caller yet.

### T3-R32. The "0 rows means not_editable" contract can't be observed by default

- **Reviewers:** structural (M), codebase-details (minor).
- **Sections:** §6.3, T3-C2.
- **Finding:**
  - PATCH with `return=minimal` returns 204 whether or not a row matched.
  - `return=representation` without a column list selects `pan` and fails with 42501.
- **Fix:** in T3-C2, every autosave is `.update(cols).eq('id', id).select('id')`, and an empty result means `not_editable`. Add a T5 test.

### T3-R33. The lock key must quote T1's exact expression

- **Reviewers:** codebase-details (M), structural (minor), comprehension (minor).
- **Section:** T3-20.
- **Finding:**
  - T1 §6.4 uses `pg_advisory_xact_lock(hashtextextended('finish_signup:' || v_uid::text, 0))`. Any difference in the hash, cast or seed means the two functions don't serialise.
  - The T1 migration is not yet in `supabase/migrations/`.
- **Fix:**
  - Quote the expression verbatim, or use a shared `signup_lock(uuid)` helper.
  - Add a `prosrc` check that both function bodies use it.

### T3-R34. Two sets of "Q" numbers

- **Reviewer:** comprehension (M).
- **Sections:** §9, §17, T3-17, §8.
- **Finding:** "Q1" is both a read-only count check and the kill-switch question.
- **Fix:** rename the checks to C1-C4 and the questions to OQ1-OQ2.

### T3-R35. Observability: refusals leave no trace, and the switch state isn't monitored

- **Reviewer:** codebase-details (M).
- **Sections:** §6.9, §9, K6.
- **Finding:**
  - `reauth_required`, `onboarding_closed`, `consent_version_mismatch`, `not_reviewer` and `invalid_transition` are not recorded anywhere in the database.
  - The kill-switch state per environment is visible only through `my_partner_state()`.
- **Fix:**
  - T3-C2: T5 logs the error key and `requestId` for every partner RPC.
  - Consider audit rows for refused reviewer attempts.
  - Add a §9 count check for the Vault secret, run in production after every deploy.

---

## Minors

- **T3-R36. `session_is_recent()` grant and the two recent sign-in clocks** (zoom-out, inventive-catalyst, comprehension, implementation-readiness).
  - Granting it to `authenticated` duplicates `my_partner_state().recent_sign_in`, and the `acx_recent` cookie can disagree with the session age.
  - Keep it internal, have T5 rely on the DB value, and define the null-session result (false) and `coalesce(recent_auth_minutes, 15)`.
- **T3-R37. The `'document'` enum value now is YAGNI** (zoom-out).
  - Adding an enum value later is a safe one-line migration. Create the enum with `section` only and let T4 add `document`.
  - See C7.
- **T3-R38. T4 settings created in T3** (zoom-out, structural).
  - Move `partner_max_docs_per_application` and `partner_document_retention_days` to T4, which matches T3-9's own "drop speculative" rule.
- **T3-R39. Reuse existing helpers** (zoom-out, codebase-details).
  - Name `ist_today()`, `normalise_person_name()`, `step_up_needed()`, `raise_profile_error`, and the zod `phoneSchema`, `emailSchema` and pincode regex.
- **T3-R40. The §10.2 claim is false, and the method is fragile** (lowered from blocker; codebase-details, design, implementation-readiness, structural, inventive-catalyst).
  - No policy calls `can_act_for`, and no storage policies exist.
  - Use `pg_depend` (classid `pg_policy`, refclassid `pg_proc`) rather than text matching, and widen it to CHECK constraints and defaults (R01).
- **T3-R41. `PARTNER_APPLICATION_COLUMNS` has no drift test against the grants** (inventive-catalyst, structural).
  - The generated types show `pan` in the Row type. Add the `column_privileges` check (R05).
- **T3-R42. The items policy and `updated_at`** (structural, codebase-details, implementation-readiness).
  - The subquery policy silently inherits future reviewer SELECT on applications, and goes against SUPABASE.md §8 rule 3.
  - Write an explicit `exists (... owner_user_id = auth.uid())` with a comment.
  - Document the `updated_at` exemption, as `audit_log` does.
- **T3-R43. `has_role` changes** (structural, comprehension, implementation-readiness).
  - Move the MFA-exempt list to `role_requires_mfa(app_role)`.
  - Note that the legacy `shop_partner`, `clinic_admin`, `doctor` and `pharmacy_staff` are not granted by onboarding, and add a count check that nobody holds them.
  - Give the `create or replace`, revoke and grant lines and the new comment.
- **T3-R44. `request_id` placement and format** (structural, codebase-details).
  - Say whether it lives in `metadata` or in a new nullable `audit_log.request_id` column.
  - Pick one UUID regex (T2-10 lowercase versus `identity.sql:178` mixed case).
  - Say that it is untrusted and used for correlation only.
- **T3-R45. The withdrawal marker** (design, implementation-readiness).
  - A reviewer typing "withdrawn" collides with `decision_reason = 'withdrawn'`.
  - Use `reviewed_by is null`, a `withdrawn_at` column or a flag, and reject that reason text.
- **T3-R46. `my_partner_state` details** (design, implementation-readiness, comprehension).
  - "Latest rejected" needs `created_at desc, id desc`.
  - Consider adding `decision_reason`, a withdrawn flag and "has items this round".
- **T3-R47. Restore, approval and consent edge cases** (comprehension, design, inventive-catalyst).
  - Restore expressed as `approved` from `suspended` is easy to misread. Document it, or add an intent.
  - Restore skips re-consent after a version bump.
  - A reviewer can approve an expired licence; re-run the expiry check on approve.
  - An application under review keeps old consent versions. Record this for the admin task.
- **T3-R48. Consequences of PO decisions to state in D23** (structural, inventive-catalyst, comprehension, design).
  - A doctor who also runs a clinic needs a second account.
  - A patient whose Terms were bumped can accept them through `finish_partner_signup` and skip the patient re-accept path, so no marketing row is recorded at the bumped version. Flag this with T1 K5.
- **T3-R49. Undefined references** (structural, comprehension, codebase-details).
  - HCQ, "P1-P20", P6, P8, F9, PO-xx (from the uncommitted `concepts_brief.md`), "cross-task rule 1" (defined nowhere), "Step 0", TODO_HCQ, and D1, D2 and D23 with no section pointers. Gloss each one, as T1 §15 did.
- **T3-R50. Three overlapping production locks** (structural).
  - Placeholder legal versions, the Vault layer and the launch gate. Add a table to §8: lock, layer, who flips it, when.
- **T3-R51. Precision items** (implementation-readiness, codebase-details).
  - Give a literal `business_email` regex.
  - "Triggers (all security definer)" is wrong for `set_updated_at`.
  - Whole-object `type_details` overwrite across two tabs: tell T5.
  - anon cannot read `partner_review_working_days`.
  - Add `comment on type partner_application_status` with §6.10 (SUPABASE.md §7).
  - Product Context §19 lists service mode as submitted, but `consult_mode` is optional. Confirm with the project owner.
- **T3-R52. pgTAP fixture details** (implementation-readiness, codebase-details).
  - Give `plan(N)`.
  - Add `auth.sessions` rows for every user (cite `02:27-33` as well as `:12-25`).
  - Give R its own application for the `own_application` case.
- **T3-R53. K5 on hosted environments and review-queue age** (codebase-details).
  - Run a read-only `show log_parameter_max_length_on_error` / `log_min_error_statement` on staging, and note pgaudit.
  - Add a count-only query of submitted applications older than N working days.

---

## Contradictions between reviewers

- **C1. Kill-switch layers (R13).**
  - Zoom-out: drop `partner_onboarding_enabled`, Vault only.
  - Structural and inventive-catalyst: their non-destructive rollback sets that row to 0, so they rely on it.
  - Inventive-catalyst and comprehension: keep Vault because deleting it is the fast off path.
  - **Resolution for the project owner:** if both layers stay, make the row non-public and document Vault deletion as the emergency path. If Vault-only, the Tier 1 rollback deletes the secret instead.
- **C2. The T3-14 throttle (R12).** Four options:
  - Zoom-out: drop it, or write one AFTER-statement row per save with the changed columns and a hardcoded window.
  - Inventive-catalyst: collect pending fields but flush only on status changes (one row per round).
  - Structural: either keep it with a shared flush helper and `first_pending_at`, or drop it.
  - Comprehension and implementation-readiness: keep it and specify it fully.

  All agree that "changed" must mean `IS DISTINCT FROM` and that the review function must flush. This also bears on the project owner's Q2.

- **C3. The dev script (R03, R04).**
  - Zoom-out: move it to T5, guarded by `@example.test` emails.
  - Inventive-catalyst and codebase-details: local-only.
  - Structural and implementation-readiness: a separate environment marker plus a PO exception for staging writes.

  All agree it must not reuse the kill-switch secret.

- **C4. What a CHECK failure exposes on a direct API write (R08).**
  - Design says `contact_name`, `business_mobile` and `business_email` appear in the detail for a PATCH by `authenticated`.
  - Comprehension, implementation-readiness and codebase-details say Postgres omits the row detail when RLS applies to the caller, and that the leak is on the owner/definer path.
  - The synthesizer's reading matches the latter: `ExecBuildSlotValueDescription` returns no detail when RLS is enabled for the current user. The widened K5 Step 0 should confirm this either way.
- **C5. Single source for the drift tests (R05).**
  - Structural: keep the JSON fixture as the single source, with Vitest parsing the SQL test literals.
  - Zoom-out: drop the JSON and pin literals on each side, as `legal.ts` does.
  - Implementation-readiness: a SQL accessor function plus Vitest against the local DB.
- **C6. Where decision reasons go (R07).**
  - Design offers allowing `reason` in audit metadata, under a no-PII rule.
  - The other reviewers keep reasons out of audit rows (the spec's no-PII rule) and prefer a review item or a reviewer-only append-only table.
- **C7. Adding enum values early (R37 vs R07).**
  - Zoom-out argues that `'document'` should be added later, because enum additions are cheap.
  - Design and codebase-details suggest adding `'decision'` to M1 now.

  Applying zoom-out's logic consistently means T3 adds only what T3 uses. If R07 option (a) is chosen, `'decision'` is used in T3 and belongs in M1.

- **C8. Rollback detail (R25).**
  - Zoom-out: shrink §12 to "forward fix by default; drop only before real data, with PO approval".
  - Structural, design and inventive-catalyst: expand it into a non-destructive tier and a destructive tier, with full revert lists.
- **C9. Severity spread on the same issues.**
  - R03 and R04 (dev script): blocker for structural and codebase-details, major for the others.
  - R06 (03:194): blocker for codebase-details, major for the others.
  - R02 (`write_audit`): blocker for inventive-catalyst and implementation-readiness, major for design and comprehension.

---

## Findings table

| ID     | Severity        | Section           | Finding                                                                                                                             | Proposed fix                                                                                    | Reviewers                                                              |
| ------ | --------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| T3-R01 | Blocker         | §6.2, §6.9, T3-21 | `state_code` CHECK calls ungranted `partner_state_codes()`; every applicant UPDATE fails 42501; code set unnamed; T3-21 contradicts | Validate in trigger or literal array; name code set; fix T3-21; widen 08 to CHECKs/defaults     | design, impl-readiness, zoom-out                                       |
| T3-R02 | Blocker         | T3-16, §6.9       | `write_audit` header parse raises on `''`/bad JSON; breaks patient writes; silent contact-sync loss                                 | plpgsql, `nullif`, exception block, UUID regex; pgTAP for bad headers and contact sync          | inventive, impl-readiness, design, comprehension                       |
| T3-R03 | Blocker         | §11, T3-17        | Dev script guard = kill-switch secret, so it runs in production after launch                                                        | Separate environment marker (fail closed) + `@example.test` checks; pgTAP for guard             | structural, codebase, design, impl, comprehension, inventive, zoom-out |
| T3-R04 | Blocker         | §11, §8.3, G11    | Staging SQL-editor writes contradict T1 §7/§9; unaudited role grant; script underspecified                                          | Local-only or a (PO) exception; full script text; audit grant; revoke after; consider T5        | codebase, structural, design, impl, inventive, zoom-out                |
| T3-R05 | Blocker         | §10.3             | pgTAP cannot read the repo JSON fixture; no drift test for columns/errors/states                                                    | Literals in 07 + `partner_type_details_keys()`; Vitest parity; `column_privileges` check        | impl, codebase, zoom-out, structural, comprehension                    |
| T3-R06 | Blocker         | §6.6, §6.7        | `03_patient_profiles.test.sql:194` expects 1 public setting; M2 makes it 6; not listed                                              | List it; assert by key set, not count; update plan                                              | codebase, structural, inventive, design                                |
| T3-R07 | Major           | §6.9, §10.1, T3-9 | Decision reasons overwritten/cleared; no history; conflicts with PC §20, SUPABASE §9                                                | Append-only reason store (review item or reviewer-only table) or recorded waiver; add to §17    | zoom-out, structural, design, impl, codebase, comprehension            |
| T3-R08 | Major           | §6.2, T3-5, K5    | "CHECK is safe" wrong: definer paths leak PAN in row detail; casts leak values                                                      | All validation in trigger or pre-validate; safe casts; widen K5 Step 0 and pgTAP                | comprehension, design, impl, codebase                                  |
| T3-R09 | Major           | §6.3              | `service_role` table-wide SELECT includes PAN/GSTIN; items grants unstated                                                          | Column-list grant without pan/gstin; state item grants; privilege tests                         | inventive, impl, codebase                                              |
| T3-R10 | Major           | T3-17, §6.9       | `finish_partner_signup` ungated; ends T1 rollback window; rationale ignores `enable_signup` off                                     | Gate on `partner_onboarding_open()` or accept explicitly; fix rationale                         | inventive, comprehension, design, codebase                             |
| T3-R11 | Major           | §16, T2-C3        | No per-user caps; create/withdraw loop unbounded; throttle bounds audit only                                                        | `partner_max_applications_per_day` + `limit_reached`; debounce contract or PO waiver            | inventive, comprehension, design                                       |
| T3-R12 | Major           | T3-14             | Throttle loses pending edits, fires on unchanged columns, wrong timestamps, untestable as written                                   | `IS DISTINCT FROM`; shared flush helper on every status change; pseudo-code; or simplify (C2)   | structural, comprehension, impl, inventive, zoom-out, codebase         |
| T3-R13 | Major           | T3-17, §6.6, Q1   | Global row adds little, public row misleads, resubmit blocked, autosave unaffected                                                  | Decide Q1 (C1); non-public row; Vault delete as fast off; resubmit and update scope stated      | zoom-out, design, comprehension, impl, codebase                        |
| T3-R14 | Major           | T3-17, §8, §10.1  | No local Vault secret after reset; vault extension unasserted; test name clash                                                      | seed.sql secret; plpgsql fail-closed function; delete/upsert in test; extension check           | comprehension, codebase, design, impl, inventive                       |
| T3-R15 | Major           | T3-2, T3-C3, D23  | MFA disabled in config; no real `aal2` reviewer possible                                                                            | Enable TOTP as a named prerequisite; review is test-only until then                             | codebase, impl, inventive, design                                      |
| T3-R16 | Major           | §6.2              | Validation trigger re-checks the whole row; future key changes block status changes and saves                                       | Validate only changed columns; migration rule for key changes                                   | design, impl                                                           |
| T3-R17 | Major           | §6.2, §6.9        | Common required fields at submit never listed                                                                                       | Per-type "required at submit" column; fixed DETAIL order                                        | comprehension, impl                                                    |
| T3-R18 | Major           | §6.5, T3-7        | Non-strict `type_details` rules and size cap unstated                                                                               | Define non-strict checks + `pg_column_size` cap; strict adds required + expiry                  | impl, comprehension                                                    |
| T3-R19 | Major           | §6.2              | GSTIN regex, checksum, vectors and cross-field rules missing                                                                        | Give algorithm, shared vectors, PAN/state match decisions                                       | impl, comprehension                                                    |
| T3-R20 | Major           | §6.9, T3-C2       | Missing error keys, unassigned `invalid_input`, no return types, 42501 vs P0001, two field-error channels                           | `signup_incomplete`; signatures with returns; keep 42501; one channel; export list              | comprehension, impl, codebase, structural                              |
| T3-R21 | Major           | §6.9              | `finish_partner_signup` columns and `last_seen_at` undefined; step-up behaviour wrong either way                                    | Same columns as `finish_signup`; T5 calls `touch_last_seen()`; tests                            | design, codebase, impl, inventive, comprehension, structural           |
| T3-R22 | Major           | T3-12, §6.9       | Two meanings of "current"; same-timestamp tie makes the test flaky; no withdrawal writer                                            | Tiebreak/backdate; document both; name listing-withdrawal owner                                 | design, impl, codebase, zoom-out, structural, inventive                |
| T3-R23 | Major           | §6.9, §6.10       | Per-transition effects on reason, reviewed_*, roles, audit unspecified                                                              | Add effect columns to §6.10                                                                     | impl                                                                   |
| T3-R24 | Major           | T3-8, D23         | `shop_kind='both'` can't be approved separately (D2)                                                                                | Registration-level approval in D23; capability-approval contract                                | structural, comprehension, codebase, design                            |
| T3-R25 | Major           | §12, §7           | Destructive default rollback; M2 bundles shared functions; incomplete revert list                                                   | Split M2; Tier 1 `create or replace` + close switch; Tier 2 drop with PO approval; list reverts | structural, design, inventive, comprehension, impl, zoom-out           |
| T3-R26 | Major           | §7, §13           | No files-changed/docs list; stale rls-matrix, SUPABASE, object comments                                                             | Add Files changed section; add comment updates to M2                                            | structural, impl, codebase, comprehension, design                      |
| T3-R27 | Major (lowered) | J9, §6.11, §10.1  | Patient isolation claims don't match code (errors, own-account tables, succeeding functions)                                        | Per-function/table list; assert it in 07                                                        | codebase, comprehension                                                |
| T3-R28 | Major (lowered) | §6.7, §8          | `hasPlaceholderLegalVersions` is a breaking change to a patient production file; default risks hiding sign-in                       | Exact signature, no default list, per-app constants, web deploy step, T2 merge order            | codebase, impl, comprehension, design                                  |
| T3-R29 | Major           | T3-C1             | T4 copy-redefines long functions; transitions only in control flow                                                                  | Extendable internal helpers; transition lookup; exhaustive pair test                            | structural                                                             |
| T3-R30 | Major           | T3-1, §13         | Future modules will couple to the application table; post-approval meaning undefined                                                | `approved_partner_type()` helper; T3-C5 frozen-evidence contract                                | structural                                                             |
| T3-R31 | Major           | §6.9, T3-C3       | Review signature lacks a note slot; no production caller for suspend/restore                                                        | `p_internal_note default null` or a replacement plan; state no caller                           | zoom-out                                                               |
| T3-R32 | Major           | §6.3, T3-C2       | 0-row update not observable with default PostgREST options                                                                          | `.select('id')` contract; T5 test                                                               | structural, codebase                                                   |
| T3-R33 | Major           | T3-20             | Lock expression not quoted exactly; T1 lock not yet in code                                                                         | Quote T1 expression or shared helper; `prosrc` check                                            | codebase, structural, comprehension                                    |
| T3-R34 | Major           | §9, §17           | "Q1" used for two different things                                                                                                  | Rename to C1-C4 and OQ1-OQ2                                                                     | comprehension                                                          |
| T3-R35 | Major           | §6.9, §9          | Refusals untraced; kill-switch state unmonitored                                                                                    | T5 logs key + requestId; audit refused reviewer calls; §9 secret check                          | codebase                                                               |
| T3-R36 | Minor           | §6.9, J3          | `session_is_recent` grant redundant; two recent sign-in clocks; null cases                                                          | Internal only; DB as authority; define nulls                                                    | zoom-out, inventive, comprehension, impl                               |
| T3-R37 | Minor           | §6.1              | `'document'` enum value added early                                                                                                 | Add in T4                                                                                       | zoom-out                                                               |
| T3-R38 | Minor           | §6.6              | T4 settings created in T3                                                                                                           | Move to T4                                                                                      | zoom-out, structural                                                   |
| T3-R39 | Minor           | §6.9, §10.3       | Existing helpers and schemas not reused                                                                                             | Name `ist_today`, `normalise_person_name`, `step_up_needed`, `raise_profile_error`, zod schemas | zoom-out, codebase                                                     |
| T3-R40 | Minor (lowered) | §10.2             | `can_act_for` claim false; text matching fragile                                                                                    | Correct text; use `pg_depend`; include CHECKs                                                   | codebase, design, impl, structural, inventive                          |
| T3-R41 | Minor           | T3-6              | Column constant has no grant drift test                                                                                             | `column_privileges` test                                                                        | inventive, structural                                                  |
| T3-R42 | Minor           | §6.8              | Items policy inherits future reviewer access; `updated_at` exemption undocumented                                                   | Explicit owner `exists` policy; table comment                                                   | structural, codebase, impl                                             |
| T3-R43 | Minor           | T3-2, §6.9        | Hard-coded MFA list; legacy roles; redefinition text missing                                                                        | `role_requires_mfa()`; note legacy roles + count check; full DDL                                | structural, comprehension, impl                                        |
| T3-R44 | Minor           | T3-16             | `request_id` location and regex unstated                                                                                            | Pick column vs metadata and one regex; mark untrusted                                           | structural, codebase                                                   |
| T3-R45 | Minor           | T3-10             | `'withdrawn'` reason collides with reviewer text                                                                                    | Separate marker; reject that reason                                                             | design, impl                                                           |
| T3-R46 | Minor           | §6.9              | `my_partner_state` tiebreak and missing fields                                                                                      | Deterministic order; add reason/withdrawn/items flags                                           | design, impl, comprehension                                            |
| T3-R47 | Minor           | §6.10, T3-12      | Restore semantics, re-consent, expiry at approval, version bump under review                                                        | Document; re-check expiry on approve; record for admin task                                     | comprehension, design, inventive                                       |
| T3-R48 | Minor           | D23, J2           | Two accounts for doctor+clinic; Terms bump via partner site skips patient path                                                      | State in D23; flag with T1 K5                                                                   | structural, inventive, comprehension, design                           |
| T3-R49 | Minor           | §1, §16, §18      | Undefined references (P-, PO-, F9, rule 1, Step 0, D-ids)                                                                           | Gloss inline or in glossary                                                                     | structural, comprehension, codebase                                    |
| T3-R50 | Minor           | §8, T3-19         | Three overlapping production locks                                                                                                  | Lock/layer/owner/when table                                                                     | structural                                                             |
| T3-R51 | Minor           | §6.2, §6.6, §6.5  | Email regex, definer wording, jsonb overwrite, anon read, transitions comment, service mode                                         | Fix each as listed                                                                              | impl, codebase                                                         |
| T3-R52 | Minor           | §10.1             | Fixture lacks plan, sessions, reviewer-owned app                                                                                    | Add them                                                                                        | impl, codebase                                                         |
| T3-R53 | Minor           | K5, §9            | Hosted log settings unchecked; no review-queue age signal                                                                           | Read-only `show` on staging; count-only age query                                               | codebase                                                               |

**Totals after deduplication:** 6 blockers, 29 majors, 18 minors (53 findings).
