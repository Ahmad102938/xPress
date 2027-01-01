// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildCsp, routeClass, staticHeaders, stripLocalePrefix } from "./index";

describe("routeClass with per-site prefixes", () => {
  const partner = ["/signup/finish", "/onboarding", "/dashboard"];
  it("classifies partner paths in both locales", () => {
    expect(routeClass("/", ["en", "hi"], partner)).toBe("home");
    expect(routeClass("/onboarding/documents", ["en", "hi"], partner)).toBe("private");
    expect(routeClass("/hi/dashboard", ["en", "hi"], partner)).toBe("private");
    expect(routeClass("/signup", ["en", "hi"], partner)).toBe("public");
    expect(routeClass("/signup/finish", ["en", "hi"], partner)).toBe("private");
    expect(routeClass("/auth/callback", ["en", "hi"], partner)).toBe("auth");
    expect(routeClass("/onboardingx", ["en", "hi"], partner)).toBe("public");
  });
  it("strips the locale prefix", () => {
    expect(stripLocalePrefix("/hi/onboarding", ["en", "hi"])).toEqual({
      locale: "hi",
      path: "/onboarding",
    });
  });
});

describe("staticHeaders", () => {
  const policy = (opts?: { geolocation?: boolean }) =>
    staticHeaders({}, opts).find((h) => h.key === "Permissions-Policy")?.value;
  it("denies geolocation unless a site asks for it", () => {
    expect(policy()).toContain("geolocation=()");
    expect(policy({ geolocation: true })).toContain("geolocation=(self)");
  });
  it("adds HSTS only when deployed", () => {
    expect(staticHeaders({}).some((h) => h.key === "Strict-Transport-Security")).toBe(false);
    expect(staticHeaders({ VERCEL: "1" }).some((h) => h.key === "Strict-Transport-Security")).toBe(
      true,
    );
  });
});

describe("buildCsp", () => {
  it("uses the nonce and strict-dynamic on private pages", () => {
    const csp = buildCsp({ level: "private", nonce: "abc", env: {} });
    expect(csp).toContain("'nonce-abc'");
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  const env = {
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  };

  it("keeps the web and partner output unchanged by default (Turnstile and Google allowed)", () => {
    const csp = buildCsp({ level: "public", env });
    expect(csp).toBe(buildCsp({ level: "public", env, turnstile: true, google: true }));
    expect(csp).toContain("https://challenges.cloudflare.com");
    expect(csp).toContain("https://accounts.google.com");
  });

  it("allows storage images only on private pages that ask (C2b-3c)", () => {
    const img = (csp: string) => csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
    expect(img(buildCsp({ level: "private", nonce: "n", env }))).not.toContain("127.0.0.1:54321");
    expect(img(buildCsp({ level: "private", nonce: "n", env, storageImages: true }))).toContain(
      "http://127.0.0.1:54321",
    );
    expect(img(buildCsp({ level: "public", env, storageImages: true }))).not.toContain("54321");
  });

  it("drops Turnstile and Google when the admin app asks (docs/specs/admin-foundation.md §9.7)", () => {
    const csp = buildCsp({ level: "private", nonce: "n", env, turnstile: false, google: false });
    expect(csp).not.toContain("challenges.cloudflare.com");
    expect(csp).not.toContain("accounts.google.com");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("adds the Google Maps hosts only when asked (docs/specs/listing-l1-public-directory.md §8)", () => {
    const plain = buildCsp({ level: "private", nonce: "n", env });
    expect(plain).not.toContain("maps.googleapis.com");
    expect(plain).not.toContain("worker-src");
    expect(buildCsp({ level: "private", nonce: "n", env, maps: false })).toBe(plain);
    const csp = buildCsp({ level: "private", nonce: "n", env, maps: true });
    const directive = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
    expect(directive("script-src")).toBe(
      "script-src 'self' 'nonce-n' 'strict-dynamic' https://challenges.cloudflare.com https://maps.googleapis.com",
    );
    expect(directive("img-src")).toContain("https://*.gstatic.com");
    expect(directive("connect-src")).toContain("https://*.googleapis.com");
    expect(directive("font-src")).toBe("font-src 'self' https://fonts.gstatic.com");
    expect(directive("worker-src")).toBe("worker-src 'self' blob:");
    expect(directive("frame-src")).toContain("challenges.cloudflare.com");
  });
});

describe("video call pages (VID1)", () => {
  const env = { NODE_ENV: "production" };
  const hosts = ["wss://*.livekit.cloud", "https://*.livekit.cloud"];
  it("reaches the video provider only where asked, and only with a nonce policy", () => {
    const csp = (level: "private" | "public", video?: string[]) =>
      buildCsp({ level, nonce: "n", env, ...(video ? { video } : {}) });
    expect(csp("private", hosts)).toMatch(/connect-src [^;]*wss:\/\/\*\.livekit\.cloud/);
    expect(csp("private")).not.toContain("livekit");
    expect(csp("public", hosts)).not.toContain("livekit");
  });
  it("allows camera and microphone only with callMedia", () => {
    const policy = (options?: { geolocation?: boolean; callMedia?: boolean }) =>
      staticHeaders({}, options).find((h) => h.key === "Permissions-Policy")?.value;
    expect(policy()).toMatch(/^camera=\(\), microphone=\(\), geolocation=\(\)/);
    expect(policy({ geolocation: true, callMedia: true })).toMatch(
      /^camera=\(self\), microphone=\(self\), geolocation=\(self\)/,
    );
  });
});
