import type { PatientAppointmentDetail } from "../data";

/**
 * UI-P1 D5: what `?booked=<id>` shows. The visit was read with the person's own session, so another account's id is
 * already "not_found". "Your visit is booked" is said only about a visit that is booked, still ahead, and the one this
 * address names; any other visit of theirs opens on its own page, which tells its real state.
 */
export function bookedView(
  detail: PatientAppointmentDetail | "not_found" | null,
  address: { clinic: string; doctor: string },
): "confirmation" | "appointment" | "missing" | "unavailable" {
  if (detail === null) return "unavailable";
  if (detail === "not_found") return "missing";
  return detail.status === "confirmed" &&
    detail.phase === "ahead" &&
    detail.clinic.reference === address.clinic &&
    detail.doctor.reference === address.doctor
    ? "confirmation"
    : "appointment";
}
