import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { InlineAlert, cn } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { ConfirmPayout, IssueButton, SettleForm } from "@/features/settlements/controls";
import {
  finishedWeeks,
  istToday,
  rupees,
  settlementWeek,
  type SettlementRow,
} from "@/features/settlements/data";
import { card, tableHead, textLink } from "@/lib/ui";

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
      <nav
        aria-label={t("weeksLabel")}
        className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap md:mt-4"
      >
        {weeks.map((w) => (
          <Link
            key={w}
            href={`/settlements?week=${w}`}
            aria-current={w === week ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center justify-center rounded-full border px-2 text-[13px] font-semibold whitespace-nowrap sm:px-3 sm:text-sm",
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
              <table className="w-full min-w-[960px] text-left text-sm">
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
                      {t("platformFee")}
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {t("offers")}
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
                        <Link href={`/clinics/${r.clinic.id}`} className={textLink}>
                          {r.clinic.name}
                        </Link>
                        <span className="block text-xs text-body">{r.clinic.reference}</span>
                      </td>
                      <td className="px-4 py-2 text-ink">
                        {r.visits}
                        <span className="block text-xs text-body">
                          {t("unmarkedNoShow", { unmarked: r.unmarked, noShows: r.noShows })}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-ink">₹{rupees(r.feesPaise)}</td>
                      <td className="px-4 py-2 text-ink">₹{rupees(r.platformFeePaise)}</td>
                      <td className="px-4 py-2 text-ink">
                        ₹{rupees(r.offersPaise)}
                        {r.adjustmentsPaise !== 0 && (
                          <span className="block text-xs text-body">
                            {t("adjustments")}: {r.adjustmentsPaise < 0 ? "−" : "+"}₹
                            {rupees(Math.abs(r.adjustmentsPaise))}
                          </span>
                        )}
                        {r.unmarkedOffersPaise > 0 && (
                          <span className="block text-xs text-body">
                            {t("unmarkedOffers", { amount: `₹${rupees(r.unmarkedOffersPaise)}` })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 font-semibold text-ink">
                        ₹{rupees(r.amountDuePaise)}
                        <span className="block text-xs font-normal text-body">
                          {t(
                            r.amountDuePaise === 0
                              ? "nothingDue"
                              : r.dueTo === "partner"
                                ? "dueToClinic"
                                : "dueToHcq",
                          )}
                        </span>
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
                          <StatementActions r={r} today={today} />
                        )}
                        <Link
                          href={`/settlements/visits?week=${week}&clinic=${r.clinic.id}`}
                          className={textLink}
                        >
                          {t("visitsLink")}
                          <span className="sr-only">: {r.clinic.name}</span>
                        </Link>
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

/** An issued statement: the clinic paid HCQ, or HCQ paid the clinic (recorded by one person, confirmed by another). */
async function StatementActions({ r, today }: { r: SettlementRow; today: string }) {
  const t = await getTranslations("settlements");
  const s = r.statement;
  if (!s) return null;
  const form = (
    <SettleForm id={s.id} clinic={r.clinic.name} today={today} payout={r.dueTo === "partner"} />
  );
  if (!s.payout) return form;
  return (
    <div className="grid justify-items-start gap-2">
      <p className="max-w-[34ch]">
        {t("payoutRecorded", {
          name: s.payout.by ?? "",
          date: s.payout.on,
          reference: s.payout.reference,
        })}
      </p>
      {s.payout.canConfirm && (
        <ConfirmPayout
          id={s.id}
          clinic={r.clinic.name}
          amount={`₹${rupees(r.amountDuePaise)}`}
          on={s.payout.on}
          reference={s.payout.reference}
        />
      )}
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-brand-blue">
          {t("changePayout")}
        </summary>
        {form}
      </details>
    </div>
  );
}
