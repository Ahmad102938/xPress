import { describe, expect, it } from "vitest";
import type { WeekdayHours } from "@/portal/data";
import { copyMondayToWeekdays, hoursProblem } from "./hours";
import { time12 } from "./time";

const day = (over: Partial<WeekdayHours> = {}): WeekdayHours => ({
  day: 0,
  open: true,
  from: "09:00",
  to: "21:00",
  breaks: [],
  ...over,
});

describe("hours validation", () => {
  it.each([
    [day(), null],
    [day({ open: false, to: "08:00" }), null],
    [day({ to: "09:00" }), "closeBeforeOpen"],
    [day({ to: "08:00" }), "closeBeforeOpen"],
    [day({ breaks: [{ from: "13:00", to: "12:30" }] }), "breakOrder"],
    [day({ breaks: [{ from: "08:00", to: "09:30" }] }), "breakOutside"],
    [
      day({
        breaks: [
          { from: "13:00", to: "14:00" },
          { from: "13:30", to: "15:00" },
        ],
      }),
      "breakOverlap",
    ],
    [
      day({
        breaks: [
          { from: "13:00", to: "14:00" },
          { from: "14:00", to: "15:00" },
        ],
      }),
      null,
    ],
  ])("%j → %s", (input, expected) => {
    expect(hoursProblem(input)).toBe(expected);
  });

  it("copies Monday to Tuesday–Friday only", () => {
    const week = Array.from({ length: 7 }, (_, d) => day({ day: d, from: "10:00" }));
    week[0] = day({ day: 0, from: "08:00", breaks: [{ from: "13:00", to: "13:30" }] });
    const out = copyMondayToWeekdays(week);
    expect(out.slice(1, 5).every((d) => d.from === "08:00" && d.breaks.length === 1)).toBe(true);
    expect(out[5]!.from).toBe("10:00");
    expect(out[6]!.from).toBe("10:00");
  });

  it("formats 12-hour times", () => {
    expect(time12("00:00")).toBe("12:00 AM");
    expect(time12("09:30")).toBe("9:30 AM");
    expect(time12("12:00")).toBe("12:00 PM");
    expect(time12("21:00")).toBe("9:00 PM");
  });
});

describe("P1 shop hours checks (U6)", () => {
  it("are off without options (Seed 1 and clinic hours unchanged)", () => {
    expect(hoursProblem(day({ breaks: [{ from: "09:00", to: "10:00" }] }))).toBeNull();
  });
  it.each([
    [day({ breaks: [{ from: "09:00", to: "10:00" }] }), "breakAtEdge"],
    [day({ breaks: [{ from: "20:00", to: "21:00" }] }), "breakAtEdge"],
    [
      day({
        breaks: [
          { from: "10:00", to: "10:30" },
          { from: "12:00", to: "12:30" },
          { from: "15:00", to: "15:30" },
        ],
      }),
      "tooManyBreaks",
    ],
    [
      day({
        breaks: [
          { from: "10:00", to: "10:30" },
          { from: "12:00", to: "12:30" },
        ],
      }),
      null,
    ],
    [day({ to: "24:00" }), null],
  ])("%j → %s", (value, expected) => {
    expect(hoursProblem(value, { maxIntervals: 3 })).toBe(expected);
  });
});
