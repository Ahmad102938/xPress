"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { AppointmentDetail, BookingStatus } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { DataTable, type Column } from "@/features/portal-shell/ui/data-table";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { inputClass } from "@/features/portal-shell/ui/fields";
import { DetailRow, SidePanel } from "@/features/portal-shell/ui/side-panel";
import { Status } from "@/features/portal-shell/ui/status";
import { time12 } from "@/features/portal-shell/ui/time";
import { ModeChip } from "./rows";

export const BOOKING_STATUSES: BookingStatus[] = [
  "requested",
  "pending_payment",
  "confirmed",
  "checked_in",
  "completed",
  "reschedule_requested",
  "cancelled",
  "rejected",
  "no_show",
];

/** Clinic appointments (brief §10 Clinic › Appointments): no patient data, check-in only when enabled. */
export function AppointmentsView({
  rows,
  usesCheckIn,
  today,
}: {
  rows: AppointmentDetail[];
  usesCheckIn: boolean;
  today: string;
}) {
  const t = useTranslations("portal.clinic.appointments");
  const tUi = useTranslations("portal.ui");
  const tStatus = useTranslations("portal.status.booking");
  const tModes = useTranslations("portal.modes");
  const format = useFormatter();
  const [date, setDate] = useState("");
  const [doctor, setDoctor] = useState("all");
  const [mode, setMode] = useState<"all" | "offline" | "online">("all");
  const [status, setStatus] = useState<"all" | BookingStatus>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const doctors = useMemo(() => [...new Set(rows.map((r) => r.doctorName))], [rows]);
  const visible = rows.filter(
    (r) =>
      (!date || r.day === date) &&
      (doctor === "all" || r.doctorName === doctor) &&
      (mode === "all" || r.mode === mode) &&
      (status === "all" || r.status === status),
  );
  const open = rows.find((r) => r.id === openId) ?? null;
  const day = (iso: string) => (iso === today ? tUi("today") : f.date(format, iso));

  const columns: Column<AppointmentDetail>[] = [
    {
      key: "id",
      header: t("columns.id"),
      cell: (r) => (
        <span className="font-semibold whitespace-nowrap text-deep-blue tabular-nums">{r.id}</span>
      ),
    },
    {
      key: "doctor",
      header: t("columns.doctor"),
      cell: (r) => <span className="text-ink">{r.doctorName}</span>,
    },
    { key: "mode", header: t("columns.mode"), cell: (r) => <ModeChip mode={r.mode} /> },
    {
      key: "time",
      header: t("columns.time"),
      cell: (r) => (
        <span className="text-ink tabular-nums md:whitespace-nowrap">
          {day(r.day)}, {time12(r.time)}
        </span>
      ),
    },
    {
      key: "status",
      header: t("columns.status"),
      cell: (r) => <Status kind="booking" value={r.status} />,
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
  const select = cn(inputClass, "w-full");
  return (
    <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-4 md:mt-5">
      <fieldset className="panel grid grid-cols-2 gap-3 bg-panel p-4 sm:p-5 lg:grid-cols-4">
        <legend className="sr-only">{t("filters")}</legend>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">{t("date")}</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={select}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">{t("doctor")}</span>
          <select value={doctor} onChange={(e) => setDoctor(e.target.value)} className={select}>
            <option value="all">{t("allDoctors")}</option>
            {doctors.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">{t("mode")}</span>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
            className={select}
          >
            <option value="all">{t("allModes")}</option>
            <option value="offline">{tModes("offline")}</option>
            <option value="online">{tModes("online")}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">{t("status")}</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className={select}
          >
            <option value="all">{t("allStatuses")}</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {tStatus(s)}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {rows.length === 0 ? (
        <div className="panel bg-panel">
          <EmptyState illustration="calendar" title={t("emptyTitle")} body={t("emptyBody")} />
        </div>
      ) : visible.length === 0 ? (
        <div className="panel bg-panel">
          <EmptyState
            compact
            illustration="calendar"
            title={tUi("noResults")}
            action={
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => {
                  setDate("");
                  setDoctor("all");
                  setMode("all");
                  setStatus("all");
                }}
              >
                {tUi("clearFilters")}
              </button>
            }
          />
        </div>
      ) : (
        <div className="panel overflow-hidden bg-panel">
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
      <SidePanel
        open={!!open}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={
          open && (
            <>
              <span className="tabular-nums">{open.id}</span>
              <Status kind="booking" value={open.status} />
            </>
          )
        }
        footer={
          open &&
          usesCheckIn &&
          (open.status === "confirmed" || open.status === "pending_payment") ? (
            <ConfirmDialog
              trigger={
                <button type="button" className={cn(buttonClass.primary, "w-full")}>
                  {t("checkIn")}
                </button>
              }
              title={t("checkInTitle")}
              confirmLabel={t("checkIn")}
              destructive={false}
            />
          ) : undefined
        }
      >
        {open && (
          <dl>
            <DetailRow label={t("columns.doctor")}>{open.doctorName}</DetailRow>
            <DetailRow label={t("columns.mode")}>
              <ModeChip mode={open.mode} />
            </DetailRow>
            <DetailRow label={t("columns.time")}>
              {day(open.day)}, {time12(open.time)}
            </DetailRow>
            <DetailRow label={t("panelFee")}>
              {open.fee !== null ? f.rupees(format, open.fee) : "—"}
            </DetailRow>
            <DetailRow label={t("panelTimeline")}>
              <ol className="mt-1 grid gap-2">
                {open.timeline.map((s, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <Status kind="booking" value={s.status} />
                    <span className="text-sm text-body">{f.dateTime(format, s.at)}</span>
                  </li>
                ))}
              </ol>
            </DetailRow>
          </dl>
        )}
      </SidePanel>
    </div>
  );
}
