import { beforeEach, describe, expect, it, vi } from "vitest";

// /auth/end is a plain GET, so a link from any site reaches it. It must only end a session the database
// says is invalid; a valid staff session is never signed out by it (security pass 2026-12-25).
const h = vi.hoisted(() => ({ state: vi.fn(), end: vi.fn(), log: vi.fn() }));
vi.mock("@/features/gate/require-staff", () => ({ loadStaffState: h.state }));
vi.mock("@acurexpress/db/auth", () => ({ endLocalSession: h.end }));
vi.mock("@/lib/log", () => ({ adminLog: h.log }));
const { GET } = await import("./route");

const call = () => GET(new Request("http://admin.test/auth/end"));
const where = (res: Response) => new URL(res.headers.get("location") ?? "").pathname;

beforeEach(() => {
  h.state.mockReset();
  h.end.mockReset().mockResolvedValue(undefined);
  h.log.mockReset();
});

describe("admin /auth/end", () => {
  it("ends an invalid session and goes to sign-in (the normal gate flow)", async () => {
    h.state.mockResolvedValue({ state: "session_invalid" });
    const res = await call();
    expect(h.end).toHaveBeenCalledOnce();
    expect(res.status).toBe(303);
    expect(where(res)).toBe("/login");
  });
  it("clears leftover cookies of a signed-out visitor", async () => {
    h.state.mockResolvedValue({ state: "signed_out" });
    expect(where(await call())).toBe("/login");
    expect(h.end).toHaveBeenCalledOnce();
  });
  it.each(["active", "mfa_required", "invited", "no_access"])(
    "never ends a session the database accepts (%s): back to the console",
    async (state) => {
      h.state.mockResolvedValue({ state, displayName: "x" });
      const res = await call();
      expect(h.end).not.toHaveBeenCalled();
      expect(where(res)).toBe("/");
      expect(h.log).toHaveBeenCalledWith("admin.gate", { outcome: "end_refused" });
    },
  );
  it("when the check can't run, ends nothing", async () => {
    h.state.mockRejectedValue(new Error("gate_unavailable"));
    const res = await call();
    expect(h.end).not.toHaveBeenCalled();
    expect(where(res)).toBe("/");
  });
});
