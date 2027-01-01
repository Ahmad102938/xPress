"use client";

import Link from "next/link";
import { nameLink } from "@/lib/ui";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  Button,
  InlineAlert,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@acurexpress/ui";
import type { AuditFilters, AuditRow } from "@/features/staff/data";
import { formatDateTime } from "@/lib/age";
import { loadMoreAudit } from "../actions";

/** Audit rows with keyset "Load more" and a details drawer (metadata keys; values only if allowed). */
export function AuditTable({
  initial,
  filters,
  staffNames,
  pageSize,
}: {
  initial: AuditRow[];
  filters: AuditFilters;
  staffNames: Record<string, string>;
  pageSize: number;
}) {
  const t = useTranslations("audit");
  const actionLabel = (action: string) =>
    t.has(`actions.${action}` as never) ? t(`actions.${action}` as never) : action;
  const [rows, setRows] = useState(initial);
  const [done, setDone] = useState(initial.length < pageSize);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<AuditRow | null>(null);
  const [pending, start] = useTransition();

  const actor = (row: AuditRow) => {
    const name = auditActorLabel(row, staffNames, (k) => t(k));
    // staffNames is only filled for viewers who may open staff records.
    return row.actor_id && staffNames[row.actor_id] ? (
      <Link href={`/staff/${row.actor_id}`} className={nameLink}>
        {name}
      </Link>
    ) : (
      name
    );
  };

  function more() {
    const last = rows[rows.length - 1];
    if (!last) return;
    start(async () => {
      setFailed(false);
      const result = await loadMoreAudit({ filters, cursor: { at: last.created_at, id: last.id } });
      if (!result.ok) return setFailed(true);
      setRows((current) => [
        ...current,
        ...result.rows.filter((r) => !current.some((c) => c.id === r.id)),
      ]);
      if (result.rows.length < pageSize) setDone(true);
    });
  }

  if (rows.length === 0)
    return (
      <p className="mt-4 rounded-2xl border border-line bg-panel p-5 text-center text-body md:mt-6 md:p-8">
        {t("empty")}
      </p>
    );

  return (
    <>
      <div
        className="relative mt-3 overflow-x-auto rounded-2xl border border-line bg-panel shadow-[var(--shadow-panel)] md:mt-4"
        role="region"
        aria-label={t("title")}
        tabIndex={0}
      >
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-tint-blue-soft text-xs font-semibold tracking-wide text-body uppercase">
            <tr>
              <th scope="col" className="px-4 py-3">
                {t("colTime")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colAction")}
              </th>
              <th scope="col" className="px-4 py-3">
                {t("colActor")}
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">{t("details")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line hover:bg-tint-blue-soft/60">
                <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(row.created_at)}</td>
                <td className="px-4 py-3">
                  <span className="block font-semibold text-ink">{actionLabel(row.action)}</span>
                  <span className="block font-mono text-xs text-body">{row.action}</span>
                </td>
                <td className="px-4 py-3">{actor(row)}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11"
                    onClick={() => setOpen(row)}
                  >
                    {t("details")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {failed && <InlineAlert className="mt-3">{t("invalidFilter")}</InlineAlert>}
      {done ? (
        <p className="mt-3 text-sm text-body">{t("end")}</p>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11"
          disabled={pending}
          aria-busy={pending}
          onClick={more}
        >
          {pending ? t("loading") : t("loadMore")}
        </Button>
      )}
      <Sheet open={open !== null} onOpenChange={(value) => !value && setOpen(null)}>
        <SheetContent closeLabel={t("close")}>
          <SheetTitle>{t("drawerTitle")}</SheetTitle>
          <SheetDescription>
            {open ? `${open.action} · ${formatDateTime(open.created_at)}` : ""}
          </SheetDescription>
          {open && (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm md:mt-4">
              <dt className="font-semibold">{t("colActor")}</dt>
              <dd>{actor(open)}</dd>
              <dt className="font-semibold">{t("colSubject")}</dt>
              <dd className="font-mono break-all">{open.subject_type ?? "—"}</dd>
              {Object.entries((open.metadata ?? {}) as Record<string, unknown>).map(
                ([key, value]) => (
                  <div key={key} className="contents">
                    <dt className="font-mono">{key}</dt>
                    <dd className="break-all">
                      {value === null ? (
                        <em className="text-muted">{t("hidden")}</em>
                      ) : (
                        String(typeof value === "object" ? JSON.stringify(value) : value)
                      )}
                    </dd>
                  </div>
                ),
              )}
            </dl>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

/**
 * BP0a B4: who did it. Staff by name (with staff.read); a booking event with no actor was the patient (the
 * database hides who); other actorless rows are the system; applicants only on application events; any other
 * non-staff actor is a partner.
 */
export function auditActorLabel(
  // The generated type says string, but the database returns null for patient and system actors.
  row: { actor_id: string | null; action: string },
  staffNames: Record<string, string>,
  t: (key: "patient" | "system" | "applicant" | "partner") => string,
): string {
  // The database hides the actor only for a patient's own booking, review and offer events.
  if (!row.actor_id)
    return /^(appointment|review)\.|^offer\.used$/.test(row.action) ? t("patient") : t("system");
  const staff = staffNames[row.actor_id];
  if (staff) return staff;
  return /^partner_(application|document)\./.test(row.action) ? t("applicant") : t("partner");
}
