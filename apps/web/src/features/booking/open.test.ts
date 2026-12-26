import { beforeEach, describe, expect, it, vi } from "vitest";

const flags = { clinicBooking: true };
vi.mock("@acurexpress/core", () => ({ getFlags: () => flags }));
const getBookingOpen = vi.fn<() => Promise<boolean>>();
vi.mock("@acurexpress/db/directory", () => ({ getBookingOpen: () => getBookingOpen() }));

import { bookingOpen } from "./open";

describe("bookingOpen (BP0a B1)", () => {
  beforeEach(() => {
    getBookingOpen.mockReset();
    flags.clinicBooking = true;
  });

  it("is open only when the flag is on and the database switch is open", async () => {
    getBookingOpen.mockResolvedValue(true);
    await expect(bookingOpen()).resolves.toBe(true);
  });

  it("flag on, database switch closed: closed", async () => {
    getBookingOpen.mockResolvedValue(false);
    await expect(bookingOpen()).resolves.toBe(false);
  });

  it("flag off: closed, without asking the database", async () => {
    flags.clinicBooking = false;
    await expect(bookingOpen()).resolves.toBe(false);
    expect(getBookingOpen).not.toHaveBeenCalled();
  });
});
