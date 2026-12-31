import { DOCTOR_YEAR_MIN } from "@acurexpress/core";
import type { DoctorEntry } from "./data";

/**
 * DP1 (docs/specs/doctor-dp1-profile-details.md): form values for education (degree, institution) and experience
 * (role, place) entries. The database checks everything again; this only gives early, specific messages.
 */
export type EntryKind = "education" | "experience";
export interface EntryValues {
  title: string;
  place: string;
  start: string;
  end: string;
  /** Experience only: "I work here now" (no end year). */
  current: boolean;
}
export type EntryError = "title" | "place" | "year" | "endBeforeStart" | "wording";

export const emptyEntry = (): EntryValues => ({
  title: "",
  place: "",
  start: "",
  end: "",
  current: false,
});

export function toEntryValues(entries: DoctorEntry[], kind: EntryKind): EntryValues[] {
  return entries.map((e) => ({
    title: e.title,
    place: e.place,
    start: e.startYear === null ? "" : String(e.startYear),
    end: e.endYear === null ? "" : String(e.endYear),
    current: kind === "experience" && e.endYear === null,
  }));
}

/** Errors by field key, for example "experience.0.start". */
export function checkEntries(
  kind: EntryKind,
  entries: EntryValues[],
  thisYear: number,
): Record<string, EntryError> {
  const out: Record<string, EntryError> = {};
  const yearOk = (v: string) =>
    /^\d{4}$/.test(v) && Number(v) >= DOCTOR_YEAR_MIN && Number(v) <= thisYear;
  entries.forEach((e, i) => {
    const at = (field: string) => `${kind}.${i}.${field}`;
    const text = (field: "title" | "place", max: number) => {
      const v = e[field].trim();
      if (v.length < 2 || v.length > max) out[at(field)] = field;
      else if (/verified|a-?curexpress|\bhcq\b|https?:|www\.|(\d[\s.-]*){5}/i.test(v))
        out[at(field)] = "wording";
    };
    text("title", kind === "education" ? 120 : 80);
    text("place", 120);
    const start = e.start.trim();
    const end = e.current ? "" : e.end.trim();
    if (kind === "experience" ? !yearOk(start) : start !== "" && !yearOk(start))
      out[at("start")] = "year";
    if (!e.current && !yearOk(end)) out[at("end")] = "year";
    else if (end && yearOk(start) && Number(end) < Number(start)) out[at("end")] = "endBeforeStart";
  });
  return out;
}

export function entryYears(e: EntryValues): { startYear: number | null; endYear: number | null } {
  return {
    startYear: e.start.trim() ? Number(e.start.trim()) : null,
    endYear: !e.current && e.end.trim() ? Number(e.end.trim()) : null,
  };
}
