import {
  ArrowRight,
  BellRing,
  CalendarClock,
  FileText,
  Headset,
  Mail,
  Megaphone,
  Phone,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { company, displayValue, hidesPlaceholders } from "@/config/company";
import { Link } from "@/i18n/navigation";
import type { DocumentRow, EarningsSnapshot, HcqMessage, Kpi } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";
import type { Workspace } from "@/portal/types";
import * as f from "@/features/portal-shell/format";
import { Card } from "@/features/portal-shell/ui/card";
import { BarChart } from "@/features/portal-shell/ui/charts";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { KpiCard } from "@/features/portal-shell/ui/kpi-card";
import { IllustrativeCaption } from "@/features/portal-shell/ui/sample-strip";
import { Status } from "@/features/portal-shell/ui/status";

/** Dashboard blocks shared by the shop, clinic and doctor dashboards (brief §10 "Common"). */

export async function KpiRow({
  kpis,
  icons,
  illustrative,
}: {
  kpis: Kpi[];
  icons: Record<string, React.ComponentType<{ className?: string }>>;
  illustrative: boolean;
}) {
  const t = await getTranslations("portal.dash");
  return (
    <section aria-labelledby="kpi-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="kpi-title" className="text-xs font-semibold tracking-wider text-body uppercase">
          {t("kpiLabel")}
        </h2>
        {illustrative && <IllustrativeCaption />}
      </div>
      <KpiTiles kpis={kpis} icons={icons} className="mt-2.5" />
    </section>
  );
}

/** The KPI tiles alone: two per row on phones and tablets, `columns` per row from 1024px. */
export async function KpiTiles({
  kpis,
  icons,
  className,
  columns = 4,
}: {
  kpis: Kpi[];
  icons: Record<string, React.ComponentType<{ className?: string }>>;
  className?: string;
  columns?: 1 | 3 | 4;
}) {
  const [tp, format] = await Promise.all([getTranslations("portal"), getFormatter()]);
  const t = f.loose(tp);
  const value = (k: Kpi) =>
    k.value === null && k.format !== "date"
      ? "—"
      : k.format === "percent"
        ? `${k.value}%`
        : k.format === "rupees"
          ? f.rupees(format, k.value ?? 0)
          : k.format === "date"
            ? f.date(format, k.date ?? null)
            : format.number(k.value ?? 0);
  const cols = { 1: "lg:grid-cols-1", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" }[columns];
  return (
    <ul
      className={`grid ${columns === 1 ? "grid-cols-1" : "grid-cols-2"} gap-3.5 md:gap-5 ${cols} ${className ?? ""}`}
    >
      {kpis.map((k) => (
        <li
          key={k.key}
          className={
            columns === 1 ? "min-w-0" : "min-w-0 last:odd:col-span-2 lg:last:odd:col-span-1"
          }
        >
          <KpiCard
            label={t(`kpi.${k.key}`)}
            value={value(k)}
            icon={icons[k.key] as never}
            caption={
              k.caption
                ? t(`kpi.captions.${k.caption.key}`, { count: k.caption.count ?? 0 })
                : undefined
            }
            delta={
              k.delta
                ? {
                    tone: k.delta.tone,
                    label: t(`kpi.deltas.${k.delta.key}`, {
                      value: `${k.delta.value > 0 ? "+" : ""}${k.delta.value}${k.delta.format === "percent" ? "%" : ""}`,
                    }),
                  }
                : undefined
            }
            progress={k.progress}
          />
        </li>
      ))}
    </ul>
  );
}

export async function MessagesCard({ messages, ws }: { messages: HcqMessage[]; ws: Workspace }) {
  const [t, format] = await Promise.all([getTranslations("portal.dash"), getFormatter()]);
  return (
    <Card title={t("messagesTitle")} icon={Megaphone} className="h-full">
      {messages.length === 0 ? (
        <EmptyState illustration="mailbox" title={t("noMessages")} compact />
      ) : (
        <ul className="grid gap-3">
          {messages.map((m) => (
            <li
              key={m.id}
              className={
                m.unread
                  ? "rounded-xl bg-tint-blue-soft p-4 ring-1 ring-[#d6e4ff]"
                  : "rounded-xl bg-page p-4"
              }
            >
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 font-semibold text-deep-blue">
                  {m.unread && <BellRing aria-hidden="true" className="size-4" />}
                  {m.unread ? t("messageNew") : t(`messageKinds.${m.kind}`)}
                </span>
                <span className="text-body">{f.date(format, m.date)}</span>
              </div>
              <p className="mt-1 font-semibold text-ink">{m.title}</p>
              <p className="mt-0.5 text-sm text-body">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={workspaceHref(ws.id, "notifications")}
        className="mt-3 inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
      >
        {t("messagesTitle")}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </Card>
  );
}

export async function DocumentsSummaryCard({
  documents,
  ws,
}: {
  documents: DocumentRow[];
  ws: Workspace;
}) {
  const [t, tKinds, format] = await Promise.all([
    getTranslations("portal.dash"),
    getTranslations("portal.documents.kinds"),
    getFormatter(),
  ]);
  const renewal = documents
    .filter((d) => d.expiresOn)
    .sort((a, b) => (a.expiresOn! < b.expiresOn! ? -1 : 1))[0];
  return (
    <Card title={t("documentsTitle")} icon={ShieldCheck} className="h-full">
      <ul className="grid gap-2">
        {documents.slice(0, 4).map((d) => (
          <li key={d.kind} className="flex items-start gap-3 rounded-xl bg-page p-3">
            <FileText aria-hidden="true" className="size-5 shrink-0 text-body" />
            {/* In a narrow card the status goes under the name instead of past the edge. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-medium text-ink">{f.loose(tKinds)(d.kind)}</span>
              <Status kind="document" value={d.status} />
            </span>
          </li>
        ))}
      </ul>
      {renewal?.expiresOn && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-warning-bg p-3 text-sm font-medium text-warning">
          <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
          {t("renewalDue", { date: f.date(format, renewal.expiresOn) })}
        </p>
      )}
      <Link
        href={workspaceHref(ws.id, "documents")}
        className="mt-3 inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
      >
        {t("manageDocuments")}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
    </Card>
  );
}

export async function HelpCard({ ws }: { ws: Workspace }) {
  const [t, tUi, tShell] = await Promise.all([
    getTranslations("portal.dash"),
    getTranslations("portal.ui"),
    getTranslations("portal.shell"),
  ]);
  const email = displayValue(company.partnerSupport.email, process.env, {
    realWorkspace: hidesPlaceholders(ws),
  });
  const phone = displayValue(company.partnerSupport.phone, process.env, {
    realWorkspace: hidesPlaceholders(ws),
  });
  return (
    <Card title={t("helpTitle")} icon={Headset} className="h-full">
      <div className="rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
        {email || phone ? (
          <ul className="grid gap-2 text-sm text-ink">
            {email && (
              <li className="flex items-center gap-2 [overflow-wrap:anywhere]">
                <Mail aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
                {email}
              </li>
            )}
            {phone && (
              <li className="flex items-center gap-2">
                <Phone aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
                {phone}
              </li>
            )}
          </ul>
        ) : (
          <p className="text-body">{tShell("supportPending")}</p>
        )}
      </div>
      <Link
        href={workspaceHref(ws.id, "help")}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-deep-blue px-4 font-semibold text-white hover:bg-[#08257f] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Headset aria-hidden="true" className="size-5" />
        {t("contactSupport")}
      </Link>
      <p className="mt-3 text-sm text-body">{tUi("emergency")}</p>
    </Card>
  );
}

export async function EarningsSnapshotCard({
  earnings,
  ws,
  illustrative,
}: {
  earnings: EarningsSnapshot;
  ws: Workspace;
  illustrative: boolean;
}) {
  const [t, format] = await Promise.all([getTranslations("portal.dash"), getFormatter()]);
  return (
    <Card
      title={t("earningsTitle")}
      icon={Wallet}
      description={illustrative ? <IllustrativeCaption /> : undefined}
      className="h-full"
    >
      <div className="rounded-xl bg-tint-blue-soft p-4 ring-1 ring-line">
        <p className="text-xs font-semibold tracking-wider text-body uppercase">
          {t("earningsThisWeek")}
        </p>
        <p className="mt-1 text-2xl font-bold text-ink tabular-nums">
          {f.rupees(format, earnings.thisWeek)}
        </p>
        {earnings.nextSettlementOn && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-body">
            <CalendarClock aria-hidden="true" className="size-4" />
            {t("nextSettlement", {
              cycle: earnings.cycleLabel,
              date: f.date(format, earnings.nextSettlementOn),
            })}
          </p>
        )}
      </div>
      <p className="mt-3 mb-2 text-sm font-medium text-body md:mt-4">{t("weeklyTrend")}</p>
      <BarChart
        height={150}
        caption={t("weeklyTrend")}
        labelHeader={t("week")}
        valueHeader={t("amount")}
        data={earnings.weekly.map((w) => ({
          label: w.label,
          value: w.amount,
          display: f.rupees(format, w.amount),
        }))}
      />
      <Link
        href={workspaceHref(ws.id, "earnings")}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-tint-blue px-4 font-semibold text-deep-blue hover:bg-[#dbe7ff] focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none md:mt-4"
      >
        {t("viewEarnings")}
      </Link>
    </Card>
  );
}

export async function EmergencyLine() {
  const t = await getTranslations("portal.ui");
  return (
    <p className="rounded-xl border border-line bg-panel px-4 py-3 text-center text-sm text-body">
      {t("emergency")}
    </p>
  );
}
