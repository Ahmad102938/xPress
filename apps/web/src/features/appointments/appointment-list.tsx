"use client";

import {
  ChevronRight,
  Clock,
  ExternalLink,
  IndianRupee,
  MapPin,
  MessageSquareText,
  Stethoscope,
  User,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { directionsUrl } from "@/features/directory/links";
import { Link } from "@/i18n/navigation";
import { CancelButton } from "./cancel-button";
import type { AppointmentTab, PatientAppointment } from "./data";
import { ClinicLogo } from "./detail-client";
import type { ReviewSummary } from "@/features/reviews/data";
import { StatusSeal, type BadgeKind } from "./status-badge";

const ist = { timeZone: "Asia/Kolkata" } as const;

/**
 * C7a, PA1: the account's appointments as records: a date tile, the doctor, the clinic, the visit facts, the status,
 * and the actions the server allows (Change time, Cancel), plus details and directions. Renders only.
 */
export function AppointmentList({
  items,
  tab,
  bookingOn,
  reviews = {},
}: {
  items: PatientAppointment[];
  tab: AppointmentTab;
  /** The clinicBooking flag (read on the server): Change time needs it as well as `canReschedule`. */
  bookingOn: boolean;
  /** DP4: completed visits by id, with what can be done about their review. */
  reviews?: Record<string, ReviewSummary>;
}) {
  const t = useTranslations("appointments");
  const to = useTranslations("offers");
  const format = useFormatter();
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", ...ist });
  const rupees = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });

  return (
    <ul className="grid gap-3.5">
      {items.map((a) => {
        const start = new Date(a.startsAt);
        const moved = a.cancelCode === "rescheduled";
        // The server put it in Past; a visit still "Booked" there had its time pass with nothing recorded (an arrival stays "Arrived").
        const passed = tab === "past" && a.status === "confirmed";
        const kind: BadgeKind = moved ? "moved" : passed ? "passed" : a.status;
        const badge = moved
          ? t("movedStatus")
          : passed
            ? t("detail.passed")
            : t(`status.${a.status}`);
        const maps = tab === "upcoming" ? directionsUrl({ address: a.clinic.address }) : null;
        const href = `/appointments/${a.id}`;
        const review = reviews[a.id];
        const reviewLabel = !review
          ? null
          : review.state === "none"
            ? review.canWrite && t("review.write")
            : t(`review.list.${review.state}`);
        return (
          <li
            key={a.id}
            aria-labelledby={`appt-${a.id}`}
            className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-3 rounded-xl border border-line bg-panel p-4 shadow-sm transition-shadow [grid-template-areas:'tile_info'_'actions_actions'] hover:shadow-md sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4 sm:px-5 sm:[grid-template-areas:'tile_info_actions'] lg:gap-x-6"
          >
            {/* Date tile */}
            <div
              aria-hidden="true"
              className="flex w-12 shrink-0 flex-col items-center self-start overflow-hidden rounded-lg border border-line text-center [grid-area:tile] lg:self-center"
            >
              <span className="w-full bg-brand-blue py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                {format.dateTime(start, { month: "short", ...ist })}
              </span>
              <span className="pt-0.5 text-lg leading-none font-extrabold text-ink md:text-xl">
                {format.dateTime(start, { day: "numeric", ...ist })}
              </span>
              <span className="pb-1 text-[11px] font-medium text-body">
                {format.dateTime(start, { weekday: "short", ...ist })}
              </span>
            </div>

            <div className="grid min-w-0 gap-1.5 self-center [grid-area:info]">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 leading-snug">
                  <Link
                    id={`appt-${a.id}`}
                    href={href}
                    className="rounded-sm font-bold text-ink underline-offset-4 hover:text-brand-blue hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    {a.doctor.name}
                    <span className="sr-only"> · {when(a.startsAt)}</span>
                  </Link>
                  {a.doctor.speciality && (
                    <>
                      <span aria-hidden="true" className="text-sm text-body">
                        {" · "}
                      </span>
                      {/* Icon and words stay together when the line wraps. */}
                      <span className="inline-flex items-center gap-1 text-sm whitespace-nowrap text-body">
                        <Stethoscope
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-brand-blue"
                        />
                        {a.doctor.speciality}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <p className="flex min-w-0 items-center gap-2 text-sm">
                <ClinicLogo reference={a.clinic.reference} logo={null} name={a.clinic.name} small />
                <span className="truncate">
                  <span className="font-semibold text-ink">{a.clinic.name}</span>
                  {a.clinic.address && <span className="text-body"> · {a.clinic.address}</span>}
                </span>
              </p>
              <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-body">
                <li className="inline-flex items-center gap-1">
                  <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                  <time dateTime={a.startsAt}>
                    {format.dateTime(start, { timeStyle: "short", ...ist })}
                  </time>
                </li>
                <li className="inline-flex min-w-0 items-center gap-1">
                  <User aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="break-words">{t("for", { name: a.patientName })}</span>
                </li>
                <li className="inline-flex items-center gap-1">
                  <IndianRupee aria-hidden="true" className="size-3.5 shrink-0" />
                  {a.discountPaise === 0
                    ? t("feePayAtClinic", { fee: rupees(a.feePaise) })
                    : to("inList", {
                        last:
                          a.status === "completed"
                            ? "paid"
                            : a.status === "cancelled" || a.status === "no_show"
                              ? "none"
                              : "pay",
                        fee: rupees(a.feePaise),
                        discount: rupees(a.discountPaise),
                        amount: rupees(a.toPayPaise),
                      })}
                </li>
                <li className="font-mono tracking-wide">{t("ref", { reference: a.reference })}</li>
              </ul>
            </div>

            {/* The status as a seal on the record's corner (icon + colour; the words for screen readers and on hover). */}
            <StatusSeal kind={kind} text={badge} />
            <div className="flex flex-wrap items-center gap-2 [grid-area:actions] sm:max-w-md sm:justify-end lg:max-w-none">
              <Button
                asChild
                size="sm"
                className="min-h-9 px-3 text-[13px] pointer-coarse:min-h-11"
              >
                <Link href={href}>
                  {t("openDetail")}
                  <ChevronRight aria-hidden="true" className="size-4" />
                  <span className="sr-only">: {when(a.startsAt)}</span>
                </Link>
              </Button>
              {maps && (
                <Button
                  asChild
                  size="sm"
                  variant="amber"
                  className="min-h-9 px-3 text-[13px] pointer-coarse:min-h-11"
                >
                  <a href={maps} target="_blank" rel="noopener noreferrer">
                    <MapPin aria-hidden="true" className="size-4" />
                    {t("detail.directions")}
                    <ExternalLink aria-hidden="true" className="size-3.5" />
                    <span className="sr-only"> {t("detail.opensMaps")}</span>
                  </a>
                </Button>
              )}
              {reviewLabel && (
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-9 px-3 text-[13px] pointer-coarse:min-h-11"
                >
                  <Link href={`${href}#review`}>
                    <MessageSquareText aria-hidden="true" className="size-4" />
                    {reviewLabel}
                    <span className="sr-only">: {when(a.startsAt)}</span>
                  </Link>
                </Button>
              )}
              {a.canReschedule && bookingOn && (
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-9 px-3 text-[13px] pointer-coarse:min-h-11"
                >
                  <Link href={`/book/${a.clinic.reference}/${a.doctor.reference}?change=${a.id}`}>
                    {t("changeTime")}
                    <span className="sr-only">: {when(a.startsAt)}</span>
                  </Link>
                </Button>
              )}
              {a.canCancel && <CancelButton id={a.id} when={when(a.startsAt)} small />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
