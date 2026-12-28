"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { StatementDetail } from "@/portal/data";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { DataTable, type Column } from "@/features/portal-shell/ui/data-table";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { SidePanel } from "@/features/portal-shell/ui/side-panel";
import { Status } from "@/features/portal-shell/ui/status";

/** Statements table and detail drawer. Line labels come from the data only (D9). */
export function StatementsTable({ rows }: { rows: StatementDetail[] }) {
  const t = useTranslations("portal.earnings");
  const tUi = useTranslations("portal.ui");
  const format = useFormatter();
  const notConnected = useNotConnected();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((r) => r.id === openId) ?? null;
  if (rows.length === 0)
    return (
      <EmptyState compact illustration="wallet" title={t("emptyTitle")} body={t("emptyBody")} />
    );
  const money = (n: number) => f.signedRupees(format, n);
  const columns: Column<StatementDetail>[] = [
    {
      key: "id",
      header: t("columns.id"),
      cell: (r) => (
        <span className="font-semibold whitespace-nowrap text-deep-blue tabular-nums">{r.id}</span>
      ),
    },
    {
      key: "period",
      header: t("columns.period"),
      cell: (r) => (
        <span className="md:whitespace-nowrap">
          {t("detailPeriod", {
            from: f.date(format, r.periodFrom),
            to: f.date(format, r.periodTo),
          })}
        </span>
      ),
    },
    {
      key: "gross",
      header: t("columns.gross"),
      align: "right",
      cell: (r) => <span className="tabular-nums">{money(r.gross)}</span>,
    },
    {
      key: "deductions",
      header: t("columns.deductions"),
      align: "right",
      cell: (r) => <span className="tabular-nums">{money(-r.deductions)}</span>,
    },
    {
      key: "adjustments",
      header: t("columns.adjustments"),
      align: "right",
      cell: (r) => <span className="tabular-nums">{money(r.adjustments)}</span>,
    },
    {
      key: "net",
      header: t("columns.net"),
      align: "right",
      cell: (r) => <span className="font-bold text-ink tabular-nums">{money(r.net)}</span>,
    },
    {
      key: "status",
      header: t("columns.status"),
      cell: (r) => <Status kind="statement" value={r.status} />,
    },
    {
      key: "paid",
      header: t("columns.paid"),
      cell: (r) => <span className="md:whitespace-nowrap">{f.date(format, r.paidOn)}</span>,
    },
    {
      key: "actions",
      header: t("columns.actions"),
      hideLabelOnMobile: true,
      align: "right",
      cell: (r) => (
        <span className="inline-flex gap-1">
          <button
            type="button"
            onClick={() => setOpenId(r.id)}
            aria-label={`${tUi("view")} ${r.id}`}
            className={cn(buttonClass.secondary, "min-h-10 px-3")}
          >
            {tUi("view")}
          </button>
          <button
            type="button"
            onClick={notConnected}
            aria-label={t("downloadLabel", { id: r.id })}
            className="inline-flex size-11 items-center justify-center rounded-xl text-brand-blue hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
          >
            <Download aria-hidden="true" className="size-5" />
          </button>
        </span>
      ),
    },
  ];
  return (
    <>
      <DataTable
        caption={t("statementsTitle")}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        selectedKey={openId}
      />
      <SidePanel
        open={!!open}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={
          open && (
            <>
              {t("detailTitle", { id: open.id })}
              <Status kind="statement" value={open.status} />
            </>
          )
        }
        description={
          open
            ? t("detailPeriod", {
                from: f.date(format, open.periodFrom),
                to: f.date(format, open.periodTo),
              })
            : undefined
        }
        footer={
          open && (
            <button
              type="button"
              onClick={notConnected}
              className={cn(buttonClass.secondary, "w-full")}
            >
              <Download aria-hidden="true" className="size-4" />
              {t("download")}
            </button>
          )
        }
      >
        {open && (
          <>
            <table className="w-full text-sm">
              <caption className="sr-only">{t("detailTitle", { id: open.id })}</caption>
              <tbody>
                {open.lines.map((l, i) => (
                  <tr key={i} className="border-b border-line">
                    <th scope="row" className="py-3 text-left font-medium text-ink">
                      {l.label}
                    </th>
                    <td className="py-3 text-right tabular-nums">{money(l.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="py-3 text-left font-bold text-ink">
                    {t("netPayable")}
                  </th>
                  <td className="py-3 text-right font-bold text-ink tabular-nums">
                    {money(open.net)}
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3 text-sm text-body md:mt-4">{t("footnote")}</p>
          </>
        )}
      </SidePanel>
    </>
  );
}
