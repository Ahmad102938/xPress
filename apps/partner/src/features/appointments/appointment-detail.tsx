import {
  ArrowLeft,
  CalendarClock,
  History,
  IndianRupee,
  Phone,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { workspaceHref } from "@/portal/nav";
import { isoToDate, rupees } from "@/features/portal-shell/format";
import { AppointmentActions } from "./appointment-actions";
import { CopyReference } from "./copy-reference";
import type { AppointmentDetail as Detail, AppointmentEvent, AppointmentView } from "./data";
import { appointmentListHref, type AppointmentSide } from "./links";
import { MarkNoticesRead } from "./mark-notices-read";
import { StatusBadge } from "./status-badge";

const TEL = /^\+?[0-9 ]{8,16}$/;

/** C7c (docs/specs/clinic-c7c-appointment-detail.md §5): everything a clinic or doctor may know about one visit. */
export function AppointmentDetail({
  workspaceId,
  side,
  view,
  from,
  visit,
}: {
  workspaceId: string;
  side: AppointmentSide;
  view: AppointmentView;
  from: string | null;
  visit: Detail;
}) {
  const t = useTranslations("portal.appointments");
  const format = useFormatter();
  const ist = { timeZone: "Asia/Kolkata" } as const;
  const start = new Date(visit.startsAt);
  const minutes = Math.max(
    0,
    Math.round((new Date(visit.endsAt).getTime() - start.getTime()) / 60000),
  );
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "numeric", minute: "2-digit", ...ist });
  const day = (iso: string) =>
    format.dateTime(isoToDate(iso), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  const shortDay = (iso: string) =>
    format.dateTime(isoToDate(iso), { day: "numeric", month: "short", year: "numeric" });
  const by = (e: AppointmentEvent) =>
    e.side === "patient"
      ? t("detail.by.patient")
      : e.side === "clinic"
        ? t(side === "clinic" ? "detail.by.clinicSelf" : "detail.by.clinic")
        : e.side === "doctor"
          ? t(side === "doctor" ? "detail.by.doctorSelf" : "detail.by.doctor")
          : null;
  const phone = visit.patientPhone && TEL.test(visit.patientPhone) ? visit.patientPhone : null;
  const row = (label: string, value: React.ReactNode) => (
    <div className="grid gap-0.5 sm:grid-cols-[10rem_1fr] sm:gap-3">
      <dt className="text-sm text-body">{label}</dt>
      <dd className="min-w-0 font-medium break-words text-ink">{value}</dd>
    </div>
  );
  return (
    <div className="grid gap-3.5 md:gap-5">
      {visit.unreadNoticeIds.length > 0 && (
        <MarkNoticesRead workspaceId={workspaceId} ids={visit.unreadNoticeIds} />
      )}
      <div>
        <Link
          href={appointmentListHref(workspaceId, side, view, from)}
          className={buttonClass.link}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t(`detail.back.${side}`)}
        </Link>
      </div>
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold text-ink">{visit.patientName}</h1>
          <StatusBadge status={visit.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-body">
          <CopyReference reference={visit.reference} />
          {visit.createdOn && (
            <span>{t("detail.bookedOn", { date: shortDay(visit.createdOn) })}</span>
          )}
        </div>
        {visit.needsAttention && (
          <p className="flex items-start gap-2 rounded-lg border border-warning bg-warning-bg p-3 text-sm text-ink">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            {t("needsAttention")}
          </p>
        )}
        {visit.status === "cancelled" && visit.cancelCode && (
          <p className="text-sm text-body">{t(`codes.${visit.cancelCode}` as never)}</p>
        )}
      </header>

      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-2">
        <Card id="when" title={t("detail.whenTitle")} icon={CalendarClock}>
          <dl className="grid gap-3">
            {row(t("detail.date"), day(visit.startsAt))}
            {row(
              t("detail.time"),
              `${time(visit.startsAt)} – ${time(visit.endsAt)} (${t("detail.duration", { minutes })})`,
            )}
            {side === "clinic"
              ? row(
                  t("detail.doctor"),
                  <>
                    <Link href={workspaceHref(workspaceId, "clinic/doctors")} className={nameLink}>
                      {visit.doctorName}
                    </Link>
                    {visit.doctorSpeciality ? ` · ${visit.doctorSpeciality}` : ""}
                  </>,
                )
              : row(
                  t("detail.clinic"),
                  <Link href={workspaceHref(workspaceId, "doctor/clinics")} className={nameLink}>
                    {visit.clinicName}
                  </Link>,
                )}
            {side === "doctor" &&
              visit.clinicAddress &&
              row(t("detail.address"), visit.clinicAddress)}
          </dl>
        </Card>

        <Card id="patient" title={t("detail.patientTitle")} icon={UserRound}>
          <dl className="grid gap-3">
            {row(t("detail.name"), visit.patientName)}
            {row(
              t("detail.phone"),
              phone ? (
                <a href={`tel:${phone.replace(/ /g, "")}`} className={buttonClass.link}>
                  <Phone aria-hidden="true" className="size-4" />
                  {phone}
                  <span className="sr-only">: {t("detail.call", { phone })}</span>
                </a>
              ) : (
                <span className="font-normal text-body">{t("detail.phoneHidden")}</span>
              ),
            )}
          </dl>
        </Card>

        <Card id="payment" title={t("detail.paymentTitle")} icon={IndianRupee}>
          <dl className="grid gap-3">
            {row(t("detail.fee"), rupees(format, visit.feePaise / 100))}
            {/* OF1: shown whenever a visit has a discount, whatever the offers flag says now. */}
            {visit.discountPaise > 0 && (
              <>
                {row(
                  t("detail.offer"),
                  <>
                    −{rupees(format, visit.discountPaise / 100)}
                    <span className="block text-sm font-normal text-body">
                      {t(`detail.offerNote.${side}`)}
                    </span>
                  </>,
                )}
                {(visit.status === "confirmed" || visit.status === "checked_in") &&
                  row(
                    t(`detail.collect.${side}`),
                    <strong className="text-lg">{rupees(format, visit.toPayPaise / 100)}</strong>,
                  )}
                {visit.status === "completed" &&
                  row(t("detail.collected"), rupees(format, visit.toPayPaise / 100))}
              </>
            )}
            {visit.paymentMode &&
              row(
                t("detail.payment"),
                t.has(`detail.paymentModes.${visit.paymentMode}` as never)
                  ? t(`detail.paymentModes.${visit.paymentMode}` as never)
                  : visit.paymentMode,
              )}
          </dl>
        </Card>

        <Card id="history" title={t("detail.historyTitle")} icon={History}>
          {visit.history.length === 0 ? (
            <p className="text-body">{t("detail.historyEmpty")}</p>
          ) : (
            <ol className="grid gap-3">
              {visit.history.map((e, i) => (
                <li key={`${e.event}-${i}`} className="grid gap-0.5 border-l-2 border-line pl-3">
                  <p className="font-semibold text-ink">
                    {t(`detail.events.${e.event}`)}
                    {by(e) && <span className="font-normal text-body"> {by(e)}</span>}
                  </p>
                  <p className="text-sm text-body">
                    {[
                      e.at ? `${shortDay(e.at)}, ${time(e.at)}` : e.on ? shortDay(e.on) : null,
                      e.event === "cancelled" && e.code ? t(`codes.${e.code}` as never) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <Card id="actions" title={t("detail.actionsTitle")}>
        <div>
          <AppointmentActions workspaceId={workspaceId} side={side} visit={visit} />
        </div>
      </Card>
    </div>
  );
}

/** C7c §3: the in-shell answer for a visit the caller cannot open (also for old notice links). */
export function VisitNotAvailable({
  workspaceId,
  side,
}: {
  workspaceId: string;
  side: AppointmentSide;
}) {
  const t = useTranslations("portal.appointments");
  return (
    <div className="panel grid max-w-xl gap-3 bg-panel p-4 md:p-6">
      <h1 className="text-xl font-bold text-ink">{t("detail.notAvailableTitle")}</h1>
      <p className="text-body">{t("detail.notAvailableBody")}</p>
      <Link href={appointmentListHref(workspaceId, side)} className={buttonClass.outline}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t(`detail.back.${side}`)}
      </Link>
    </div>
  );
}
