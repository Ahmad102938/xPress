"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Lock, Phone, Search, ShieldAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { RequestDetail, RequestStatus, RequestType } from "@/portal/data";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { DataTable, type Column } from "@/features/portal-shell/ui/data-table";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { inputClass } from "@/features/portal-shell/ui/fields";
import { ExamplePill, ExampleSection } from "@/features/portal-shell/ui/example-section";
import { DetailRow, SidePanel } from "@/features/portal-shell/ui/side-panel";
import { Status } from "@/features/portal-shell/ui/status";
import { TabPanel, Tabs } from "@/features/portal-shell/ui/tabs";
import { time12 } from "@/features/portal-shell/ui/time";

const STATUSES: RequestStatus[] = ["new", "accepted", "in_progress", "completed", "declined"];
const TYPES: RequestType[] = ["booking_help", "customer_support", "order_coordination"];
type DateFilter = "all" | "today" | "7" | "30";

/** Customer requests (brief §10 Shop › Requests): search, filters, status tabs, table and side panel. */
export function RequestsView({
  rows,
  initialId,
  today,
  now,
  example = false,
}: {
  rows: RequestDetail[];
  initialId: string | null;
  today: string;
  now: number;
  /** S-UI1 §6.5: example rows for a real shop; labelled, no customer details. */
  example?: boolean;
}) {
  const t = useTranslations("portal.shop.requests");
  const tUi = useTranslations("portal.ui");
  const tStatus = useTranslations("portal.status.request");
  const format = useFormatter();
  const [query, setQuery] = useState("");
  const [type, setType] = useState<RequestType | "all">("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [tab, setTab] = useState<RequestStatus | "all">("all");
  const [openId, setOpenId] = useState<string | null>(
    rows.some((r) => r.id === initialId) ? initialId : null,
  );

  const base = useMemo(() => {
    return rows.filter((r) => {
      if (query.trim() && !r.id.toLowerCase().includes(query.trim().toLowerCase())) return false;
      if (type !== "all" && r.type !== type) return false;
      if (dateFilter === "today" && istDay(r.receivedAt) !== today) return false;
      if (dateFilter === "7" || dateFilter === "30") {
        if (now - new Date(r.receivedAt).getTime() > Number(dateFilter) * 86_400_000) return false;
      }
      return true;
    });
  }, [rows, query, type, dateFilter, today, now]);
  const visible = tab === "all" ? base : base.filter((r) => r.status === tab);
  const open = rows.find((r) => r.id === openId) ?? null;
  const filtered = query.trim() !== "" || type !== "all" || dateFilter !== "all";

  const columns: Column<RequestDetail>[] = [
    {
      key: "id",
      header: t("columns.id"),
      cell: (r) => <span className="font-bold text-ink tabular-nums">{r.id}</span>,
    },
    {
      key: "type",
      header: t("columns.type"),
      cell: (r) => (
        <span className="inline-flex rounded-full bg-tint-blue px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-deep-blue">
          {t(`types.${r.type}`)}
        </span>
      ),
    },
    {
      key: "received",
      header: t("columns.received"),
      cell: (r) => <span className="text-body">{f.ago(format, r.receivedAt, now)}</span>,
    },
    {
      key: "preferred",
      header: t("columns.preferred"),
      cell: (r) => <Preferred r={r} today={today} />,
    },
    {
      key: "status",
      header: t("columns.status"),
      cell: (r) => <Status kind="request" value={r.status} />,
    },
    {
      key: "action",
      header: t("columns.action"),
      hideLabelOnMobile: true,
      align: "right",
      cell: (r) => (
        <button
          type="button"
          onClick={() => setOpenId(r.id)}
          aria-label={`${tUi("view")} ${r.id}`}
          className={cn(buttonClass.secondary, "min-h-10 px-4")}
        >
          {tUi("view")}
        </button>
      ),
    },
  ];

  return (
    <MaybeExample example={example}>
      <div className="mt-3.5 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:mt-5">
        <div className="panel grid gap-3 bg-panel p-4 sm:p-5">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label className="relative block">
              <span className="sr-only">{t("search")}</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-body"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("search")}
                className={cn(inputClass, "pl-11")}
              />
            </label>
            <label className="block">
              <span className="sr-only">{t("type")}</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as RequestType | "all")}
                className={cn(inputClass, "md:w-56")}
              >
                <option value="all">{t("allTypes")}</option>
                {TYPES.map((ty) => (
                  <option key={ty} value={ty}>
                    {t(`types.${ty}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">{t("date")}</span>
              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as DateFilter)}
                className={cn(inputClass, "md:w-44")}
              >
                {(["all", "today", "7", "30"] as const).map((d) => (
                  <option key={d} value={d}>
                    {t(`dates.${d}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Tabs
            idBase="req"
            label={t("tabs")}
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "all" as const, label: tUi("all"), count: base.length },
              ...STATUSES.map((s) => ({
                value: s,
                label: tStatus(s),
                count: base.filter((r) => r.status === s).length,
              })),
            ]}
          />
        </div>

        <TabPanel idBase="req" value={tab}>
          {rows.length === 0 ? (
            <div className="panel bg-panel">
              <EmptyState illustration="mailbox" title={t("emptyTitle")} body={t("emptyBody")} />
            </div>
          ) : visible.length === 0 ? (
            <div className="panel bg-panel">
              <EmptyState
                compact
                illustration="mailbox"
                title={tUi("noResults")}
                action={
                  filtered ? (
                    <button
                      type="button"
                      className={buttonClass.secondary}
                      onClick={() => {
                        setQuery("");
                        setType("all");
                        setDateFilter("all");
                      }}
                    >
                      {tUi("clearFilters")}
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="panel overflow-hidden bg-panel p-0 md:p-0">
              <DataTable
                caption={t("title")}
                columns={columns}
                rows={visible}
                rowKey={(r) => r.id}
                selectedKey={openId}
                className="p-3 md:p-0"
              />
              <p aria-live="polite" className="border-t border-line px-4 py-3 text-sm text-body">
                {tUi("showing", { shown: visible.length, total: rows.length })}
              </p>
            </div>
          )}
        </TabPanel>

        <SidePanel
          open={!!open}
          onOpenChange={(o) => !o && setOpenId(null)}
          title={
            open && (
              <>
                <span className="tabular-nums">{open.id}</span>
                <Status kind="request" value={open.status} />
                {example && <ExamplePill />}
              </>
            )
          }
          footer={open && <PanelActions r={open} />}
        >
          {open && <PanelBody r={open} today={today} now={now} example={example} />}
        </SidePanel>
      </div>
    </MaybeExample>
  );
}

function istDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

function Preferred({ r, today }: { r: RequestDetail; today: string }) {
  const t = useTranslations("portal.shop.requests");
  const tUi = useTranslations("portal.ui");
  const format = useFormatter();
  if (!r.preferred) return <span className="text-body">{t("anyTime")}</span>;
  const day = r.preferred.day === today ? tUi("today") : f.date(format, r.preferred.day);
  return (
    <span className="font-medium text-ink md:whitespace-nowrap">
      {t("preferredRange", { day, from: time12(r.preferred.from), to: time12(r.preferred.to) })}
    </span>
  );
}

function MaybeExample({ example, children }: { example: boolean; children: React.ReactNode }) {
  return example ? <ExampleSection note>{children}</ExampleSection> : <>{children}</>;
}

function PanelBody({
  r,
  today,
  now,
  example,
}: {
  r: RequestDetail;
  today: string;
  now: number;
  example: boolean;
}) {
  const t = useTranslations("portal.shop.requests");
  const format = useFormatter();
  const notConnected = useNotConnected();
  const canCall = r.status === "accepted" || r.status === "in_progress";
  return (
    <dl className="grid gap-1">
      <DetailRow label={t("panel.type")}>
        <span className="inline-flex rounded-full bg-tint-blue px-2.5 py-0.5 text-sm font-semibold text-deep-blue">
          {t(`types.${r.type}`)}
        </span>
      </DetailRow>
      <DetailRow label={t("panel.received")}>
        {f.ago(format, r.receivedAt, now)} ({f.dateTime(format, r.receivedAt)})
      </DetailRow>
      <DetailRow label={t("panel.customer")}>
        {example ? (
          <p className="mt-1 rounded-xl bg-page p-3 text-body">{t("panel.customerLater")}</p>
        ) : (
          <div className="mt-1 rounded-xl bg-tint-blue-soft p-3 ring-1 ring-line">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-ink">{r.customer.firstNameInitial}</p>
                <p className="text-body tabular-nums">{r.customer.maskedPhone}</p>
              </div>
              <button
                type="button"
                disabled={!canCall}
                onClick={notConnected}
                className={cn(buttonClass.outline, "px-3")}
              >
                <Phone aria-hidden="true" className="size-4" />
                {t("panel.call")}
              </button>
            </div>
            {!canCall && (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-body">
                <Lock aria-hidden="true" className="size-4" />
                {t("panel.callAfterAccept")}
              </p>
            )}
          </div>
        )}
      </DetailRow>
      <DetailRow label={t("panel.preferred")}>
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays aria-hidden="true" className="size-4 text-brand-blue" />
          <Preferred r={r} today={today} />
        </span>
      </DetailRow>
      {r.note && (
        <DetailRow label={t("panel.note")}>
          <p className="rounded-xl bg-page p-3">{r.note}</p>
        </DetailRow>
      )}
      <DetailRow label={t("panel.timeline")}>
        <ol className="mt-1">
          {r.timeline.map((step, i) => (
            <li key={step.step} className="relative flex gap-3 pb-3 last:pb-0">
              {i < r.timeline.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-6 bottom-0 left-[0.6875rem] w-0.5",
                    step.at ? "bg-brand-green" : "bg-line",
                  )}
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  "relative mt-0.5 size-6 shrink-0 rounded-full ring-4",
                  step.at ? "bg-brand-green ring-tint-green" : "bg-line ring-page",
                )}
              />
              <div>
                <p className={cn("font-semibold", step.at ? "text-ink" : "text-body")}>
                  {t(`panel.steps.${step.step}`)}
                </p>
                <p className="text-sm text-body">
                  {step.at ? f.dateTime(format, step.at) : t("panel.pending")}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </DetailRow>
      <p className="mt-2 flex items-start gap-2 rounded-xl bg-warning-bg p-3 text-sm text-[#7c3d06]">
        <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t("panel.privacy")}
      </p>
    </dl>
  );
}

function PanelActions({ r }: { r: RequestDetail }) {
  const t = useTranslations("portal.shop.requests.panel");
  const notConnected = useNotConnected();
  if (r.status === "completed" || r.status === "declined") return null;
  return (
    <div className="grid gap-2">
      {r.status === "new" && (
        <>
          <button type="button" onClick={notConnected} className={buttonClass.primary}>
            {t("accept")}
          </button>
          <ConfirmDialog
            trigger={
              <button type="button" className={buttonClass.danger}>
                {t("decline")}
              </button>
            }
            title={t("declineTitle")}
            description={t("declineBody")}
            confirmLabel={t("decline")}
            reasonLabel={t("declineReason")}
          />
        </>
      )}
      {(r.status === "accepted" || r.status === "in_progress") && (
        <ConfirmDialog
          trigger={
            <button type="button" className={buttonClass.primary}>
              {t("markCompleted")}
            </button>
          }
          title={t("completeTitle")}
          confirmLabel={t("markCompleted")}
          destructive={false}
        />
      )}
    </div>
  );
}
