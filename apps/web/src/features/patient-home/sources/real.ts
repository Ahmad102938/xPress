import { createClient } from "@acurexpress/db/server";
import { loadAppointments, type PatientAppointment } from "@/features/appointments/data";
import { directionsUrl } from "@/features/directory/links";
import { sampleClinics, sampleDoctors } from "@/lib/mock";
import type { HomeSource, UpNext } from "../contract";

/**
 * BP0a B1-H: the next booked clinic visit, from my_appointments('upcoming') (the account's own session). The
 * speciality is the doctor's own text; nothing about the patient is shown.
 */
export function upNextFrom(upcoming: readonly PatientAppointment[] | null): UpNext | null {
  const next = (upcoming ?? [])
    .filter((a) => a.status === "confirmed" || a.status === "checked_in")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (!next) return null;
  const directions = directionsUrl({ address: next.clinic.address });
  return {
    bookingId: next.id,
    // `speciality` is the sample-data slug field; real visits carry their text in specialityText.
    doctor: { id: next.doctor.reference, name: next.doctor.name, speciality: "general-physician" },
    specialityText: next.doctor.speciality,
    startsAt: next.startsAt,
    mode: "clinic",
    action: "get_directions",
    clinicName: next.clinic.name || null,
    clinicReference: next.clinic.reference,
    ...(directions ? { directionsHref: directions } : {}),
    ...(next.canReschedule
      ? { changeHref: `/book/${next.clinic.reference}/${next.doctor.reference}?change=${next.id}` }
      : {}),
  };
}

/**
 * The real source (docs/specs/signed-in-home.md item 50). Up next shows the next booked clinic visit (BP0a);
 * payment and "your doctors" data do not exist yet, so those sections are empty and therefore hidden; nothing is
 * invented (hard rule 7).
 * Near you uses the same labelled SAMPLE doctors and clinics as the public home until the doctors
 * module lands.
 */
export const realSource: HomeSource = {
  name: "real",
  presence: async () => ({ attention: false, yourDoctors: false, nearYou: true }),
  upNext: async () => upNextFrom(await loadAppointments(await createClient(), "upcoming")),
  attention: async () => [],
  unfinishedBooking: async () => null,
  yourDoctors: async () => [],
  nearYou: async (ctx) => ({
    doctors: sampleDoctors,
    clinics: sampleClinics,
    place: ctx.place,
    sample: true,
  }),
};
