/** UI-P1 (docs/specs/patient-ui-p1-clinic-and-booking.md §7): the free times as days and parts of the day, in IST. */
export interface Slot {
  startsAt: string;
  endsAt: string;
}
export type Period = "morning" | "afternoon" | "evening";
export const PERIODS: readonly Period[] = ["morning", "afternoon", "evening"];
export interface SlotDay {
  date: string;
  slots: Slot[];
}

/** IST is a fixed +05:30. */
const ist = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString();
export const slotDate = (iso: string) => ist(iso).slice(0, 10);
/** "HH:MM", 24-hour: the form used in the page address, never shown. */
export const slotTime = (iso: string) => ist(iso).slice(11, 16);

/** Morning before 12:00, Afternoon 12:00 to 16:59, Evening from 17:00. */
export function periodOf(iso: string): Period {
  const hour = Number(slotTime(iso).slice(0, 2));
  return hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}

/** `count` days from `from` (IST), each with its free times; days without any stay, so they can show as empty. */
export function slotDays(slots: Slot[], from: string, count = 7): SlotDay[] {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return { date, slots: slots.filter((s) => slotDate(s.startsAt) === date) };
  });
}

/** The parts of the day that have free times, in order. */
export function slotPeriods(slots: Slot[]): { period: Period; slots: Slot[] }[] {
  return PERIODS.map((period) => ({
    period,
    slots: slots.filter((s) => periodOf(s.startsAt) === period),
  })).filter((g) => g.slots.length > 0);
}

/** The day and time a page address asks for: only a well-formed date and time, never anything else. */
export function parseChosen(sp: { date?: unknown; time?: unknown }): {
  date: string | null;
  time: string | null;
} {
  const date =
    typeof sp.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(sp.date) &&
    !Number.isNaN(Date.parse(sp.date))
      ? sp.date
      : null;
  const time =
    date && typeof sp.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(sp.time)
      ? sp.time
      : null;
  return { date, time };
}

/** The instant an address's day and time stand for, or null when either is missing. */
export const chosenInstant = (c: { date: string | null; time: string | null }): string | null =>
  c.date && c.time ? new Date(`${c.date}T${c.time}:00+05:30`).toISOString() : null;
