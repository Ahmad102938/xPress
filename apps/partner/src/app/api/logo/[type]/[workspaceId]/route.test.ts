import { beforeEach, describe, expect, it, vi } from "vitest";

// S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): partner logo bytes, with the user's own session only.
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  download: vi.fn(),
  adminCalled: vi.fn(),
}));
vi.mock("@acurexpress/db/server", () => ({
  createReadOnlyClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ download: h.download }) },
  }),
}));
vi.mock("@acurexpress/db/admin", () => ({ createAdminClient: h.adminCalled }));
const { GET } = await import("./route");

const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const PATH = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.png";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
const call = (type: string, workspaceId: string, query = "") =>
  GET(new Request(`http://x/api/logo/${type}/${workspaceId}${query}`), {
    params: Promise.resolve({ type, workspaceId }),
  });

beforeEach(() => {
  h.rpc.mockReset();
  h.download.mockReset();
  h.rpc.mockResolvedValue({
    data: { current: { path: PATH }, pending: { path: PATH } },
    error: null,
  });
  h.download.mockResolvedValue({ data: new Blob([PNG]), error: null });
});

describe("partner logo route", () => {
  it("serves a shop's current logo with private caching and safe headers", async () => {
    const res = await call("shop", ID, "?v=0a1b2c3d");
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("my_shop_logo_files", { p_partner: ID });
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/png",
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
  });
  it("serves a clinic's current logo through the clinic function", async () => {
    expect((await call("clinic", ID)).status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("my_clinic_logo_files", { p_workspace: ID });
  });
  it("serves a shop's pending logo when asked", async () => {
    h.rpc.mockResolvedValue({ data: { current: null, pending: { path: PATH } }, error: null });
    expect((await call("shop", ID, "?kind=pending")).status).toBe(200);
    expect((await call("shop", ID)).status).toBe(404);
  });
  it.each([
    ["doctor", ID, ""],
    ["shop", "not-a-uuid", ""],
    ["shop", `sample-${ID}`, ""],
    ["shop", ID, "?kind=other"],
    ["clinic", ID, "?kind=pending"],
  ])("404 before any lookup for %s %s %s", async (type, id, q) => {
    const res = await call(type, id, q);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("404 when not a member, on a storage error or when the bytes are not an image", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_found" } });
    expect((await call("shop", ID)).status).toBe(404);
    h.download.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    expect((await call("shop", ID)).status).toBe(404);
    h.download.mockResolvedValueOnce({ data: new Blob(["<svg/>"]), error: null });
    expect((await call("shop", ID)).status).toBe(404);
    h.rpc.mockRejectedValueOnce(new Error("network"));
    expect((await call("shop", ID)).status).toBe(404);
  });
  it("never uses the service-role client", async () => {
    await call("shop", ID);
    expect(h.adminCalled).not.toHaveBeenCalled();
  });
});
