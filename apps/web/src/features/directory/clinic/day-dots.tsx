import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { WEEKDAYS, type Week } from "./time";

/** The week at a glance: a filled dot is a day with timings. Screen readers hear the days by name. */
export function DayDots({ week, className }: { week: Week | null; className?: string }) {
  const t = useTranslations("directory");
  const on = WEEKDAYS.filter((d) => (week?.[d] ?? []).length > 0);
  return (
    <span
      role="img"
      aria-label={
        on.length === 7
          ? t("clinic.everyDay")
          : on.length === 0
            ? t("places.noTimings")
            : t("clinic.daysOn", { days: on.map((d) => t(`days.${d}`)).join(", ") })
      }
      className={cn("flex gap-0.5 min-[360px]:gap-1", className)}
    >
      {WEEKDAYS.map((d) => (
        <span
          key={d}
          aria-hidden="true"
          data-on={on.includes(d)}
          className={cn(
            "flex size-6 items-center justify-center rounded-full text-[11px] leading-none font-semibold",
            on.includes(d)
              ? "bg-brand-blue text-white"
              : "border border-dashed border-line-strong bg-panel font-medium text-body",
          )}
        >
          {t(`clinic.dayShort.${d}`)}
        </span>
      ))}
    </span>
  );
}
