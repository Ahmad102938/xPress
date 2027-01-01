import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { StatusPill } from "@/features/appointments/status-pill";
import {
  clock,
  CONSULTATION_FILTERS,
  consultationList,
  parseConsultationFilter,
} from "@/features/consultations/data";
import { requireStaff } from "@/features/gate/require-staff";
import { formatDateTime } from "@/lib/age";
import { card, focusRing, tableHead, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("consultations");
  return { title: t("title") };
}

const COLUMNS = ["when", "doctor", "status", "call", "connected", "media", "result"] as const;

/** VID1 (docs/specs/consult-video-livekit.md §5.4): online consultations, read-only: times, status and result, no names. */
export default async function ConsultationsPage({ searchParams }: PageProps<"/consultations">) {
  const staff = await requireStaff("partner.doctor.read");
  const t = await getTranslations("consultations");
  const filter = parseConsultationFilter((await searchParams).show);
  const rows = await consultationList(filter);
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav
        aria-label={t("filterLabel")}
        className="relative -mx-4 mt-4 overflow-x-auto px-4 sm:mx-0 sm:px-0 md:mt-6"
      >
        <ul className="flex min-w-max gap-2">
          {CONSULTATION_FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={f === "all" ? "/consultations" : `/consultations?show=${f}`}
                aria-current={f === filter ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold",
                  focusRing,
                  f === filter
                    ? "border-brand-blue bg-brand-blue text-white"
                    : "border-line bg-panel text-ink hover:bg-tint-blue-soft",
                )}
              >
                {f === "review" && <TriangleAlert aria-hidden="true" className="size-4" />}
                {t(`filters.${f}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {rows === null ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : rows.length === 0 ? (
        <p className={`${card} mt-3 p-4 text-body md:mt-4 md:p-5`}>{t(`empty.${filter}`)}</p>
      ) : (
        <div className={`${card} relative mt-3 overflow-x-auto md:mt-4`}>
          <table className="w-full min-w-[860px] text-left text-sm">
            <caption className="sr-only">{t("title")}</caption>
            <thead className={tableHead}>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className="px-4 py-3">
                    {t(`columns.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className={cn("align-top", r.needsReview && "bg-warning-bg/60")}>
                  <td className="px-4 py-3 text-ink">
                    <span className="font-semibold">{formatDateTime(r.startsAt)}</span>
                    <span className="block font-mono text-xs text-body">{r.reference}</span>
                  </td>
                  <td className="px-4 py-0.5">
                    <Link href={`/doctors/${r.doctorId}`} className={textLink}>
                      {r.doctorReference}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill
                      status={r.status === "live" ? "checked_in" : r.status}
                      label={t(`status.${r.status}` as never)}
                    />
                  </td>
                  <td className="px-4 py-3 text-body">
                    {r.startedAt ? (
                      <>
                        {t("startedAt", { time: formatDateTime(r.startedAt) })}
                        {r.endedAt && (
                          <span className="block">
                            {t("endedAt", { time: formatDateTime(r.endedAt) })}
                          </span>
                        )}
                      </>
                    ) : (
                      t("notStarted")
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink tabular-nums">{clock(r.connectedSeconds)}</td>
                  <td className="px-4 py-3 text-body tabular-nums">
                    {clock(r.videoSeconds)} / {clock(r.audioSeconds)}
                  </td>
                  <td className="px-4 py-3 text-ink">
                    {r.result ? t(`result.${r.result}` as never) : "–"}
                    {r.needsReview && (
                      <span className="mt-1 flex items-start gap-1 text-[13px] font-semibold text-ink">
                        <TriangleAlert
                          aria-hidden="true"
                          className="mt-0.5 size-3.5 shrink-0 text-warning"
                        />
                        <span>
                          {r.reviewReasons.map((x) => t(`reasons.${x}` as never)).join(". ")}
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </StaffShell>
  );
}
