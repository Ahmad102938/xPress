"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { waitingAge } from "@/lib/age";
import { card, tableHead } from "@/lib/ui";
import { loadShopPage } from "../actions";
import type { ShopCursor, ShopListRow, ShopView } from "../schema";
import { NameTile } from "@/components/name-tile";
import { EscalatedLabel, LicenceLabel, NeedsUpdateLabel, ShopStateLabel } from "./shop-status";

/**
 * Shop records (docs/specs/shop-partner-p1.md §13.2): a table from md (768 px) up, cards below. "Show
 * more" sends the database's own cursor back and appends.
 */
export function ShopList({
  view,
  q,
  initialRows,
  initialNext,
}: {
  view: ShopView;
  q: string | null;
  initialRows: ShopListRow[];
  initialNext: ShopCursor | null;
}) {
  const t = useTranslations("shops.list");
  const tViews = useTranslations("shops.views");
  const tAge = useTranslations("age");
  const tErr = useTranslations("shops.errors");
  const [rows, setRows] = useState(initialRows);
  const [next, setNext] = useState(initialNext);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (rows.length === 0) {
    return (
      <div className={cn(card, "mt-3 p-5 text-center md:mt-4 md:p-10")}>
        <p className="text-body">{q ? t("emptySearch") : t("empty")}</p>
      </div>
    );
  }

  const since = (row: ShopListRow) => {
    const age = waitingAge(row.state_changed_at);
    return age ? tAge(age.unit, { count: age.count }) : "—";
  };

  const more = () =>
    start(async () => {
      if (!next) return;
      setError(null);
      const result = await loadShopPage({ view, q: q ?? undefined, after: next });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setRows((current) => [...current, ...result.rows]);
      setNext(result.next);
    });

  const changes = (row: ShopListRow) =>
    row.open_changes > 0 ? t("openChanges", { count: row.open_changes }) : "—";

  return (
    <>
      <ul className="mt-3 space-y-3 md:mt-4 md:hidden">
        {rows.map((row) => (
          <li key={row.id} className={cn(card, "relative p-4")}>
            <div className="flex items-start gap-3">
              <NameTile name={row.display_name} logoSrc={`/api/shops/${row.id}/logo?v=list`} />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/shops/${row.id}`}
                  className="font-semibold text-ink after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-blue"
                >
                  {row.display_name || "—"}
                </Link>
                <p className="text-sm text-body">
                  <span className="font-mono text-xs">{row.reference}</span> · {row.city || "—"}
                </p>
              </div>
              <ChevronRight aria-hidden="true" className="mt-1 size-5 text-muted" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-body">
              <ShopStateLabel state={row.effective_state} />
              {row.escalated && <EscalatedLabel />}
              <LicenceLabel status={row.licence_status} />
              {row.licence_needs_update && <NeedsUpdateLabel />}
              {row.open_changes > 0 && <span>{changes(row)}</span>}
              <span>{since(row)}</span>
            </div>
          </li>
        ))}
      </ul>

      <div
        className={cn(card, "mt-3 hidden overflow-x-auto md:mt-4 md:block")}
        role="region"
        aria-label={tViews(view)}
        tabIndex={0}
      >
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className={tableHead}>
            <tr>
              <th scope="col" className="px-4 py-3">
                {t("colShop")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colStatus")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colLicence")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colChanges")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colSince")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line hover:bg-tint-blue-soft/60">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <NameTile
                      name={row.display_name}
                      logoSrc={`/api/shops/${row.id}/logo?v=list`}
                    />
                    <div className="min-w-0">
                      <Link
                        href={`/shops/${row.id}`}
                        className="font-semibold text-brand-blue hover:underline"
                      >
                        {row.display_name || "—"}
                      </Link>
                      <p className="text-body">
                        <span className="font-mono text-xs">{row.reference}</span> ·{" "}
                        {row.city || "—"}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <ShopStateLabel state={row.effective_state} />
                  {row.escalated && <EscalatedLabel />}
                  {row.licence_needs_update && <NeedsUpdateLabel className="ml-1" />}
                </td>
                <td className="px-4 py-3">
                  {row.licence_status === "valid" ? (
                    <span className="text-body">—</span>
                  ) : (
                    <LicenceLabel status={row.licence_status} />
                  )}
                </td>
                <td className="px-4 py-3 text-body tabular-nums">{changes(row)}</td>
                <td className="px-4 py-3 text-body">{since(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
      {next && (
        <div className="mt-3 flex justify-center md:mt-4">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={pending}
            aria-busy={pending}
            onClick={more}
          >
            {pending ? t("loading") : t("loadMore")}
          </Button>
        </div>
      )}
    </>
  );
}
