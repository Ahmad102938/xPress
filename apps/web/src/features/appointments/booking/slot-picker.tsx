"use client";

import { Check, Moon, Sun, Sunrise, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { slotPeriods, type Period, type Slot, type SlotDay } from "./slots";

const IST = { timeZone: "Asia/Kolkata" } as const;
const ring =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-blue";

/**
 * Seven days as one radio group (UI-P1 §7): native radios, so the arrow keys move between days that have free times.
 * The count is the real number of free times; a day without any is disabled and says so.
 */
export function DayStrip({
  days,
  today,
  value,
  onChange,
}: {
  days: SlotDay[];
  /** Today's IST date, from the server. */
  today: string;
  value: string | null;
  onChange: (date: string) => void;
}) {
  const t = useTranslations("booking");
  const format = useFormatter();
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{t("days")}</legend>
      <div className="scroller -mx-4 gap-2 px-4 py-1 md:mx-0 md:grid md:grid-cols-7 md:px-0">
        {days.map(({ date, slots }) => {
          const noon = new Date(`${date}T12:00:00+05:30`);
          const on = value === date;
          const empty = slots.length === 0;
          return (
            <label
              key={date}
              className={cn(
                "relative flex min-h-[4.25rem] w-[4.875rem] shrink-0 flex-col items-center justify-center rounded-xl border px-1 text-center md:min-h-20 md:w-auto",
                ring,
                empty
                  ? "border-line bg-page text-body"
                  : on
                    ? "cursor-pointer border-brand-blue bg-brand-blue text-white"
                    : "cursor-pointer border-line bg-panel text-ink hover:border-brand-blue",
              )}
            >
              <input
                type="radio"
                name="day"
                value={date}
                checked={on}
                disabled={empty}
                onChange={() => onChange(date)}
                className="absolute inset-0 size-full cursor-[inherit] opacity-0"
              />
              <span className="text-[13px] leading-[18px]">
                {date === today ? t("today") : format.dateTime(noon, { weekday: "short", ...IST })}
              </span>
              <span className="text-[15px] font-semibold tabular-nums md:text-base">
                {format.dateTime(noon, { day: "numeric", month: "short", ...IST })}
              </span>
              <span
                className={cn(
                  "flex items-center gap-0.5 text-[13px] leading-[18px]",
                  !empty && !on && "text-green-ink",
                )}
              >
                {on && <Check aria-hidden="true" className="size-3.5" />}
                {empty ? t("noneThatDay") : t("slotCount", { count: slots.length })}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const ICON: Record<Period, LucideIcon> = { morning: Sunrise, afternoon: Sun, evening: Moon };

/** The day's free times in one radio group, under Morning, Afternoon and Evening. */
export function SlotGroups({
  slots,
  value,
  onChange,
}: {
  slots: Slot[];
  value: string | null;
  onChange: (startsAt: string) => void;
}) {
  const t = useTranslations("booking");
  const format = useFormatter();
  return (
    <fieldset className="grid min-w-0 gap-3.5 md:gap-5">
      <legend className="sr-only">{t("time")}</legend>
      {slotPeriods(slots).map((g) => {
        const Icon = ICON[g.period];
        return (
          <div key={g.period} role="group" aria-label={t(g.period)}>
            <p
              aria-hidden="true"
              className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-body md:mb-2 md:text-[15px]"
            >
              <Icon className="size-4 text-brand-blue" />
              {t(g.period)}
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2">
              {g.slots.map((s) => {
                const on = value === s.startsAt;
                return (
                  <label
                    key={s.startsAt}
                    className={cn(
                      "relative flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-[15px] font-semibold whitespace-nowrap tabular-nums",
                      ring,
                      on
                        ? "border-brand-blue bg-brand-blue text-white"
                        : "border-line bg-panel text-ink hover:border-brand-blue",
                    )}
                  >
                    <input
                      type="radio"
                      name="time"
                      value={s.startsAt}
                      checked={on}
                      onChange={() => onChange(s.startsAt)}
                      className="absolute inset-0 size-full cursor-pointer opacity-0"
                    />
                    {on && <Check aria-hidden="true" className="size-4 shrink-0" />}
                    {format.dateTime(new Date(s.startsAt), {
                      hour: "numeric",
                      minute: "2-digit",
                      hour12: true,
                      ...IST,
                    })}
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
