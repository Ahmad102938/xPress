/**
 * Formatting helpers over next-intl's formatter (server getFormatter() or client useFormatter()).
 * Time zone is Asia/Kolkata (i18n/request.ts). Amounts are whole rupees.
 */
import type { useFormatter } from "next-intl";

type Formatter = ReturnType<typeof useFormatter>;

/**
 * A translator for keys built at runtime (status values, KPI keys from the view model). The keys are
 * covered by the message parity test and the status/nav tests.
 */
export type LooseT = (key: string, values?: Record<string, string | number | Date>) => string;
export function loose(t: unknown): LooseT {
  return t as LooseT;
}

export function rupees(format: Formatter, amount: number): string {
  return format.number(amount, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
}

/** A signed amount for statement lines: "−₹230". */
export function signedRupees(format: Formatter, amount: number): string {
  const abs = rupees(format, Math.abs(amount));
  return amount < 0 ? `−${abs}` : abs;
}

export function isoToDate(iso: string): Date {
  return iso.length === 10 ? new Date(`${iso}T00:00:00+05:30`) : new Date(iso);
}

export function date(
  format: Formatter,
  iso: string | null | undefined,
  style: "short" | "long" = "short",
): string {
  if (!iso) return "—";
  return format.dateTime(
    isoToDate(iso),
    style === "long"
      ? { weekday: "long", day: "numeric", month: "short", year: "numeric" }
      : { day: "numeric", month: "short", year: "numeric" },
  );
}

export function dateTime(format: Formatter, iso: string): string {
  return format.dateTime(new Date(iso), {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Relative time against a fixed "now" (the server's request time) so server and client agree. */
export function ago(format: Formatter, iso: string, now: number | Date = new Date()): string {
  return format.relativeTime(new Date(iso), typeof now === "number" ? new Date(now) : now);
}

/** IST calendar date ("YYYY-MM-DD") of an instant (P1 notifications in the messages card). */
export function istDateOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Monday = 0 … Sunday = 6, in IST. */
export function todayWeekday(): number {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
  }).format(new Date());
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(name);
}

/** The request time, read once on the server and passed to client filters. */
export function nowMs(): number {
  return Date.now();
}
