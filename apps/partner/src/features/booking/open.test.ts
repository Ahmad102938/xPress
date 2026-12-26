// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  result: { data: true as unknown, error: null as unknown },
  throws: false,
}));
const impl = async () => {
  if (state.throws) throw new Error("network");
  return state.result;
};
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc: () => impl() }) }));

import { bookingOpen } from "./open";

afterEach(() => {
  vi.unstubAllEnvs();
  state.result = { data: true, error: null };
  state.throws = false;
});

describe("bookingOpen (BP0a B1)", () => {
  it("is closed while the clinicBooking flag is off, whatever the database says", async () => {
    vi.stubEnv("FLAG_CLINIC_BOOKING", "false");
    expect(await bookingOpen()).toBe(false);
  });

  it("follows HCQ's database switch when the flag is on", async () => {
    vi.stubEnv("FLAG_CLINIC_BOOKING", "true");
    expect(await bookingOpen()).toBe(true);
    state.result = { data: false, error: null };
    expect(await bookingOpen()).toBe(false);
  });

  it("fails closed on an error or a throw", async () => {
    vi.stubEnv("FLAG_CLINIC_BOOKING", "true");
    state.result = { data: true, error: { code: "57014" } };
    expect(await bookingOpen()).toBe(false);
    state.throws = true;
    expect(await bookingOpen()).toBe(false);
  });
});
