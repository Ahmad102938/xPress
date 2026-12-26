import { getFlags } from "@acurexpress/core";
import { getBookingOpen } from "@acurexpress/db/directory";

/**
 * BP0a B1 (docs/specs/booking-bp0a.md §6 B1, TC-1): clinic booking is open only when this app's flag is on AND the
 * database switch is open. Read per request, never inside "use cache", so closing the switch takes effect on the
 * next page load. Any error reads as closed. Each booking surface also needs its own `bookable` fact.
 */
export async function bookingOpen(): Promise<boolean> {
  if (!getFlags().clinicBooking) return false;
  return getBookingOpen();
}
