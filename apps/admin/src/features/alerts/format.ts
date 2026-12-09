/** Pure alert helpers, safe in client components (docs/specs/shop-partner-p2-staff-alerts-escalation.md §5.1). */
export const ALERT_KINDS = [
  "change_requested",
  "profile_submitted",
  "change_escalated",
  "profile_escalated",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export function isAlertKind(value: string): value is AlertKind {
  return (ALERT_KINDS as readonly string[]).includes(value);
}

/** Where an alert leads: the shop page, at the change requests card for change items. */
export function alertHref(row: { kind: string; partner_id: string }): string {
  return row.kind.startsWith("change_")
    ? `/shops/${row.partner_id}#change-requests`
    : `/shops/${row.partner_id}`;
}

/** The bell's number: "9+" above nine, nothing at zero. */
export function bellNumber(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? "9+" : String(count);
}
