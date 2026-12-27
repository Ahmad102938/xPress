import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  allowed: true as boolean | "error",
  photo: null as null | { bytes: ArrayBuffer; mime: "image/jpeg" },
}));
vi.mock("@acurexpress/db/directory", async (importOriginal) => {
  const real = await importOriginal<typeof import("@acurexpress/db/directory")>();
  return {
    PHOTO_REFERENCE: real.PHOTO_REFERENCE,
    PHOTO_ID: real.PHOTO_ID,
    directoryPhotoAllowed: vi.fn(async () => h.allowed),
    directoryPhoto: vi.fn(async () => h.photo),
  };
});
const { GET } = await import("./route");
const PHOTO = "b1000000-0000-4000-8000-000000000001";
const call = (reference: string, photoId = PHOTO) =>
  GET(new Request(`http://x/api/directory/photo/${reference}/${photoId}`), {
    params: Promise.resolve({ reference, photoId }),
  });

beforeEach(() => {
  h.allowed = true;
  h.photo = null;
});

describe("clinic photo route (C11 §6.3)", () => {
  it("refuses anything but a clinic reference and a photo id", async () => {
    expect((await call("SHP-ABC234")).status).toBe(404);
    expect((await call("DOC-ABC234")).status).toBe(404);
    expect((await call("CLN-ABC234", "../etc")).status).toBe(404);
  });
  it("429 when limited, 503 when the limiter is down", async () => {
    h.allowed = false;
    expect((await call("CLN-ABC234")).status).toBe(429);
    h.allowed = "error";
    expect((await call("CLN-ABC234")).status).toBe(503);
  });
  it("404, not cached, for a hidden, removed or unknown photo", async () => {
    const res = await call("CLN-ABC234");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("serves the bytes with safe headers and a short private cache", async () => {
    h.photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff]).buffer, mime: "image/jpeg" };
    const res = await call("CLN-ABC234");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
  });
});
