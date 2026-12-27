import { blocksSignInForDraftLegal, parseAuthMethods, type AuthMethodId } from "@acurexpress/core";

/**
 * Sign-in methods for this deployment, read on the server only and passed to components as props
 * (docs/specs/auth.md G1, R1-B5, R2-M5). Production hides every method while any legal version is
 * a placeholder, except on a staging deploy (isStagingDeploy in @acurexpress/core).
 */
export function getAuthMethods(
  env: Record<string, string | undefined> = process.env,
): AuthMethodId[] {
  const blockAll = blocksSignInForDraftLegal(env);
  return parseAuthMethods(env.AUTH_METHODS, { blockAll });
}

export function isMethodEnabled(
  method: AuthMethodId,
  env?: Record<string, string | undefined>,
): boolean {
  return getAuthMethods(env).includes(method);
}
