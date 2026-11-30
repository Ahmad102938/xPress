import { describe, expect, it } from "vitest";
import { reasonValid, toStaffError } from "./errors";

describe("toStaffError", () => {
  it("keeps closed keys and hides everything else", () => {
    expect(toStaffError({ message: "last_super_admin" })).toBe("last_super_admin");
    expect(toStaffError({ message: "duplicate key value violates unique constraint" })).toBe(
      "unavailable",
    );
    expect(toStaffError(null)).toBe("unavailable");
  });
});

describe("reasonValid (mirrors staff_reason_ok)", () => {
  it("needs the minimum after trimming and at most 500", () => {
    expect(reasonValid("   too short  ", 10)).toBe(false);
    expect(reasonValid("Moved to another team", 10)).toBe(true);
    expect(reasonValid("x".repeat(501), 10)).toBe(false);
    expect(reasonValid("x".repeat(12), 12)).toBe(true);
  });
});
