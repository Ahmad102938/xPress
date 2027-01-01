import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { AdjustVisit, ExcludeVisit } from "@/features/settlements/controls";
import {
  finishedWeeks,
  rupees,
  settlementVisits,
  settlementWeek,
} from "@/features/settlements/data";
import { formatDateTime } from "@/lib/age";
import { card, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settlements");
  return { title: t("visitsPage.title") };
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** OF1 (docs/specs/offers-of1-discounts.md §10.1): the visits behind one clinic's week, to leave an offer out or correct one. */
export default async function SettlementVisitsPage({
  searchParams,
}: PageProps<"/settlements/visits">) {
  const staff = await requireStaff("settings.manage");
  const sp = await searchParams;
  const week = typeof sp.week === "string" ? sp.week : "";
  const clinic = typeof sp.clinic === "string" ? sp.clinic : "";
  if (!finishedWeeks(26).includes(week) || !UUID.test(clinic)) notFound();
  const t = await getTranslations("settlements");
  const [visits, data] = await Promise.all([settlementVisits(week, clinic), settlementWeek(week)]);
  const name = data?.rows.find((r) => r.clinic.id === clinic)?.clinic.name ?? "";
  return (
    <StaffShell staff={staff}>
      <Link href={`/settlements?week=${week}`} className={textLink}>
        {t("visitsPage.back")}
      </Link>
      <PageHeader
        title={t("visitsPage.title")}
        description={t("visitsPage.subtitle", { clinic: name, date: week })}
        actions={
          <Link href={`/clinics/${clinic}`} className={textLink}>
            {t("visitsPage.openClinic")}
          </Link>
        }
      />
      {visits === null ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("visitsPage.loadError")}
        </InlineAlert>
      ) : visits.length === 0 ? (
        <p className={`${card} mt-4 p-4 text-body md:mt-6`}>{t("visitsPage.empty")}</p>
      ) : (
        <ul className="mt-4 grid gap-3 md:mt-6">
          {visits.map((v) => (
            <li key={v.id} className={`${card} grid gap-1.5 p-4 text-sm md:p-5`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-bold text-ink">
                  {formatDateTime(v.startsAt)}{" "}
                  <span className="text-sm font-normal text-body">{v.reference}</span>
                </h2>
                <p className="font-semibold text-ink">{t(`visitsPage.state.${v.status}`)}</p>
              </div>
              <p className="text-body">
                {v.doctor} · {t("visitsPage.fee")} ₹{rupees(v.feePaise)} · {t("visitsPage.offer")}{" "}
                {v.discountPaise > 0
                  ? `₹${rupees(v.discountPaise)} (${v.offer ?? ""})`
                  : t("visitsPage.none")}
              </p>
              {v.excluded && (
                <p className="font-semibold break-words text-ink">
                  {t("visitsPage.excluded", { reason: v.excluded })}
                </p>
              )}
              {v.adjustments.map((a, i) => (
                <p key={i} className="break-words text-ink">
                  {t("visitsPage.adjustment", {
                    amount: `₹${rupees(Math.abs(a.amountPaise))}`,
                    direction: t(a.amountPaise > 0 ? "visitsPage.up" : "visitsPage.down"),
                    reason: a.reason,
                  })}{" "}
                  ({t(a.counted ? "visitsPage.counted" : "visitsPage.next")})
                </p>
              ))}
              <div>
                {v.issued ? (
                  <AdjustVisit id={v.id} reference={v.reference} />
                ) : (
                  v.discountPaise > 0 &&
                  !v.excluded && (
                    <ExcludeVisit
                      id={v.id}
                      reference={v.reference}
                      reasonMinChars={staff.reasonMinChars}
                    />
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </StaffShell>
  );
}
