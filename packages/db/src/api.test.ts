// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const cookieClient = { kind: "cookie" };
vi.mock("./server", () => ({ createClient: vi.fn(async () => cookieClient) }));
vi.mock("./env", () => ({
  getSupabasePublicEnv: () => ({ url: "http://127.0.0.1:54321", anonKey: "anon" }),
}));
const made = vi.fn<(...args: unknown[]) => unknown>(() => ({ kind: "bearer" }));
vi.mock("@supabase/supabase-js", () => ({ createClient: (...args: unknown[]) => made(...args) }));

const { apiClient } = await import("./api");
const request = (authorization?: string) =>
  new Request("https://site.test/api/v1/x", authorization ? { headers: { authorization } } : {});

describe("apiClient", () => {
  it("uses the session cookie when there is no Authorization header", async () => {
    expect(await apiClient(request())).toEqual({
      supabase: cookieClient,
      token: undefined,
      cookie: true,
    });
  });
  it("acts as the Bearer token's owner, without storing a session", async () => {
    const caller = await apiClient(request("Bearer abc.def.ghi"));
    expect(caller).toMatchObject({ token: "abc.def.ghi", cookie: false });
    expect(made.mock.calls[0]?.[2]).toMatchObject({
      global: { headers: { Authorization: "Bearer abc.def.ghi" } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });
  it("never falls back to the cookie from an unusable header", async () => {
    for (const header of ["Basic abc", "Bearer a b", "Bearer"])
      expect(await apiClient(request(header))).toMatchObject({ token: "", cookie: false });
  });
});
