import {
  PARTNER_LEGAL_DOCUMENTS,
  hasPlaceholderLegalVersions,
  parseAuthMethods,
} from "@acurexpress/core";

/**
 * Staff sign in by email code only (S2). AUTH_METHODS must include "email"; any other method in it
 * is ignored, and the server actions never offer one. Production blocks sign-in while legal
 * documents are still placeholders, like the other sites (§9.7).
 */
export function isEmailSignInEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const blockAll =
    env.VERCEL_ENV === "production" && hasPlaceholderLegalVersions(PARTNER_LEGAL_DOCUMENTS);
  return parseAuthMethods(env.AUTH_METHODS, { blockAll }).includes("email");
}
