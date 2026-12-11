/**
 * Closed error keys of the A2 review functions and actions (docs/specs/admin-a2-review-queues.md
 * §8.10.1). Anything else maps to "unavailable"; database messages never reach the UI or the logs.
 */
export const REVIEW_ERROR_KEYS = [
  "not_found",
  "not_authorised",
  "not_reviewer",
  "own_application",
  "invalid_transition",
  "reason_required",
  "items_required",
  "items_not_allowed",
  "invalid_item",
  "invalid_input",
  "rate_limited",
  "type_mismatch",
  "file_unavailable",
  // P3 (docs/specs/partner-p3-document-verification.md §4)
  "documents_unverified",
  // L2 (docs/specs/listing-l2-partner-pins.md §8)
  "location_unconfirmed",
  "unavailable",
] as const;

export type ReviewErrorKey = (typeof REVIEW_ERROR_KEYS)[number];

export function toReviewError(error: { message?: string } | null | undefined): ReviewErrorKey {
  const key = error?.message ?? "";
  return (REVIEW_ERROR_KEYS as readonly string[]).includes(key)
    ? (key as ReviewErrorKey)
    : "unavailable";
}

export type ReviewResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: ReviewErrorKey };

/** Length limits mirrored from the database checks (spec §9.2). The database checks again. */
export const LIMITS = {
  itemNote: 500,
  reason: 1000,
  internalNote: 2000,
  searchMin: 2,
  searchMax: 100,
} as const;
