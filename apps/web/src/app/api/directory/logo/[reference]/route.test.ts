import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  shopNetwork: true,
  allowed: true as boolean | "error",
  logo: null as null | { bytes: ArrayBuffer; mime: "image/png" | "image/jpeg" },
}));
vi.mock("@acurexpress/db/directory", async (importOriginal) => ({
  LOGO_REFERENCE: (await importOriginal<typeof import("@acurexpress/db/directory")>())
    .LOGO_REFERENCE,
  directoryLogoAllowed: vi.fn(async () => h.allowed),
  directoryLogo: vi.fn(async () => h.logo),
}));
vi.mock("@acurexpress/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@acurexpress/core")>()),
  getFlags: () => ({ shopNetwork: h.shopNetwork }),
}));
const { GET } = await import("./route");
const call = (reference: string) =>
  GET(new Request(`http://x/api/directory/logo/${reference}`), {
    params: Promise.resolve({ reference }),
  });

beforeEach(() => {
  h.shopNetwork = true;
  h.allowed = true;
  h.logo = null;
});

describe("clinic and shop logo route (C2b-3c, S-UI1c)", () => {
  it("refuses anything that is not a clinic or shop reference", async () => {
    expect((await call("DOC-ABC234")).status).toBe(404);
    expect((await call("shp-abc234")).status).toBe(404);
    expect((await call("../etc")).status).toBe(404);
  });
  it("serves a shop's logo, but not while the shop network is switched off", async () => {
    h.logo = { bytes: new Uint8Array([0x89, 0x50]).buffer, mime: "image/png" };
    expect((await call("SHP-ABC234")).status).toBe(200);
    h.shopNetwork = false;
    const off = await call("SHP-ABC234");
    expect(off.status).toBe(404);
    expect(off.headers.get("cache-control")).toBe("no-store");
    expect((await call("CLN-ABC234")).status).toBe(200);
  });
  it("429 when limited, 503 when the limiter is down", async () => {
    h.allowed = false;
    expect((await call("CLN-ABC234")).status).toBe(429);
    h.allowed = "error";
    expect((await call("CLN-ABC234")).status).toBe(503);
  });
  it("404 when there is no approved logo of a listed clinic", async () => {
    expect((await call("CLN-ABC234")).status).toBe(404);
  });
  it("serves the bytes with safe headers", async () => {
    h.logo = { bytes: new Uint8Array([0x89, 0x50]).buffer, mime: "image/png" };
    const res = await call("CLN-ABC234");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });
});
