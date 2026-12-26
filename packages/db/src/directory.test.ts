import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
// A plain wrapper (not the spy itself) so a throwing implementation is seen only by the code under test.
let impl: (...args: unknown[]) => unknown = (...args) => rpc(...args);
vi.mock("./admin", async (orig) => ({
  ...(await orig<object>()),
  createAdminClient: () => ({ rpc: (...args: unknown[]) => impl(...args) }),
}));

import { directoryPlacesSchema, freeSlotsSchema, getBookingOpen } from "./directory";

describe("getBookingOpen (BP0a B1)", () => {
  beforeEach(() => {
    rpc.mockReset();
    impl = (...args) => rpc(...args);
  });

  it("is true only when the database says true", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(getBookingOpen()).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith("booking_open", {});
  });

  it.each([
    ["false", { data: false, error: null }],
    ["an error", { data: null, error: { message: "boom" } }],
    ["a non-boolean", { data: 1, error: null }],
  ])("fails closed on %s", async (_label, answer) => {
    rpc.mockResolvedValue(answer);
    await expect(getBookingOpen()).resolves.toBe(false);
  });

  it("fails closed when the call throws", async () => {
    impl = () => {
      throw new Error("network");
    };
    await expect(getBookingOpen()).resolves.toBe(false);
  });
});

describe("BP0a keys stay optional for older databases", () => {
  it("parses places and slots with and without the new keys", () => {
    const place = { reference: "CLN-ABCDEF", name: "Test Clinic" };
    for (const clinics of [[place], [{ ...place, bookable: false }]])
      expect(directoryPlacesSchema.safeParse({ type: "doctor", clinics }).success).toBe(true);
    expect(freeSlotsSchema.safeParse({ bookable: false, slots: [] }).success).toBe(true);
    expect(
      freeSlotsSchema.safeParse({ bookable: false, slots: [], reason: "closed" }).success,
    ).toBe(true);
    expect(freeSlotsSchema.safeParse({ bookable: false, slots: [], reason: "weird" }).success).toBe(
      false,
    );
  });
});
