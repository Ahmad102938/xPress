/**
 * Closed error keys of the P1 staff shop functions and actions (docs/specs/shop-partner-p1.md §8.6,
 * §8.9). Anything else maps to "unavailable"; database messages never reach the UI or the logs.
 */
export const SHOP_ERROR_KEYS = [
  "not_authenticated",
  "not_authorised",
  "not_found",
  "not_editable",
  "invalid_input",
  "invalid_transition",
  "reason_required",
  "checklist_incomplete",
  "already_decided",
  "own_record",
  "stale_request",
  "rate_limited",
  "invalid_file",
  "type_mismatch",
  "file_unavailable",
  // P2 (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.4)
  "already_escalated",
  "no_senior_available",
  "escalated_senior_only",
  // P3 (docs/specs/partner-p3-document-verification.md §4)
  "file_required",
  "unavailable",
] as const;

export type ShopErrorKey = (typeof SHOP_ERROR_KEYS)[number];

export function toShopError(error: { message?: string } | null | undefined): ShopErrorKey {
  const key = error?.message ?? "";
  return (SHOP_ERROR_KEYS as readonly string[]).includes(key)
    ? (key as ShopErrorKey)
    : "unavailable";
}

/** Length limits mirrored from the database (staff_reason_ok, admin_shop_list). The database checks again. */
export const SHOP_LIMITS = { reasonMax: 500, searchMin: 2, searchMax: 60 } as const;
