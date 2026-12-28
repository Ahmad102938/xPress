"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { formatDateTime, waitingAge } from "@/lib/age";
import { card, tableHead } from "@/lib/ui";
import { loadChangePage } from "../actions";
import type { ChangeKind, ChangeListRow, TimeCursor } from "../schema";
import { ChangeStatusLabel, EscalatedLabel } from "./shop-status";

/**
 * Change requests (docs/specs/shop-partner-p1.md §13.2). A row opens the shop page at its change
 * requests card. Pending: oldest first, with the waiting age; decided: newest first.
 */
export function ChangeList({
  status,
  kind,
  initialRows,
  initialNext,
}: {
  status: "pending" | "escalated" | "decided";
  kind: ChangeKind | null;
  initialRows: ChangeListRow[];
  initialNext: TimeCursor | null;
}) {
  const t = useTranslations("shops.changes");
  const tList = useTranslations("shops.list");
  const tKind = useTranslations("shops.kind");
  const tAge = useTranslations("age");
  const tErr = useTranslations("shops.errors");
  const [rows, setRows] = useState(initialRows);
  const [next, setNext] = useState(initialNext);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (rows.length === 0) {
    return (
      <div className={cn(card, "mt-3 p-5 text-center md:mt-4 md:p-10")}>
        <p className="text-body">{t("empty")}</p>
      </div>
    );
  }

  const when = (row: ChangeListRow) => {
    if (status === "decided") return formatDateTime(row.closed_at);
    const age = waitingAge(row.created_at);
    return age ? t("waiting", { age: tAge(age.unit, { count: age.count }) }) : "—";
  };
  const href = (row: ChangeListRow) => `/shops/${row.partner_id}#change-requests`;

  const more = () =>
    start(async () => {
      if (!next) return;
      setError(null);
      const result = await loadChangePage({ status, kind: kind ?? undefined, after: next });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setRows((current) => [...current, ...result.rows]);
      setNext(result.next);
    });

  return (
    <>
      <ul className="mt-3 space-y-3 md:mt-4 md:hidden">
        {rows.map((row) => (
          <li key={row.id} className={cn(card, "relative p-4")}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <Link
                  href={href(row)}
                  className="font-semibold text-ink after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-blue"
                >
                  {row.display_name || "—"}
                </Link>
                <p className="text-sm text-body">
                  {tKind(row.kind)} · <span className="font-mono text-xs">{row.reference}</span>
                </p>
              </div>
              <ChevronRight aria-hidden="true" className="mt-1 size-5 text-muted" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-body">
              <ChangeStatusLabel status={row.status} />
              {row.escalated && <EscalatedLabel />}
              <span>{when(row)}</span>
            </div>
          </li>
        ))}
      </ul>

      <div
        className={cn(card, "mt-3 hidden overflow-x-auto md:mt-4 md:block")}
        role="region"
        aria-label={t(status)}
        tabIndex={0}
      >
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className={tableHead}>
            <tr>
              <th scope="col" className="px-4 py-3">
                {t("colShop")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colField")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colStatus")}
              </th>
              <th scope="col" className="px-4 py-3">
                {status === "pending" ? t("colWhen") : t("colClosed")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line hover:bg-tint-blue-soft/60">
                <td className="px-4 py-3">
                  <Link href={href(row)} className="font-semibold text-brand-blue hover:underline">
                    {row.display_name || "—"}
                  </Link>
                  <p className="font-mono text-xs text-body">{row.reference}</p>
                </td>
                <td className="px-4 py-3 text-ink">{tKind(row.kind)}</td>
                <td className="px-4 py-3">
                  <ChangeStatusLabel status={row.status} />
                  {row.escalated && <EscalatedLabel />}
                </td>
                <td className="px-4 py-3 text-body">{when(row)}</td>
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
            {pending ? tList("loading") : tList("loadMore")}
          </Button>
        </div>
      )}
    </>
  );
}
