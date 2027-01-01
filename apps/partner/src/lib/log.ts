import { headers } from "next/headers";
import { consultationErrorSchema } from "@acurexpress/api-contract";
import { PARTNER_ERROR, createLogger, type AuthLogFields } from "@acurexpress/core";

/**
 * The partner site's allow-list logger (docs/specs/partner-t5-screens.md §11): closed event names,
 * outcome-only values, no ids, names, PAN, GSTIN, file names or paths.
 */
const PARTNER_EVENTS = [
  "partner.create",
  "partner.save",
  "partner.upload_start",
  "partner.upload_finalize",
  "partner.upload_discard",
  "partner.submit",
  "partner.withdraw",
  "partner.gate",
  // P1 shop records (docs/specs/shop-partner-p1.md §14.4).
  "partner.shop_save",
  "partner.shop_change",
  "partner.shop_submit",
  "partner.shop_file",
  "partner.notifications_read",
  // L2 map pin (docs/specs/listing-l2-partner-pins.md §3.1).
  "partner.location",
  // C2a clinic team and profile (docs/specs/clinic-c2a-record-and-team.md §6.7).
  "partner.team",
  "partner.clinic_profile",
  // C3a doctor profile (docs/specs/doctor-c3a-record-and-profile.md).
  "partner.doctor_profile",
  // C4 doctor-clinic links (docs/specs/clinic-c4-doctor-links.md §8).
  "partner.links",
  // C5a doctor timings (docs/specs/clinic-c5a-doctor-timings.md §7).
  "partner.timings",
  // C7a appointments (docs/specs/clinic-c7a-at-clinic-booking.md §6).
  "partner.appointments",
  // DP4 a doctor reports a review (docs/specs/doctor-dp4-saved-and-reviews.md): the outcome only.
  "partner.reviews",
  // VID1 an online consultation (docs/specs/consult-video-livekit.md §7.2): the outcome only.
  "partner.consultation",
] as const;

const logger = createLogger({
  events: PARTNER_EVENTS,
  outcomes: [
    ...PARTNER_ERROR,
    ...consultationErrorSchema.options,
    "invalid_field",
    "check_failed",
    "not_allowed",
    "unavailable",
    // L2 map pin outcomes
    "stale_request",
    "already_pending",
    "geocode_failed",
    "maps_not_configured",
  ],
});

export type PartnerEvent = Parameters<typeof logger.log>[0];

/** Logs one line with the request id from the proxy's x-request-id (never awaited by callers). */
export function partnerLog(event: PartnerEvent, fields: AuthLogFields = {}): void {
  void headers()
    .then((h) => logger.log(event, { ...fields, requestId: h.get("x-request-id") ?? undefined }))
    .catch(() => logger.log(event, fields));
}
