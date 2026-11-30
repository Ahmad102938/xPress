import {
  PARTNER_LEGAL_DOCUMENTS,
  hasPlaceholderLegalVersions,
  parseAuthMethods,
  type AuthMethodId,
} from "@acurexpress/core";

/**
 * Sign-in methods for the partner deployment (server only). Launch setting: AUTH_METHODS=google,email;
 * phone is built but stays hidden until DLT registration (docs/specs/partner-t2-shared-auth.md §15).
 * Production hides every method while a partner legal document is still a placeholder.
 */
export function getAuthMethods(
  env: Record<string, string | undefined> = process.env,
): AuthMethodId[] {
  const blockAll =
    env.VERCEL_ENV === "production" && hasPlaceholderLegalVersions(PARTNER_LEGAL_DOCUMENTS);
  return parseAuthMethods(env.AUTH_METHODS, { blockAll });
}

export function isMethodEnabled(
  method: AuthMethodId,
  env?: Record<string, string | undefined>,
): boolean {
  return getAuthMethods(env).includes(method);
}
