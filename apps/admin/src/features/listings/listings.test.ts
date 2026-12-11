import { afterEach, describe, expect, it, vi } from "vitest";
import { adminCsp, isMapPath } from "@/proxy";
import { geocodeAddress } from "./geocode";
import { parseListingDetail, parseListingPage } from "./schema";
import { toListingError } from "./errors";

/** L1 admin listings (docs/specs/listing-l1-public-directory.md §5, §8). Synthetic data, no network. */
afterEach(() => vi.unstubAllEnvs());

const ok = (body: unknown) => vi.fn(async () => Response.json(body)) as unknown as typeof fetch;

describe("geocodeAddress (server key only)", () => {
  it("needs the server key", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "");
    expect(await geocodeAddress("12 Test Street, Bhopal")).toEqual({
      ok: false,
      error: "maps_not_configured",
    });
  });
  it("returns the first result inside India and asks Google for India only", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "test-key");
    const fetchImpl = ok({
      status: "OK",
      results: [{ geometry: { location: { lat: 23.2599, lng: 77.4126 } } }],
    });
    expect(await geocodeAddress("12 Test Street, Bhopal", fetchImpl)).toEqual({
      ok: true,
      lat: 23.2599,
      lng: 77.4126,
    });
    const url = new URL(String(vi.mocked(fetchImpl).mock.calls[0]?.[0]));
    expect(url.searchParams.get("components")).toBe("country:IN");
    expect(url.searchParams.get("region")).toBe("in");
  });
  it("refuses no result, a result outside India, and errors", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "test-key");
    expect(await geocodeAddress("x", ok({ status: "ZERO_RESULTS", results: [] }))).toEqual({
      ok: false,
      error: "geocode_failed",
    });
    expect(
      await geocodeAddress(
        "x",
        ok({ status: "OK", results: [{ geometry: { location: { lat: 51.5, lng: -0.1 } } }] }),
      ),
    ).toEqual({ ok: false, error: "geocode_failed" });
    const broken = vi.fn(async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;
    expect(await geocodeAddress("x", broken)).toEqual({ ok: false, error: "geocode_failed" });
  });
});

describe("schemas and errors", () => {
  const row = {
    application_id: "a1000000-0000-4000-8000-000000000001",
    reference: "CLN-ABCDEF",
    type: "clinic",
    name: "Test Clinic",
    city: "Bhopal",
    pin_state: "suggested",
    pin_current: false,
    hidden: false,
    listed: true,
    created_at: "2026-12-10T05:00:00Z",
  };
  it("parse a page and a detail; reject a broken payload", () => {
    expect(parseListingPage({ rows: [row], next: null })?.rows).toHaveLength(1);
    expect(
      parseListingDetail({
        ...row,
        partner_id: null,
        address: "12 Test Street, Bhopal, 462001, India",
        address_key: "0123456789abcdef0123456789abcdef",
        pin: null,
        hidden_info: null,
        reasons: [],
        can_decide: true,
        is_self: false,
      }),
    ).not.toBeNull();
    expect(parseListingPage({ rows: [{ ...row, type: "lab" }], next: null })).toBeNull();
  });
  it("maps unknown database messages to unavailable", () => {
    expect(toListingError({ message: "stale_request" })).toBe("stale_request");
    expect(toListingError({ message: 'relation "x" does not exist' })).toBe("unavailable");
  });
});

describe("Google Maps only on the listings pages", () => {
  it("adds the Maps hosts to /listings and nowhere else", () => {
    expect(isMapPath("/listings")).toBe(true);
    expect(isMapPath("/listings/SHP-ABCDEF")).toBe(true);
    expect(isMapPath("/listingsx")).toBe(false);
    expect(isMapPath("/queues/shop/811fb4a2-9ef8-436d-97ed-6762494a5abd")).toBe(true);
    expect(isMapPath("/queues/shop")).toBe(false);
    expect(adminCsp("/listings/SHP-ABCDEF", "n")).toContain("https://maps.googleapis.com");
    expect(adminCsp("/shops", "n")).not.toContain("maps.googleapis.com");
  });
});
