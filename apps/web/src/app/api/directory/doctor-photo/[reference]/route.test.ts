import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  allowed: true as boolean | "error",
  photo: null as null | { bytes: ArrayBuffer; mime: "image/jpeg" },
}));
vi.mock("@acurexpress/db/directory", async (importOriginal) => {
  const real = await importOriginal<typeof import("@acurexpress/db/directory")>();
  return {
    DOCTOR_REFERENCE: real.DOCTOR_REFERENCE,
    directoryPhotoAllowed: vi.fn(async () => h.allowed),
    directoryDoctorPhoto: vi.fn(async () => h.photo),
  };
});
const { GET } = await import("./route");
const call = (reference: string) =>
  GET(new Request("http://x/"), { params: Promise.resolve({ reference }) });

beforeEach(() => {
  h.allowed = true;
  h.photo = null;
});

describe("doctor photo route (DP2)", () => {
  it("accepts doctor references only", async () => {
    h.photo = { bytes: new ArrayBuffer(3), mime: "image/jpeg" };
    for (const bad of ["CLN-ABC234", "DOC-abc234", "../etc"])
      expect((await call(bad)).status).toBe(404);
  });
  it("429 when limited, 503 when the limiter is down", async () => {
    h.allowed = false;
    expect((await call("DOC-ABC234")).status).toBe(429);
    h.allowed = "error";
    expect((await call("DOC-ABC234")).status).toBe(503);
  });
  it("404, not cached, without a photo", async () => {
    const res = await call("DOC-ABC234");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("serves the bytes with safe headers and a short private cache", async () => {
    h.photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff]).buffer, mime: "image/jpeg" };
    const res = await call("DOC-ABC234");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
  });
});
