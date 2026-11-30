// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({}), headers: async () => new Headers() }));

/*
 * The partner app reaches shared sign-in through @acurexpress/db/auth only
 * (docs/specs/partner-t2-shared-auth.md §5.4, §7). Its ESLint config bans @acurexpress/db/admin;
 * packages/config/boundaries.test.mjs proves the ban.
 */
describe("partner auth wiring", () => {
  it("can import the shared sign-in helpers", async () => {
    const auth = await import("@acurexpress/db/auth");
    expect(typeof auth.sendSignInCode).toBe("function");
    expect(typeof auth.requireRecentAuth).toBe("function");
    expect(auth).not.toHaveProperty("rateLimitHit");
  });
});
