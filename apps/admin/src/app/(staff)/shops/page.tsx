import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn, FieldError, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { parseShopSearch, parseShopView, shopCounts, shopList } from "@/features/shops/data";
import { SHOP_VIEWS } from "@/features/shops/schema";
import { ShopList } from "@/features/shops/components/shop-list";
import { ShopsTabs } from "@/features/shops/components/shops-tabs";
import { card, field, secondaryButton, textLink } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shops.list");
  return { title: t("metaTitle") };
}

/** Shop profiles (docs/specs/shop-partner-p1.md §13.2). Guarded by partner.shop.read. */
export default async function ShopsPage({ searchParams }: PageProps<"/shops">) {
  const staff = await requireStaff("partner.shop.read");
  const t = await getTranslations("shops.list");
  const tViews = await getTranslations("shops.views");
  const query = await searchParams;
  const view = parseShopView(query.view);
  const search = parseShopSearch(query.q);
  const [counts, page] = await Promise.all([shopCounts(), shopList(view, search.q)]);
  const count = (name: string) =>
    Number(counts.find((row) => row.view_name === name)?.item_count ?? 0);

  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <ShopsTabs
          current="profiles"
          counts={{ profiles: count("profiles_in_review"), changes: count("changes_pending") }}
        />
      </div>
      <nav
        aria-label={t("viewsLabel")}
        className="-mx-4 mt-3 overflow-x-auto px-4 sm:mx-0 sm:px-0 md:mt-4"
      >
        <ul className="flex min-w-max flex-wrap gap-2">
          {SHOP_VIEWS.map((key) => {
            const current = key === view;
            const params = new URLSearchParams({ view: key, ...(search.q ? { q: search.q } : {}) });
            return (
              <li key={key}>
                <Link
                  href={`/shops?${params.toString()}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-line focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                    current
                      ? "bg-tint-blue text-deep-blue ring-brand-blue"
                      : "bg-panel text-body hover:bg-tint-blue-soft",
                  )}
                >
                  {tViews(key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <form
        method="get"
        role="search"
        className={cn(card, "mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4")}
      >
        <input type="hidden" name="view" value={view} />
        <label className="flex min-w-56 flex-1 flex-col text-sm font-semibold text-ink">
          {t("searchLabel")}
          <span className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 mt-0.5 size-4 -translate-y-1/2 text-muted"
            />
            <input
              name="q"
              type="search"
              defaultValue={typeof query.q === "string" ? query.q.slice(0, 60) : ""}
              maxLength={60}
              aria-invalid={search.invalid ? true : undefined}
              aria-describedby={search.invalid ? "shops-search-hint" : undefined}
              className={cn(field, "pl-9")}
            />
          </span>
        </label>
        <button type="submit" className={secondaryButton}>
          {t("search")}
        </button>
        {(search.q || search.invalid) && (
          <a href={`/shops?view=${view}`} className={textLink}>
            {t("clear")}
          </a>
        )}
        {search.invalid && (
          <FieldError id="shops-search-hint" className="w-full">
            {t("searchHint")}
          </FieldError>
        )}
      </form>
      {"error" in page ? (
        <InlineAlert className="mt-3 md:mt-4">
          {(await getTranslations("shops.errors"))(page.error)}
        </InlineAlert>
      ) : (
        <ShopList
          key={`${view}:${search.q ?? ""}`}
          view={view}
          q={search.q}
          initialRows={page.rows}
          initialNext={page.next}
        />
      )}
    </StaffShell>
  );
}
