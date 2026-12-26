# Email change with two codes (patient account page)

Status: approved by the owner 2026-12-27 (rev 2), built the same day. Rev 2 folds in the goldfish review (3 blocking, 15 should-fix,
10 nits; all addressed below) and facts re-tested on the local stack. Extends docs/specs/auth.md CUJ 7 ("add
email") with **CUJ 7b: change an existing email**. Area: `apps/web` (Account → Sign-in methods). No database or
migration change.

## 1. Why, and what Supabase actually does

Supabase **Secure email change** is on (`double_confirm_changes = true` in `supabase/config.toml`; must also be on
in the remote dashboard, see §10). When an account that already has an email asks for a new one, Supabase emails
**two different codes**: one to the current address and one to the new address. The change completes only when
**both** are entered.

Today the account page asks for one code (the new address's) and treats Supabase's "accepted" answer as done. It
shows "Email added" while the stored email stays the same.

Tested on the local stack, 2026-12-27:

| # | Step | Result |
|---|---|---|
| 1 | `updateUser({ email: new })` | one email to each address, different codes; `user.new_email = new` |
| 2 | verify **new** code first | no error, **no user, no session**; stored email still old; `new_email` still set |
| 3 | verify **current** code first | same as row 2: the order does not matter |
| 4 | verify the second code | user **and a new session** returned; stored email is new; `new_email` cleared |
| 5 | the session from before the change | **still valid** (not revoked by Supabase) |
| 6 | a sign-in code sent to the current address between the two codes (email re-verify) | the pending **current-address code becomes invalid** ("Token has expired or is invalid"); `new_email` stays |
| 7 | another account takes the new address between the codes | new code: ok; current code: HTTP 500 with no error code ("Error confirm email"); change never completes |
| 8 | `updateUser` again within 30 s | refused: "you can only request this after N seconds" |
| 9 | `updateUser` again after 30 s | fresh codes; the earlier codes stop working |
| 10 | a used code sent again | refused (Supabase clears it once used) |

**Goal:** a patient who changes their email enters both codes and sees "done" only when the stored email has
really changed.

**Why keep the second code:** the main control is the recent sign-in check (`requireRecentAuth`) on both steps.
The second code adds proof that the person can still read the current mailbox, so a stolen session alone can't
move the account to an attacker's address. (A phone change still needs only one code; that's unchanged and out of
scope.)

**Non-goals:**
- a self-service "lost access to my old email" flow (support handles it, §3);
- email change on the partner or admin sites (neither offers it);
- the mobile app (not built yet);
- a "your email was changed" notice to the old address (later, through the notification dispatcher, which
  doesn't exist yet);
- changes to adding an email to a phone-only account (one code, already correct).

**Anti-goals:**
- never show success while the stored email is unchanged;
- never take the current or pending address from the browser;
- never put an address or a code in logs;
- never leave the patient stuck with locked fields and no way forward.

## 2. Approaches considered

1. **Ask for both codes in one form (chosen by the owner, 2026-12-27).**
2. **Turn off Secure email change.** One code and no app change, but it drops the second proof. Rejected.
3. **Ask for the codes on two separate screens.** It's the same server work with more steps, and it hides that
   two emails are coming. Rejected.
4. **One server action that checks both codes at once.** It can't keep a correct first code when the second is
   wrong (row 10: the first is already used). Rejected: one code per call, and the page decides the order.

## 3. What the patient sees

The patient taps **Change** next to their email, types the new address, and taps **Send codes**. The form then
shows (addresses masked, as today):

```
Enter the code from each email we sent.

Code from n•••@gmail.com (new email)          [ ______ ]
Code from o•••@gmail.com (current email)      [ ______ ]   ✓ Confirmed

[ Verify codes ]  [ Cancel ]
No access to your current email? Contact support.
```

- **Two fields,** each with its own label, `inputMode="numeric"`, `maxLength={6}` and its own error slot. Only
  the first has `autoComplete="one-time-code"`.
- **A confirmed field** becomes read-only and shows "✓ Confirmed" (icon plus text, not colour alone).
- **Order of checks:** on **Verify codes**, the page checks each unconfirmed field that has 6 digits, new first
  and then current. It stops at the first error; that field gets the error, and a field already confirmed stays
  confirmed. If a field is empty or not 6 digits, that field shows "Enter the 6-digit code" and nothing is sent
  for it.
- **One confirmed, one still open:** the status line reads "One code confirmed. Enter the other code." and focus
  moves to the open field.
- **Done** only when the server says the stored email is the new one. The success line reads "Email changed. Use
  {destination} to log in from now on." (`destination` is the masked new address), focus moves to it, and the page
  refreshes. The account page then shows the new email through the existing `sync_contacts_from_auth` trigger.
- **Start again** (the stuck-state fix): when the server answers `restart`, the form goes back to the email step
  with "Those codes can't be used any more. Send new codes." and focus on the email field. That happens when:
  - both codes were accepted but the change didn't finish;
  - a re-verify happened during the code step (row 6);
  - the new address was taken meanwhile (row 7). Sending new codes to it then shows "This email is already in use"
    through the existing check in `addEmail`;
  - the server sees no pending change.
- **Cancel** clears the form in the browser only. The pending change at Supabase stays until its codes expire
  (600 s) or the patient sends new codes, which makes the old ones useless (row 9).
- **No separate resend button.** To get fresh codes, the patient taps Cancel and then Change again. Within 30 s
  that shows `resend_cooldown` ("Please wait before asking for a new code"), not `service_busy`.
- **"No access to your current email? Contact support"** links to the locale-aware `/support` page, and appears
  only when the support email in `config/company.ts` is real (not a `TODO_HCQ` placeholder). Support handles it
  by hand after an identity check that HCQ defines. This is an open item for HCQ (§11), and the link stays hidden
  until then.
- **Adding an email** to a phone-only account is unchanged: one field, "Email added…".

**Accessibility:**
- focus moves to the first code field after sending, to the open field after one confirms, and to the success
  line when done;
- errors use the existing `ErrorNotice` (`role="alert"`), one per field plus one for the whole form, each with its
  own id in `aria-describedby`;
- "Confirmed" gets no extra live region; the single status line announces progress;
- buttons are at least 44 px tall;
- at 360 px the fields stack.

## 4. Server

### 4.1 `addEmail` (apps/web/src/features/auth/actions.ts)

- Refuse a change to the address the account already has: `invalid_input` with the issue "This is already your
  email."
- Map Supabase's 30-second refusal to `resend_cooldown` (today it becomes `service_busy`). Use the same
  `isProviderCooldown` check the sign-in send uses.
- It still sends through `updateUser({ email })`. It does **not** reset the current address's
  `verifyPerDestination` counter. That counter is shared with sign-in and re-verify for that address, and a reset
  would give a stolen session 5 fresh guesses. The existing reset of the **new** address's counter stays.

### 4.2 `verifyAddEmail` (same file)

Input: `{ email: string; code: string; address?: "new" | "current" }`. `email` always means the **new** address
the patient typed. `address` defaults to `"new"`, so the add-email flow keeps calling it as today. Any other
`address` value is `invalid_input` (zod enum).

1. Guard, recent sign-in and per-address verify limit, as today.
2. **Read addresses from the server, never the client:** `ctx.user` (already loaded by `profileGuard`) gives the
   current `email`, `email_confirmed_at` and `new_email`.
   - Change case (the account has a confirmed current email): if `new_email` is empty, answer `restart`. If it
     differs from the typed `email` (case-insensitive), answer `invalid_input`. Verify against the server's
     `new_email` for `"new"`, or the server's current `email` for `"current"`.
   - Add case (no current email): only `"new"` is allowed, verified against the typed `email` as today.
     `"current"` is `invalid_input`.
3. Call `verifyOtp({ email: <server value>, token, type: "email_change" })`. On an error:
   - a code error (`invalid_or_expired`, too many attempts) → that error, which stays on its field;
   - any other error, including row 7's bare HTTP 500 → `restart`. Supabase gives no reliable code that the
     address was taken; `addEmail` reports `in_use_email` when the patient sends new codes.
4. On success, read the user again with `getUser()`. If that read fails, answer `unavailable` (never "done"); the
   page shows the error and refreshes.
5. Decide with the pure helper `emailChangeOutcome` (§4.3):
   - `done` → finish the session (§4.4) and answer `{ ok: true, emailChange: "done" }`;
   - `waiting` → `{ ok: true, emailChange: "waiting" }`;
   - `failed` → `{ ok: false, error: "restart" }`.

The result type becomes `ProfileResult = { ok: true; emailChange?: "done" | "waiting" } | { ok: false; error:
ActionError; issue?: string }`. A new `ActionError` value, `restart`, gets its own message.

**Re-verify during the code step:** if any verify answers `reauth_required`, the dialog opens. After it succeeds,
the page restarts instead of retrying, because an email re-verify kills the current code (row 6), and a phone
re-verify is treated the same for one simple rule.

### 4.3 `emailChangeOutcome` (new file `apps/web/src/features/auth/server/email-change-outcome.ts`)

A pure function, not in `actions.ts`: `"use server"` files may only export async functions.

```
emailChangeOutcome({ storedEmail, pendingEmail, newEmail }) →
  "done"    when storedEmail equals newEmail (case-insensitive)
  "waiting" when pendingEmail equals newEmail
  "failed"  otherwise (nothing pending, or pending for another address)
```

If Secure email change is ever turned off, the first code makes the stored email new, so the answer is "done" and
the page never waits for a second code.

### 4.4 Finishing the session (row 4 and 5)

When the change completes, Supabase returns a **new** session, and the `@supabase/ssr` client writes its cookies.
The old session stays valid, so in the `done` branch the server:
- revokes the session that started the change with `revokeSessionByToken` (the same pattern as re-verify in
  `packages/db/src/auth/reverify.ts`); other devices stay signed in;
- calls `markRecentAuth` for the new session id, because the patient has just proved both mailboxes inside a
  recent sign-in.

### 4.5 Logging

`logAuthEvent("auth.contact_change", { method: "email", outcome })`, where `outcome` is `"ok"` (done),
`"partial"` (waiting) or the error. Add `"partial"` to the outcomes list in `apps/web/src/lib/log.ts`, or the
logger drops it. No address, no code.

## 5. Client (`contact-actions.tsx`)

- For email, `Editing` gains `mode: "add" | "change"` (from `props.email`) and
  `confirmed: { new: boolean; current: boolean }`.
- `RESULT_SUCCESS` gains `changed_email`, shown with `destination = maskEmail(new)`.
- The component only shows what the server answers. It holds no rule about when a change is done.

## 6. Strings (en and hi, same keys; Hindi first draft, TODO-review)

| Key | English | Parameters |
|---|---|---|
| `account.sendCodes` | Send codes | |
| `account.codesSentBoth` | Enter the code from each email we sent. | |
| `account.codeForNew` | Code from {destination} (new email) | destination |
| `account.codeForCurrent` | Code from {destination} (current email) | destination |
| `account.confirmed` | Confirmed | |
| `account.oneConfirmed` | One code confirmed. Enter the other code. | |
| `account.verifyCodes` | Verify codes | |
| `account.enterSixDigits` | Enter the 6-digit code. | |
| `account.noOldAccess` | No access to your current email? Contact support. | |
| `account.sameEmail` | This is already your email. | |
| `account.results.changed_email` | Email changed. Use {destination} to log in from now on. | destination |
| error `restart` (packages/ui auth messages) | Those codes can't be used any more. Send new codes. | |

## 7. Files

| File | Change |
|---|---|
| `apps/web/src/features/auth/actions.ts` | `addEmail` (same address, cooldown); `verifyAddEmail` (§4.2, 4.4, 4.5) |
| `apps/web/src/features/auth/server/email-change-outcome.ts` (+ `.test.ts`) | new pure helper |
| `apps/web/src/features/auth/components/contact-actions.tsx` (+ `.test.tsx`) | two-field change form |
| `apps/web/src/features/auth/actions.test.ts` | the `email_change` test (around lines 482-492) now mocks `getUser`; new cases (§8) |
| `apps/web/src/lib/log.ts` (+ test) | `"partial"` outcome |
| (as built) `restart` is a web-only `ActionError` and its message lives in `auth.errors` (en, hi); `packages/core` and `packages/ui` are unchanged |
| `apps/web/src/i18n/messages/{en,hi}.json` | §6 keys |
| `apps/web/e2e-auth/profile-contacts.spec.ts` | new journeys |
| `docs/specs/auth.md` | lines 104 and 362: point to this doc for email change (CUJ 7b) |
| `docs/AUTH.md` | §1: email change needs both codes; §5: Secure email change stays on |

**Build order:** helper and its test → server actions and tests → logger → strings → component and its tests →
journeys → docs.

## 8. Tests

**Unit, `email-change-outcome.test.ts`:**
- done; waiting; failed;
- case differences;
- missing pending email;
- pending for a different address.

**Unit, `actions.test.ts`:**
- `"current"` verifies against the server's current email, whatever the client sends;
- a typed address that differs from the pending one gives `invalid_input`;
- a bad `address` value gives `invalid_input`;
- no current email with `"current"` gives `invalid_input`;
- verify ok but still pending gives `waiting`;
- verify ok and stored is new gives `done`, revokes the old token and marks recent sign-in;
- `getUser` failing after a verify gives `unavailable`;
- a non-code verify error (HTTP 500 with no code) gives `restart`;
- a 30-second refusal in `addEmail` gives `resend_cooldown`;
- the same address in `addEmail` gives `invalid_input`;
- the existing add-email case still gives `{ ok: true }`, plus `emailChange: "done"` when the mock returns the new
  email.

**Component, `contact-actions.test.tsx`:**
- a change shows two fields, an add shows one;
- after `waiting`, the confirmed field is read-only with "Confirmed" and the status line shows;
- a wrong code on the second field keeps the first confirmed;
- an empty field shows "Enter the 6-digit code" and sends nothing;
- `restart` returns to the email step with its message;
- `reauth_required` during the code step restarts after the dialog;
- done shows "Email changed" with the masked address.

**Logger:** `"partial"` is kept.

**Journeys** (`e2e-auth/profile-contacts.spec.ts`, local stack, Secure email change on). The old and new addresses
start with different letters so their masks differ, and every journey also checks the stored email with
`admin().auth.admin.getUserById`:
- **T9:** change with both codes, new code first → "Email changed", and stored email = new.
- **T10:** current code first, then new → done.
- **T11:** only the new code → one confirmed; stored email still old; no success line.
- **T12:** Hindi render of the code step, and an axe scan at 360 px with zero critical or serious issues.
- T5 and T6 (add email) stay green.

## 9. Risks and limits

- **No current-mailbox access:** the patient can't change their email without support, by design (§3, §11).
- **Phone re-verify mid-change also restarts:** one rule for both channels; the cost is one extra send in a rare
  case (codes last 10 minutes, the recent sign-in 15).
- **The shared verify counter** (§4.1) means a patient who mistyped sign-in codes just before has fewer tries
  left. That's acceptable; the counter expires on its own.
- **Other devices keep their sessions** after the change (only the session that made the change is replaced),
  the same as re-verify today.

## 10. Rollout

App-only; nothing to migrate.
1. Check that **Secure email change is on** in the remote Supabase dashboard (Authentication → Sign In / Providers
   → Email).
2. Deploy the web app.
3. Templates are already in place: `supabase/templates/email_change.html` says both addresses get their own code.

## 11. Open items (owner or HCQ)

- **Support's manual email change for a patient who lost the old mailbox:** HCQ defines the identity check. The
  support link stays hidden until the support contacts in `config/company.ts` are real.
- **A "your email was changed" notice to the old address:** later, through the notification dispatcher.

## 12. Left to the builder

Exact spacing of the two fields, and wording polish within the keys above.
