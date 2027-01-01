import { ArrowLeft, Wallet } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import type { ClinicStatementDetail } from "./data";
import { appointmentHref } from "./links";
import { DueLine, OfferLines } from "./earnings-view";

/** OF1: one statement, visit by visit, with HCQ's reasons. No patient is named. */
export async function StatementView({
  workspaceId,
  s,
}: {
  workspaceId: string;
  s: ClinicStatementDetail;
}) {
  const t = await getTranslations("portal.statements");
  const format = await getFormatter();
  const inr = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
      <div>
        <Link href={workspaceHref(workspaceId, "earnings")} className={buttonClass.link}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("back")}
        </Link>
      </div>
      <PageHeader
        eyebrowIcon={Wallet}
        title={t("weekOf", {
          date: format.dateTime(new Date(`${s.weekStart}T00:00:00+05:30`), { dateStyle: "medium" }),
        })}
        description={t("clinicIntro")}
      />
      <Card id="totals" title={t("totals")}>
        <div className="grid gap-1 text-sm">
          <p className="text-body">
            {t("visits", { count: s.visits })} · {t("fees", { amount: inr(s.feesPaise) })}
          </p>
          <p className="text-body">
            {t("fee", { rate: (s.feeBps / 100).toFixed(2), amount: inr(s.platformFeePaise) })}
          </p>
          <OfferLines s={s} />
          <p className="text-base font-semibold text-ink">
            <DueLine s={s} />
          </p>
        </div>
      </Card>
      <Card id="visits" title={t("visitsTitle")}>
        {s.items.length === 0 ? (
          <p className="text-body">{t("noVisits")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {s.items.map((i) => (
              <li key={i.reference} className="grid gap-0.5 py-3 text-sm">
                <p className="font-semibold text-ink">
                  {format.dateTime(new Date(i.startsAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Kolkata",
                  })}{" "}
                  <span className="font-normal text-body">
                    ·{" "}
                    <Link
                      href={appointmentHref(workspaceId, "clinic", i.reference)}
                      className={nameLink}
                    >
                      {i.reference}
                    </Link>
                  </span>
                </p>
                <p className="text-body">
                  <Link href={workspaceHref(workspaceId, "clinic/doctors")} className={nameLink}>
                    {i.doctor}
                  </Link>{" "}
                  · {t("fees", { amount: inr(i.feePaise) })}
                  {i.offerPaise > 0 && <> · {t("offers", { amount: inr(i.offerPaise) })}</>}
                </p>
                {i.excluded && (
                  <p className="break-words text-ink">{t("excluded", { reason: i.excluded })}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {s.adjustments.length > 0 && (
        <Card id="corrections" title={t("corrections")}>
          <ul className="divide-y divide-line">
            {s.adjustments.map((a, i) => (
              <li key={i} className="grid gap-0.5 py-3 text-sm">
                <p className="font-semibold text-ink">
                  {t(a.amountPaise > 0 ? "correctionUp" : "correctionDown", {
                    amount: inr(Math.abs(a.amountPaise)),
                  })}{" "}
                  <span className="font-normal text-body">
                    ·{" "}
                    <Link
                      href={appointmentHref(workspaceId, "clinic", a.reference)}
                      className={nameLink}
                    >
                      {a.reference}
                    </Link>
                  </span>
                </p>
                <p className="break-words text-body">{a.reason}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
