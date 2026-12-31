/** Pure alert helpers, safe in client components (docs/specs/shop-partner-p2-staff-alerts-escalation.md §5.1). */
export const ALERT_KINDS = [
  "change_requested",
  "profile_submitted",
  "change_escalated",
  "profile_escalated",
  // C11 (docs/specs/clinic-c11-tags-and-photos.md §6.6): a clinic has photos no one has looked at yet.
  "clinic_photos_new",
  // DP4: a doctor has reviews waiting for HCQ, or a review the doctor reported.
  "reviews_pending",
  "reviews_reported",
] as const;

/** Who has alerts at all: any of these (the same list as my_staff_alerts in the database). */
const ALERT_PERMISSIONS = ["partner.shop.decide", "partner.clinic.decide", "review.moderate"];
export const hasAlerts = (permissions: readonly string[]) =>
  ALERT_PERMISSIONS.some((p) => permissions.includes(p));
export type AlertKind = (typeof ALERT_KINDS)[number];

export function isAlertKind(value: string): value is AlertKind {
  return (ALERT_KINDS as readonly string[]).includes(value);
}

/** Where an alert leads: the shop page (at the change requests card for change items), or the clinic's photos. */
export function alertHref(row: { kind: string; partner_id: string }): string {
  if (row.kind === "clinic_photos_new") return `/clinics/${row.partner_id}#clinic-photos`;
  if (row.kind === "reviews_pending") return "/reviews?tab=pending";
  if (row.kind === "reviews_reported") return "/reviews?tab=reported";
  return row.kind.startsWith("change_")
    ? `/shops/${row.partner_id}#change-requests`
    : `/shops/${row.partner_id}`;
}

/** The bell's number: "9+" above nine, nothing at zero. */
export function bellNumber(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? "9+" : String(count);
}
