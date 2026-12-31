import { useTranslations } from "next-intl";
import type { DoctorEntry } from "./data";
import type { EntryKind } from "./entries";

/** DP1: education or experience entries as text: "MBBS, Test College, 2004 to 2009". */
export function EntrySummary({ entries, kind }: { entries: DoctorEntry[]; kind: EntryKind }) {
  const t = useTranslations("portal.doctorEntries");
  const years = (e: DoctorEntry) =>
    e.endYear === null
      ? kind === "experience" && e.startYear !== null
        ? t("yearsPresent", { start: String(e.startYear) })
        : null
      : e.startYear === null
        ? String(e.endYear)
        : t("years", { start: String(e.startYear), end: String(e.endYear) });
  return (
    <ul className="mt-1 grid gap-1">
      {entries.map((e, i) => (
        <li key={i} className="[overflow-wrap:anywhere]">
          {[e.title, e.place, years(e)].filter(Boolean).join(", ")}
        </li>
      ))}
    </ul>
  );
}
