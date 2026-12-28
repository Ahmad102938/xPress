"use client";

import { useState } from "react";
import { ChevronDown, Clock3 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { cardClass, OpenChip, useClock } from "./chips";
import { HoursTable } from "./hours-table";
import type { ClinicSchedule, OpenState, Weekday } from "./time";

/** Opening hours in 12-hour IST. On phones the week folds away under today's status; from md it is always open. */
export function HoursCard({
  schedule,
  state,
  today,
}: {
  schedule: ClinicSchedule;
  state: OpenState;
  today: Weekday;
}) {
  const t = useTranslations("directory");
  const format = useFormatter();
  const clock = useClock();
  const [open, setOpen] = useState(false);
  const date = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00+05:30`), { dateStyle: "medium" });
  const special = schedule.special_days ?? [];
  return (
    <section aria-labelledby="hours-title" className={cn(cardClass, "p-3.5 md:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2
          id="hours-title"
          className="flex items-center gap-2 text-[17px] leading-6 font-bold text-ink md:text-xl md:leading-7 lg:text-lg"
        >
          <Clock3 aria-hidden="true" className="size-5 text-brand-blue" />
          {t("hoursTitle")}
        </h2>
        {state.kind !== "unknown" && (
          <Button
            variant="link"
            aria-expanded={open}
            aria-controls="hours-week"
            onClick={() => setOpen((v) => !v)}
            className="-my-2 px-0 md:hidden"
          >
            {open ? t("clinic.hideWeek") : t("clinic.showWeek")}
            <ChevronDown
              aria-hidden="true"
              className={cn("motion-safe:transition-transform", open && "rotate-180")}
            />
          </Button>
        )}
      </div>
      {state.kind === "unknown" ? (
        <p className="mt-2 text-sm leading-5 text-body md:text-[15px] md:leading-6">
          {t("clinicTimings")}
        </p>
      ) : (
        <>
          <OpenChip state={state} className="mt-2 md:mt-3" />
          <div id="hours-week" className={cn("mt-3", !open && "max-md:hidden")}>
            <HoursTable
              week={schedule.hours ?? null}
              today={today}
              emptyLabel={t("closedDay")}
              className="-mx-2.5"
            />
            {special.length > 0 && (
              <ul className="mt-3 grid gap-1 border-t border-line pt-3 text-[13px] leading-[18px] text-body">
                {special.map((s) => (
                  <li key={s.on_date}>
                    {s.closed
                      ? t("specialClosed", { date: date(s.on_date), label: s.label })
                      : t("specialOpen", {
                          date: date(s.on_date),
                          label: s.label,
                          hours: s.intervals
                            .map(([a, b]) => t("clinic.range", { from: clock(a), to: clock(b) }))
                            .join(", "),
                        })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
