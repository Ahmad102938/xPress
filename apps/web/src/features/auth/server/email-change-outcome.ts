/**
 * Where an email change stands after a code was accepted (docs/specs/auth-email-change-two-codes.md §4.3).
 * Supabase Secure email change needs a code from the current AND the new address; one accepted code
 * leaves the change pending (`new_email` still set). Decided from the account as stored, never from
 * what the browser sent. Kept out of actions.ts: a "use server" file may export only async functions.
 */
export type EmailChangeOutcome = "done" | "waiting" | "failed";

const same = (a: string | null | undefined, b: string) =>
  typeof a === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();

export function emailChangeOutcome(input: {
  /** The account's email now. */
  storedEmail: string | null | undefined;
  /** The address still waiting for confirmation (`user.new_email`). */
  pendingEmail: string | null | undefined;
  /** The address this change is for. */
  newEmail: string;
}): EmailChangeOutcome {
  if (same(input.storedEmail, input.newEmail)) return "done";
  if (same(input.pendingEmail, input.newEmail)) return "waiting";
  return "failed";
}
