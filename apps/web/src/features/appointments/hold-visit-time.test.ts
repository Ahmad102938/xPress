// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, guard, flags } = vi.hoisted(() => ({
  rpc: vi.fn(),
  guard: vi.fn(),
  flags: { clinicBooking: true },
}));
vi.mock("@acurexpress/core", async (original) => ({
  ...(await original<object>()),
  getFlags: () => flags,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/server/profile-guard", () => ({ profileGuard: guard }));

const { holdVisitTime } = await import("./actions");

/** DP3: keeping a time while the details are checked. Synthetic data. */
const input = {
  clinicReference: "CLN-AAAAAA",
  doctorReference: "DOC-AAAAAA",
  startsAt: "2026-12-30T10:00:00Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  flags.clinicBooking = true;
  guard.mockResolvedValue({ ok: true, supabase: { rpc }, userId: "u1" });
});

describe("holdVisitTime", () => {
  it("returns when the hold ends, from the database", async () => {
    rpc.mockResolvedValue({ data: { expires_at: "2026-12-30T09:05:00Z" }, error: null });
    expect(await holdVisitTime(input)).toEqual({ ok: true, heldUntil: "2026-12-30T09:05:00Z" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hold_clinic_slot", {
      p_clinic_reference: "CLN-AAAAAA",
      p_doctor_reference: "DOC-AAAAAA",
      p_starts_at: "2026-12-30T10:00:00Z",
    });
  });
  it.each([
    ["too many holds", { data: { refused: "rate_limited" }, error: null }],
    ["a database without holds", { data: null, error: { code: "PGRST202", message: "x" } }],
  ])("%s: goes on without one", async (_name, answer) => {
    rpc.mockResolvedValue(answer);
    expect(await holdVisitTime(input)).toEqual({ ok: true, heldUntil: null });
  });
  it.each(["slot_taken", "not_bookable", "limit_reached"])("%s is a refusal", async (refused) => {
    rpc.mockResolvedValue({ data: { refused }, error: null });
    expect(await holdVisitTime(input)).toEqual({ ok: false, error: refused });
  });
  it("closed, signed out, bad input and an unknown failure never claim a hold", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await holdVisitTime(input)).toEqual({ ok: false, error: "unavailable" });
    expect(await holdVisitTime({ ...input, startsAt: "now" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    guard.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await holdVisitTime(input)).toEqual({ ok: false, error: "unavailable" });
    flags.clinicBooking = false;
    expect(await holdVisitTime(input)).toEqual({ ok: false, error: "booking_closed" });
  });
});
