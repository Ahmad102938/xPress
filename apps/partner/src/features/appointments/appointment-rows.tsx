import { ChevronRight, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { istDateOf } from "@/features/portal-shell/format";
import type { AppointmentView, PartnerAppointment } from "./data";
import { appointmentHref, shiftDay, type AppointmentSide } from "./links";
import { StatusBadge } from "./status-badge";

/**
 * C7c (docs/specs/clinic-c7c-appointment-detail.md §4): visits as entries grouped by IST day. The whole row is one
 * link to the visit's page; rows hold no buttons (actions live on the detail page).
 */
export function AppointmentRows({
  workspaceId,
  side,
  view,
  from,
  today,
  rows,
}: {
  workspaceId: string;
  side: AppointmentSide;
  view: AppointmentView;
  from: string | null;
  today: string;
  rows: PartnerAppointment[];
}) {
  const t = useTranslations("portal.appointments");
  const format = useFormatter();
  if (rows.length === 0)
    return <p className="panel bg-panel p-4 text-body md:p-5">{t(`emptyView.${view}`)}</p>;
  const time = (iso: string) =>
    format.dateTime(new Date(iso), {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  const dayLabel = (day: string, iso: string) =>
    day === today
      ? t("today")
      : day === shiftDay(today, 1)
        ? t("tomorrow")
        : format.dateTime(new Date(iso), {
            weekday: "long",
            day: "numeric",
            month: "short",
            timeZone: "Asia/Kolkata",
          });
  const groups: { day: string; label: string; rows: PartnerAppointment[] }[] = [];
  for (const a of rows) {
    const day = istDateOf(a.startsAt);
    const last = groups.at(-1);
    if (last && last.day === day) last.rows.push(a);
    else groups.push({ day, label: dayLabel(day, a.startsAt), rows: [a] });
  }
  return (
    <div className="grid gap-4">
      {groups.map((g) => (
        <section key={g.day} aria-labelledby={`day-${g.day}`} className="panel min-w-0 bg-panel">
          <h2
            id={`day-${g.day}`}
            className="px-4 pt-3 pb-2 text-sm font-semibold text-ink sm:px-5 md:pt-4"
          >
            {g.label}
          </h2>
          <ul className="divide-y divide-line border-t border-line">
            {g.rows.map((a) => (
              <li key={a.id}>
                <Link
                  href={appointmentHref(workspaceId, side, a.reference, view, from)}
                  className="group flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-page focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                >
                  <span className="w-20 shrink-0 font-bold text-ink tabular-nums">
                    {time(a.startsAt)}
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5 sm:flex sm:items-center sm:gap-3">
                    <span className="truncate font-semibold text-ink sm:w-56 sm:shrink-0">
                      {a.patientName}
                    </span>
                    <span className="truncate text-sm text-body sm:flex-1">
                      {[side === "clinic" ? a.doctorName : a.clinicName, a.reference].join(" · ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                    {a.needsAttention && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                        <TriangleAlert aria-hidden="true" className="size-4 text-warning" />
                        <span className="sr-only sm:not-sr-only">{t("needsAttentionShort")}</span>
                      </span>
                    )}
                    <StatusBadge status={a.status} />
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className={cn("size-4 shrink-0 text-body group-hover:text-ink")}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
