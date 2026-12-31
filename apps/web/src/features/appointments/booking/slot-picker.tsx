"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarX2, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { nextFree, slotDate, slotPeriods, type Slot, type SlotDay } from "./slots";

const IST = { timeZone: "Asia/Kolkata" } as const;
const ring =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-blue";
const chosen = "border-brand-blue bg-tint-blue text-brand-blue";
const WEEK = 7;
/** Times shown for each part of the day before "Show more times". */
const FEW = 6;

/** "3:30 PM", "Wed 30 Dec" and "Wed 30 Dec, 3:30 PM", in IST. */
export function useVisitWords() {
  const t = useTranslations("booking");
  const format = useFormatter();
  const time = (iso: string) =>
    format.dateTime(new Date(iso), {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      ...IST,
    });
  const part = (date: string, options: Record<string, "short" | "long" | "numeric">) =>
    format.dateTime(new Date(`${date}T12:00:00+05:30`), { ...options, ...IST });
  /** "30 Dec": the day first, as people here write it. */
  const date = (iso: string, size: "short" | "long" = "short") =>
    t("dayMonth", { day: part(iso, { day: "numeric" }), month: part(iso, { month: size }) });
  const day = (iso: string, size: "short" | "long" = "short") =>
    t("weekdayDate", { weekday: part(iso, { weekday: size }), date: date(iso, size) });
  const full = (iso: string) => t("dayAndTime", { day: day(slotDate(iso)), time: time(iso) });
  return { time, date, day, full };
}

/**
 * Seven days at a time as one radio group (UI-P1 §7, DP3 §5.1), never before today. Under the date: the number of free
 * times, or why there are none. Every day can be chosen, so the reason and the next free time are one press away.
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
  const pageOf = (date: string | null) =>
    Math.max(0, Math.floor(days.findIndex((d) => d.date === date) / WEEK));
  const [page, setPage] = useState(() => pageOf(value));
  // A day chosen elsewhere ("Next available") comes into view; paging alone never changes the choice.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setPage(pageOf(value));
  }
  const shown = days.slice(page * WEEK, (page + 1) * WEEK);
  const last = Math.ceil(days.length / WEEK) - 1;
  const noon = (date: string) => new Date(`${date}T12:00:00+05:30`);
  const words = useVisitWords();
  // Where seven days do not fit, the chosen one is brought into view.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current;
    const on = box?.querySelector("input:checked")?.parentElement;
    if (box && on && on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)
      box.scrollLeft = on.offsetLeft + on.offsetWidth - box.clientWidth;
    else if (box && on && on.offsetLeft < box.scrollLeft) box.scrollLeft = on.offsetLeft;
  }, [value, page]);
  const step = (by: number, label: string, Icon: typeof ChevronLeft, off: boolean) => (
    <button
      type="button"
      aria-label={label}
      // Stays focusable at either end, so the keyboard never loses its place.
      aria-disabled={off}
      onClick={() => !off && setPage(page + by)}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-md",
        off ? "text-line-strong" : "cursor-pointer text-ink hover:bg-tint-blue",
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
    </button>
  );
  return (
    <fieldset className="@container min-w-0">
      <legend className="sr-only">{t("days")}</legend>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink tabular-nums" aria-live="polite">
          {shown.length > 0 && `${words.date(shown[0]!.date)} – ${words.date(shown.at(-1)!.date)}`}
        </p>
        {last > 0 && (
          <div className="-mr-2 flex">
            {step(-1, t("earlier"), ChevronLeft, page === 0)}
            {step(1, t("later"), ChevronRight, page === last)}
          </div>
        )}
      </div>
      <div
        ref={strip}
        className="relative grid grid-cols-[repeat(7,minmax(2.75rem,1fr))] gap-0.5 overflow-x-auto p-0.5 @[21.75rem]:gap-1.5"
      >
        {shown.map(({ date, slots, state }) => {
          const on = value === date;
          const free = slots.length;
          const long = words.day(date, "long");
          const label =
            free > 0
              ? t("dayFree", { date: long, count: free })
              : state === "full"
                ? t("dayFull", { date: long })
                : state === "closed"
                  ? t("dayClosed", { date: long })
                  : state === "over"
                    ? t("dayOver", { date: long })
                    : t("dayNone", { date: long });
          return (
            <label
              key={date}
              className={cn(
                "relative flex min-h-[4.5rem] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border text-center",
                ring,
                on
                  ? chosen
                  : free > 0
                    ? "border-line bg-panel text-ink hover:border-brand-blue"
                    : "border-line bg-page text-body hover:border-brand-blue",
              )}
            >
              <input
                type="radio"
                name="day"
                value={date}
                checked={on}
                aria-label={date === today ? `${t("today")}, ${label}` : label}
                onChange={() => onChange(date)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <span aria-hidden="true" className="text-[13px] leading-4">
                {format.dateTime(noon(date), { weekday: "short", ...IST })}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "text-base leading-5 tabular-nums",
                  on ? "font-bold underline decoration-2 underline-offset-4" : "font-semibold",
                )}
              >
                {format.dateTime(noon(date), { day: "numeric", ...IST })}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "text-[13px] leading-4 tracking-tight tabular-nums",
                  free > 0 && "font-medium text-available",
                )}
              >
                {free > 0
                  ? free
                  : state === "full"
                    ? t("full")
                    : state === "closed"
                      ? t("closed")
                      : "–"}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The day's free times in one radio group, under Morning, Afternoon and Evening. Give it `key={day}`. */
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
  const words = useVisitWords();
  const groups = slotPeriods(slots);
  const at = value === null ? null : Date.parse(value);
  const isOn = (s: Slot) => Date.parse(s.startsAt) === at;
  // A time that is already chosen is never hidden.
  const [all, setAll] = useState(() => groups.some((g) => g.slots.findIndex(isOn) >= FEW));
  const list = useRef<HTMLFieldSetElement>(null);
  const focusNew = useRef(false);
  useEffect(() => {
    if (!all || !focusNew.current) return;
    focusNew.current = false;
    list.current?.querySelector<HTMLInputElement>("input[data-extra]")?.focus();
  }, [all]);
  return (
    <fieldset ref={list} className="grid min-w-0 gap-3 md:gap-4">
      <legend className="sr-only">{t("time")}</legend>
      {groups.map((g) => (
        <div key={g.period} role="group" aria-label={t(g.period)}>
          <p aria-hidden="true" className="mb-1.5 text-[13px] leading-5 font-semibold text-body">
            {t(g.period)}
          </p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
            {(all ? g.slots : g.slots.slice(0, FEW)).map((s, i) => {
              const on = isOn(s);
              return (
                <label
                  key={s.startsAt}
                  className={cn(
                    "relative flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border px-1 text-sm font-semibold whitespace-nowrap tabular-nums",
                    ring,
                    on ? chosen : "border-line bg-panel text-ink hover:border-brand-blue",
                  )}
                >
                  <input
                    type="radio"
                    name="time"
                    value={s.startsAt}
                    checked={on}
                    data-extra={i >= FEW ? "" : undefined}
                    onChange={() => onChange(s.startsAt)}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                  {on && <Check aria-hidden="true" className="size-4 shrink-0" />}
                  {words.time(s.startsAt)}
                </label>
              );
            })}
          </div>
        </div>
      ))}
      {!all && groups.some((g) => g.slots.length > FEW) && (
        <button
          type="button"
          onClick={() => {
            focusNew.current = true;
            setAll(true);
          }}
          className="inline-flex min-h-11 cursor-pointer items-center justify-self-start text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {t("showMore")}
        </button>
      )}
    </fieldset>
  );
}

