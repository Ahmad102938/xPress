import { BASE_AUTH_EVENTS, createLogger, type AuthLogFields } from "@acurexpress/core";

/**
 * The patient site's logger: the shared allow-list logger (@acurexpress/core createLogger,
 * docs/specs/partner-t2-shared-auth.md §6.3) with the patient-only events and outcomes.
 */

const PATIENT_EVENTS = [
  "auth.cleanup",
  // C11 daily clinic photo purge (docs/specs/clinic-c11-tags-and-photos.md §6.2): counts only.
  "photo.purge",
  // docs/specs/signed-in-home.md item 36
  "auth.sign_out_all",
  "account.deletion_request",
  "profile.switch",
  "profile.change",
  "home.rewrite",
] as const;

export const AUTH_EVENTS = [...BASE_AUTH_EVENTS, ...PATIENT_EVENTS] as const;
export type AuthEvent = (typeof AUTH_EVENTS)[number];
export type { AuthLogFields };

const logger = createLogger({
  events: PATIENT_EVENTS,
  // home.rewrite outcomes (the proxy's session hint); "partial" and "restart" for an email change
  // waiting for its second code or starting again (docs/specs/auth-email-change-two-codes.md §4.5)
  outcomes: ["valid", "invalid", "unknown", "partial", "restart"],
});

export const sanitizeAuthLog = logger.sanitize;
export const logAuthEvent = logger.log;
export { normaliseBlockedOrigin } from "@acurexpress/core";
