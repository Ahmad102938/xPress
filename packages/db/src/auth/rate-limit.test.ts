// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "@acurexpress/core";
import { createHmac } from "node:crypto";
import {
  allow,
  clientIp,
  firstBlocked,
  limiterKey,
  siteBudgetKey,
  siteLimiterKey,
  type Limiter,
} from "./rate-limit";

const env = { RATE_LIMIT_HMAC_SECRET: "test-secret" };

describe("limiterKey", () => {
  it("is a 64-character hex HMAC that never contains the input", () => {
    const key = limiterKey("sendPerDestination", "+919000000001", env);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("9000000001");
  });

  it("separates kinds and depends on the secret", () => {
    expect(limiterKey("sendPerDestination", "x", env)).not.toBe(
      limiterKey("verifyPerDestination", "x", env),
    );
    expect(limiterKey("sendPerDestination", "x", env)).not.toBe(
      limiterKey("sendPerDestination", "x", { RATE_LIMIT_HMAC_SECRET: "other" }),
    );
  });

  it("requires the secret on Vercel", () => {
    expect(() => limiterKey("sendPerIp", "1.2.3.4", { VERCEL: "1" })).toThrow(
      /RATE_LIMIT_HMAC_SECRET/,
    );
  });
});

describe("siteLimiterKey", () => {
  it("gives each site its own counter for the same email", () => {
    const web = siteLimiterKey("web", "sendPerDestination", "a@example.com", env);
    const partner = siteLimiterKey("partner", "sendPerDestination", "a@example.com", env);
    const admin = siteLimiterKey("admin", "sendPerDestination", "a@example.com", env);
    expect(new Set([web, partner, admin]).size).toBe(3);
    expect(web).toMatch(/^[0-9a-f]{64}$/);
    expect(web).not.toBe(limiterKey("sendPerDestination", "a@example.com", env));
  });
});

describe("clientIp", () => {
  const headers = (value?: string) => new Headers(value ? { "x-forwarded-for": value } : {});

  it("is 'local' when not deployed, whatever the headers say", () => {
    expect(clientIp(headers("1.2.3.4"), {})).toBe("local");
  });

  it("takes the first forwarded address on Vercel", () => {
    expect(clientIp(headers("203.0.113.7, 10.0.0.1"), { VERCEL: "1" })).toBe("203.0.113.7");
  });

  it("falls back to a shared 'unknown' bucket on Vercel without the header", () => {
    expect(clientIp(headers(), { VERCEL: "1" })).toBe("unknown");
  });
});

describe("allow", () => {
  function limiter(results: boolean[]): Limiter & { hit: ReturnType<typeof vi.fn> } {
    const hit = vi.fn(async () => results.shift() ?? true);
    return { hit, reset: vi.fn(async () => {}) };
  }

  it("passes when every limit allows and uses the configured windows", async () => {
    const l = limiter([true, true]);
    await expect(
      allow(l, [
        { limit: "sendPerIp", key: "a" },
        { limit: "sendPerDestination", key: "b" },
      ]),
    ).resolves.toBe(true);
    expect(l.hit).toHaveBeenCalledWith("a", LIMITS.sendPerIp.windowSeconds, LIMITS.sendPerIp.max);
    expect(l.hit).toHaveBeenCalledWith("b", 3600, 5);
  });

  it("stops at the first exhausted limit, so later limits are not spent", async () => {
    const l = limiter([false, true]);
    await expect(
      allow(l, [
        { limit: "resendCooldown", key: "a" },
        { limit: "sendPerDestination", key: "b" },
      ]),
    ).resolves.toBe(false);
    expect(l.hit).toHaveBeenCalledTimes(1);
  });

  it("reports which check refused", async () => {
    await expect(
      firstBlocked(limiter([true, false]), [
        { limit: "resendCooldown", key: "a" },
        { limit: "sendPerDestination", key: "b" },
      ]),
    ).resolves.toBe("sendPerDestination");
    await expect(firstBlocked(limiter([false]), [{ budget: "web", key: "s" }])).resolves.toBe(
      "budget",
    );
    await expect(
      firstBlocked(limiter([true]), [{ limit: "sendPerIp", key: "a" }]),
    ).resolves.toBeNull();
  });

  it("counts the site budget with its own window", async () => {
    const l = limiter([true]);
    await expect(allow(l, [{ budget: "partner", key: "s" }])).resolves.toBe(true);
    expect(l.hit).toHaveBeenCalledWith("s", 3600, 300);
  });
});

describe("keys are unchanged by the move (T2-4)", () => {
  it("equals HMAC(secret, '<kind>:<value>') with the old kind for every limit", () => {
    for (const [name, limit] of Object.entries(LIMITS)) {
      const expected = createHmac("sha256", "test-secret").update(`${limit.kind}:v`).digest("hex");
      expect(limiterKey(name as keyof typeof LIMITS, "v", env)).toBe(expected);
    }
  });

  it("gives every limit and the site budget a different counter for the same value", () => {
    const keys = Object.keys(LIMITS).map((name) =>
      limiterKey(name as keyof typeof LIMITS, "same", env),
    );
    keys.push(siteBudgetKey("partner", env));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
