import Link from "next/link";
import {
  ShieldAlert,
  ArrowRight,
  CalendarClock,
  Eye,
  FileWarning,
  GitPullRequestArrow,
  Store,
  TriangleAlert,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card, textLink } from "@/lib/ui";
import type { ShopCountRow } from "../data";

const ROWS = [
  ["profiles_in_review", "inReview", Eye, "/shops?view=in_review"],
  ["changes_pending", "changes", GitPullRequestArrow, "/shops/changes"],
  ["licences_expired", "expired", TriangleAlert, "/shops?view=licence_expired"],
  ["licences_due_soon", "dueSoon", CalendarClock, "/shops?view=licence_due_soon"],
  // P2: escalated profiles and change requests, together
  ["escalated", "escalated", ShieldAlert, "/shops/changes?status=escalated"],
  // P3: licences staff asked the partner to renew
  ["licences_needs_update", "needsUpdate", FileWarning, "/shops?view=licence_needs_update"],
] as const;

/**
 * Dashboard "Shop profiles" card (docs/specs/shop-partner-p1.md §13.2, D15): counts from
 * admin_shop_counts, shown only with partner.shop.read. Counts only, no PII.
 */
export async function ShopsCard({ counts }: { counts: ShopCountRow[] }) {
  const t = await getTranslations("shops.card");
  const count = (name: string) =>
    Number(counts.find((row) => row.view_name === name)?.item_count ?? 0);
  const value = (name: string) =>
    name === "escalated" ? count("changes_escalated") + count("profiles_escalated") : count(name);
  return (
    <section aria-labelledby="shops-card-title" className={cn(card, "mt-4 p-4 sm:p-6 md:mt-6")}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
        >
          <Store className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="shops-card-title" className="text-lg font-bold">
            {t("title")}
          </h2>
          <p className="text-sm text-body">{t("body")}</p>
        </div>
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 md:mt-4 lg:grid-cols-6">
        {ROWS.map(([name, label, Icon, href]) => (
          <li key={name}>
            <Link
              href={href}
              className="flex h-full min-h-11 flex-col justify-between rounded-lg bg-tint-blue-soft px-3 py-2 ring-1 ring-line hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
            >
              <span className="inline-flex items-start gap-1.5 text-xs leading-tight font-semibold text-body">
                <Icon aria-hidden="true" className="size-3.5 shrink-0 max-sm:hidden" />
                {t(label)}
              </span>
              <span className="mt-0.5 text-2xl font-bold text-ink tabular-nums">{value(name)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/shops" className={cn(textLink, "mt-3")}>
        {t("open")}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </section>
  );
}
