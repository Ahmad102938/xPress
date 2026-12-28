import { Wallet } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Card } from "@/features/portal-shell/ui/card";
import type { ClinicStatement, DoctorWeek } from "./data";

/** C8a: the clinic's weekly statements (commission due to HCQ) or the doctor's weekly visits (information only). */
export async function EarningsView({
  side,
  statements,
  weeks,
}: {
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
          <p className="px-4 pb-3.5 text-body sm:px-5 md:pb-5">{t("doctorEmpty")}</p>
        ) : (
          <ul className="divide-y divide-line px-4 pb-3 sm:px-5">
            {weeks.map((w) => (
              <li key={`${w.weekStart}-${w.clinic}`} className="grid gap-0.5 py-3 text-sm">
                <p className="font-semibold text-ink">{t("weekOf", { date: date(w.weekStart) })}</p>
                <p className="text-body">
                  {w.clinic} · {t("visits", { count: w.visits })} · {inr(w.feesPaise)}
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
        <p className="px-4 pb-3.5 text-body sm:px-5 md:pb-5">{t("clinicEmpty")}</p>
      ) : (
        <ul className="divide-y divide-line px-4 pb-3 sm:px-5">
          {statements.map((s) => (
            <li key={s.id} className="grid gap-1 py-3 text-sm">
              <p className="font-semibold text-ink">{t("weekOf", { date: date(s.weekStart) })}</p>
              <p className="text-body">
                {t("visits", { count: s.visits })} · {t("collected", { amount: inr(s.feesPaise) })}{" "}
                · {t("fee", { rate: (s.feeBps / 100).toFixed(2), amount: inr(s.platformFeePaise) })}
              </p>
              {(s.unmarked > 0 || s.noShows > 0) && (
                <p className="text-body">
                  {t("unmarked", { unmarked: s.unmarked, noShows: s.noShows })}
                </p>
              )}
              <p className="font-semibold text-ink">
                {t("due", { amount: inr(s.amountDuePaise) })} ·{" "}
                {s.status === "settled" && s.settledOn
                  ? t("settledOn", { date: date(s.settledOn) })
                  : t("awaiting")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
