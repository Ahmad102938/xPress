import { describe, expect, it, vi } from "vitest";
import { GeocodeError, geocodeIndia } from "./geocode";

const reply = (body: unknown, ok = true) =>
  vi.fn(async () =>
    ok ? Response.json(body) : new Response("x", { status: 500 }),
  ) as unknown as typeof fetch;
const at = (lat: number, lng: number, extra: Record<string, unknown> = {}) => ({
  status: "OK",
  results: [{ types: ["postal_code"], geometry: { location: { lat, lng } }, ...extra }],
});

describe("geocodeIndia (L1 §16.1)", () => {
  it("asks for a PIN as a postal_code component in India", async () => {
    const f = reply(at(24.92, 86.22));
    expect(await geocodeIndia({ pin: "811314" }, "k", f)).toEqual({ lat: 24.92, lng: 86.22 });
    const url = new URL(String(vi.mocked(f).mock.calls[0]?.[0]));
    expect(url.searchParams.get("components")).toBe("country:IN|postal_code:811314");
    expect(url.searchParams.has("address")).toBe(false);
  });
  it("treats partial or non-postal matches, outside India and nothing found as no result", async () => {
    expect(
      await geocodeIndia({ pin: "811314" }, "k", reply(at(24.9, 86.2, { partial_match: true }))),
    ).toBe("no_result");
    expect(
      await geocodeIndia({ pin: "811314" }, "k", reply(at(24.9, 86.2, { types: ["locality"] }))),
    ).toBe("no_result");
    expect(await geocodeIndia({ address: "x" }, "k", reply(at(51.5, -0.1)))).toBe("no_result");
    expect(
      await geocodeIndia({ pin: "811314" }, "k", reply({ status: "ZERO_RESULTS", results: [] })),
    ).toBe("no_result");
    expect(await geocodeIndia({ pin: "011314" }, "k", reply(at(24.9, 86.2)))).toBe("no_result");
  });
  it("throws on Google and transport errors, so a failure is never cached", async () => {
    await expect(
      geocodeIndia({ pin: "811314" }, "k", reply({ status: "OVER_QUERY_LIMIT", results: [] })),
    ).rejects.toBeInstanceOf(GeocodeError);
    await expect(geocodeIndia({ pin: "811314" }, "k", reply({}, false))).rejects.toBeInstanceOf(
      GeocodeError,
    );
  });
});
