/** "Oldest waiting" as a whole number of the largest unit that fits (minutes, hours or days). */
export function waitingAge(
  oldest: string | null,
  now: number = Date.now(),
): { unit: "minutes" | "hours" | "days"; count: number } | null {
  if (!oldest) return null;
  const ms = now - new Date(oldest).getTime();
  if (!Number.isFinite(ms)) return null;
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return { unit: "minutes", count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { unit: "hours", count: hours };
  return { unit: "days", count: Math.floor(hours / 24) };
}

const DATE = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

/** IST date and time for tables. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : DATE.format(date);
}
