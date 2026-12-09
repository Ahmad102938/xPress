/**
 * @acurexpress/db/auth: SERVER-ONLY sign-in helpers shared by the patient and partner sites
 * (docs/specs/partner-t2-shared-auth.md §6.2). Never import from a client component.
 *
 * The export list is pinned by exports.test.ts (T2-11): it never exposes the raw limiter,
 * rateLimitHit or completeStepUpServer, so no caller gets service-role capability through this entry.
 */
export { toPublicAuthError, isProviderLimited } from "./errors";
export { limiterSecretFingerprint } from "./fingerprint";
export { exchangeGoogleCode, startGoogleSignIn } from "./google";
export { within, resetLimit } from "./limiter";
export { METHOD_COOKIE, methodCookie } from "./method-cookie";
export {
  rememberMethod,
  sendSignInCode,
  verifySignInCode,
  type AuthFailure,
  type CodeChannel,
  type SendCodeResult,
  type VerifyCodeResult,
} from "./otp";
export {
  clientIp,
  hmacSecret,
  limiterKey,
  siteBudgetKey,
  siteLimiterKey,
  type LimitCheck,
} from "./rate-limit";
export {
  RECENT_AUTH_DEFAULT_MINUTES,
  RECENT_COOKIE,
  isRecentToken,
  markRecentAuth,
  recentAuthMinutes,
  recentCookieOptions,
  recentSecret,
  recentToken,
  requireRecentAuth,
  sessionIdFromToken,
  type RecentAuthResult,
} from "./recent-auth";
export { sendReverifyCode, verifyReverifyCode } from "./reverify";
export {
  checkStaffLogin,
  registerStaffSession,
  type StaffLoginCheck,
  type StaffSessionStatus,
} from "./staff-login";
export { clearSessionCookies, endLocalSession } from "./session";
export { sourceFor } from "./source";
