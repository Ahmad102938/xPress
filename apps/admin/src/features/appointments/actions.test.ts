import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const flags = { clinicBooking: false };
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@acurexpress/core", () => ({ getFlags: () => flags }));
vi.mock("@/lib/log", () => ({ adminLog: vi.fn() }));

import { setBookingOpen } from "./actions";

/** BP0a B10.2: the admin cannot open booking while its own clinicBooking flag is off. */
describe("setBookingOpen", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
  });
  it("refuses to open while the flag is off, without calling the database", async () => {
    flags.clinicBooking = false;
    expect(await setBookingOpen({ open: true })).toEqual({ ok: false, error: "flag_off" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("always allows closing", async () => {
    flags.clinicBooking = false;
    expect(await setBookingOpen({ open: false })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("admin_set_clinic_booking_open", { p_open: false });
  });
  it("opens when the flag is on", async () => {
    flags.clinicBooking = true;
    expect(await setBookingOpen({ open: true })).toEqual({ ok: true });
  });
});
