import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";

export type ShopsTab = "applications" | "profiles" | "changes";

const HREFS: Record<ShopsTab, string> = {
  applications: "/queues/shop",
  profiles: "/shops",
  changes: "/shops/changes",
};

/** Only the shop queue shows the tab strip (docs/specs/shop-partner-p1.md §13.1). */
export function showsShopsTabs(slug: string): boolean {
  return slug === "shop";
}

/**
 * Applications | Profiles | Change requests (§13.1, U4), built like QueueTabs: links, the current one
 * carries aria-current and a bar. Optional counts come from admin_shop_counts.
 */
export async function ShopsTabs({
  current,
  counts,
}: {
  current: ShopsTab;
  counts?: Partial<Record<ShopsTab, number>>;
}) {
  const t = await getTranslations("shops.tabs");
  return (
    <nav aria-label={t("label")} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-line">
        {(Object.keys(HREFS) as ShopsTab[]).map((key) => {
          const active = key === current;
          const count = counts?.[key];
          return (
            <li key={key}>
              <Link
                href={HREFS[key]}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-11 items-center gap-2 rounded-t-lg px-3 text-sm font-semibold text-body hover:bg-tint-blue-soft hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                  active &&
                    "text-brand-blue after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-blue",
                )}
              >
                {t(key)}
                {count !== undefined && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs tabular-nums",
                      active ? "bg-tint-blue text-deep-blue" : "bg-page text-body",
                    )}
                  >
                    {count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
