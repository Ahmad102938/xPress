import { describe, expect, it } from "vitest";
import { fromDbError } from "./result";

describe("fromDbError", () => {
  it.each(["40P01", "55P03", "57014"])("maps the lock-race code %s to busy (BP0a B5)", (code) => {
    expect(fromDbError({ message: "deadlock detected", code })).toEqual({
      ok: false,
      error: "busy",
    });
  });

  it("keeps the existing mappings", () => {
    expect(fromDbError({ message: "not_found", code: "P0001" })).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(fromDbError({ message: "invalid_field:fee", code: "P0001" })).toEqual({
      ok: false,
      error: "invalid_field",
      field: "fee",
    });
    expect(fromDbError({ message: "something raw from postgres" })).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fromDbError(null)).toEqual({ ok: false, error: "unavailable" });
  });
});
