// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { gate, getFreeSlots, rpc, auth, flags } = vi.hoisted(() => ({
  gate: vi.fn(),
  getFreeSlots: vi.fn(),
  rpc: vi.fn(),
  auth: { state: "signed_out" },
  flags: { clinicBooking: true },
}));
vi.mock("@acurexpress/core", async (original) => ({
  ...(await original<object>()),
  getFlags: () => flags,
}));
vi.mock("@acurexpress/db/directory", () => ({ getFreeSlots }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/features/auth/server/auth-state", () => ({ authState: async () => auth }));
vi.mock("@/features/directory/server", () => ({ directoryGate: gate }));

const { checkVisitTime } = await import("./check-visit-time");

/** DP3 §9.3: what Book on a doctor's page asks the server. Synthetic data. */
const input = {
  clinicReference: "CLN-AAAAAA",
  doctorReference: "DOC-AAAAAA",
  startsAt: "2026-12-30T10:00:00Z",
  expectedFeePaise: 50000,
};
const free = {
  bookable: true,
  fee_paise: 50000,
  slots: [{ starts_at: "2026-12-30T15:30:00+05:30", ends_at: "2026-12-30T15:45:00+05:30" }],
  days: [{ date: "2026-12-31", state: "closed" }],
};
const hold = {
  clinic_reference: "CLN-AAAAAA",
  doctor_reference: "DOC-AAAAAA",
  starts_at: "2026-12-30T10:00:00Z",
  expires_at: "2026-12-30T10:05:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.state = "signed_out";
  flags.clinicBooking = true;
  gate.mockResolvedValue("ok");
  getFreeSlots.mockResolvedValue(free);
  rpc.mockResolvedValue({ data: null, error: null });
});

describe("checkVisitTime", () => {
  it("free at the shown fee, whatever way the moment is written", async () => {
    expect(await checkVisitTime(input)).toEqual({ result: "free" });
    expect(rpc).not.toHaveBeenCalled(); // signed out: no hold to read
  });
  it("taken: with the fresh times, day states and fee", async () => {
    getFreeSlots.mockResolvedValue({ ...free, slots: [] });
    expect(await checkVisitTime(input)).toEqual({
      result: "taken",
      fresh: { starts: [], states: free.days, feePaise: 50000 },
    });
  });
  it("the person's own held time is free to them, someone else's is not", async () => {
    getFreeSlots.mockResolvedValue({ ...free, slots: [] });
    auth.state = "signed_in";
    rpc.mockResolvedValue({ data: hold, error: null });
    expect(await checkVisitTime(input)).toEqual({ result: "free" });
    rpc.mockResolvedValue({ data: { ...hold, doctor_reference: "DOC-BBBBBB" }, error: null });
    expect(await checkVisitTime(input)).toMatchObject({ result: "taken" });
  });
  it("a changed fee is reported, never accepted", async () => {
    getFreeSlots.mockResolvedValue({ ...free, fee_paise: 60000 });
    expect(await checkVisitTime(input)).toMatchObject({
      result: "changed",
      fresh: { feePaise: 60000 },
    });
  });
  it("closed, not bookable, over the limit, and every failure", async () => {
    getFreeSlots.mockResolvedValueOnce({ bookable: false, reason: "closed", slots: [] });
    expect(await checkVisitTime(input)).toEqual({ result: "closed" });
    getFreeSlots.mockResolvedValueOnce({ bookable: false, reason: "not_bookable", slots: [] });
    expect(await checkVisitTime(input)).toEqual({ result: "not_bookable" });
    getFreeSlots.mockResolvedValueOnce(null);
    expect(await checkVisitTime(input)).toEqual({ result: "failed" });
    getFreeSlots.mockClear();
    gate.mockResolvedValueOnce("limited");
    expect(await checkVisitTime(input)).toEqual({ result: "limited" });
    gate.mockResolvedValueOnce("error");
    expect(await checkVisitTime(input)).toEqual({ result: "failed" });
    expect(await checkVisitTime({ ...input, clinicReference: "x" })).toEqual({ result: "failed" });
    flags.clinicBooking = false;
    expect(await checkVisitTime(input)).toEqual({ result: "closed" });
    expect(getFreeSlots).not.toHaveBeenCalled();
  });
});
