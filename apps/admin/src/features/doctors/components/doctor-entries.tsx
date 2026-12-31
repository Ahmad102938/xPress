import { useTranslations } from "next-intl";
import type { DoctorEntry } from "../data";

/** DP1: education or experience entries as lines: "MBBS, Test College, 2004 to 2009". */
export function DoctorEntries({ entries }: { entries: DoctorEntry[] }) {
  const t = useTranslations("doctors.entries");
  if (entries.length === 0) return <>—</>;
  const years = (e: DoctorEntry) =>
    e.endYear === null
      ? e.startYear === null
        ? null
        : t("present", { start: String(e.startYear) })
      : e.startYear === null
        ? String(e.endYear)
        : t("years", { start: String(e.startYear), end: String(e.endYear) });
  return (
    <ul className="grid gap-1">
      {entries.map((e, i) => (
        <li key={i}>{[e.title, e.place, years(e)].filter(Boolean).join(", ")}</li>
      ))}
    </ul>
  );
}
