"use client";

import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";

/** The offer's own words in the reader's language. */
export const offerTitle = (o: { title_en: string; title_hi: string }, locale: string) =>
  locale === "hi" ? o.title_hi : o.title_en;

/**
 * OF1 §5: the three lines of a visit with an offer: the doctor's fee, what HCQ takes off, and what is paid at the
 * clinic. `last` says what the third line is: still to pay, already paid, or none (a visit that did not happen).
 */
export function PriceLines({
  feePaise,
  discountPaise,
  title,
  last = "pay",
  className,
}: {
  feePaise: number;
  discountPaise: number;
  title: string | null;
  last?: "pay" | "paid" | null;
  className?: string;
}) {
  const t = useTranslations("offers");
  const format = useFormatter();
  const rupees = (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const row = "flex items-baseline justify-between gap-4";
  return (
    <dl className={cn("grid gap-1.5 text-sm text-body tabular-nums", className)}>
      <div className={row}>
        <dt>{t("fee")}</dt>
        <dd className="text-ink">{rupees(feePaise)}</dd>
      </div>
      <div className={row}>
        <dt className="min-w-0 break-words">
          {t("offer")}
          {title && <span className="block text-[13px] leading-[18px]">{title}</span>}
        </dt>
        <dd className="shrink-0 font-semibold text-green-ink">−{rupees(discountPaise)}</dd>
      </div>
      {last && (
        <div className={cn(row, "border-t border-line pt-1.5 text-ink")}>
          <dt className="font-semibold">{last === "pay" ? t("toPay") : t("paid")}</dt>
          <dd className="text-base font-bold">{rupees(feePaise - discountPaise)}</dd>
        </div>
      )}
    </dl>
  );
}
