import type { Metadata } from "next";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { cn, InlineAlert } from "@acurexpress/ui";
import { PageHeader } from "@/components/page-header";
import { StaffShell } from "@/components/staff-shell";
import { requireStaff } from "@/features/gate/require-staff";
import {
  LISTING_READ_PERMISSIONS,
  listingCounts,
  listingList,
  parseListingSearch,
  parseListingView,
} from "@/features/listings/data";
import { LISTING_VIEWS } from "@/features/listings/schema";
import { card, field, secondaryButton } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("listings");
  return { title: t("title") };
}

/** Listings (docs/specs/listing-l1-public-directory.md §5.1): any partner read permission. */
export default async function ListingsPage({ searchParams }: PageProps<"/listings">) {
  const staff = await requireStaff();
  if (!LISTING_READ_PERMISSIONS.some((p) => staff.permissions.includes(p))) forbidden();
  const t = await getTranslations("listings");
  const query = await searchParams;
  const view = parseListingView(query.view);
  const search = parseListingSearch(query.q);
  const [counts, page] = await Promise.all([listingCounts(), listingList(view, search.q)]);

  return (
    <StaffShell staff={staff}>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <nav aria-label={t("viewsLabel")} className="mt-4 md:mt-6">
        <ul className="flex flex-wrap gap-2">
          {LISTING_VIEWS.map((key) => {
            const current = key === view;
            const count = key === "pins" ? counts.pins : key === "hidden" ? counts.hidden : null;
            return (
              <li key={key}>
                <Link
                  href={`/listings?view=${key}${search.q ? `&q=${encodeURIComponent(search.q)}` : ""}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 ring-line focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                    current
                      ? "bg-tint-blue text-deep-blue ring-brand-blue"
                      : "bg-panel text-body hover:bg-tint-blue-soft",
                  )}
                >
                  {t(`views.${key}`)}
                  {count !== null && <span className="tabular-nums">{count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {/* L2: partners' requests to move their map pin. */}
      <p className="mt-3 text-sm">
        <Link
          href="/listings/requests"
          className="inline-flex min-h-11 items-center font-semibold text-brand-blue underline"
        >
          {t("requestsLink", { count: counts.requests })}
        </Link>
      </p>
      <form
        method="get"
        role="search"
        className={cn(card, "mt-3 flex flex-wrap items-end gap-3 p-4 md:mt-4")}
      >
        <input type="hidden" name="view" value={view} />
        <label className="flex min-w-56 flex-1 flex-col text-sm font-semibold text-ink">
          {t("searchLabel")}
          <input
            name="q"
            type="search"
            defaultValue={search.q ?? ""}
            maxLength={60}
            className={cn(field, "mt-1")}
          />
        </label>
        <button type="submit" className={secondaryButton}>
          {t("searchSubmit")}
        </button>
      </form>
      {search.tooShort && <InlineAlert className="mt-3">{t("searchTooShort")}</InlineAlert>}
      {"error" in page ? (
        <InlineAlert className="mt-3 md:mt-4">{t("loadError")}</InlineAlert>
      ) : page.rows.length === 0 ? (
        <p className={cn(card, "mt-3 p-4 text-body md:mt-4 md:p-5")}>{t(`empty.${view}`)}</p>
      ) : (
        <ul className={cn(card, "mt-3 divide-y divide-line md:mt-4")}>
          {page.rows.map((row) => (
            <li key={row.application_id}>
              <Link
                href={`/listings/${row.reference}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">{row.name ?? row.reference}</span>
                  <span className="block text-sm text-body">
                    {t(`types.${row.type}`)} · {row.reference}
                    {row.city ? ` · ${row.city}` : ""}
                  </span>
                </span>
                <span className="text-sm font-semibold text-body">
                  {row.hidden
                    ? t("state.hidden")
                    : row.type === "independent_doctor"
                      ? t("state.noMap")
                      : row.pin_current
                        ? t("state.pinned")
                        : row.pin_state === "suggested"
                          ? t("state.suggested")
                          : t("state.noPin")}
                  {" · "}
                  {row.listed ? t("state.listed") : t("state.notListed")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StaffShell>
  );
}
