import { ChevronLeft, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { isoToDate } from "@/features/portal-shell/format";
import type { AppointmentList, AppointmentView } from "./data";
import { appointmentListHref, shiftDay, type AppointmentSide } from "./links";

const VIEWS: AppointmentView[] = ["upcoming", "past", "cancelled"];

/** C7c §4: Upcoming / Past / Cancelled as links on the same route (staff see Upcoming only), and week paging. */
export function ViewTabs({
  workspaceId,
  side,
  list,
  today,
}: {
  workspaceId: string;
  side: AppointmentSide;
  list: Pick<AppointmentList, "view" | "role" | "from" | "to">;
  today: string;
}) {
  const t = useTranslations("portal.appointments");
  const format = useFormatter();
  // The last start day each role may read (the database's window, §6.1): staff today+13, others today+60.
  const lastDay = shiftDay(today, list.role === "clinic_staff" ? 13 : 60);
  const views = list.role === "clinic_staff" ? (["upcoming"] as AppointmentView[]) : VIEWS;
  const day = (iso: string) =>
    format.dateTime(isoToDate(iso), { weekday: "short", day: "numeric", month: "short" });
  return (
    <div className="grid gap-3">
      {views.length > 1 && (
        <nav aria-label={t("viewsLabel")}>
          <ul className="flex flex-wrap gap-2">
            {views.map((v) => (
              <li key={v}>
                <Link
                  href={appointmentListHref(workspaceId, side, v)}
                  aria-current={v === list.view ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                    v === list.view
                      ? "border-brand-blue bg-tint-blue text-deep-blue"
                      : "border-line bg-panel text-ink hover:bg-page",
                  )}
                >
                  {t(`views.${v}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {list.view === "upcoming" && list.from && list.to && (
        <div className="flex flex-wrap items-center gap-2">
          {list.from > today && (
            <Link
              href={appointmentListHref(
                workspaceId,
                side,
                "upcoming",
                shiftDay(list.from, -7) < today ? null : shiftDay(list.from, -7),
              )}
              className={buttonClass.outline}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              {t("previousWeek")}
            </Link>
          )}
          <p className="text-sm font-semibold text-ink" aria-live="polite">
            {t("range", { from: day(list.from), to: day(list.to) })}
          </p>
          {shiftDay(list.from, 7) <= lastDay && (
            <Link
              href={appointmentListHref(workspaceId, side, "upcoming", shiftDay(list.from, 7))}
              className={buttonClass.outline}
            >
              {t("nextWeek")}
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
