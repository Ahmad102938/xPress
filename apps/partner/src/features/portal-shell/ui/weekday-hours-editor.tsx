"use client";

import { Copy, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { WeekdayHours } from "@/portal/data";
import { buttonClass } from "./card";
import { Switch } from "./fields";
import { copyMondayToWeekdays, hoursProblem } from "./hours";
import { TimePicker } from "./time-picker";

/** Seven rows: Open switch, From, To, breaks; "Copy Monday hours to all weekdays". Times are IST. */

/** Phone: both pickers share the row; from 640px they keep their natural width. */
const PICKER = "min-w-0 flex-1 pr-1 pl-2.5 sm:min-w-[7.5rem] sm:flex-none sm:pr-8 sm:pl-3";

export function WeekdayHoursEditor({
  value,
  onChange,
  showErrors,
  idBase,
  maxIntervals,
  midnightLabel,
}: {
  value: WeekdayHours[];
  onChange: (next: WeekdayHours[]) => void;
  showErrors: boolean;
  idBase: string;
  /** P1 real shops: the database limit on intervals per day (enables the two extra checks). */
  maxIntervals?: number;
  /** P1 real shops: offer 24:00 as a closing time with this label. */
  midnightLabel?: string;
}) {
  const t = useTranslations("portal.hours");
  const set = (day: number, patch: Partial<WeekdayHours>) =>
    onChange(value.map((d) => (d.day === day ? { ...d, ...patch } : d)));
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-body">{t("ist")}</p>
        <button
          type="button"
          onClick={() => onChange(copyMondayToWeekdays(value))}
          className={buttonClass.secondary}
        >
          <Copy aria-hidden="true" className="size-4" />
          {t("copyMonday")}
        </button>
      </div>
      <ul className="mt-3 divide-y divide-line">
        {value.map((d) => {
          const problem = showErrors ? hoursProblem(d, { maxIntervals }) : null;
          const dayId = `${idBase}-day-${d.day}`;
          const errId = `${dayId}-err`;
          return (
            <li key={d.day} className="py-2 md:py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex w-36 items-center gap-2">
                  <Switch
                    checked={d.open}
                    onChange={(open) => set(d.day, { open })}
                    labelledBy={`${dayId}-name`}
                  />
                  <div>
                    <p
                      id={`${dayId}-name`}
                      className={cn("font-semibold", d.open ? "text-ink" : "text-body")}
                    >
                      {t(`days.${d.day}` as never)}
                    </p>
                    <p className={cn("text-xs", d.open ? "text-green-ink" : "text-body")}>
                      {d.open ? t("open") : t("closed")}
                    </p>
                  </div>
                </div>
                {d.open ? (
                  <div className="contents sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-1">
                    <div className="order-3 flex w-full min-w-0 items-center gap-2 sm:order-none sm:w-auto">
                      <span className="text-sm text-body max-[375px]:hidden" aria-hidden="true">
                        {t("from")}
                      </span>
                      <TimePicker
                        label={`${t(`days.${d.day}` as never)}: ${t("from")}`}
                        value={d.from}
                        onChange={(from) => set(d.day, { from })}
                        invalid={!!problem}
                        describedBy={problem ? errId : undefined}
                        className={PICKER}
                      />
                      <span className="text-sm text-body" aria-hidden="true">
                        {t("to")}
                      </span>
                      <TimePicker
                        label={`${t(`days.${d.day}` as never)}: ${t("to")}`}
                        value={d.to}
                        onChange={(to) => set(d.day, { to })}
                        invalid={!!problem}
                        describedBy={problem ? errId : undefined}
                        className={PICKER}
                        midnightLabel={midnightLabel}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        set(d.day, { breaks: [...d.breaks, { from: "13:00", to: "13:30" }] })
                      }
                      className={cn(buttonClass.link, "order-2 ml-auto sm:order-none sm:ml-0")}
                    >
                      <Plus aria-hidden="true" className="size-4" />
                      {t("addBreak")}
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-body italic">{t("closedAllDay")}</p>
                )}
              </div>
              {d.open &&
                d.breaks.map((b, i) => (
                  <div
                    key={i}
                    className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 pl-0 sm:pl-[9.75rem]"
                  >
                    <span className="-order-2 w-[calc(100%-3.25rem)] text-sm font-medium text-body sm:w-auto">
                      {t("break")}
                    </span>
                    <TimePicker
                      label={`${t(`days.${d.day}` as never)}: ${t("breakFrom")}`}
                      value={b.from}
                      className={PICKER}
                      onChange={(from) =>
                        set(d.day, {
                          breaks: d.breaks.map((x, j) => (j === i ? { ...x, from } : x)),
                        })
                      }
                    />
                    <span aria-hidden="true" className="text-body">
                      –
                    </span>
                    <TimePicker
                      label={`${t(`days.${d.day}` as never)}: ${t("breakTo")}`}
                      value={b.to}
                      className={PICKER}
                      onChange={(to) =>
                        set(d.day, { breaks: d.breaks.map((x, j) => (j === i ? { ...x, to } : x)) })
                      }
                    />
                    <button
                      type="button"
                      aria-label={t("removeBreak")}
                      onClick={() => set(d.day, { breaks: d.breaks.filter((_, j) => j !== i) })}
                      className="-order-1 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-body hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none sm:order-none"
                    >
                      <X aria-hidden="true" className="size-5" />
                    </button>
                  </div>
                ))}
              {problem && (
                <p id={errId} className="mt-2 text-sm font-medium text-error">
                  {t(`problems.${problem}`)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
