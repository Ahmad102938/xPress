import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { useClock } from "./chips";
import { minutesOf, WEEKDAYS, type Interval, type Week, type Weekday } from "./time";

/** "9:00 AM – 1:00 PM", one line per stretch; a day open around the clock says so. */
export function Ranges({ intervals }: { intervals: Interval[] }) {
  const t = useTranslations("directory.clinic");
  const clock = useClock();
  return intervals.map(([from, to]) => (
    <span key={from} className="block whitespace-nowrap">
      {minutesOf(from) === 0 && minutesOf(to) === 1440
        ? t("allDay")
        : t("range", { from: clock(from), to: clock(to) })}
    </span>
  ));
}

/** Seven rows, Monday to Sunday, today marked with a word as well as a tint. */
export function HoursTable({
  week,
  today,
  emptyLabel,
  className,
}: {
  week: Week | null;
  today: Weekday;
  /** What a day without times reads: "Closed" for a clinic, a dash phrase for a doctor. */
  emptyLabel: string;
  className?: string;
}) {
  const t = useTranslations("directory");
  return (
    <dl
      className={cn("grid text-sm leading-5 tabular-nums md:text-[15px] md:leading-6", className)}
    >
      {WEEKDAYS.map((d) => {
        const intervals = week?.[d] ?? [];
        const isToday = d === today;
        return (
          <div
            key={d}
            data-today={isToday || undefined}
            className={cn(
              "flex items-start justify-between gap-3 rounded-lg px-2.5 py-1.5",
              isToday && "bg-tint-blue font-semibold",
            )}
          >
            <dt className={cn("flex items-center gap-2", isToday ? "text-deep-blue" : "text-body")}>
              {t(`days.${d}`)}
              {isToday && (
                <span className="rounded-full bg-panel px-2 text-[13px] leading-5 font-semibold text-brand-blue">
                  {t("clinic.today")}
                </span>
              )}
            </dt>
            <dd className={cn("text-right", intervals.length ? "text-ink" : "text-body")}>
              {intervals.length ? <Ranges intervals={intervals} /> : emptyLabel}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
