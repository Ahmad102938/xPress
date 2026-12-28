import { createFormatter } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  clinicIntervals,
  clockDate,
  openState,
  TIME_FORMAT,
  usualTiming,
  weekdayOf,
  type ClinicSchedule,
  type Week,
} from "./time";

/** UI-P1: IST opening and usual-timing helpers. 2026-12-28 is a Monday. */
const at = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
const MON = "2026-12-28";
const week = (list: [string, string][], days = "1234567"): Week =>
  Object.fromEntries([...days].map((d) => [d, list]));
const clinic = (over: Partial<ClinicSchedule> = {}) => ({
  has_hours: true,
  hours: week([["09:00", "21:00"]], "123456"),
  ...over,
});

describe("weekdayOf", () => {
  it("is Monday to Sunday", () => {
    expect(weekdayOf(MON)).toBe("1");
    expect(weekdayOf("2027-01-03")).toBe("7");
  });
});

describe("openState", () => {
  const open = (time: string, over = {}, open_now = true, date = MON) =>
    openState({ ...clinic(over), open_now }, at(date, time));

  it("open, closing soon from 60 minutes before, and closed with the next opening", () => {
    expect(open("12:00")).toEqual({ kind: "open", closesAt: "21:00" });
    expect(open("19:59")).toEqual({ kind: "open", closesAt: "21:00" });
    expect(open("20:00")).toEqual({ kind: "closing_soon", closesAt: "21:00" });
    expect(open("08:00", {}, false)).toEqual({
      kind: "closed",
      opensAt: { date: MON, offset: 0, time: "09:00" },
    });
    expect(open("21:00", {}, false)).toEqual({
      kind: "closed",
      opensAt: { date: "2026-12-29", offset: 1, time: "09:00" },
    });
  });
  it("skips the closed Sunday", () => {
    expect(open("22:00", {}, false, "2027-01-02")).toMatchObject({
      opensAt: { date: "2027-01-04", offset: 2 },
    });
  });
  it("the database wins: no time when the hours disagree with it", () => {
    expect(open("21:00", {}, true)).toEqual({ kind: "open", closesAt: null });
    expect(open("12:00", {}, false)).toEqual({ kind: "closed", opensAt: null });
  });
  it("a special day replaces the week, open or closed", () => {
    const special = (closed: boolean, intervals: [string, string][]) => ({
      special_days: [{ on_date: MON, label: "Holiday", closed, intervals }],
    });
    expect(open("12:00", special(false, [["10:00", "14:00"]]))).toEqual({
      kind: "open",
      closesAt: "14:00",
    });
    expect(open("08:00", special(true, []), false)).toMatchObject({ opensAt: { offset: 1 } });
  });
  it("a closure: opens after it ends; open-ended has no next opening; a future one changes nothing today", () => {
    expect(
      open("12:00", { closure: { starts_on: MON, ends_on: "2026-12-29" } }, false),
    ).toMatchObject({ opensAt: { date: "2026-12-30", offset: 2 } });
    expect(open("12:00", { closure: { starts_on: MON } }, false)).toEqual({
      kind: "closed",
      opensAt: null,
    });
    expect(open("12:00", { closure: { starts_on: "2026-12-30" } })).toEqual({
      kind: "open",
      closesAt: "21:00",
    });
  });
  it("midnight: all day never closes; a night clinic closes the next morning", () => {
    expect(open("12:00", { hours: week([["00:00", "24:00"]]) })).toEqual({
      kind: "open",
      closesAt: null,
    });
    const night = { hours: { "1": [["18:00", "24:00"]], "2": [["00:00", "02:00"]] } as Week };
    expect(open("20:00", night)).toEqual({ kind: "open", closesAt: "02:00" });
  });
  it("no hours is unknown", () => {
    expect(openState({ has_hours: false, open_now: false }, at(MON, "12:00"))).toEqual({
      kind: "unknown",
    });
  });
});

describe("usualTiming", () => {
  const doctor = week([["10:00", "18:00"]], "123456");
  it("today while it lasts, then tomorrow", () => {
    expect(usualTiming(doctor, clinic(), at(MON, "09:00"))).toEqual({
      date: MON,
      offset: 0,
      interval: ["10:00", "18:00"],
    });
    expect(usualTiming(doctor, clinic(), at(MON, "17:59"))?.offset).toBe(0);
    expect(usualTiming(doctor, clinic(), at(MON, "18:00"))?.offset).toBe(1);
  });
  it("skips days the clinic is publicly closed and follows a shorter special day", () => {
    const closed = [{ on_date: MON, label: "x", closed: true, intervals: [] }];
    expect(usualTiming(doctor, clinic({ special_days: closed }), at(MON, "09:00"))?.offset).toBe(1);
    const short = [
      { on_date: MON, label: "x", closed: false, intervals: [["11:00", "13:00"]] as never },
    ];
    expect(
      usualTiming(doctor, clinic({ special_days: short }), at(MON, "09:00"))?.interval,
    ).toEqual(["11:00", "13:00"]);
    expect(
      usualTiming(doctor, clinic({ closure: { starts_on: MON } }), at(MON, "09:00")),
    ).toBeNull();
  });
  it("a one-day week comes round again next week", () => {
    expect(usualTiming(week([["10:00", "11:00"]], "1"), clinic(), at(MON, "12:00"))).toMatchObject({
      date: "2027-01-04",
      offset: 7,
    });
  });
  it("none without timings", () => {
    expect(usualTiming(undefined, clinic(), at(MON, "09:00"))).toBeNull();
    expect(usualTiming({}, clinic(), at(MON, "09:00"))).toBeNull();
  });
});

describe("clinicIntervals and 12-hour times", () => {
  it("sorts the day's intervals", () => {
    const hours = {
      "1": [
        ["17:00", "20:00"],
        ["09:00", "12:00"],
      ],
    } as Week;
    expect(clinicIntervals({ hours }, MON).map((i) => i[0])).toEqual(["09:00", "17:00"]);
  });
  it.each(["en", "hi"] as const)("prints 12-hour IST times in %s", (locale) => {
    const f = createFormatter({ locale, timeZone: "Asia/Kolkata" });
    const text = (t: string) =>
      f.dateTime(clockDate(t), TIME_FORMAT).toLowerCase().replace(/\s/g, " ");
    expect(text("09:00")).toBe("9:00 am");
    expect(text("12:00")).toBe("12:00 pm");
    expect(text("17:30")).toBe("5:30 pm");
    expect(text("24:00")).toBe("12:00 am");
  });
});
