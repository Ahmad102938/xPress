import { beforeEach, describe, expect, it, vi } from "vitest";

// S-UI1c (docs/specs/shop-logo-everywhere.md §3.4): the shop's current approved logo for staff, through the
// staff session only (the database is the gate: staff, partner.shop.read, MFA). Never cached.
const h = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({
  createReadOnlyClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ download: h.download }) },
  }),
}));
const { GET } = await import("./route");

const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const PATH = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.jpg";
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const call = (id: string) =>
  GET(new Request(`http://x/api/shops/${id}/logo`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  h.rpc.mockReset();
  h.download.mockReset();
  h.rpc.mockResolvedValue({ data: { file_id: "f", path: PATH, mime: "image/jpeg" }, error: null });
  h.download.mockResolvedValue({ data: new Blob([JPG]), error: null });
});

describe("admin shop logo route", () => {
  it("serves the logo with no-store, noindex and safe headers", async () => {
    const res = await call(ID);
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("admin_shop_logo", { p_partner: ID });
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
  });
  it("404 for a malformed id before any lookup", async () => {
    expect((await call("../x")).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("404 when not allowed (no session, not staff, no permission) or there is no logo", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_found" } });
    const denied = await call(ID);
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toBe("no-store");
    h.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await call(ID)).status).toBe(404);
  });
});
