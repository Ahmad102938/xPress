import { afterEach, describe, expect, it, vi } from "vitest";

const createClient = vi.fn();
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    createClient(...args);
    return {};
  },
}));
const cookieSet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [{ name: "sb", value: "x" }], set: cookieSet }),
  headers: async () => new Headers(),
}));
const ssrCreate = vi.fn();
vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => {
    ssrCreate(...args);
    return {};
  },
}));

const { createOtpSenderClient, createReadOnlyClient } = await import("./server");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createOtpSenderClient", () => {
  it("is cookie-less so a code send never touches the PKCE verifier", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    createOtpSenderClient();
    expect(createClient).toHaveBeenCalledWith("http://127.0.0.1:54321", "test-anon-key", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  });
});

describe("createReadOnlyClient (S-UI1c image routes)", () => {
  it("reads the session cookies but never writes them", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    await createReadOnlyClient();
    const options = ssrCreate.mock.calls.at(-1)?.[2] as {
      cookies: { getAll: () => unknown; setAll: (c: unknown[]) => void };
    };
    expect(options.cookies.getAll()).toEqual([{ name: "sb", value: "x" }]);
    options.cookies.setAll([{ name: "sb", value: "rotated", options: {} }]);
    expect(cookieSet).not.toHaveBeenCalled();
  });
});
