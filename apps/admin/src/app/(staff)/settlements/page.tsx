import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { InlineAlert, cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { IssueButton, SettleForm } from "@/features/settlements/controls";
import { finishedWeeks, istToday, rupees, settlementWeek } from "@/features/settlements/data";
import { card, tableHead } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settlements");
  return { title: t("title") };
}

/** C8a (docs/specs/clinic-c8a-weekly-statements.md): weekly clinic statements; settings.manage (Super Admin). */
export default async function SettlementsPage({ searchParams }: PageProps<"/settlements">) {
  const staff = await requireStaff("settings.manage");
  const t = await getTranslations("settlements");
  const weeks = finishedWeeks();
  const raw = (await searchParams).week;
  const week = typeof raw === "string" && weeks.includes(raw) ? raw : (weeks[1] ?? weeks[0]!);
  const data = await settlementWeek(week);
  const today = istToday();
  const anyUnissued = data?.rows.some((r) => !r.statement) ?? false;
  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav aria-label={t("weeksLabel")} className="mt-3 flex flex-wrap gap-2 md:mt-4">
        {weeks.map((w) => (
          <Link
            key={w}
            href={`/settlements?week=${w}`}
            aria-current={w === week ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold",
              w === week
                ? "border-brand-blue bg-tint-blue-soft text-brand-blue"
                : "border-line text-ink",
            )}
          >
            {t("weekOf", { date: w })}
          </Link>
        ))}
      </nav>
      {!data ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3 md:mt-4">
            <p className="text-sm text-ink">
              {t("rate", { rate: (data.feeBps / 100).toFixed(2) })}
            </p>
            {anyUnissued &&
              (data.canIssue ? (
                <IssueButton weekStart={week} feeBps={data.feeBps} />
              ) : (
                <p className="text-sm text-body">{t("tooSoon")}</p>
              ))}
            <a
              href={`/settlements/export?week=${week}`}
              className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline-offset-4 hover:underline"
            >
              {t("download")}
            </a>
          </div>
          {data.rows.length === 0 ? (
            <p className={`${card} mt-3 p-4 text-body md:mt-4 md:p-5`}>{t("empty")}</p>
          ) : (
            <div className={`${card} relative mt-3 overflow-x-auto md:mt-4`}>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      {t("clinic")}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t("visits")}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t("fees")}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t("due")}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t("status")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rows.map((r) => (
                    <tr key={r.clinic.id}>
                      <td className="px-4 py-2 text-ink">
                        {r.clinic.name}
                        <span className="block text-xs text-body">{r.clinic.reference}</span>
                      </td>
                      <td className="px-4 py-2 text-ink">
                        {r.visits}
                        <span className="block text-xs text-body">
                          {t("unmarkedNoShow", { unmarked: r.unmarked, noShows: r.noShows })}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-ink">₹{rupees(r.feesPaise)}</td>
                      <td className="px-4 py-2 font-semibold text-ink">
                        ₹{rupees(r.amountDuePaise)}
                      </td>
                      <td className="px-4 py-2 text-ink">
                        {!r.statement ? (
                          t("notIssued")
                        ) : r.statement.status === "settled" ? (
                          t("settledOn", {
                            date: r.statement.settledOn ?? "",
                            reference: r.statement.bankReference ?? "",
                          })
                        ) : (
                          <SettleForm id={r.statement.id} clinic={r.clinic.name} today={today} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </StaffShell>
  );
}
