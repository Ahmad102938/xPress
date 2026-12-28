import type { DirectoryEntry, DirectoryPlaces } from "@acurexpress/db/directory";
import { closureCovers, istNow, usualTiming, type UsualTiming, type Week } from "./time";

type ClinicEntry = Extract<DirectoryEntry, { type: "clinic" }>;
type PlaceDoctor = Extract<DirectoryPlaces, { type: "clinic" }>["doctors"][number];
type DoctorEntry = Extract<DirectoryEntry, { type: "doctor" }>;

/**
 * What a doctor card offers (UI-P1 §6). Decided only from public facts: `open` is bookingOpen() for this request and
 * `bookable` is the database's word. "none": no timings are listed, so there is nothing to book or ask about.
 */
export type CardAction = "book" | "booking_closed" | "not_taking" | "clinic_closed" | "none";

/** D4: only an open-ended closure already in force hides Book; free times already skip closed days. */
export function closedWithoutEnd(closure: ClinicEntry["closure"], now: Date): boolean {
  return !!closure && !closure.ends_on && closureCovers(closure, istNow(now).date);
}

export function cardAction(
  doctor: Pick<PlaceDoctor, "bookable" | "week">,
  o: { open: boolean; closedWithoutEnd: boolean },
): CardAction {
  if (!doctor.week || !Object.values(doctor.week).some((d) => d.length > 0)) return "none";
  if (!o.open) return "booking_closed";
  if (doctor.bookable !== true) return "not_taking";
  return o.closedWithoutEnd ? "clinic_closed" : "book";
}

/** Everything a doctor card shows, ready for a client component (plain data only). */
export interface CardDoctor {
  reference: string;
  name: string;
  verified: boolean;
  speciality: string | null;
  qualifications: string | null;
  years: number | null;
  languages: string[];
  feePaise: number | null;
  week: Week | null;
  next: UsualTiming | null;
  action: CardAction;
}

export function cardDoctor(
  d: PlaceDoctor,
  clinic: ClinicEntry,
  o: { open: boolean; now: Date; details?: DoctorEntry | null },
): CardDoctor {
  const more = o.details ?? null;
  return {
    reference: d.reference,
    name: d.name,
    verified: d.verified === true,
    speciality: d.speciality ?? null,
    qualifications: more?.qualifications ?? null,
    years: more?.years_experience ?? null,
    languages: more?.languages ?? [],
    feePaise: d.fee_paise ?? null,
    week: d.week ?? null,
    next: usualTiming(d.week, clinic, o.now),
    action: cardAction(d, {
      open: o.open,
      closedWithoutEnd: closedWithoutEnd(clinic.closure, o.now),
    }),
  };
}
