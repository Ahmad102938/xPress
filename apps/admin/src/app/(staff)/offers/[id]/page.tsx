import { Fragment, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { offerDetail, offerTargets } from "@/features/offers/data";
import { offerValue } from "@/features/offers/describe";
import { inr, offerToForm } from "@/features/offers/model";
import { OfferActions } from "@/features/offers/offer-actions";
import { OfferForm } from "@/features/offers/offer-form";
import { PhasePill } from "@/features/offers/phase-pill";
import { formatDateTime } from "@/lib/age";
import { card, tableHead, nameLink, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offers");
  return { title: t("title") };
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** OF1: one offer. A draft shows its form; once submitted the terms are read-only. */
export default async function OfferPage({ params }: PageProps<"/offers/[id]">) {
  const staff = await requireStaff("offers.manage");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("offers");
  const data = await offerDetail(id);
  if (data === "missing") notFound();
  if (!data)
    return (
      <StaffShell staff={staff}>
        <InlineAlert variant="error">{t("loadError")}</InlineAlert>
      </StaffShell>
    );
  const o = data.offer;
  const names = (list: { reference: string; name: string }[]) =>
    list.length === 0
      ? t("anyone")
      : list.map((p, i) => (
          <Fragment key={p.reference}>
            {i > 0 && ", "}
            <Link href={`/listings/${p.reference}`} className={nameLink}>
              {p.name}
            </Link>{" "}
            ({p.reference})
          </Fragment>
        ));
  const facts: [string, ReactNode][] = [
    [t("fact.value"), offerValue(o, t)],
    [
      t("fact.how"),
      o.kind === "automatic" ? t("automatic") : t("withCode", { code: o.code ?? "-" }),
    ],
    [
      t("fact.dates"),
      t("dates", { from: formatDateTime(o.startsAt), to: formatDateTime(o.endsAt) }),
    ],
    [
      t("fact.used"),
      t("usage", {
        uses: o.uses,
        max: o.maxUses,
        spent: inr(o.committedPaise),
        budget: inr(o.budgetPaise),
      }),
    ],
    [t("form.clinicBudget"), inr(o.clinicBudgetPaise)],
    [t("form.maxUsesPerAccount"), String(o.maxUsesPerAccount)],
    [t("form.minFee"), o.minFeePaise ? inr(o.minFeePaise) : t("none")],
    [t("form.firstVisitOnly"), t(o.firstVisitOnly ? "yes" : "no")],
    [t("form.onSite"), t(o.onSite ? "yes" : "no")],
    [t("form.clinics"), names(o.clinics)],
    [t("form.doctors"), names(o.doctors)],
    [t("form.specialities"), o.specialities.join(", ") || t("anyone")],
    [t("form.cities"), o.cities.join(", ") || t("anyone")],
    [t("fact.createdBy"), o.createdBy ?? t("someone")],
    [t("fact.approvedBy"), o.approvedBy ?? t("onePerson")],
  ];
  const draft = o.state === "draft";
  const targets = draft ? await offerTargets() : null;
  return (
    <StaffShell staff={staff}>
      <Link
        href={`/offers?tab=${draft ? "draft" : o.state === "waiting" ? "waiting" : o.state === "ended" ? "ended" : "running"}`}
        className={textLink}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("back")}
      </Link>
      <PageHeader title={o.name} description={o.reference} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PhasePill phase={o.phase} />
        <OfferActions
          key={o.version}
          id={o.id}
          version={o.version}
          state={o.state}
          canDecide={o.canDecide}
          reasonMinChars={staff.reasonMinChars}
          terms={t("act.terms", {
            value: offerValue(o, t),
            budget: inr(o.budgetPaise),
            from: formatDateTime(o.startsAt),
            to: formatDateTime(o.endsAt),
          })}
        />
      </div>
      {o.state === "waiting" && (
        <InlineAlert variant="info" className="mt-3 md:mt-4">
          {t(o.canDecide ? "waitingYou" : "waitingOther")}
        </InlineAlert>
      )}
      {draft && o.rejectReason && (
        <InlineAlert variant="warning" className="mt-3 md:mt-4">
          {t("rejected", { reason: o.rejectReason })}
        </InlineAlert>
      )}
      {draft ? (
        <div className="mt-4 md:mt-6">
          {targets ? (
            <OfferForm
              key={o.id}
              id={o.id}
              version={o.version}
              targets={targets}
              names={Object.fromEntries(
                [...o.clinics, ...o.doctors].map((p) => [p.reference, p.name]),
              )}
              initial={offerToForm(o)}
              maxSharePercent={data.maxShareBps / 100}
            />
          ) : (
            <InlineAlert variant="error">{t("loadError")}</InlineAlert>
          )}
        </div>
      ) : (
        <>
          <section className={`${card} mt-4 p-4 md:mt-6 md:p-5`}>
            <h2 className="text-base font-bold text-ink md:text-lg">{t("patientsSee")}</h2>
            <p className="mt-1 font-semibold text-ink">{o.titleEn}</p>
            {o.lineEn && <p className="text-sm text-body">{o.lineEn}</p>}
            <p lang="hi" className="mt-2 font-semibold text-ink">
              {o.titleHi}
            </p>
            {o.lineHi && (
              <p lang="hi" className="text-sm text-body">
                {o.lineHi}
              </p>
            )}
          </section>
          <section className={`${card} mt-3 p-4 md:mt-4 md:p-5`}>
            <h2 className="text-base font-bold text-ink md:text-lg">{t("terms")}</h2>
            <dl className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-sm text-body">{k}</dt>
                  <dd className="font-semibold break-words text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="mt-3 md:mt-4">
            <h2 className="text-base font-bold text-ink md:text-lg">{t("byClinic")}</h2>
            <p className="text-sm text-body">{t("byClinicBody")}</p>
            {data.clinics.length === 0 ? (
              <p className={`${card} mt-2 p-4 text-body`}>{t("notUsed")}</p>
            ) : (
              <div
                className={`${card} relative mt-2 overflow-x-auto`}
                tabIndex={0}
                role="region"
                aria-label={t("byClinic")}
              >
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className={tableHead}>
                    <tr>
                      {(
                        ["clinic", "booked", "completed", "noShows", "unmarked", "owed"] as const
                      ).map((k) => (
                        <th key={k} scope="col" className="px-4 py-3">
                          {t(`col.${k}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-ink">
                    {data.clinics.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2">
                          <Link href={`/clinics/${c.id}`} className={nameLink}>
                            {c.name}
                          </Link>
                          <span className="block text-xs text-body">{c.reference}</span>
                        </td>
                        <td className="px-4 py-2">{c.booked}</td>
                        <td className="px-4 py-2">{c.completed}</td>
                        <td className="px-4 py-2">{c.noShows}</td>
                        <td className="px-4 py-2">{c.unmarked}</td>
                        <td className="px-4 py-2 font-semibold">{inr(c.owedPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </StaffShell>
  );
}
