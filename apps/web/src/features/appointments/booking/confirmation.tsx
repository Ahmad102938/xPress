"use client";

import { useEffect, useRef } from "react";
import {
  CalendarDays,
  Check,
  ExternalLink,
  IndianRupee,
  Info,
  MapPin,
  Navigation,
  Phone,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";
import { ProfileLink } from "@/features/directory/components/profile-link";
import { directionsUrl, formatPhone, telHref } from "@/features/directory/links";
import { PriceLines } from "@/features/offers/price-lines";
import { Link } from "@/i18n/navigation";
import type { PatientAppointmentDetail } from "../data";
import { CopyReference } from "../detail-client";
import { StatusBadge } from "../status-badge";
import { useRupees, useVisitTime, VisitRows } from "./visit-summary";

/**
 * UI-P1 §8: the booked (or moved) visit, as the database has it. Phone and instructions come from the clinic's public
 * listing and are left out when it has none. Money is paid at the clinic, so nothing here says "paid".
 */
export function Confirmation({
  visit,
  phone,
  instructions,
}: {
  visit: PatientAppointmentDetail;
  phone: string | undefined;
  instructions: string | undefined;
}) {
  const t = useTranslations("booking");
  const tVisit = useTranslations("appointments");
  const when = useVisitTime();
  const fee = useRupees()(visit.toPayPaise);
  const hindi = useLocale() === "hi";
  const heading = useRef<HTMLHeadingElement>(null);
  // Arriving from the form, the pressed button is gone: start reading here.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const moved = visit.history[0]?.event === "rescheduled";
  const maps = directionsUrl({ ...visit.directions, address: visit.clinic.address });
  const tel = telHref(phone);
  return (
    <article aria-labelledby="booking-confirmed" className="mx-auto grid max-w-3xl gap-4">
      <section className={cn(cardClass, "overflow-hidden")}>
        <div className="flex items-center gap-4 bg-tint-teal px-4 py-3.5 md:px-6 md:py-5">
          <span
            aria-hidden="true"
            className="grid size-12 shrink-0 place-items-center rounded-full bg-green-ink text-white"
          >
            <Check className="size-6" strokeWidth={3} />
          </span>
          <h1
            ref={heading}
            id="booking-confirmed"
            tabIndex={-1}
            className="text-xl leading-8 font-bold text-balance text-ink outline-none md:text-[28px] md:leading-9"
          >
            {moved ? t("moved") : t("booked")}
          </h1>
        </div>
        <div className="grid gap-3.5 p-4 md:gap-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 md:pb-4">
            <div className="-ml-2">
              <p className="px-2 text-[13px] leading-[18px] text-body">{t("reference")}</p>
              <CopyReference reference={visit.reference} />
            </div>
            <StatusBadge kind="confirmed" text={tVisit("status.confirmed")} />
          </div>
          <VisitRows
            className="md:grid-cols-2 md:gap-x-8"
            rows={[
              {
                Icon: CalendarDays,
                label: t("time"),
                value: t("whenIst", { when: when(visit.startsAt) }),
              },
              { Icon: UserRound, label: t("patient"), value: visit.patientName },
              {
                Icon: Stethoscope,
                label: t("doctor"),
                value: (
                  <ProfileLink type="doctor" reference={visit.doctor.reference}>
                    {visit.doctor.name}
                  </ProfileLink>
                ),
                ...(visit.doctor.speciality ? { note: visit.doctor.speciality } : {}),
              },
              {
                Icon: MapPin,
                label: t("clinic"),
                value: (
                  <ProfileLink type="clinic" reference={visit.clinic.reference}>
                    {visit.clinic.name}
                  </ProfileLink>
                ),
                note: visit.clinic.address,
              },
            ]}
          />
          {visit.discountPaise > 0 && (
            <PriceLines
              feePaise={visit.feePaise}
              discountPaise={visit.discountPaise}
              title={visit.offer && (hindi ? visit.offer.titleHi : visit.offer.titleEn)}
              last={null}
            />
          )}
          <p className="flex items-center gap-2.5 rounded-lg bg-tint-blue px-3.5 py-3 font-semibold text-ink">
            <IndianRupee aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
            {t("payPanel", { fee })}
          </p>
          {instructions && (
            <div className="flex items-start gap-2.5">
              <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-blue" />
              <div className="min-w-0">
                <h2 className="font-semibold text-ink">{t("instructions")}</h2>
                <p className="break-words whitespace-pre-line text-body">{instructions}</p>
              </div>
            </div>
          )}
          <div className="grid gap-2 border-t border-line pt-3.5 sm:flex sm:flex-wrap md:pt-5">
            <Button asChild size="lg">
              <Link href="/appointments">{t("seeAppointments")}</Link>
            </Button>
            {maps && (
              <Button asChild size="lg" variant="outline">
                <a href={maps} target="_blank" rel="noopener noreferrer">
                  <Navigation aria-hidden="true" />
                  {tVisit("detail.directions")}
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span className="sr-only"> {tVisit("detail.opensMaps")}</span>
                </a>
              </Button>
            )}
            {tel && phone && (
              <Button asChild size="lg" variant="outline">
                <a href={tel}>
                  <Phone aria-hidden="true" />
                  {t("callClinic")}
                  <span className="sr-only">: {formatPhone(phone)}</span>
                </a>
              </Button>
            )}
          </div>
          {(visit.canReschedule || visit.canCancel) && (
            <Link
              href={`/appointments/${visit.id}`}
              className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("changeOrCancel")}
            </Link>
          )}
        </div>
      </section>
    </article>
  );
}
