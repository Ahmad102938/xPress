// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

let incoming: string | null = null;
vi.mock("next/headers", () => ({
  headers: async () => new Headers(incoming ? { "x-request-id": incoming } : {}),
}));

const { currentRequestId, requestIdFrom } = await import("./request-id");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("request ids (T2-10)", () => {
  it("keeps a valid UUID from the proxy", async () => {
    incoming = "0b9f6c2e-4d3a-4f6b-9c1d-2e3f4a5b6c7d";
    await expect(currentRequestId()).resolves.toBe(incoming);
  });

  it("replaces anything else with a fresh UUID", async () => {
    incoming = "<script>";
    const id = await currentRequestId();
    expect(id).toMatch(UUID);
    expect(id).not.toBe(incoming);
    expect(requestIdFrom("abc")).toMatch(UUID);
    expect(requestIdFrom(null)).toMatch(UUID);
  });
});
