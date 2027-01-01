import { describe, expect, it } from "vitest";
import { LIMITS, SITE_SEND_BUDGET } from "./auth-limits";

describe("LIMITS", () => {
  it("gives every limit its own counter kind", () => {
    const kinds = Object.values(LIMITS).map((limit) => limit.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it("keeps the site budget kind apart from every other limit", () => {
    const kinds = new Set<string>(Object.values(LIMITS).map((limit) => limit.kind));
    for (const budget of Object.values(SITE_SEND_BUDGET))
      expect(kinds.has(budget.kind)).toBe(false);
  });

  it("uses lower-case kinds", () => {
    for (const limit of Object.values(LIMITS)) expect(limit.kind).toMatch(/^[a-z-]+$/);
  });

  it("keeps the kinds used before the move, with the 2026-12-02 limits", () => {
    expect(LIMITS).toEqual({
      sendPerIp: { kind: "ip", windowSeconds: 3600, max: 30 },
      sendPerDestination: { kind: "dest", windowSeconds: 3600, max: 5 },
      resendCooldown: { kind: "resend", windowSeconds: 30, max: 1 },
      verifyPerDestination: { kind: "verify", windowSeconds: 600, max: 5 },
      profileAddPerUser: { kind: "user", windowSeconds: 86_400, max: 5 },
      profileAddPerIp: { kind: "profile-ip", windowSeconds: 86_400, max: 20 },
      reverifyPerUser: { kind: "reverify-user", windowSeconds: 3600, max: 5 },
      cspReportPerIp: { kind: "csp-ip", windowSeconds: 3600, max: 60 },
      geoLookupPerIp: { kind: "geo-ip", windowSeconds: 600, max: 30 },
      profileWritePerUser: { kind: "profile-write-user", windowSeconds: 3600, max: 60 },
      adminLoginPerIp: { kind: "admin-ip", windowSeconds: 3600, max: 20 },
      adminLoginPerEmail: { kind: "admin-email", windowSeconds: 3600, max: 4 },
      // L1 public directory reads per visitor IP (docs/specs/listing-l1-public-directory.md §6.2).
      directoryPerIp: { kind: "dir-ip", windowSeconds: 60, max: 120 },
      directoryLogoPerIp: { kind: "dir-logo-ip", windowSeconds: 60, max: 600 },
      directoryPhotoPerIp: { kind: "dir-photo-ip", windowSeconds: 60, max: 600 },
      partnerGeocodePerUser: { kind: "geo-user", windowSeconds: 3600, max: 20 },
      consultationPerUser: { kind: "consult-user", windowSeconds: 60, max: 120 },
    });
  });

  it("keeps the admin login limits below the shared send limits (no staff oracle, TD8)", () => {
    expect(LIMITS.adminLoginPerIp.max).toBeLessThan(LIMITS.sendPerIp.max);
    expect(LIMITS.adminLoginPerEmail.max).toBeLessThan(LIMITS.sendPerDestination.max);
    expect(LIMITS.adminLoginPerEmail.windowSeconds).toBe(LIMITS.sendPerDestination.windowSeconds);
  });

  it("gives the admin site its own send budget", () => {
    expect(SITE_SEND_BUDGET.admin.max).toBe(100);
  });
});
