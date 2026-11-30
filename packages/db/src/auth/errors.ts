import {
  mapSupabaseAuthError,
  type AuthErrorContext,
  type AuthErrorKey,
  type SupabaseAuthErrorLike,
} from "@acurexpress/core";

/**
 * One mapping from Supabase Auth errors to the public error keys, used by every site's wrappers
 * (docs/specs/partner-t2-shared-auth.md T2-12), so no site can drift on the rule that no message
 * says whether an account exists.
 */
export function toPublicAuthError(
  error: SupabaseAuthErrorLike,
  context: AuthErrorContext,
): AuthErrorKey {
  return mapSupabaseAuthError(error, context);
}

const PROVIDER_LIMIT_CODES = new Set([
  "over_email_send_rate_limit",
  "over_sms_send_rate_limit",
  "over_request_rate_limit",
]);

/** True when Supabase Auth itself refused a send for quota reasons (logged as provider_limited). */
export function isProviderLimited(error: SupabaseAuthErrorLike | null | undefined): boolean {
  if (!error) return false;
  return (error.code !== undefined && PROVIDER_LIMIT_CODES.has(error.code)) || error.status === 429;
}
