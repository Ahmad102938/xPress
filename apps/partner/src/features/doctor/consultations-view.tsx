"use client";

import { useState } from "react";
import { ChevronDown, FileText, NotebookPen, Pill, ShieldCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ConsultationRow } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { DetailRow, SidePanel } from "@/features/portal-shell/ui/side-panel";
import { SoonRow } from "@/features/portal-shell/ui/soon";
import { Status } from "@/features/portal-shell/ui/status";
import { TabPanel, Tabs } from "@/features/portal-shell/ui/tabs";
import { time12 } from "@/features/portal-shell/ui/time";
import { JoinButton } from "./join-button";
import { ConsultItem, ConsultModeChip } from "./parts";

type Tab = "today" | "upcoming" | "past";

/** Consultations (brief §10 Doctor › Consultations). No health data; undecided parts are "Soon" (D7). */
export function ConsultationsView({
  rows,
  today,
  contexts,
}: {
  rows: ConsultationRow[];
  today: string;
  contexts: Record<string, string>;
}) {
  const t = useTranslations("portal.doctor.consultations");
  const tUi = useTranslations("portal.ui");
  const tDash = useTranslations("portal.doctor.dashboard");
  const format = useFormatter();
  const [tab, setTab] = useState<Tab>("today");
  const [openId, setOpenId] = useState<string | null>(null);
  const groups: Record<Tab, ConsultationRow[]> = {
    today: rows.filter((r) => r.day === today),
    upcoming: rows.filter((r) => r.day > today),
    past: rows.filter((r) => r.day < today),
  };
  const list = groups[tab];
  const open = rows.find((r) => r.id === openId) ?? null;
  const waiting = (r: ConsultationRow) =>
    r.status === "completed"
      ? "done"
      : r.status === "ready" || r.status === "in_consultation"
        ? "waiting"
        : "notYet";
  return (
    <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-4 md:mt-5">
      <Tabs
        idBase="consult"
        label={t("tabs")}
        value={tab}
        onChange={setTab}
        tabs={(["today", "upcoming", "past"] as const).map((v) => ({
          value: v,
          label: t(v),
          count: groups[v].length,
        }))}
      />
      <TabPanel idBase="consult" value={tab}>
        {list.length === 0 ? (
          <div className="panel bg-panel">
            <EmptyState compact illustration="calendar" title={t(`empty.${tab}`)} />
          </div>
        ) : (
          <ul className="grid gap-3">
            {list.map((c) => (
              <li key={c.id}>
                <ConsultItem
                  c={c}
                  contextName={Object.keys(contexts).length > 1 ? contexts[c.context] : undefined}
                  onOpen={
                    <button
                      type="button"
                      onClick={() => setOpenId(c.id)}
                      aria-label={`${tUi("view")} ${c.id}`}
                      className={cn(buttonClass.secondary, "px-4")}
                    >
                      {tUi("view")}
                    </button>
                  }
                />
                {tab !== "today" && (
                  <p className="mt-1 pl-1 text-sm text-body">{f.date(format, c.day)}</p>
                )}
              </li>
            ))}
          </ul>
        )}
        <p id="join-hint" className="mt-3 text-sm text-body">
          {tDash("joinHint")}
        </p>
      </TabPanel>
      <SidePanel
        open={!!open}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={
          open && (
            <>
              <span className="tabular-nums">{open.id}</span>
              <Status kind="consult" value={open.status} />
            </>
          )
        }
        footer={
          open && open.mode !== "offline" && open.status !== "completed" ? (
            <JoinButton joinable={open.joinable} />
          ) : undefined
        }
      >
        {open && (
          <>
            <dl>
              <DetailRow label={t("patient")}>{open.patient}</DetailRow>
              <DetailRow label={t("mode")}>
                <ConsultModeChip mode={open.mode} />
              </DetailRow>
              <DetailRow label={t("time")}>
                {open.day === today ? tUi("today") : f.date(format, open.day)}, {time12(open.time)}
                {contexts[open.context] && Object.keys(contexts).length > 1
                  ? ` · ${contexts[open.context]}`
                  : ""}
              </DetailRow>
              {open.mode !== "offline" && (
                <DetailRow label={t("waiting")}>{t(`waitingStates.${waiting(open)}`)}</DetailRow>
              )}
            </dl>
            <details className="group mt-3 rounded-xl border border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 font-semibold text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <ShieldCheck aria-hidden="true" className="size-5 text-brand-blue" />
                <span className="flex-1">{t("shared")}</span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-5 text-body transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <p className="px-3 pb-3 text-sm text-body">{t("sharedEmpty")}</p>
            </details>
            <div className="mt-3 grid gap-1 rounded-xl border border-line p-1">
              <SoonRow icon={NotebookPen} label={t("notes")} />
              <SoonRow icon={Pill} label={t("prescription")} description={t("prescriptionNote")} />
              <SoonRow icon={FileText} label={t("summary")} />
            </div>
          </>
        )}
      </SidePanel>
    </div>
  );
}
