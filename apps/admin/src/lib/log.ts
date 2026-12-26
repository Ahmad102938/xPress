import { headers } from "next/headers";
import { createLogger, type AuthLogFields } from "@acurexpress/core";
import { STAFF_ERROR_KEYS } from "@/features/staff/errors";
import { REVIEW_ERROR_KEYS } from "@/features/review/errors";
import { SHOP_ERROR_KEYS } from "@/features/shops/errors";

/**
 * The admin site's allow-list logger (docs/specs/admin-foundation.md §9.7, Appendix A): closed
 * event names and outcome-only values. Never an email, name, reason, id or path.
 */
const ADMIN_EVENTS = ["admin.login_send", "admin.gate", "admin.action"] as const;

const logger = createLogger({
  events: ADMIN_EVENTS,
  outcomes: [
    "sent",
    "suppressed",
    "email_limited",
    "ip_limited",
    "send_failed",
    "signed_out",
    "no_access",
    "session_invalid",
    "invited",
    "mfa_required",
    "active",
    "forbidden",
    "not_staff",
    "stale",
    // /auth/end asked to end a session the database still accepts (security pass 2026-12-25).
    "end_refused",
    ...STAFF_ERROR_KEYS,
    ...REVIEW_ERROR_KEYS.filter((key) => !(STAFF_ERROR_KEYS as readonly string[]).includes(key)),
    // P1 shop actions (docs/specs/shop-partner-p1.md §13.3).
    ...SHOP_ERROR_KEYS.filter(
      (key) =>
        !(STAFF_ERROR_KEYS as readonly string[]).includes(key) &&
        !(REVIEW_ERROR_KEYS as readonly string[]).includes(key),
    ),
  ],
});

export type AdminEvent = Parameters<typeof logger.log>[0];

/** Logs one line with the request id from the proxy's x-request-id (never awaited by callers). */
export function adminLog(event: AdminEvent, fields: AuthLogFields = {}): void {
  void headers()
    .then((h) => logger.log(event, { ...fields, requestId: h.get("x-request-id") ?? undefined }))
    .catch(() => logger.log(event, fields));
}
