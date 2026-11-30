/**
 * App-side abuse limits shared by the patient and partner sites (docs/specs/partner-t2-shared-auth.md
 * §6.1; first defined in docs/specs/auth.md Part B "Abuse controls", R1-M8, R2-M4, R2-M11).
 *
 * Each limit names its own counter kind: a rate-limit key is HMAC("<kind>:<value>"), so two limits
 * with the same kind would share one counter. A unit test fails if two limits share a kind. The kind
 * values equal the ones used before this move, so live counters keep their keys.
 *
 * Limits counted in a server action protect traffic through our server only; direct Auth API calls
 * are limited by Supabase's captcha and built-in limits (T2-9). Per-user limits on state-changing
 * partner work live in database functions instead (T2-C3).
 */
export const LIMITS = {
  sendPerIp: { kind: "ip", windowSeconds: 3600, max: 10 },
  sendPerDestination: { kind: "dest", windowSeconds: 3600, max: 5 },
  resendCooldown: { kind: "resend", windowSeconds: 30, max: 1 },
  verifyPerDestination: { kind: "verify", windowSeconds: 600, max: 5 },
  profileAddPerUser: { kind: "user", windowSeconds: 86_400, max: 5 },
  profileAddPerIp: { kind: "profile-ip", windowSeconds: 86_400, max: 20 },
  // docs/specs/signed-in-home.md item 37: each has its own key kind, so no counter is shared.
  reverifyPerUser: { kind: "reverify-user", windowSeconds: 3600, max: 5 },
  cspReportPerIp: { kind: "csp-ip", windowSeconds: 3600, max: 60 },
  profileWritePerUser: { kind: "profile-write-user", windowSeconds: 3600, max: 60 },
  // Admin sign-in (docs/specs/admin-foundation.md TD8): counted ONCE for every submitted email,
  // before the staff check, and kept below sendPerIp / sendPerDestination so the shared limits never
  // trip first and cannot reveal which emails are staff.
  adminLoginPerIp: { kind: "admin-ip", windowSeconds: 3600, max: 8 },
  adminLoginPerEmail: { kind: "admin-email", windowSeconds: 3600, max: 3 },
} as const;

export type LimitName = keyof typeof LIMITS;
export type LimitKind = (typeof LIMITS)[LimitName]["kind"];

/** Code sends per site per hour, so one site cannot use up the shared Auth quota (T2 §9). */
export const SITE_SEND_BUDGET = {
  web: { kind: "site-send", windowSeconds: 3600, max: 1000 },
  partner: { kind: "site-send", windowSeconds: 3600, max: 300 },
  admin: { kind: "site-send", windowSeconds: 3600, max: 100 },
} as const; // TODO_HCQ: real numbers once the Auth email and SMS quotas are known.

export type AuthSite = keyof typeof SITE_SEND_BUDGET;
