/**
 * App-side abuse limits shared by the patient and partner sites (docs/specs/partner-t2-shared-auth.md
 * §6.1; first defined in docs/specs/auth.md Part B "Abuse controls", R1-M8, R2-M4, R2-M11).
 *
 * Each limit names its own counter kind: a rate-limit key is HMAC("<kind>:<value>"), so two limits
 * with the same kind would share one counter. A unit test fails if two limits share a kind. The kind
 * values equal the ones used before this move, so live counters keep their keys.
 *
 * Sign-in limits are counted PER SITE (owner decision 2026-12-02, replacing the shared counters of
 * T2-6): the patient, partner and admin sites never use up each other's counters, so a busy patient
 * sign-in can't lock partner or admin sign-in for the same email. Keys add the site to the value
 * (siteLimiterKey). Supabase's own project-wide limits still apply to all sites together.
 * The checks stop at the first limit that says no, so a blocked attempt never spends other limits.
 *
 * Limits counted in a server action protect traffic through our server only; direct Auth API calls
 * are limited by Supabase's captcha and built-in limits (T2-9). Per-user limits on state-changing
 * partner work live in database functions instead (T2-C3).
 */
export const LIMITS = {
  // A backstop against one network flooding a site, not the main control: mobile carriers in India
  // often share one address across many users, so this is kept well above the per-email limit.
  sendPerIp: { kind: "ip", windowSeconds: 3600, max: 30 },
  sendPerDestination: { kind: "dest", windowSeconds: 3600, max: 5 },
  resendCooldown: { kind: "resend", windowSeconds: 30, max: 1 },
  verifyPerDestination: { kind: "verify", windowSeconds: 600, max: 5 },
  profileAddPerUser: { kind: "user", windowSeconds: 86_400, max: 5 },
  profileAddPerIp: { kind: "profile-ip", windowSeconds: 86_400, max: 20 },
  // docs/specs/signed-in-home.md item 37: each has its own key kind, so no counter is shared.
  reverifyPerUser: { kind: "reverify-user", windowSeconds: 3600, max: 5 },
  cspReportPerIp: { kind: "csp-ip", windowSeconds: 3600, max: 60 },
  // Security pass 2026-12-25: the location lookups forward to India Post and OpenStreetMap Nominatim
  // (about one request a second for our whole server). Real use is one lookup per visit; this stops
  // one sender from getting our server blocked there, which would break "Deliver to" for everyone.
  geoLookupPerIp: { kind: "geo-ip", windowSeconds: 600, max: 30 },
  profileWritePerUser: { kind: "profile-write-user", windowSeconds: 3600, max: 60 },
  // Admin sign-in (docs/specs/admin-foundation.md TD8): counted ONCE for every submitted email,
  // before the staff check, and kept below sendPerIp / sendPerDestination so the shared limits never
  // trip first and cannot reveal which emails are staff.
  adminLoginPerIp: { kind: "admin-ip", windowSeconds: 3600, max: 20 },
  adminLoginPerEmail: { kind: "admin-email", windowSeconds: 3600, max: 4 },
  // L1 public directory (docs/specs/listing-l1-public-directory.md §6.2, L-8): reads per visitor IP.
  directoryPerIp: { kind: "dir-ip", windowSeconds: 60, max: 120 },
  // C2b-3c: clinic logo images on directory pages (many per page), per visitor IP.
  directoryLogoPerIp: { kind: "dir-logo-ip", windowSeconds: 60, max: 600 },
  // C11: clinic photos on directory pages (docs/specs/clinic-c11-tags-and-photos.md §6.3), per visitor IP.
  directoryPhotoPerIp: { kind: "dir-photo-ip", windowSeconds: 60, max: 600 },
  // L2 partner pin: "place pin from my address" geocodes per partner user (docs/specs/listing-l2-partner-pins.md §8).
  partnerGeocodePerUser: { kind: "geo-user", windowSeconds: 3600, max: 20 },
  // VID1 (docs/specs/consult-video-livekit.md §7.2): all consultation calls of one person; a waiting patient makes 12 a minute.
  consultationPerUser: { kind: "consult-user", windowSeconds: 60, max: 120 },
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
