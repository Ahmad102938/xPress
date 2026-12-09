import type { WeekdayHours } from "@/portal/data";
import { toMinutes } from "./time";

/** Validation for a weekly hours table: closing after opening, breaks inside hours, no overlaps. */
export type HoursProblem =
  | "closeBeforeOpen"
  | "breakOutside"
  | "breakOverlap"
  | "breakOrder"
  | "breakAtEdge"
  | "tooManyBreaks";

/**
 * P1 real shops (docs/specs/shop-partner-p1.md §14.3, U6) pass `maxIntervals`: a break may not start at
 * opening or end at closing time (it would make an empty interval), and a day has at most
 * maxIntervals − 1 breaks. Without options the Seed 1 rules are unchanged (clinic hours, samples).
 */
export function hoursProblem(
  day: WeekdayHours,
  options: { maxIntervals?: number } = {},
): HoursProblem | null {
  if (!day.open) return null;
  const open = toMinutes(day.from);
  const close = toMinutes(day.to);
  if (close <= open) return "closeBeforeOpen";
  const breaks = [...day.breaks].sort((a, b) => toMinutes(a.from) - toMinutes(b.from));
  for (const b of breaks) {
    if (toMinutes(b.to) <= toMinutes(b.from)) return "breakOrder";
    if (toMinutes(b.from) < open || toMinutes(b.to) > close) return "breakOutside";
  }
  for (let i = 1; i < breaks.length; i++) {
    if (toMinutes(breaks[i]!.from) < toMinutes(breaks[i - 1]!.to)) return "breakOverlap";
  }
  if (options.maxIntervals !== undefined) {
    if (breaks.some((b) => toMinutes(b.from) === open || toMinutes(b.to) === close))
      return "breakAtEdge";
    if (breaks.length > options.maxIntervals - 1) return "tooManyBreaks";
  }
  return null;
}

/** Copy Monday's hours (open, times and breaks) to Tuesday–Friday. */
export function copyMondayToWeekdays(week: WeekdayHours[]): WeekdayHours[] {
  const monday = week.find((d) => d.day === 0);
  if (!monday) return week;
  return week.map((d) =>
    d.day >= 1 && d.day <= 4
      ? {
          ...d,
          open: monday.open,
          from: monday.from,
          to: monday.to,
          breaks: monday.breaks.map((b) => ({ ...b })),
        }
      : d,
  );
}
