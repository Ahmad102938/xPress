import type { BookingError } from "../actions";

/**
 * UI-P1 §7: what the page offers after each refusal, so an error is never a dead end. The wording is `booking.errors.*`.
 * call: phone the clinic · doctors: the clinic's other doctors · appointments: My appointments · day / time: choose
 * again · retry: send the same request again · refresh: read the page's own data again · fullFee: go on without the offer.
 */
export type Way =
  "call" | "doctors" | "appointments" | "day" | "time" | "retry" | "refresh" | "fullFee";

export interface ErrorPlan {
  ways: readonly Way[];
  /** Booking cannot go on here: the notice replaces the steps. */
  stop?: true;
  /** The chosen time is no use any more: forget it and go back to step 1, keeping the day. */
  dropTime?: true;
  /** Read fresh times and fee straight away. */
  refresh?: true;
}

export const ERROR_PLAN: Record<BookingError, ErrorPlan> = {
  booking_closed: { ways: ["call"], stop: true },
  not_bookable: { ways: ["call", "doctors"], stop: true },
  not_found: { ways: ["call", "doctors"], stop: true },
  slot_taken: { ways: [], dropTime: true, refresh: true },
  fee_changed: { ways: ["refresh"], refresh: true },
  offer_changed: { ways: ["fullFee"], refresh: true },
  already_booked: { ways: ["appointments", "day"] },
  overlaps_own: { ways: ["appointments", "time"] },
  limit_reached: { ways: ["appointments"] },
  rate_limited: { ways: ["appointments"] },
  too_late: { ways: ["call", "appointments"] },
  already_decided: { ways: ["appointments"] },
  no_change: { ways: ["time"] },
  invalid_input: { ways: ["retry"] },
  busy: { ways: ["retry"] },
  unavailable: { ways: ["refresh"] },
};
