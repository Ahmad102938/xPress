import { Wallet } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import type { ClinicStatement, DoctorWeek } from "./data";

/** C8a: the clinic's weekly statements (commission due to HCQ) or the doctor's weekly visits (information only). */
export async function EarningsView({
  workspaceId,
  side,
  statements,
  weeks,
}: {
  workspaceId: string;
  side: "clinic" | "doctor";
  statements: ClinicStatement[];
  weeks: DoctorWeek[];
}) {
  const t = await getTranslations("portal.statements");
  const format = await getFormatter();
  const inr = (p: number) =>
    format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 2 });
  const date = (d: string) =>
    format.dateTime(new Date(`${d}T00:00:00+05:30`), { dateStyle: "medium" });
  if (side === "doctor")
    return (
      <Card title={t("doctorTitle")} icon={Wallet} description={t("doctorIntro")}>
        {weeks.length === 0 ? (
          <p className="text-body">{t("doctorEmpty")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {weeks.map((w) => (
              <li key={`${w.weekStart}-${w.clinic}`} className="grid gap-0.5 py-3 text-sm">
                <p className="font-semibold text-ink">{t("weekOf", { date: date(w.weekStart) })}</p>
                <p className="text-body">
                  <Link href={workspaceHref(workspaceId, "doctor/clinics")} className={nameLink}>
                    {w.clinic}
                  </Link>{" "}
                  · {t("visits", { count: w.visits })} · {inr(w.feesPaise)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  return (
    <Card title={t("clinicTitle")} icon={Wallet} description={t("clinicIntro")}>
      {statements.length === 0 ? (
        <p className="text-body">{t("clinicEmpty")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {statements.map((s) => (
            <li key={s.id} className="grid gap-1 py-3 text-sm">
              <p className="font-semibold text-ink">{t("weekOf", { date: date(s.weekStart) })}</p>
              <p className="text-body">
                {t("visits", { count: s.visits })} · {t("fees", { amount: inr(s.feesPaise) })} ·{" "}
                {t("fee", { rate: (s.feeBps / 100).toFixed(2), amount: inr(s.platformFeePaise) })}
              </p>
              {(s.unmarked > 0 || s.noShows > 0) && (
                <p className="text-body">
                  {t("unmarked", { unmarked: s.unmarked, noShows: s.noShows })}
                </p>
              )}
              <OfferLines s={s} />
              <p className="font-semibold text-ink">
                <DueLine s={s} />
              </p>
              <Link
                href={workspaceHref(workspaceId, `earnings/${s.id}`)}
                className={`${buttonClass.link} w-fit`}
              >
                {t("details")}
                <span className="sr-only">: {t("weekOf", { date: date(s.weekStart) })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function money() {
  const format = await getFormatter();
  return {
    inr: (p: number) =>
      format.number(p / 100, { style: "currency", currency: "INR", maximumFractionDigits: 2 }),
    date: (d: string) => format.dateTime(new Date(`${d}T00:00:00+05:30`), { dateStyle: "medium" }),
  };
}

/** OF1: offers HCQ repays, offers lost because the visit was not marked, and corrections. Nothing when all are zero. */
export async function OfferLines({ s }: { s: ClinicStatement }) {
  const t = await getTranslations("portal.statements");
  const { inr } = await money();
  return (
    <>
      {s.offersPaise > 0 && (
        <p className="text-body">{t("offers", { amount: inr(s.offersPaise) })}</p>
      )}
      {s.unmarkedOffersPaise > 0 && (
        <p className="text-body">{t("offersLost", { amount: inr(s.unmarkedOffersPaise) })}</p>
      )}
      {s.adjustmentsPaise !== 0 && (
        <p className="text-body">
          {t(s.adjustmentsPaise > 0 ? "correctionUp" : "correctionDown", {
            amount: inr(Math.abs(s.adjustmentsPaise)),
          })}
        </p>
      )}
    </>
  );
}

/** Who pays how much, and whether it is done. */
export async function DueLine({ s }: { s: ClinicStatement }) {
  const t = await getTranslations("portal.statements");
  const { inr, date } = await money();
  if (s.amountDuePaise === 0) return <>{t("nothingDue")}</>;
  return (
    <>
      {t(s.dueTo === "partner" ? "dueToYou" : "due", { amount: inr(s.amountDuePaise) })} ·{" "}
      {s.status === "settled" && s.settledOn
        ? t("settledOn", { date: date(s.settledOn) })
        : t("awaiting")}
    </>
  );
}
