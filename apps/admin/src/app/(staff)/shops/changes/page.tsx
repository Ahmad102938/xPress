import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import { changeList, parseChangeKind, parseChangeStatus, shopCounts } from "@/features/shops/data";
import { CHANGE_KINDS } from "@/features/shops/schema";
import { ChangeList } from "@/features/shops/components/change-list";
import { ShopsTabs } from "@/features/shops/components/shops-tabs";
import { card, field, fieldLabel, secondaryButton } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shops.changes");
  return { title: t("metaTitle") };
}

/** Change requests (docs/specs/shop-partner-p1.md §13.2). Guarded by partner.shop.read. */
export default async function ShopChangesPage({ searchParams }: PageProps<"/shops/changes">) {
  const staff = await requireStaff("partner.shop.read");
  const t = await getTranslations("shops.changes");
  const tKind = await getTranslations("shops.kind");
  const query = await searchParams;
  const status = parseChangeStatus(query.status);
  const kind = parseChangeKind(query.kind);
  const [counts, page] = await Promise.all([shopCounts(), changeList(status, kind)]);
  const count = (name: string) =>
    Number(counts.find((row) => row.view_name === name)?.item_count ?? 0);

  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mt-4 md:mt-6">
        <ShopsTabs
          current="changes"
          counts={{ profiles: count("profiles_in_review"), changes: count("changes_pending") }}
        />
      </div>
      <nav aria-label={t("statusLabel")} className="mt-3 md:mt-4">
        <ul className="flex flex-wrap gap-2">
          {(["pending", "escalated", "decided"] as const).map((key) => {
            const current = key === status;
            const params = new URLSearchParams({ status: key, ...(kind ? { kind } : {}) });
            return (
              <li key={key}>
                <Link
                  href={`/shops/changes?${params.toString()}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-line focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                    current
                      ? "bg-tint-blue text-deep-blue ring-brand-blue"
                      : "bg-panel text-body hover:bg-tint-blue-soft",
                  )}
                >
                  {t(key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <form method="get" className={cn(card, "mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4")}>
        <input type="hidden" name="status" value={status} />
        <label className={cn(fieldLabel, "min-w-56 flex-1")}>
          {t("kindLabel")}
          <select name="kind" defaultValue={kind ?? ""} className={field}>
            <option value="">{t("allKinds")}</option>
            {CHANGE_KINDS.map((key) => (
              <option key={key} value={key}>
                {tKind(key)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={secondaryButton}>
          {t("filter")}
        </button>
      </form>
      {"error" in page ? (
        <InlineAlert className="mt-3 md:mt-4">
          {(await getTranslations("shops.errors"))(page.error)}
        </InlineAlert>
      ) : (
        <ChangeList
          key={`${status}:${kind ?? ""}`}
          status={status}
          kind={kind}
          initialRows={page.rows}
          initialNext={page.next}
        />
      )}
    </StaffShell>
  );
}
