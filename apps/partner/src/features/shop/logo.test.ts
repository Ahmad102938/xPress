import { beforeEach, describe, expect, it, vi } from "vitest";

// S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): logo URLs on our own origin, versioned by file id; no signing.
const h = vi.hoisted(() => ({ rpc: vi.fn(), sign: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc: h.rpc }) }));
vi.mock("@acurexpress/db/storage", () => ({ createSignedFileUrl: h.sign }));
const { loadShopLogoPreviews, loadWorkspaceLogoUrl } = await import("./logo");

const FILE_A = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const FILE_B = "9f8e7d6c-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

beforeEach(() => {
  h.rpc.mockReset();
  h.sign.mockReset();
});

describe("loadShopLogoPreviews", () => {
  it("returns route URLs for the current and pending logo, versioned by file id", async () => {
    h.rpc.mockResolvedValue({
      data: {
        current: { file_id: FILE_A, path: "p/a.png" },
        pending: { file_id: FILE_B, path: "p/b.png" },
      },
      error: null,
    });
    expect(await loadShopLogoPreviews("shop-1")).toEqual({
      current: "/api/logo/shop/shop-1?v=0a1b2c3d",
      pending: "/api/logo/shop/shop-1?kind=pending&v=9f8e7d6c",
    });
    expect(h.rpc).toHaveBeenCalledWith("my_shop_logo_files", { p_partner: "shop-1" });
    expect(h.sign).not.toHaveBeenCalled();
  });
  it("returns only what exists", async () => {
    h.rpc.mockResolvedValue({ data: { current: null, pending: { file_id: FILE_B } }, error: null });
    expect(await loadShopLogoPreviews("shop-2")).toEqual({
      current: null,
      pending: "/api/logo/shop/shop-2?kind=pending&v=9f8e7d6c",
    });
  });
  it("returns nulls on an error or a throw", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_found" } });
    expect(await loadShopLogoPreviews("shop-3")).toEqual({ current: null, pending: null });
    h.rpc.mockRejectedValueOnce(new Error("network"));
    expect(await loadShopLogoPreviews("shop-4")).toEqual({ current: null, pending: null });
  });
});

describe("loadWorkspaceLogoUrl", () => {
  it("a clinic's current logo through the clinic function", async () => {
    h.rpc.mockResolvedValue({ data: { current: { file_id: FILE_A }, pending: null }, error: null });
    expect(await loadWorkspaceLogoUrl("clinic", "w-1")).toBe("/api/logo/clinic/w-1?v=0a1b2c3d");
    expect(h.rpc).toHaveBeenCalledWith("my_clinic_logo_files", { p_workspace: "w-1" });
  });
  it("null when there is no logo or the caller may not read it", async () => {
    h.rpc.mockResolvedValue({ data: { current: null }, error: null });
    expect(await loadWorkspaceLogoUrl("shop", "w-2")).toBeNull();
    h.rpc.mockResolvedValue({ data: null, error: { message: "not_found" } });
    expect(await loadWorkspaceLogoUrl("clinic", "w-3")).toBeNull();
  });
});
