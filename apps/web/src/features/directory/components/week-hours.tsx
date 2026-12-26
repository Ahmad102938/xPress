import { useTranslations } from "next-intl";

const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

/**
 * BP0a B9.1: a listing's weekly hours as one column, Monday to Sunday (1 = Monday), so the days read in order
 * on every width. A day without intervals reads "Closed".
 */
export function WeekHours({
  hours,
}: {
  hours: Partial<Record<string, [string, string][]>> | null;
}) {
  const t = useTranslations("directory");
  return (
    <dl className="mt-2 max-w-md text-sm">
      {DAYS.map((d) => {
        const intervals = (hours ?? {})[d] ?? [];
        return (
          <div key={d} className="flex justify-between gap-3 border-b border-line py-1">
            <dt className="text-body">{t(`days.${d}`)}</dt>
            <dd className="text-ink">
              {intervals.length === 0
                ? t("closedDay")
                : intervals.map(([a, b]) => `${a}-${b}`).join(", ")}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
