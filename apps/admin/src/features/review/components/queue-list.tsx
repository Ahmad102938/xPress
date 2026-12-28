"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { formatDateTime, waitingAge } from "@/lib/age";
import { card, tableHead } from "@/lib/ui";
import { loadQueuePage } from "../actions";
import type { QueueRow, QueueView } from "../data";
import { NameTile } from "@/components/name-tile";
import { ReviewStatusLabel } from "./review-status";

/**
 * The queue rows: a table from md (768 px) up, cards below. Load more calls loadQueuePage with the
 * last row's (sort_at, id) and appends (spec §9.1).
 */
export function QueueList({
  slug,
  view,
  q,
  initialRows,
  initialHasMore,
}: {
  slug: string;
  view: QueueView;
  q: string | null;
  initialRows: QueueRow[];
  initialHasMore: boolean;
}) {
  const t = useTranslations("review");
  const tAge = useTranslations("age");
  const tErr = useTranslations("review.errors");
  const [rows, setRows] = useState(initialRows);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = view === "hcq" || view === "applicant";

  if (rows.length === 0) {
    const empty = q
      ? t("queue.emptySearch")
      : view === "hcq"
        ? t("queue.emptyHcq")
        : t("queue.emptyOther");
    return (
      <div className={cn(card, "mt-3 p-5 text-center md:mt-4 md:p-10")}>
        <p className="text-body">{empty}</p>
      </div>
    );
  }

  const when = (row: QueueRow) => {
    if (!open) return formatDateTime(row.sort_at);
    const age = waitingAge(row.sort_at);
    return age ? t("queue.ago", { age: tAge(age.unit, { count: age.count }) }) : "—";
  };

  // Only an approved shop can have a logo (uploaded after approval); every other row keeps its letter tile
  // and makes no request.
  const logoSrc = (row: QueueRow) =>
    slug === "shop" && row.status === "approved" ? `/api/applications/${row.id}/logo` : null;

  const more = () =>
    start(async () => {
      const last = rows[rows.length - 1];
      if (!last) return;
      setError(null);
      const result = await loadQueuePage({
        slug,
        view,
        q: q ?? undefined,
        afterAt: last.sort_at,
        afterId: last.id,
      });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setRows((current) => [...current, ...result.rows]);
      setHasMore(result.hasMore);
    });

  return (
    <>
      <ul className="mt-3 space-y-3 md:mt-4 md:hidden">
        {rows.map((row) => (
          <li key={row.id} className={cn(card, "relative p-4")}>
            <div className="flex items-start gap-3">
              <NameTile name={row.business_name} logoSrc={logoSrc(row)} />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/queues/${slug}/${row.id}`}
                  className="font-semibold text-ink after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand-blue"
                >
                  {row.business_name ?? "—"}
                </Link>
                <p className="text-sm text-body">{row.city ?? "—"}</p>
              </div>
              <ChevronRight aria-hidden="true" className="mt-1 size-5 text-muted" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-body">
              <ReviewStatusLabel status={row.status} />
              <span>{when(row)}</span>
              {row.picked_up_by_name && <span>· {row.picked_up_by_name}</span>}
              {row.withdrawn && <span className="font-semibold">{t("queue.withdrawn")}</span>}
              {row.is_self && (
                <span className="font-semibold text-deep-blue">{t("queue.yourApplication")}</span>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div
        className={cn(card, "mt-3 hidden overflow-x-auto md:mt-4 md:block")}
        role="region"
        aria-label={t(`views.${view}`)}
        tabIndex={0}
      >
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className={tableHead}>
            <tr>
              <th scope="col" className="px-4 py-3">
                {t("queue.colBusiness")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("queue.colStatus")}
              </th>
              <th scope="col" className="px-4 py-3">
                {open ? t("queue.colWaiting") : t("queue.colDecided")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("queue.colPickedUp")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("queue.colRound")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("queue.colDocuments")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line hover:bg-tint-blue-soft/60">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <NameTile name={row.business_name} logoSrc={logoSrc(row)} />
                    <div className="min-w-0">
                      <Link
                        href={`/queues/${slug}/${row.id}`}
                        className="font-semibold text-brand-blue hover:underline"
                      >
                        {row.business_name ?? "—"}
                      </Link>
                      <p className="text-body">
                        {row.city ?? "—"}
                        {row.withdrawn && ` · ${t("queue.withdrawn")}`}
                        {row.is_self && ` · ${t("queue.yourApplication")}`}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <ReviewStatusLabel status={row.status} />
                </td>
                <td className="px-4 py-3 text-body">{when(row)}</td>
                <td className="px-4 py-3 text-body">{row.picked_up_by_name ?? "—"}</td>
                <td className="px-4 py-3 text-body tabular-nums">{row.review_round}</td>
                <td className="px-4 py-3 text-body tabular-nums">{row.document_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
      {hasMore && (
        <div className="mt-3 flex justify-center md:mt-4">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={pending}
            aria-busy={pending}
            onClick={more}
          >
            {pending ? t("queue.loading") : t("queue.loadMore")}
          </Button>
        </div>
      )}
    </>
  );
}
