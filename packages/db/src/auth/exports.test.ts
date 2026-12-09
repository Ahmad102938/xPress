// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({}), headers: async () => new Headers() }));

describe("@acurexpress/db/auth exports (T2-11)", () => {
  it("exposes exactly the wrapped operations, never the raw limiter or service-role calls", async () => {
    const entry = await import("./index");
    expect(Object.keys(entry).sort()).toEqual(
      [
        "METHOD_COOKIE",
        "RECENT_AUTH_DEFAULT_MINUTES",
        "RECENT_COOKIE",
        "checkStaffLogin",
        "clearSessionCookies",
        "clientIp",
        "endLocalSession",
        "exchangeGoogleCode",
        "hmacSecret",
        "isProviderLimited",
        "isRecentToken",
        "limiterKey",
        "limiterSecretFingerprint",
        "markRecentAuth",
        "methodCookie",
        "recentAuthMinutes",
        "recentCookieOptions",
        "recentSecret",
        "recentToken",
        "registerStaffSession",
        "rememberMethod",
        "requireRecentAuth",
        "resetLimit",
        "sendReverifyCode",
        "sendSignInCode",
        "sessionIdFromToken",
        "siteBudgetKey",
        "siteLimiterKey",
        "sourceFor",
        "startGoogleSignIn",
        "toPublicAuthError",
        "verifyReverifyCode",
        "verifySignInCode",
        "within",
      ].sort(),
    );
    for (const forbidden of [
      "rateLimitHit",
      "rateLimitReset",
      "completeStepUpServer",
      "createAdminClient",
      "staffLoginAllowed",
      "limiter",
    ]) {
      expect(entry).not.toHaveProperty(forbidden);
    }
  });
});
