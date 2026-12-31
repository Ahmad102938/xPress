import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { offerList } from "@/features/offers/data";
import { offerValue } from "@/features/offers/describe";
import { inr, OFFER_TABS, parsePage, parseTab } from "@/features/offers/model";
import { OffersSwitch } from "@/features/offers/offer-actions";
import { PhasePill } from "@/features/offers/phase-pill";
import { formatDateTime } from "@/lib/age";
import { card, focusRing, primaryButton, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offers");
  return { title: t("title") };
}

/** OF1 (docs/specs/offers-of1-discounts.md): offers on clinic visits, paid for by HCQ; offers.manage (Super Admin). */
export default async function OffersPage({ searchParams }: PageProps<"/offers">) {
  const staff = await requireStaff("offers.manage");
  const t = await getTranslations("offers");
  const sp = await searchParams;
  const tab = parseTab(sp.tab);
  const page = parsePage(sp.page);
  const list = await offerList(tab, page);
  return (
    <StaffShell staff={staff}>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <Link href="/offers/new" className={primaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            {t("new")}
          </Link>
        }
      />
      {list && (
        <section
          aria-labelledby="offers-switch"
          className={`${card} mt-4 flex flex-wrap items-center justify-between gap-3 p-4 md:mt-6 md:p-5`}
        >
          <div className="min-w-0">
            <h2 id="offers-switch" className="text-base font-bold text-ink">
              {t(list.settings.open ? "switch.isOpen" : "switch.isClosed")}
            </h2>
            <p className="text-sm text-body">
              {t("switch.about", { count: list.settings.clinicsAccepting })}
            </p>
          </div>
          <OffersSwitch open={list.settings.open} flagOn={getFlags().offers} />
        </section>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 md:mt-4">
        <nav
          aria-label={t("tabsLabel")}
          className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
        >
          <ul className="flex min-w-max gap-2">
            {OFFER_TABS.map((k) => (
              <li key={k}>
                <Link
                  href={`/offers?tab=${k}`}
                  aria-current={k === tab ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold",
                    focusRing,
                    k === tab
                      ? "border-brand-blue bg-brand-blue text-white"
                      : "border-line bg-panel text-ink hover:bg-tint-blue-soft",
                  )}
                >
                  {t(`tabs.${k}`)}
                  {k === "waiting" && list && (
                    <span className="tabular-nums">({list.settings.waiting})</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      {list === null ? (
        <InlineAlert variant="error" className="mt-4 md:mt-6">
          {t("loadError")}
        </InlineAlert>
      ) : list.rows.length === 0 ? (
        <div className={`${card} mt-3 p-4 text-body md:mt-4 md:p-5`}>
          <p>{t(`empty.${tab}`)}</p>
          {(tab === "running" || tab === "draft") && (
            <Link href="/offers/new" className={textLink}>
              {t("newFirst")}
            </Link>
          )}
        </div>
      ) : (
        <ul className="mt-3 grid gap-3 md:mt-4">
          {list.rows.map((o) => (
            <li key={o.id} className={`${card} grid gap-2 p-4 md:p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold break-words text-ink">
                  <Link href={`/offers/${o.id}`} className={cn("hover:underline", focusRing)}>
                    {o.name}
                  </Link>{" "}
                  <span className="text-sm font-normal text-body">{o.reference}</span>
                </h2>
                <PhasePill phase={o.phase} />
              </div>
              <p className="text-sm text-ink">
                <span className="font-semibold">{offerValue(o, t)}</span> ·{" "}
                {o.kind === "automatic"
                  ? t("automatic")
                  : o.code
                    ? t("withCode", { code: o.code })
                    : t("noCode")}
              </p>
              <p className="text-sm text-body">
                {t("dates", { from: formatDateTime(o.startsAt), to: formatDateTime(o.endsAt) })}
              </p>
              <p className="text-sm text-body">
                {t("usage", {
                  uses: o.uses,
                  max: o.maxUses,
                  spent: inr(o.committedPaise),
                  budget: inr(o.budgetPaise),
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
      {list && (page > 1 || list.more) && (
        <nav aria-label={t("pagesLabel")} className="mt-3 flex gap-4">
          {page > 1 && (
            <Link className={textLink} href={`/offers?tab=${tab}&page=${page - 1}`}>
              {t("newer")}
            </Link>
          )}
          {list.more && (
            <Link className={textLink} href={`/offers?tab=${tab}&page=${page + 1}`}>
              {t("older")}
            </Link>
          )}
        </nav>
      )}
    </StaffShell>
  );
}
