import { beforeEach, describe, expect, it, vi } from "vitest";

// The applications queue asks for an approved shop's logo by application id. Staff session only; each
// lookup is the database's own staff check, and anything unexpected is a bare 404 (the row keeps its letter).
const h = vi.hoisted(() => ({ rpc: vi.fn(), download: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({
  createReadOnlyClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ download: h.download }) },
  }),
}));
const { GET } = await import("./route");

const APP = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SHOP = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PATH = `${SHOP}/1a2b3c4d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.jpg`;
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const call = (id: string) =>
  GET(new Request(`http://x/api/applications/${id}/logo`), { params: Promise.resolve({ id }) });

function answers(over: Partial<Record<string, { data: unknown; error: unknown }>> = {}) {
  const base: Record<string, { data: unknown; error: unknown }> = {
    admin_listing_status: { data: { reference: "SHP-AB12CD" }, error: null },
    admin_shop_list: {
      data: { rows: [{ id: SHOP, reference: "SHP-AB12CD" }] },
      error: null,
    },
    admin_shop_logo: { data: { file_id: "f", path: PATH, mime: "image/jpeg" }, error: null },
  };
  h.rpc.mockImplementation(async (fn: string) => ({ ...base, ...over })[fn]);
}

beforeEach(() => {
  h.rpc.mockReset();
  h.download.mockReset();
  h.download.mockResolvedValue({ data: new Blob([JPG]), error: null });
  answers();
});

describe("admin application logo route", () => {
  it("serves the shop's approved logo, never cached or indexed", async () => {
    const res = await call(APP);
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("admin_listing_status", { p_application: APP });
    expect(h.rpc).toHaveBeenCalledWith("admin_shop_logo", { p_partner: SHOP });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
  it("404 for a malformed id before any lookup", async () => {
    expect((await call("../x")).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("404 when the application is not a listed shop (clinic reference, none, or refused)", async () => {
    answers({ admin_listing_status: { data: { reference: "CLN-AB12CD" }, error: null } });
    expect((await call(APP)).status).toBe(404);
    answers({ admin_listing_status: { data: null, error: { message: "not_found" } } });
    expect((await call(APP)).status).toBe(404);
  });
  it("404 when the search finds no exact reference match", async () => {
    answers({
      admin_shop_list: { data: { rows: [{ id: SHOP, reference: "SHP-ZZ99ZZ" }] }, error: null },
    });
    expect((await call(APP)).status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalledWith("admin_shop_logo", expect.anything());
  });
  it("404 when the shop has no approved logo, and on any thrown error", async () => {
    answers({ admin_shop_logo: { data: null, error: null } });
    expect((await call(APP)).status).toBe(404);
    h.rpc.mockRejectedValue(new Error("network"));
    expect((await call(APP)).status).toBe(404);
  });
});
