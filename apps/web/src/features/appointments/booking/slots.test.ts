import { describe, expect, it } from "vitest";
import { parseChosen, periodOf, slotDate, slotDays, slotPeriods, slotTime } from "./slots";

/** UI-P1: grouping free times by IST day and part of the day. */
const at = (date: string, time: string) => ({
  startsAt: new Date(`${date}T${time}:00+05:30`).toISOString(),
  endsAt: new Date(`${date}T${time}:30+05:30`).toISOString(),
});

describe("slots", () => {
  it.each([
    ["00:00", "morning"],
    ["11:59", "morning"],
    ["12:00", "afternoon"],
    ["16:59", "afternoon"],
    ["17:00", "evening"],
    ["23:45", "evening"],
  ])("%s IST is %s", (time, period) => {
    expect(periodOf(at("2026-12-28", time).startsAt)).toBe(period);
  });
  it("uses the IST day, not the UTC day", () => {
    const early = at("2026-12-29", "01:30");
    expect(early.startsAt.slice(0, 10)).toBe("2026-12-28");
    expect(slotDate(early.startsAt)).toBe("2026-12-29");
    expect(slotTime(early.startsAt)).toBe("01:30");
  });
  it("gives 7 days with real counts, keeping empty days, across the new year", () => {
    const days = slotDays(
      [at("2026-12-28", "10:00"), at("2027-01-01", "10:00"), at("2027-01-01", "18:00")],
      "2026-12-28",
    );
    expect(days.map((d) => [d.date, d.slots.length])).toEqual([
      ["2026-12-28", 1],
      ["2026-12-29", 0],
      ["2026-12-30", 0],
      ["2026-12-31", 0],
      ["2027-01-01", 2],
      ["2027-01-02", 0],
      ["2027-01-03", 0],
    ]);
  });
  it("leaves out parts of the day without free times", () => {
    expect(
      slotPeriods([at("2026-12-28", "10:00"), at("2026-12-28", "18:00")]).map((g) => g.period),
    ).toEqual(["morning", "evening"]);
  });
  it("accepts only a real date and time from the address", () => {
    expect(parseChosen({ date: "2026-12-29", time: "10:00" })).toEqual({
      date: "2026-12-29",
      time: "10:00",
    });
    expect(parseChosen({ date: "2026-12-29", time: "25:00" })).toEqual({
      date: "2026-12-29",
      time: null,
    });
    expect(parseChosen({ date: "2026-13-45", time: "10:00" })).toEqual({ date: null, time: null });
    expect(parseChosen({ date: ["2026-12-29"], time: "10:00" })).toEqual({
      date: null,
      time: null,
    });
    expect(parseChosen({ time: "10:00" })).toEqual({ date: null, time: null });
  });
});
