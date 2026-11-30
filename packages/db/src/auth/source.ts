import type { AuthMethodId } from "@acurexpress/core";
import type { User } from "@supabase/supabase-js";

/**
 * The consent source for Finish sign-up: the method the latest sign-in used (remembered in the
 * method cookie) when the account really has it, else the first identity in Google, email, phone
 * order. The database checks it again (finish_signup / finish_partner_signup).
 */
export function sourceFor(user: User, remembered: string | undefined): AuthMethodId | null {
  const providers = new Set((user.identities ?? []).map((identity) => identity.provider));
  if (
    (remembered === "phone" || remembered === "email" || remembered === "google") &&
    providers.has(remembered)
  ) {
    return remembered;
  }
  for (const method of ["google", "email", "phone"] as const) {
    if (providers.has(method)) return method;
  }
  return null;
}
