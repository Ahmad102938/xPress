import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  MapPin,
  Stethoscope,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { Button, cn } from "@acurexpress/ui";
import { ProfileLink } from "@/features/directory/components/profile-link";
import { directionsUrl } from "@/features/directory/links";
import { PriceLines } from "@/features/offers/price-lines";
import type { PatientReview } from "@/features/reviews/data";
import { ReviewCard } from "@/features/reviews/review-card";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { CancelButton } from "./cancel-button";
import type { PatientAppointmentDetail } from "./data";
import { ClinicLogo, CopyReference } from "./detail-client";
import { StatusBadge } from "./status-badge";
import { timelineSteps } from "./timeline";

const ist = { timeZone: "Asia/Kolkata" } as const;
const card = "rounded-2xl border border-line bg-panel p-4 sm:p-5";

/** PA1 (docs/specs/patient-appointment-detail.md §5.3): one visit for the patient. Renders only; rules are the DB's. */
export async function AppointmentDetail({
  d,
  review = null,
  locale,
}: {
  d: PatientAppointmentDetail;
  /** DP4: only for a completed visit. */
  review?: PatientReview | null;
  /** Passed in: inside the page's Suspense boundary the request locale is not always set (PA1 journey, Hindi). */
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "appointments" });
  const tOffers = await getTranslations({ locale, namespace: "offers" });
  const format = await getFormatter({ locale });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", ...ist });
  const day = format.dateTime(new Date(d.startsAt), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...ist,
  });
  const time = format.dateTime(new Date(d.startsAt), { timeStyle: "short", ...ist });
  const fee = format.number(d.feePaise / 100, {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });

  const moved = d.cancelCode === "rescheduled";
  // A recorded arrival keeps its "Arrived" badge; only a visit still "Booked" says its time passed.
  const passed = (d.phase === "awaiting" || d.phase === "unrecorded") && d.status === "confirmed";
  const badgeKind = moved ? "moved" : passed ? "passed" : d.status;
  const badgeText = moved
    ? t("movedStatus")
    : passed
      ? t("detail.passed")
      : t(`status.${d.status}`);

  const maps =
    d.phase === "ahead" ? directionsUrl({ ...d.directions, address: d.clinic.address }) : null;
  const canChange = d.canReschedule && getFlags().clinicBooking;
  const steps = timelineSteps(d);
  const startsWithMove = d.history[0]?.event === "rescheduled";

  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-4 sm:py-8">
      <Link
        href="/appointments"
        className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid min-w-0 gap-4">
          {/* Header: status, time, clinic, actions. */}
          <section aria-labelledby="visit-title" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusBadge kind={badgeKind} text={badgeText} />
              <CopyReference reference={d.reference} />
            </div>
            <h1
              id="visit-title"
              className="mt-3 text-lg leading-tight font-bold text-ink sm:text-2xl"
            >
              <time dateTime={d.startsAt}>
                {day} · {time}
              </time>
            </h1>
            <div className="relative mt-3 flex min-w-0 items-start gap-3 md:mt-4">
              <ClinicLogo
                reference={d.clinic.reference}
                logo={d.clinic.logo}
                name={d.clinic.name}
              />
              <div className="min-w-0">
                <p className="font-semibold break-words text-ink">
                  {/* A clinic that left the directory has no page to open. */}
                  <ProfileLink
                    type="clinic"
                    reference={d.clinic.listed ? d.clinic.reference : null}
                    stretched
                  >
                    {d.clinic.name}
                  </ProfileLink>
                </p>
                {d.clinic.address && (
                  <p className="text-sm leading-snug break-words text-body">{d.clinic.address}</p>
                )}
              </div>
            </div>
            {(maps || canChange || d.canCancel) && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 md:mt-4 md:pt-4">
                {maps && (
                  <Button asChild variant="amber" className="min-h-11">
                    <a href={maps} target="_blank" rel="noopener noreferrer">
                      <MapPin aria-hidden="true" className="size-4" />
                      {t("detail.directions")}
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                      <span className="sr-only"> {t("detail.opensMaps")}</span>
                    </a>
                  </Button>
                )}
                {canChange && (
                  <Link
                    href={`/book/${d.clinic.reference}/${d.doctor.reference}?change=${d.id}`}
                    className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-semibold text-brand-blue hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    {t("changeTime")}
                  </Link>
                )}
                {d.canCancel && <CancelButton id={d.id} when={when(d.startsAt)} />}
              </div>
            )}
          </section>

          {review && (review.state !== "none" || review.canWrite) && (
            <section
              id="review"
              aria-labelledby="review-title"
              className={cn(card, "scroll-mt-28")}
            >
              <ReviewCard
                // A new state starts the form afresh.
                key={`${review.state}-${review.submittedAt ?? ""}`}
                id={d.id}
                doctor={d.doctor}
                review={review}
              />
            </section>
          )}

          {/* Timeline: done steps from the history, then what is still to come. */}
          <section aria-labelledby="timeline-title" className={card}>
            <h2 id="timeline-title" className="text-base font-bold text-ink">
              {t("detail.timeline")}
            </h2>
            <ol className="mt-3 grid md:mt-4">
              {steps.map((s, i) => {
                const last = i === steps.length - 1;
                return (
                  <li
                    key={`${s.key}-${i}`}
                    className="relative flex gap-3 pb-3.5 last:pb-0 md:pb-5"
                  >
                    {!last && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute top-6 bottom-0 left-[11px] w-0.5",
                          s.state === "done" ? "bg-brand-green" : "bg-line",
                        )}
                      />
                    )}
                    <span aria-hidden="true" className="relative z-10 mt-0.5 shrink-0 bg-panel">
                      {s.state === "done" ? (
                        <CheckCircle2 className="size-6 text-green-ink" />
                      ) : s.state === "note" ? (
                        <Clock className="size-6 text-amber-800" />
                      ) : (
                        <Circle className="size-6 text-body" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "font-semibold",
                          s.state === "done" ? "text-ink" : "text-body",
                        )}
                      >
                        {t(`detail.${s.key}` as never)}
                        <span className="sr-only">
                          {" "}
                          (
                          {s.state === "done"
                            ? t("detail.done")
                            : s.state === "next"
                              ? t("detail.next")
                              : t("detail.note")}
                          )
                        </span>
                      </p>
                      {s.state === "done" ? (
                        <p className="text-sm text-body">
                          <time dateTime={s.at}>{when(s.at)}</time>
                        </p>
                      ) : s.state === "next" ? (
                        <p aria-hidden="true" className="text-sm text-body">
                          {t("detail.next")}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <div className="grid min-w-0 gap-4">
          <section aria-labelledby="doctor-title" className={card}>
            <h2 id="doctor-title" className="text-base font-bold text-ink">
              {t("detail.doctor")}
            </h2>
            <div className="relative mt-3 flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
              >
                <Stethoscope className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="font-semibold break-words text-ink">
                  <ProfileLink type="doctor" reference={d.doctor.reference} stretched>
                    {d.doctor.name}
                  </ProfileLink>
                </p>
                {d.doctor.speciality && <p className="text-sm text-body">{d.doctor.speciality}</p>}
              </div>
            </div>
          </section>

          <section aria-labelledby="booking-title" className={card}>
            <h2 id="booking-title" className="text-base font-bold text-ink">
              {t("detail.booking")}
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-body">{t("detail.for")}</dt>
              <dd className="font-semibold break-words text-ink">{d.patientName}</dd>
              {d.discountPaise === 0 && (
                <>
                  <dt className="text-body">{t("detail.fee")}</dt>
                  <dd className="font-semibold text-ink">{t("feePayAtClinic", { fee })}</dd>
                </>
              )}
              {d.createdAt && (
                <>
                  <dt className="text-body">
                    {startsWithMove ? t("detail.movedHere") : t("detail.booked")}
                  </dt>
                  <dd className="text-ink">
                    <time dateTime={d.createdAt}>{when(d.createdAt)}</time>
                  </dd>
                </>
              )}
            </dl>
            {/* OF1: whatever the flag says, the price that was agreed shows. */}
            {d.discountPaise > 0 && (
              <div className="mt-3 border-t border-line pt-3">
                <PriceLines
                  feePaise={d.feePaise}
                  discountPaise={d.discountPaise}
                  title={d.offer && (locale === "hi" ? d.offer.titleHi : d.offer.titleEn)}
                  last={
                    d.status === "completed"
                      ? "paid"
                      : d.status === "cancelled" || d.status === "no_show"
                        ? null
                        : "pay"
                  }
                />
                {d.status === "completed" && (
                  <div className="mt-2 text-sm text-body">
                    <p>
                      {tOffers("youPaid", {
                        amount: format.number(d.toPayPaise / 100, {
                          style: "currency",
                          currency: "INR",
                          maximumFractionDigits: 0,
                        }),
                      })}
                    </p>
                    <Link
                      href="/support"
                      className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline-offset-4 hover:underline"
                    >
                      {tOffers("reportProblem")}
                    </Link>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
