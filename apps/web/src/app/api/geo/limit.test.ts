import { beforeEach, describe, expect, it, vi } from "vitest";

// Security pass 2026-12-25: the location lookups are limited per visitor and fail closed, so nobody can
// use our server to flood India Post or OpenStreetMap (which would get the server blocked for everyone).
const h = vi.hoisted(() => ({ within: vi.fn(), lookup: vi.fn(), reverse: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4" }),
}));
vi.mock("@acurexpress/db/auth", () => ({
  clientIp: () => "1.2.3.4",
  limiterKey: (limit: string) => `key:${limit}`,
  within: h.within,
}));
vi.mock("@/lib/geo", () => ({
  PINCODE: /^[1-9]\d{5}$/,
  lookupPincode: h.lookup,
  reverseGeocode: h.reverse,
}));
const pincode = await import("./pincode/route");
const reverse = await import("./reverse/route");

const PLACE = { city: "Bhopal", state: "Madhya Pradesh", pincode: "462001" };
beforeEach(() => {
  h.within.mockReset().mockResolvedValue(true);
  h.lookup.mockReset().mockResolvedValue(PLACE);
  h.reverse.mockReset().mockResolvedValue(PLACE);
});

describe("location lookups: per-visitor limit", () => {
  it("allowed: looks up as before, counting against geoLookupPerIp", async () => {
    const res = await pincode.GET(new Request("http://x/api/geo/pincode?pin=462001"));
    expect(res.status).toBe(200);
    expect(h.within).toHaveBeenCalledWith([{ limit: "geoLookupPerIp", key: "key:geoLookupPerIp" }]);
  });
  it("over the limit: 429 with Retry-After, and the outside service is never called", async () => {
    h.within.mockResolvedValue(false);
    const res = await reverse.GET(new Request("http://x/api/geo/reverse?lat=23.2&lon=77.4"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("600");
    expect(h.reverse).not.toHaveBeenCalled();
  });
  it("limiter down: fails closed (503), still no outside call", async () => {
    h.within.mockResolvedValue("error");
    const res = await pincode.GET(new Request("http://x/api/geo/pincode?pin=462001"));
    expect(res.status).toBe(503);
    expect(h.lookup).not.toHaveBeenCalled();
  });
  it("bad input is refused before counting", async () => {
    const res = await pincode.GET(new Request("http://x/api/geo/pincode?pin=abc"));
    expect(res.status).toBe(400);
    expect(h.within).not.toHaveBeenCalled();
  });
});
