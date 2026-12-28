"use client";

import { useState, useTransition } from "react";
import { History } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, cn, InlineAlert } from "@acurexpress/ui";
import { formatDateTime } from "@/lib/age";
import { card } from "@/lib/ui";
import { loadHistoryPage } from "../actions";
import type { Actor, HistoryRow, TimeCursor } from "../schema";

/**
 * History of one shop record (docs/specs/shop-partner-p1.md §13.2, D14): audit rows about the record and
 * its files, newest first, each with the reason looked up through ref. "Show older" pages by cursor.
 */
export function HistoryTimeline({
  shopId,
  initialRows,
  initialNext,
}: {
  shopId: string;
  initialRows: HistoryRow[];
  initialNext: TimeCursor | null;
}) {
  const t = useTranslations("shops.detail");
  const tAudit = useTranslations("audit");
  const tState = useTranslations("shops.state");
  const tKind = useTranslations("shops.kind");
  const tErr = useTranslations("shops.errors");
  const [rows, setRows] = useState(initialRows);
  const [next, setNext] = useState(initialNext);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const actionLabel = (action: string) => {
    const key = `actions.${action}`;
    return tAudit.has(key as never) ? tAudit(key as never) : action;
  };
  const actorLabel = (actor: Actor) =>
    actor.kind === "staff"
      ? (actor.name ?? t("actorUnknown"))
      : actor.kind === "owner"
        ? t("actor.partner")
        : t("actor.system");
  const stateLabel = (value: unknown) =>
    typeof value === "string" && tState.has(value as never)
      ? tState(value as never)
      : String(value);
  const fieldsLabel = (value: unknown) =>
    Array.isArray(value)
      ? value
          .map((field) =>
            typeof field === "string" && tKind.has(field as never)
              ? tKind(field as never)
              : String(field),
          )
          .join(", ")
      : null;

  const more = () =>
    start(async () => {
      if (!next) return;
      setError(null);
      const result = await loadHistoryPage({ shopId, before: next });
      if (!result.ok) {
        setError(tErr(result.error));
        return;
      }
      setRows((current) => [...current, ...result.rows]);
      setNext(result.next);
    });

  return (
    <section
      id="history"
      aria-labelledby="history-title"
      className={cn(card, "scroll-mt-24 p-4 sm:p-6")}
    >
      <h2 id="history-title" className="flex items-center gap-2 text-lg font-bold">
        <History aria-hidden="true" className="size-5 text-brand-blue" />
        {t("historyTitle")}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-body">{t("historyEmpty")}</p>
      ) : (
        <ol className="mt-3 space-y-3 border-l-2 border-line pl-4 md:mt-4 md:space-y-4">
          {rows.map((row) => {
            const fields = fieldsLabel(row.metadata.fields);
            return (
              <li key={row.id}>
                <p className="text-sm font-semibold text-ink">{actionLabel(row.action)}</p>
                <p className="text-xs text-body">
                  {actorLabel(row.actor)} · {formatDateTime(row.created_at)}
                </p>
                {row.metadata.from !== undefined && row.metadata.to !== undefined && (
                  <p className="mt-1 text-sm text-ink">
                    {t("historyState", {
                      from: stateLabel(row.metadata.from),
                      to: stateLabel(row.metadata.to),
                    })}
                  </p>
                )}
                {fields && (
                  <p className="mt-1 text-sm text-body">{t("historyFields", { fields })}</p>
                )}
                {row.reason && (
                  <p className="mt-1 text-sm whitespace-pre-line text-body">
                    {t("historyReason", { reason: row.reason })}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {error && <InlineAlert className="mt-3">{error}</InlineAlert>}
      {next && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11 md:mt-4"
          disabled={pending}
          aria-busy={pending}
          onClick={more}
        >
          {pending ? t("historyLoading") : t("historyMore")}
        </Button>
      )}
    </section>
  );
}