/** A day without free times: what that means, and the next time that is free. */
function NoTimes({
  day,
  next,
  clinic,
  onNext,
}: {
  day: SlotDay;
  next: Slot | null;
  clinic: string;
  onNext: (slot: Slot) => void;
}) {
  const t = useTranslations("booking");
  const words = useVisitWords();
  return (
    <div
      role="status"
      className="grid justify-items-center gap-2 rounded-card border border-line bg-tint-blue-soft p-4 text-center"
    >
      <CalendarX2 aria-hidden="true" className="size-7 text-body" />
      <p className="font-semibold text-ink">{t("noTimesTitle", { date: words.day(day.date) })}</p>
      <p className="text-sm text-body">
        {day.state === "full"
          ? t("noTimesFull", { clinic })
          : day.state === "closed"
            ? t("noTimesClosed", { clinic })
            : day.state === "over"
              ? t("noTimesOver", { clinic })
              : t("noTimesThatDay")}
      </p>
      {next && (
        <Button
          type="button"
          className="h-auto min-h-11 w-full py-2 whitespace-normal"
          onClick={() => onNext(next)}
        >
          {t("nextAvailable", { when: words.full(next.startsAt) })}
        </Button>
      )}
    </div>
  );
}

/** The day strip with that day's times, or the way to the next free one. The doctor page and /book both use it. */
export function VisitTimes({
  days,
  today,
  day,
  startsAt,
  clinic,
  onDay,
  onTime,
}: {
  days: SlotDay[];
  today: string;
  day: string | null;
  startsAt: string | null;
  /** The clinic's name, for the reason a day has no times. */
  clinic: string;
  onDay: (date: string) => void;
  onTime: (startsAt: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const focusChosen = useRef(false);
  useEffect(() => {
    if (!focusChosen.current) return;
    focusChosen.current = false;
    box.current?.querySelector<HTMLInputElement>('input[name="time"]:checked')?.focus();
  });
  const current = days.find((d) => d.date === day);
  return (
    <div ref={box} className="grid min-w-0 gap-3 md:gap-4">
      <DayStrip days={days} today={today} value={day} onChange={onDay} />
      {current && current.slots.length > 0 ? (
        <SlotGroups key={day} slots={current.slots} value={startsAt} onChange={onTime} />
      ) : (
        current && (
          <NoTimes
            day={current}
            next={nextFree(days, day)}
            clinic={clinic}
            onNext={(slot) => {
              focusChosen.current = true;
              onDay(slotDate(slot.startsAt));
              onTime(slot.startsAt);
            }}
          />
        )
      )}
    </div>
  );
}
