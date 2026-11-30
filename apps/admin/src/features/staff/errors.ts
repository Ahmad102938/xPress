/**
 * Closed error keys raised by the staff database functions (docs/specs/admin-foundation.md §8.8).
 * Anything else maps to "unavailable"; database messages never reach the UI or the logs.
 */
export const STAFF_ERROR_KEYS = [
  "not_authorised",
  "reauth_required",
  "rate_limited",
  "invalid_input",
  "invalid_role",
  "reason_required",
  "self_change_forbidden",
  "last_super_admin",
  "already_staff",
  "invitation_open",
  "not_found",
  "unavailable",
] as const;

export type StaffErrorKey = (typeof STAFF_ERROR_KEYS)[number];

export function toStaffError(error: { message?: string } | null | undefined): StaffErrorKey {
  const key = error?.message ?? "";
  return (STAFF_ERROR_KEYS as readonly string[]).includes(key)
    ? (key as StaffErrorKey)
    : "unavailable";
}

/** Reasons: trimmed length between the database minimum and 500 (staff_reason_ok). */
export function reasonValid(reason: string, minChars: number): boolean {
  const length = reason.trim().length;
  return length >= minChars && length <= 500;
}
