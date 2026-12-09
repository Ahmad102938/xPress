const DAY = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

/** A database date ("YYYY-MM-DD", already an IST calendar date) as "8 Dec 2026". */
export function formatDay(value: string | null | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : DAY.format(date);
}

/** Opening intervals as "09:00–13:00, 14:00–21:00" (24:00 is midnight, the end of the day). */
export function intervalsText(intervals: ReadonlyArray<readonly [string, string]>): string {
  return intervals.map(([open, close]) => `${open}–${close}`).join(", ");
}

/** A proposed or current value set as one readable line (keys in a fixed order, empty skipped). */
export function valuesText(values: Record<string, unknown> | null | undefined): string {
  if (!values) return "";
  const order = [
    "display_name",
    "primary_phone",
    "address_line1",
    "address_line2",
    "landmark",
    "city",
    "state_code",
    "pincode",
    "number",
    "issuing_authority",
    "issued_on",
    "expires_on",
  ];
  return order
    .filter((key) => key in values)
    .map((key) => {
      const value = values[key];
      if (value === null || value === undefined || value === "") return null;
      return key.endsWith("_on") ? formatDay(String(value)) : String(value);
    })
    .filter((value): value is string => Boolean(value))
    .join(", ");
}
