import type { ReactNode } from "react";
import { Clock3, DoorClosed } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { clockDate, TIME_FORMAT, weekdayOf, type OpenState } from "./time";

/** The page's card surface (tokens shared with the partner pages). */
export const cardClass = "rounded-card border border-line bg-panel shadow-card";

const chip =
  "inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] leading-[18px] font-semibold";

export function InfoChip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn(chip, "bg-page font-medium text-body", className)}>{children}</span>;
}

/** "9:00 AM" for an "HH:MM", in the reader's language, always 12-hour IST. */
export function useClock(): (time: string) => string {
  const format = useFormatter();
  return (time) => format.dateTime(clockDate(time), TIME_FORMAT);
}

/** "Today", "Tomorrow", else the weekday. */
export function useDayName(): (date: string, offset: number) => string {
  const t = useTranslations("directory");
  return (date, offset) =>
    offset === 0
      ? t("clinic.today")
      : offset === 1
        ? t("clinic.tomorrow")
        : t(`days.${weekdayOf(date)}`);
}

/** Open or closed now, as an icon and words (never colour alone). Nothing when the hours are not listed. */
export function OpenChip({ state, className }: { state: OpenState; className?: string }) {
  const t = useTranslations("directory");
  const clock = useClock();
  const dayName = useDayName();
  if (state.kind === "unknown") return null;
  if (state.kind === "closed")
    return (
      <span className={cn(chip, "bg-page text-body", className)}>
        <DoorClosed aria-hidden="true" className="size-4 shrink-0" />
        {state.opensAt
          ? state.opensAt.offset === 0
            ? t("clinic.opensToday", { time: clock(state.opensAt.time) })
            : state.opensAt.offset === 1
              ? t("clinic.opensTomorrow", { time: clock(state.opensAt.time) })
              : t("clinic.opensNext", {
                  day: dayName(state.opensAt.date, state.opensAt.offset),
                  time: clock(state.opensAt.time),
                })
          : t("closedNow")}
      </span>
    );
  if (state.kind === "closing_soon")
    return (
      <span className={cn(chip, "bg-tint-amber text-warning-ink", className)}>
        <Clock3 aria-hidden="true" className="size-4 shrink-0" />
        {state.closesAt ? t("clinic.closesSoon", { time: clock(state.closesAt) }) : t("openNow")}
      </span>
    );
  return (
    <span className={cn(chip, "bg-tint-teal text-green-ink", className)}>
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-teal" />
      {state.closesAt ? t("clinic.openUntil", { time: clock(state.closesAt) }) : t("openNow")}
    </span>
  );
}
