"use client";

import { TicketPercent } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { PublicOffer } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { offerTitle } from "./price-lines";

/** OF1 §5: one line saying that an offer applies at this clinic. The price itself is worked out when booking. */
export function OfferLine({ offer, className }: { offer: PublicOffer; className?: string }) {
  const t = useTranslations("offers");
  const locale = useLocale();
  return (
    <p className={cn("flex items-start gap-1.5 text-[13px] leading-5 text-ink", className)}>
      <TicketPercent aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-green-ink" />
      <span className="min-w-0 break-words">
        <span className="font-semibold">{offerTitle(offer, locale)}</span>
        {" · "}
        {offer.code ? t("useCode", { code: offer.code }) : t("automatic")}
        {offer.first_visit_only && <> · {t("firstVisit")}</>}
      </span>
    </p>
  );
}
