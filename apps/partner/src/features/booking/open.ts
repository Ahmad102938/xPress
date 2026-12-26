import { getFlags } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";

/**
 * BP0a B1 (docs/specs/booking-bp0a.md §8.1): booking is open only when the clinicBooking flag is on and HCQ's
 * database switch `clinic_booking_open` is on (`booking_open()`, read with the member's session). Read per request,
 * never inside "use cache". Any error reads as closed (fail closed).
 */
export async function bookingOpen(): Promise<boolean> {
  if (!getFlags().clinicBooking) return false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("booking_open");
    return !error && data === true;
  } catch {
    return false;
  }
}
