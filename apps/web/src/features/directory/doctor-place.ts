import type { DirectoryRow } from "@acurexpress/db/directory";

type DoctorRow = Extract<DirectoryRow, { type: "doctor" }>;
type Key = "alsoOnline" | "location.online" | "location.clinics" | "location.registered";
type T = (key: Key, values?: Record<string, string>) => string;

/**
 * BP0a B2 (Q-D3): where patients see a doctor. The database decides (`location`): the cities of their live, listed
 * clinics, else the registered address, or online only. Rows from a database without the key keep the old wording.
 * `t` is the "directory" translator. Returns the text and whether it is the online-only case (for the icon).
 */
export function doctorPlace(row: DoctorRow, t: T): { text: string; online: boolean } {
  const alsoOnline = row.consult_mode === "both" ? ` · ${t("alsoOnline")}` : "";
  if (row.location === "online" || (!row.location && row.online_only))
    return { text: t("location.online"), online: true };
  if (row.location === "clinics" && row.clinic_cities && row.clinic_cities.length > 0)
    return {
      text: t("location.clinics", { cities: row.clinic_cities.join(", ") }) + alsoOnline,
      online: false,
    };
  if (row.location === "registered" && row.city)
    return { text: t("location.registered", { city: row.city }) + alsoOnline, online: false };
  return { text: (row.city ?? "") + (row.city ? alsoOnline : ""), online: false };
}
