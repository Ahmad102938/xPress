"use client";

import { useEffect, useState } from "react";
import { TicketPercent } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { PublicOffer } from "@acurexpress/core";
import { cn } from "@acurexpress/ui";
import { SectionHeader } from "@/components/ui/section-header";
import { offerTitle } from "./price-lines";

/**
 * OF1 §5: live offers on Home, loaded after the page opens (Home is prerendered). Hidden while nothing is known, when there
 * are none, and on any error. The end date is stated as it is: no countdown and no "only a few left".
 */
export function HomeOffers({ className }: { className?: string }) {
  const t = useTranslations("offers");
  const locale = useLocale();
  const format = useFormatter();
  const [offers, setOffers] = useState<PublicOffer[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/directory/offers", { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ offers?: PublicOffer[] }>) : {}))
      .then((body: { offers?: PublicOffer[] }) => setOffers(body.offers ?? []))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  if (offers.length === 0) return null;
  return (
    <section aria-labelledby="offers-title" className={className} data-testid="home-offers">
      <SectionHeader
        id="offers-title"
        title={t("homeTitle")}
        subtitle={t("homeSubtitle")}
        accent="green"
      />
      <ul
        tabIndex={offers.length > 1 ? 0 : undefined}
        aria-labelledby="offers-title"
        className={cn("scroller -mx-4 gap-3 px-4 pb-1")}
      >
        {offers.map((o) => {
          const line = locale === "hi" ? o.line_hi : o.line_en;
          return (
            <li
              key={o.reference}
              className="flex w-[17.5rem] shrink-0 items-start gap-3 rounded-card border border-line bg-tint-teal p-3.5"
            >
              <TicketPercent aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-green-ink" />
              <div className="grid min-w-0 gap-1 text-sm text-body">
                <h3 className="text-[15px] leading-5 font-semibold break-words text-ink">
                  {offerTitle(o, locale)}
                </h3>
                {line && <p className="break-words">{line}</p>}
                <p className="font-medium text-ink">
                  {o.code ? t("useCode", { code: o.code }) : t("automatic")}
                </p>
                <p className="text-[13px] leading-[18px]">
                  {[
                    o.first_visit_only && t("firstVisit"),
                    o.min_fee_paise &&
                      t("minFee", {
                        amount: format.number(o.min_fee_paise / 100, {
                          style: "currency",
                          currency: "INR",
                          maximumFractionDigits: 0,
                        }),
                      }),
                    t("until", {
                      date: format.dateTime(new Date(o.ends_at), {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        timeZone: "Asia/Kolkata",
                      }),
                    }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
