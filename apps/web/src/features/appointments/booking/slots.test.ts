import { describe, expect, it } from "vitest";
import {
  nextFree,
  parseChosen,
  periodOf,
  slotDate,
  slotDays,
  slotPeriods,
  slotTime,
  withOwnHold,
} from "./slots";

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
      7,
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
  it("says why a day is empty, and never calls a day with free times full (DP3)", () => {
    const days = slotDays([at("2026-12-28", "10:00")], "2026-12-28", 4, [
      { date: "2026-12-28", state: "full" },
      { date: "2026-12-29", state: "closed" },
      { date: "2026-12-30", state: "open" },
    ]);
    expect(days.map((d) => d.state)).toEqual(["open", "closed", null, null]);
  });
  it("finds the next free time after a day, else the earliest one (DP3)", () => {
    const [a, b] = [at("2026-12-28", "10:00"), at("2026-12-31", "09:00")];
    const days = slotDays([a, b], "2026-12-28");
    expect(nextFree(days, "2026-12-29")).toEqual(b);
    expect(nextFree(days, "2027-01-02")).toEqual(a);
    expect(nextFree(slotDays([], "2026-12-28"), "2026-12-28")).toBeNull();
  });
  it("puts only the person's own hold for this visit back, in order and once (DP3)", () => {
    const [a, b, c] = ["10:00", "10:30", "11:00"].map((t) => at("2026-12-28", t));
    const hold = { clinic: "C", doctor: "D", startsAt: b!.startsAt, expiresAt: c!.startsAt };
    expect(withOwnHold([a!, c!], hold, "C", "D").map((s) => s.startsAt)).toEqual(
      [a, b, c].map((s) => s!.startsAt),
    );
    expect(withOwnHold([a!, b!], hold, "C", "D")).toHaveLength(2);
    expect(withOwnHold([a!, c!], hold, "C", "OTHER")).toHaveLength(2);
    expect(withOwnHold([a!], null, "C", "D")).toHaveLength(1);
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
