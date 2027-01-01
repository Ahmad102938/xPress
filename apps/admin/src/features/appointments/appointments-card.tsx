import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  TriangleAlert,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card, focusRing, nameLink, textLink } from "@/lib/ui";
import type { AppointmentSummary } from "./data";
import { StatusPill } from "./status-pill";

/** Dashboard "Clinic appointments" card: today, upcoming, needs attention, and the next visits. No patient details. */
export async function AppointmentsCard({ summary }: { summary: AppointmentSummary | null }) {
  const t = await getTranslations("appointments.card");
  const tStatus = await getTranslations("appointments.status");
  const n = (v: number) => (summary?.capped ? `${v}+` : String(v));
  const tiles = summary
    ? ([
        {
          key: "today",
          value: n(summary.today),
          Icon: CalendarDays,
          href: "/clinics/appointments",
          tone: "bg-tint-blue-soft text-deep-blue",
        },
        {
          key: "upcoming",
          value: n(summary.upcoming),
          Icon: CalendarCheck,
          href: "/clinics/appointments?status=confirmed",
          tone: "bg-tint-green text-green-ink",
        },
        {
          key: "attention",
          value: n(summary.attention),
          Icon: TriangleAlert,
          href: "/clinics/appointments?status=attention",
          tone:
            summary.attention > 0 ? "bg-warning-bg text-ink ring-warning/50" : "bg-page text-body",
        },
      ] as const)
    : [];
  return (
    <section
      aria-labelledby="appointments-card-title"
      className={cn(card, "mt-4 p-4 sm:p-6 md:mt-6")}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-green text-green-ink"
        >
          <CalendarClock className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="appointments-card-title" className="text-lg font-bold">
            {t("title")}
          </h2>
          <p className="text-sm text-body">{t("body")}</p>
        </div>
      </div>
      {summary === null ? (
        <p className="mt-3 text-sm text-body md:mt-4">{t("loadError")}</p>
      ) : (
        <>
          <ul className="mt-3 grid grid-cols-3 gap-2 md:mt-4">
            {tiles.map(({ key, value, Icon, href, tone }) => (
              <li key={key}>
                <Link
                  href={href}
                  className={cn(
                    "flex h-full min-h-11 flex-col justify-between rounded-lg px-3 py-2 ring-1 ring-line hover:brightness-95",
                    tone,
                    focusRing,
                  )}
                >
                  <span className="inline-flex items-start gap-1.5 text-xs leading-tight font-semibold">
                    <Icon aria-hidden="true" className="size-3.5 shrink-0 max-sm:hidden" />
                    {t(key)}
                  </span>
                  <span className="text-2xl font-extrabold text-ink tabular-nums">{value}</span>
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="mt-3.5 text-sm font-semibold text-ink md:mt-5">{t("nextTitle")}</h3>
          {summary.next.length === 0 ? (
            <p className="mt-1 text-sm text-body">{t("nextEmpty")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-lg ring-1 ring-line">
              {summary.next.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
                >
                  <span className="w-36 shrink-0 font-semibold text-ink tabular-nums">
                    {formatDateTime(a.startsAt)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body">
                    <Link href={`/doctors/${a.doctor.id}`} className={nameLink}>
                      {a.doctor.name}
                    </Link>{" "}
                    ·{" "}
                    <Link href={`/clinics/${a.clinic.id}`} className={nameLink}>
                      {a.clinic.name}
                    </Link>
                  </span>
                  <StatusPill status={a.status} label={tStatus(a.status as never)} />
                </li>
              ))}
            </ul>
          )}
          <Link href="/clinics/appointments" className={cn(textLink, "mt-3")}>
            {t("viewAll")}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </>
      )}
    </section>
  );
}
