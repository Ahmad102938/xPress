import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
// A plain wrapper (not the spy itself) so a throwing implementation is seen only by the code under test.
let impl: (...args: unknown[]) => unknown = (...args) => rpc(...args);
vi.mock("./admin", async (orig) => ({
  ...(await orig<object>()),
  createAdminClient: () => ({ rpc: (...args: unknown[]) => impl(...args) }),
}));

import {
  directoryEntrySchema,
  directoryPlacesSchema,
  freeSlotsSchema,
  getBookingOpen,
} from "./directory";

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

describe("DP1 doctor details", () => {
  const row = {
    reference: "DOC-ABCDEF",
    type: "doctor",
    name: "Dr Test",
    online_only: false,
    badge: "registered",
  };
  it("keeps the new fields, and still parses a database without them", () => {
    const parsed = directoryEntrySchema.parse({
      ...row,
      photo: "abcd1234",
      registration: { number: "TEST-1", council: "Test Council" },
      conditions: [{ slug: "diabetes", en: "Diabetes", hi: "डायबिटीज़" }],
      education: [{ degree: "MBBS", institution: "Test College", end_year: 2009 }],
      experience: [{ role: "Consultant", place: "Test Clinic", start_year: 2015 }],
    });
    expect(parsed).toMatchObject({ photo: "abcd1234", registration: { number: "TEST-1" } });
    expect(directoryEntrySchema.safeParse(row).success).toBe(true);
  });
  it("keeps a clinic's address and hours on the doctor's places", () => {
    const parsed = directoryPlacesSchema.parse({
      type: "doctor",
      clinics: [
        {
          reference: "CLN-ABCDEF",
          name: "Test Clinic",
          address: { line1: "1 Test Road", city: "Bhopal" },
          hours: { "1": [["09:00", "21:00"]] },
          open_now: true,
        },
      ],
    });
    expect(parsed.type === "doctor" && parsed.clinics[0]?.address?.line1).toBe("1 Test Road");
  });
});
