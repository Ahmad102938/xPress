import { describe, expect, it } from "vitest";
import { waitingAge } from "./age";

describe("waitingAge", () => {
  const now = Date.parse("2026-11-27T12:00:00Z");
  it("picks the largest unit", () => {
    expect(waitingAge(null, now)).toBeNull();
    expect(waitingAge("2026-11-27T11:30:00Z", now)).toEqual({ unit: "minutes", count: 30 });
    expect(waitingAge("2026-11-27T02:00:00Z", now)).toEqual({ unit: "hours", count: 10 });
    expect(waitingAge("2026-11-20T12:00:00Z", now)).toEqual({ unit: "days", count: 7 });
  });
});
