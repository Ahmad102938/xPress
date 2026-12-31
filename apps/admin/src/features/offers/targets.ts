import type { ClinicListRow } from "@/features/clinics/data";
import type { DoctorListRow } from "@/features/doctors/data";
import type { AdminLink } from "@/features/links/data";

/** OF1: what the pickers on the offer form list. Pure: also used by client code. */
export interface TargetOption {
  /** What is saved: a listing reference, or a city or speciality in lower case (as the database compares them). */
  value: string;
  label: string;
  note: string | null;
  /** Lower case, for the pickers' filters. */
  cities: string[];
  specialities: string[];
}
export interface OfferTargets {
  clinics: TargetOption[];
  doctors: TargetOption[];
  cities: TargetOption[];
  specialities: TargetOption[];
  /** Which doctor works at which clinic. null: not known in full, so nothing is counted. */
  links: { clinic: string; doctor: string }[] | null;
  /** The database lists at most 200 of each; then the picker can search all of them. */
  capped: { clinics: boolean; doctors: boolean };
}
export type TargetKey = "cities" | "specialities" | "clinics" | "doctors";
export const TARGET_KEYS: readonly TargetKey[] = ["cities", "specialities", "clinics", "doctors"];
export const LIST_CAP = 200;

const key = (v: string | null) => (v ?? "").trim().toLowerCase();
const uniq = (list: string[]) => [...new Set(list.filter(Boolean))];
const words = (list: (string | null)[]): TargetOption[] => {
  const seen = new Map<string, string>();
  for (const w of list) if (key(w) && !seen.has(key(w))) seen.set(key(w), (w ?? "").trim());
  return [...seen]
    .map(([value, label]) => ({ value, label, note: null, cities: [], specialities: [] }))
    .sort((a, b) => a.label.localeCompare(b.label));
};
const byLabel = (a: TargetOption, b: TargetOption) => a.label.localeCompare(b.label);

/** Approved partners only; a closed clinic cannot take a visit. Every rule is checked again by the database. */
export function buildTargets(
  clinicRows: ClinicListRow[],
  doctorRows: DoctorListRow[],
  linkRows: AdminLink[] | null,
): OfferTargets {
  const clinics = clinicRows.filter(
    (c) => c.applicationStatus === "approved" && c.lifecycle !== "closed",
  );
  const doctors = doctorRows.filter((d) => d.applicationStatus === "approved");
  const links = (linkRows ?? [])
    .filter((l) => l.state === "active")
    .map((l) => ({ clinic: l.clinic.reference, doctor: l.doctor.reference }));
  const city = new Map(clinics.map((c) => [c.reference, c.city]));
  const speciality = new Map(doctors.map((d) => [d.reference, d.speciality]));
  return {
    clinics: clinics
      .map((c) => ({
        value: c.reference,
        label: c.name,
        note: c.city,
        cities: uniq([key(c.city)]),
        // A clinic is "for" the specialities of the doctors who work there.
        specialities: uniq(
          links
            .filter((l) => l.clinic === c.reference)
            .map((l) => key(speciality.get(l.doctor) ?? null)),
        ),
      }))
      .sort(byLabel),
    doctors: doctors
      .map((d) => ({
        value: d.reference,
        label: d.name,
        note: d.speciality,
        cities: uniq(
          links.filter((l) => l.doctor === d.reference).map((l) => key(city.get(l.clinic) ?? null)),
        ),
        specialities: uniq([key(d.speciality)]),
      }))
      .sort(byLabel),
    cities: words(clinics.map((c) => c.city)),
    specialities: words(doctors.map((d) => d.speciality)),
    links: linkRows && linkRows.length < LIST_CAP ? links : null,
    capped: { clinics: clinicRows.length >= LIST_CAP, doctors: doctorRows.length >= LIST_CAP },
  };
}

/** How many clinics and doctors the choices reach today; null when that is not known. */
export function offerReach(
  targets: OfferTargets,
  chosen: Record<TargetKey, string[]>,
): { clinics: number; doctors: number } | null {
  if (!targets.links || targets.capped.clinics || targets.capped.doctors) return null;
  const allowed = (options: TargetOption[], refs: string[], word: TargetKey, words: string[]) =>
    new Set(
      options
        .filter((o) => refs.length === 0 || refs.includes(o.value))
        .filter(
          (o) => words.length === 0 || o[word as "cities"].some((w) => words.map(key).includes(w)),
        )
        .map((o) => o.value),
    );
  const clinics = allowed(targets.clinics, chosen.clinics, "cities", chosen.cities);
  const doctors = allowed(targets.doctors, chosen.doctors, "specialities", chosen.specialities);
  const pairs = targets.links.filter((l) => clinics.has(l.clinic) && doctors.has(l.doctor));
  return {
    clinics: new Set(pairs.map((p) => p.clinic)).size,
    doctors: new Set(pairs.map((p) => p.doctor)).size,
  };
}
