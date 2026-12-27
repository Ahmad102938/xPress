import { beforeEach, describe, expect, it, vi } from "vitest";

// C11 (docs/specs/clinic-c11-tags-and-photos.md §6.3): partner photo bytes, with the user's own session only.
const h = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn(), adminCalled: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({
  createReadOnlyClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ download: h.download }) },
  }),
}));
vi.mock("@acurexpress/db/admin", () => ({ createAdminClient: h.adminCalled }));
const { GET } = await import("./route");

const WS = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const PHOTO = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PATH = `${WS}/${PHOTO}.jpg`;
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const call = (workspaceId: string, photoId: string) =>
  GET(new Request(`http://x/api/photo/clinic/${workspaceId}/${photoId}`), {
    params: Promise.resolve({ workspaceId, photoId }),
  });

beforeEach(() => {
  h.rpc.mockReset();
  h.download.mockReset();
  h.rpc.mockResolvedValue({ data: { path: PATH, mime: "image/jpeg" }, error: null });
  h.download.mockResolvedValue({ data: new Blob([JPG]), error: null });
});

describe("partner clinic photo route", () => {
  it("serves a visible photo with a short private cache and safe headers", async () => {
    const res = await call(WS, PHOTO);
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("my_clinic_photo_file", { p_workspace: WS, p_photo: PHOTO });
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "cache-control": "private, max-age=60",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    expect(h.adminCalled).not.toHaveBeenCalled();
  });
  it("404s when the database gives no path (another clinic, hidden, removed)", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    const res = await call(WS, PHOTO);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    h.rpc.mockResolvedValue({ data: null, error: { message: "not_found" } });
    expect((await call(WS, PHOTO)).status).toBe(404);
  });
  it("404s for malformed ids without asking the database", async () => {
    expect((await call("nope", PHOTO)).status).toBe(404);
    expect((await call(WS, `${PHOTO}x`)).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("404s when the stored bytes are not an image", async () => {
    h.download.mockResolvedValue({ data: new Blob(["<svg onload=alert(1)>"]), error: null });
    expect((await call(WS, PHOTO)).status).toBe(404);
  });
});
