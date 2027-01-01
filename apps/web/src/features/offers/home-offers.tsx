"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy, TicketPercent } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { PublicOffer } from "@acurexpress/core";
import { Button, cn } from "@acurexpress/ui";
import { SectionHeader } from "@/components/ui/section-header";
import { Link } from "@/i18n/navigation";
import { offerTitle } from "./price-lines";
import { offerSaving } from "./saving";

/**
 * OF1 §5: live offers on Home, loaded after the page opens (Home is prerendered). Hidden while nothing is known, when there
 * are none, and on any error. The end date is stated as it is: no countdown and no "only a few left".
 */
export function HomeOffers({ className }: { className?: string }) {
  const t = useTranslations("offers");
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
        className={cn("scroller -mx-4 gap-3 px-4 pb-1 md:gap-4")}
      >
        {offers.map((o) => (
          <OfferCard key={o.reference} offer={o} alone={offers.length === 1} />
        ))}
      </ul>
    </section>
  );
}

/**
 * One offer as a promotion: what the patient saves in large type, the code to copy, and a way to use it. Who funds it is not
 * the patient's concern, so it is not said. Its conditions stay on the card.
 */
function OfferCard({ offer: o, alone }: { offer: PublicOffer; alone: boolean }) {
  const t = useTranslations("offers");
  const locale = useLocale();
  const format = useFormatter();
  const rupees = (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const title = offerTitle(o, locale);
  const line = locale === "hi" ? o.line_hi : o.line_en;
  const saving = offerSaving(o);
  const big =
    saving === null
      ? null
      : saving.percent !== undefined
        ? t("percentOff", { percent: saving.percent })
        : t(saving.upTo ? "upToOff" : "amountOff", { amount: rupees(saving.paise) });
  return (
    <li
      className={cn(
        "relative flex shrink-0 flex-col overflow-hidden rounded-card bg-deep-blue p-4 text-white md:p-5",
        alone
          ? "w-full md:flex-row md:items-center md:justify-between md:gap-8"
          : "w-[18.5rem] md:w-[22rem]",
      )}
    >
      <TicketPercent
        aria-hidden="true"
        className="pointer-events-none absolute -top-5 -right-5 size-28 rotate-12 text-white/10"
      />
      <div className="relative grid min-w-0 gap-1">
        <h3 className="text-sm leading-5 font-semibold break-words text-white">{title}</h3>
        {big && (
          <p className="text-[28px] leading-9 font-extrabold tracking-tight md:text-4xl md:leading-11">
            {big}
            {saving?.percent !== undefined && saving.paise > 0 && (
              <span className="ml-2 text-sm font-semibold tracking-normal">
                {t("upTo", { amount: rupees(saving.paise) })}
              </span>
            )}
          </p>
        )}
        <p className="text-sm leading-5 break-words">{line || t("promo")}</p>
        <p className="mt-1 text-[13px] leading-[18px] text-white/85">
          {[
            o.first_visit_only && t("firstVisit"),
            o.min_fee_paise && t("minFee", { amount: rupees(o.min_fee_paise) }),
            t("until", {
              date: format.dateTime(new Date(o.ends_at), {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "Asia/Kolkata",
              }),
            }),
            t("takingPart"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div
        className={cn(
          "relative mt-auto flex flex-wrap items-center gap-2 pt-4",
          alone && "md:mt-0 md:shrink-0 md:pt-0",
        )}
      >
        {o.code ? (
          <CopyCode code={o.code} />
        ) : (
          <p className="w-full text-sm font-semibold">{t("automatic")}</p>
        )}
        <Button asChild variant="amber" className="flex-1 md:flex-none">
          <Link href="/clinics">
            {t("bookNow")}
            <span className="sr-only">: {title}</span>
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </li>
  );
}

/** The code is the button: press to copy it, then paste it when booking. */
function CopyCode({ code }: { code: string }) {
  const t = useTranslations("offers");
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`${t("copyCode")} ${code}`}
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border-2 border-dashed border-white/70 px-3 text-sm font-bold tracking-wide hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none md:flex-none"
      >
        {code}
        {copied ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        {copied && <span className="text-[13px] font-semibold tracking-normal">{t("copied")}</span>}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? t("copied") : ""}
      </span>
    </>
  );
}
