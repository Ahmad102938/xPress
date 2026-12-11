/**
 * Closed error keys of the L1 staff listing functions and actions. Anything else maps to "unavailable";
 * database and Google messages never reach the UI or the logs.
 */
export const LISTING_ERROR_KEYS = [
  "not_authenticated",
  "not_found",
  "own_record",
  "invalid_input",
  "invalid_transition",
  "reason_required",
  "stale_request",
  "rate_limited",
  "geocode_failed",
  "maps_not_configured",
  "unavailable",
] as const;
export type ListingErrorKey = (typeof LISTING_ERROR_KEYS)[number];

export function toListingError(error: { message?: string } | null | undefined): ListingErrorKey {
  const key = error?.message ?? "";
  return (LISTING_ERROR_KEYS as readonly string[]).includes(key)
    ? (key as ListingErrorKey)
    : "unavailable";
}
