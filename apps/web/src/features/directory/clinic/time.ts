/**
 * UI-P1 (docs/specs/patient-ui-p1-clinic-and-booking.md §4): pure IST helpers for the clinic page. Display only: whether
 * a clinic is open is the database's `open_now`; these add the matching "closes at", and the next usual timing.
 */
export type Interval = [string, string];
export type Week = Partial<Record<string, Interval[]>>;
export interface ClinicSchedule {
  hours?: Week | null | undefined;
  special_days?:
    { on_date: string; label: string; closed: boolean; intervals: Interval[] }[] | undefined;
  closure?: { starts_on: string; ends_on?: string | undefined } | undefined;
}

export const WEEKDAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
const DAY = 1440;
/** "Closes soon" starts this many minutes before closing. */
export const CLOSING_SOON_MINUTES = 60;

/** "HH:MM" to minutes; "24:00" is 1440. */
export function minutesOf(time: string): number {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
}
const clock = (minutes: number) => {
  const m = minutes % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** The IST date and minute of an instant (IST is a fixed +05:30). */
export function istNow(now: Date): { date: string; minutes: number } {
  const ist = new Date(now.getTime() + 330 * 60_000).toISOString();
  return { date: ist.slice(0, 10), minutes: minutesOf(ist.slice(11, 16)) };
}
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** 1 = Monday to 7 = Sunday. */
export function weekdayOf(date: string): Weekday {
  return String(((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1) as Weekday;
}

export function closureCovers(closure: ClinicSchedule["closure"], date: string): boolean {
  return !!closure && closure.starts_on <= date && (!closure.ends_on || closure.ends_on >= date);
}

/** The clinic's opening intervals on a date: a closure wins, then a special day, then the usual week. */
export function clinicIntervals(s: ClinicSchedule, date: string): Interval[] {
  if (closureCovers(s.closure, date)) return [];
  const special = s.special_days?.find((d) => d.on_date === date);
  const list = special ? (special.closed ? [] : special.intervals) : s.hours?.[weekdayOf(date)];
  return [...(list ?? [])].sort((a, b) => minutesOf(a[0]) - minutesOf(b[0]));
}

export type OpenState =
  | { kind: "unknown" }
  | { kind: "open" | "closing_soon"; closesAt: string | null }
  | { kind: "closed"; opensAt: { date: string; offset: number; time: string } | null };

/**
 * `openNow` is the database's answer. A time is added only when the public hours agree with it, so a value cached
 * just before a boundary never shows a wrong time. Open past midnight or all day follows on into the next day.
 */
export function openState(
  s: ClinicSchedule & { has_hours?: boolean | undefined; open_now?: boolean | undefined },
  now: Date,
): OpenState {
  if (s.has_hours !== true) return { kind: "unknown" };
  const { date, minutes } = istNow(now);
  const current = clinicIntervals(s, date).find(
    ([a, b]) => minutesOf(a) <= minutes && minutes < minutesOf(b),
  );
  if (s.open_now) {
    if (!current) return { kind: "open", closesAt: null };
    let end = minutesOf(current[1]);
    for (let day = 0; day < 7; day++) {
      const next = clinicIntervals(s, addDays(date, Math.floor(end / DAY))).find(
        ([a]) => minutesOf(a) === end % DAY,
      );
      if (!next) break;
      end += minutesOf(next[1]) - minutesOf(next[0]);
      if (end - minutes >= DAY) return { kind: "open", closesAt: null };
    }
    return {
      kind: end - minutes <= CLOSING_SOON_MINUTES ? "closing_soon" : "open",
      closesAt: clock(end),
    };
  }
  if (current) return { kind: "closed", opensAt: null };
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(date, offset);
    const next = clinicIntervals(s, day).find(([a]) => offset > 0 || minutesOf(a) > minutes);
    if (next) return { kind: "closed", opensAt: { date: day, offset, time: next[0] } };
  }
  return { kind: "closed", opensAt: null };
}

export interface UsualTiming {
  date: string;
  /** 0 = today, 1 = tomorrow. */
  offset: number;
  interval: Interval;
}

/**
 * The next stretch of a doctor's weekly timings, cut to the clinic's hours on that date. It is only a usual timing:
 * leave is private, so it never promises that the doctor is there (§4.2).
 */
export function usualTiming(
  week: Week | undefined,
  clinic: ClinicSchedule,
  now: Date,
): UsualTiming | null {
  if (!week) return null;
  const today = istNow(now);
  for (let offset = 0; offset <= 7; offset++) {
    const date = addDays(today.date, offset);
    // Without clinic hours only a closure can rule a day out: the database already cut the week to the hours.
    const clinicDay = clinic.hours ? clinicIntervals(clinic, date) : null;
    if (closureCovers(clinic.closure, date)) continue;
    const doctorDay = [...(week[weekdayOf(date)] ?? [])].sort(
      (a, b) => minutesOf(a[0]) - minutesOf(b[0]),
    );
    for (const [from, to] of doctorDay) {
      for (const [open, close] of clinicDay ?? [[from, to] as Interval]) {
        const start = Math.max(minutesOf(from), minutesOf(open));
        const end = Math.min(minutesOf(to), minutesOf(close));
        if (start >= end || (offset === 0 && end <= today.minutes)) continue;
        return { date, offset, interval: [clock(start), end === DAY ? "24:00" : clock(end)] };
      }
    }
  }
  return null;
}

/** An "HH:MM" as an instant the formatters can print in IST ("24:00" prints as midnight). */
export function clockDate(time: string): Date {
  return new Date(`2026-01-01T${clock(minutesOf(time))}:00+05:30`);
}
/** Always 12-hour, in IST. */
export const TIME_FORMAT = {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kolkata",
} as const;
