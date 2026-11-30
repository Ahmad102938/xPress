import { describe, expect, it } from "vitest";
import { adminCsp, isPublicPath } from "./proxy";

describe("admin proxy route classes and CSP (§9.7)", () => {
  it("only /login, robots and /auth/* are public", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/end")).toBe(true);
    for (const path of ["/", "/staff", "/audit", "/welcome", "/reverify"])
      expect(isPublicPath(path)).toBe(false);
  });

  it("allows Turnstile only on /login and /reverify, and never Google", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key";
    expect(adminCsp("/login", "n")).toContain("challenges.cloudflare.com");
    expect(adminCsp("/reverify", "n")).toContain("challenges.cloudflare.com");
    expect(adminCsp("/staff", "n")).not.toContain("challenges.cloudflare.com");
    for (const path of ["/login", "/staff"]) {
      const csp = adminCsp(path, "n");
      expect(csp).not.toContain("accounts.google.com");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("'nonce-n'");
    }
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
});
