"use client";

import { useId, useState } from "react";
import { ArrowRight, ChevronDown, Info, Phone } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, cn, RegisteredBadge, VerifiedBadge } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import type { CardDoctor } from "./card";
import { cardClass, useClock, useDayName } from "./chips";
import { DayDots } from "./day-dots";
import { DoctorAvatar } from "./doctor-avatar";
import { HoursTable } from "./hours-table";
import type { Weekday } from "./time";

/**
 * One doctor at a clinic (docs/specs/patient-ui-p1-clinic-and-booking.md §6). Renders only: which action shows was
 * decided in card.ts from the database's facts. The name is shown exactly as registered.
 */
export function ClinicDoctorCard({
  doctor: d,
  clinicReference,
  tel,
  today,
}: {
  doctor: CardDoctor;
  clinicReference: string;
  tel: string | null;
  today: Weekday;
}) {
  const t = useTranslations("directory");
  const format = useFormatter();
  const clock = useClock();
  const dayName = useDayName();
  const [open, setOpen] = useState(false);
  const id = useId();
  const profile = `/doctors/${d.reference}`;
  const facts = [
    d.speciality,
    d.qualifications,
    d.years === null ? null : t("experience", { years: d.years }),
  ].filter((x): x is string => !!x);
  const why =
    d.action === "booking_closed"
      ? t("clinic.notOpen")
      : d.action === "not_taking"
        ? t("clinic.notTaking")
        : d.action === "clinic_closed"
          ? t("clinic.closedForNow")
          : null;
  const label = "text-[13px] leading-[18px] text-body";
  const value = "text-[15px] leading-6 font-semibold text-ink tabular-nums md:text-base";

  return (
    <article aria-labelledby={`${id}-name`} className={cn(cardClass, "p-3.5 md:p-5")}>
      <div className="flex items-center gap-3 md:gap-4">
        <DoctorAvatar name={d.name} className="size-14 text-base" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-x-2 md:items-center">
            <h3
              id={`${id}-name`}
              className="min-w-0 text-[15px] leading-6 font-semibold break-words md:text-base"
            >
              <Link href={profile} className="text-ink underline-offset-4 hover:underline">
                {d.name}
              </Link>
            </h3>
            {d.verified ? (
              <VerifiedBadge compact className="shrink-0 px-1.5" />
            ) : (
              <RegisteredBadge compact className="shrink-0" />
            )}
          </div>
          {facts.length > 0 && (
            <p className="mt-0.5 text-sm leading-5 text-body md:text-[15px] md:leading-6">
              {facts.join(" · ")}
            </p>
          )}
          {d.languages.length > 0 && (
            <p className={label}>{t("languages", { list: d.languages.join(", ") })}</p>
          )}
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5 rounded-xl bg-page px-3 py-2.5 md:mt-4 md:grid-cols-[1fr_1.4fr_auto] md:gap-5 md:px-4">
        <div>
          <dt className={label}>{t("clinic.feePerVisit")}</dt>
          <dd className="mt-0.5">
            {d.feePaise === null ? (
              <span className="text-body">{t("clinic.feeNotListed")}</span>
            ) : (
              <>
                <span className={value}>
                  {format.number(d.feePaise / 100, {
                    style: "currency",
                    currency: "INR",
                    maximumFractionDigits: 0,
                  })}
                </span>
                <span className={cn(label, "block")}>{t("clinic.payAtClinic")}</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className={label}>{t("clinic.usualTimings")}</dt>
          <dd className="mt-0.5">
            {d.next ? (
              <>
                <span className={cn(value, "block")}>{dayName(d.next.date, d.next.offset)}</span>
                <span className="text-sm leading-5 text-ink tabular-nums md:text-[15px]">
                  {t("clinic.range", {
                    from: clock(d.next.interval[0]),
                    to: clock(d.next.interval[1]),
                  })}
                </span>
              </>
            ) : (
              <span className="text-body">
                {d.week ? t("clinic.noneThisWeek") : t("places.noTimings")}
              </span>
            )}
          </dd>
        </div>
        {d.week && (
          <div className="col-span-2 flex items-center justify-between gap-3 border-t border-line pt-2.5 md:col-span-1 md:block md:border-0 md:pt-0">
            <dt className={label}>{t("clinic.days")}</dt>
            <dd className="md:mt-1">
              <DayDots week={d.week} />
            </dd>
          </div>
        )}
      </dl>

      {why && (
        <p className="mt-3 flex items-start gap-1.5 text-sm leading-5 text-body">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {why}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 md:mt-4 md:flex-row md:flex-wrap md:items-center">
        {d.action === "book" && (
          <Button asChild className="w-full md:w-auto">
            <Link href={`/book/${clinicReference}/${d.reference}`}>
              {t("places.book")}
              <span className="sr-only">: {d.name}</span>
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        )}
        {why && tel && (
          <Button asChild variant="outline" className="w-full md:w-auto">
            <a href={tel}>
              <Phone aria-hidden="true" />
              {t("clinic.callToBook")}
            </a>
          </Button>
        )}
        <div className="flex flex-wrap gap-2 md:flex-1 md:items-center">
          <Button asChild variant="ghost" className="flex-1 border border-line md:flex-none">
            <Link href={profile}>
              {t("home.viewProfile")}
              <span className="sr-only">: {d.name}</span>
            </Link>
          </Button>
          {d.week && (
            <Button
              variant="link"
              aria-expanded={open}
              aria-controls={`${id}-week`}
              onClick={() => setOpen((v) => !v)}
              className="flex-1 px-2 md:ml-auto md:flex-none"
            >
              {open ? t("clinic.hideTimings") : t("clinic.fullTimings")}
              <span className="sr-only">: {d.name}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn("motion-safe:transition-transform", open && "rotate-180")}
              />
            </Button>
          )}
        </div>
      </div>

      {d.week && (
        <div id={`${id}-week`} hidden={!open} className="mt-3 border-t border-line pt-3">
          <HoursTable week={d.week} today={today} emptyLabel={t("clinic.notHere")} />
          <p className="mt-2 px-2.5 text-[13px] leading-[18px] text-body">
            {t("clinic.usualNote")}
          </p>
        </div>
      )}
    </article>
  );
}
