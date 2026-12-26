// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({}) }));

const { toClinicError } = await import("./data");

describe("toClinicError", () => {
  it.each(["40P01", "55P03", "57014"])("maps the lock-race code %s to busy (BP0a B5)", (code) => {
    expect(toClinicError({ message: "deadlock detected", code })).toBe("busy");
  });

  it("keeps known keys and hides raw errors", () => {
    expect(toClinicError({ message: "reason_required", code: "P0001" })).toBe("reason_required");
    expect(toClinicError({ message: "relation does not exist" })).toBe("unavailable");
    expect(toClinicError(null)).toBe("unavailable");
  });
});
