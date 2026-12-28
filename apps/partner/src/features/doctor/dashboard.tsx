import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarClock,
  CalendarOff,
  ClipboardCheck,
  FileSignature,
  Gauge,
  IndianRupee,
  Plus,
  UserRound,
  Video,
  Wallet,
} from "lucide-react";
import { cookies } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { DoctorDashboardVM } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";
import type { Workspace } from "@/portal/types";
import * as f from "@/features/portal-shell/format";
import { IdentityHeader } from "@/features/portal-shell/identity-header";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { ClinicContextSwitcher } from "@/features/portal-shell/ui/context-switcher";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { FOLD_COOKIE, foldOpen, parseFoldPrefs } from "@/features/portal-shell/fold-pref";
import { SetupChecklist } from "@/features/portal-shell/ui/setup-checklist";
import { Status } from "@/features/portal-shell/ui/status";
import { time12 } from "@/features/portal-shell/ui/time";
import {
  DocumentsSummaryCard,
  EarningsSnapshotCard,
  EmergencyLine,
  HelpCard,
  KpiRow,
  MessagesCard,
} from "@/features/shared/dashboard-blocks";
import { ConsultItem } from "./parts";

const CHECK_ICONS = {
  doctorProfile: UserRound,
  registration: BadgeCheck,
  modes: Video,
  fees: IndianRupee,
  availability: CalendarClock,
  agreement: FileSignature,
} as const;
const KPI_ICONS = {
  consultationsToday: Video,
  upcomingWeek: CalendarClock,
  earningsWeek: Wallet,
  completeness: Gauge,
};

export async function DoctorDashboard({
  ws,
  vm,
  ctx,
  illustrative,
}: {
  ws: Workspace;
  vm: DoctorDashboardVM;
  ctx: string;
  illustrative: boolean;
}) {
  const [tp, format, user, jar] = await Promise.all([
    getTranslations("portal"),
    getFormatter(),
    currentUser(),
    cookies(),
  ]);
  const folds = parseFoldPrefs(jar.get(FOLD_COOKIE)?.value);
  const t = f.loose(tp);
  const linked = ws.doctorMode === "clinic_linked";
  const contextName = (id: string) =>
    id === "online"
      ? t("doctor.context.online")
      : (vm.contexts.find((c) => c.id === id)?.name ?? id);
  const today = vm.todayConsultations.filter((c) => ctx === "all" || c.context === ctx);
  const done = vm.checklist.filter((c) => c.state === "done").length;
  const base = workspaceHref(ws.id, "doctor");
  const go = (label: string, seg: string) => (
    <Link
      href={workspaceHref(ws.id, seg)}
      className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
    >
      {label}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
      <IdentityHeader ws={ws} userName={user.name || null} />

      <section
        aria-labelledby="doc-status"
        className="panel flex min-w-0 flex-col gap-4 bg-panel p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="min-w-0">
          <h2 id="doc-status" className="text-xs font-bold tracking-wide text-body uppercase">
            {t("doctor.dashboard.statusTitle")}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Status kind="doctorStatus" value={vm.status} size="md" />
            {ws.doctorMode && (
              <span className="inline-flex items-center gap-1 rounded-full bg-tint-blue px-2.5 py-1 text-sm font-semibold text-deep-blue">
                {linked ? (
                  <Building2 aria-hidden="true" className="size-4" />
                ) : (
                  <Video aria-hidden="true" className="size-4" />
                )}
                {t(`doctorMode.${ws.doctorMode}`)}
              </span>
            )}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-ink">
            <ClipboardCheck aria-hidden="true" className="size-4 text-brand-blue" />
            {vm.bookingsEnabled
              ? t("doctor.dashboard.bookingsEnabled")
              : t("doctor.dashboard.bookingsDisabled")}
          </p>
        </div>
        {linked && (
          <ClinicContextSwitcher
            label={t("doctor.context.label")}
            basePath={base}
            current={ctx}
            options={[
              { value: "all", label: t("doctor.context.all"), kind: "all" },
              ...vm.contexts.map((c) => ({ value: c.id, label: c.name, kind: "clinic" as const })),
              { value: "online", label: t("doctor.context.online"), kind: "online" },
            ]}
          />
        )}
      </section>

      <KpiRow kpis={vm.kpis} icons={KPI_ICONS} illustrative={illustrative} />

      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Card
            title={t("doctor.dashboard.todayTitle")}
            description={t("doctor.dashboard.todaySub")}
            icon={Video}
            className="h-full"
            action={go(t("doctor.dashboard.viewAll"), "doctor/consultations")}
          >
            {today.length === 0 ? (
              <p className="text-body">{t("doctor.dashboard.noneToday")}</p>
            ) : (
              <ul className="grid gap-3">
                {today.map((c) => (
                  <li key={c.id}>
                    <ConsultItem c={c} contextName={linked ? contextName(c.context) : undefined} />
                  </li>
                ))}
              </ul>
            )}
            <p id="join-hint" className="mt-3 text-sm text-body">
              {t("doctor.dashboard.joinHint")}
            </p>
          </Card>
        </div>
        <div className="grid content-start gap-3.5 md:gap-5 lg:col-span-4">
          <Card
            title={t("doctor.dashboard.weekTitle")}
            icon={CalendarClock}
            action={go(t("doctor.dashboard.editAvailability"), "doctor/availability")}
          >
            <ul className="grid gap-1.5">
              {vm.week.map((d) => {
                const slots = d.slots.filter((s) => ctx === "all" || s.context === ctx);
                return (
                  <li
                    key={d.day}
                    className="flex items-start justify-between gap-3 rounded-lg bg-page px-3 py-2"
                  >
                    <span className="w-12 font-semibold text-ink">
                      {t(`hours.daysShort.${d.day}`)}
                    </span>
                    {slots.length ? (
                      <ul className="flex-1 text-right text-sm text-ink">
                        {slots.map((s, i) => (
                          <li key={i} className="tabular-nums">
                            {time12(s.from)} – {time12(s.to)}
                            {linked && (
                              <span className="block text-xs text-body">
                                {contextName(s.context)}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="flex-1 text-right text-sm text-body">
                        {t("doctor.dashboard.noHours")}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card
            title={t("doctor.dashboard.leaveTitle")}
            icon={CalendarOff}
            action={
              <Link
                href={workspaceHref(ws.id, "doctor/availability#leave")}
                className={buttonClass.primary}
              >
                <Plus aria-hidden="true" className="size-4" />
                {t("doctor.dashboard.addLeave")}
              </Link>
            }
          >
            {vm.leave.length === 0 ? (
              <p className="text-body">{t("doctor.dashboard.noLeave")}</p>
            ) : (
              <ul className="grid gap-2">
                {vm.leave.map((l) => (
                  <li key={l.id} className="rounded-lg bg-page px-3 py-2 text-sm text-ink">
                    {f.date(format, l.from)} – {f.date(format, l.to)}{" "}
                    <span className="text-body">· {l.note}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {linked && (
        <Card title={t("doctor.dashboard.offlineToday")} icon={Building2}>
          <div className="grid gap-4 md:grid-cols-2">
            {vm.contexts
              .filter((c) => ctx === "all" || ctx === c.id)
              .map((c) => {
                const rows = vm.todayConsultations.filter((r) => r.context === c.id);
                return (
                  <div key={c.id}>
                    <h3 className="font-bold text-ink">{c.name}</h3>
                    {rows.length === 0 ? (
                      <p className="mt-1 text-sm text-body">
                        {t("doctor.dashboard.noOfflineToday")}
                      </p>
                    ) : (
                      <ul className="mt-2 grid gap-2">
                        {rows.map((r) => (
                          <li key={r.id}>
                            <ConsultItem c={r} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
          </div>
        </Card>
      )}

      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-2">
        <Card
          title={t("doctor.dashboard.modesTitle")}
          icon={IndianRupee}
          action={go(t("doctor.dashboard.updateFees"), "doctor/fees")}
        >
          <ul className="grid gap-3 sm:grid-cols-3">
            {vm.modes.map((m) => (
              <li
                key={m.mode}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-tint-blue-soft p-3 ring-1 ring-line sm:block sm:p-4"
              >
                <p className="font-semibold text-ink">{t(`consultModes.${m.mode}`)}</p>
                <p className="sm:mt-1">
                  {m.enabled ? (
                    <Status kind="link" value="active" />
                  ) : (
                    <span className="inline-flex rounded-full bg-page px-2 py-0.5 text-xs font-semibold text-body ring-1 ring-line">
                      {t("doctor.dashboard.off")}
                    </span>
                  )}
                </p>
                {m.enabled && m.fee !== null && (
                  <p className="ml-auto font-bold text-ink tabular-nums sm:mt-2 sm:ml-0 sm:text-lg">
                    {f.rupees(format, m.fee)}
                  </p>
                )}
                {m.enabled && m.durationMinutes && (
                  <p className="text-sm text-body">
                    {t("doctor.dashboard.duration", { minutes: m.durationMinutes })}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {vm.followUp.days !== null && (
            <p className="mt-3 rounded-xl bg-page p-3 text-sm text-ink">
              <span className="font-semibold">{t("doctor.dashboard.followUp")}:</span>{" "}
              {t("doctor.dashboard.followUpValue", {
                days: vm.followUp.days,
                fee: vm.followUp.fee
                  ? f.rupees(format, vm.followUp.fee)
                  : t("doctor.dashboard.free"),
              })}
            </p>
          )}
          <p className="mt-3 text-sm text-body">{t("doctor.fees.note")}</p>
        </Card>

        <Card
          title={t("doctor.dashboard.clinicsTitle")}
          icon={Building2}
          action={linked ? go(t("doctor.clinics.title"), "doctor/clinics") : undefined}
        >
          {vm.linkedClinics.length === 0 ? (
            <EmptyState
              compact
              illustration="storefront"
              title={t("doctor.dashboard.onlineOnlyTitle")}
              body={t("doctor.dashboard.onlineOnlyBody")}
            />
          ) : (
            <ul className="grid gap-2">
              {vm.linkedClinics.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-page p-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{c.name}</p>
                    <p className="text-sm text-body">{c.schedule}</p>
                  </div>
                  <Status kind="link" value={c.link} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {done < vm.checklist.length && (
        <SetupChecklist
          title={t("dash.checklistTitle.doctor")}
          subtitle={t("dash.checklistSubtitle")}
          fold={{
            id: "setup",
            initialOpen: foldOpen(folds, "setup", true),
            summary: t("dash.checklistSome", { done, total: vm.checklist.length }),
          }}
          progressLabel={t("dash.checklistProgress", {
            percent: Math.round((done / vm.checklist.length) * 100),
          })}
          items={vm.checklist.map((c) => ({
            key: c.key,
            label: t(`checklist.${c.key}.label`),
            description: t(`checklist.${c.key}.description`),
            done: c.state === "done",
            href: workspaceHref(ws.id, c.href),
            icon: CHECK_ICONS[c.key as keyof typeof CHECK_ICONS] ?? UserRound,
          }))}
        />
      )}
      {vm.earnings && (
        <EarningsSnapshotCard earnings={vm.earnings} ws={ws} illustrative={illustrative} />
      )}
      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-3">
        <MessagesCard messages={vm.messages} ws={ws} />
        <DocumentsSummaryCard documents={vm.documents} ws={ws} />
        <HelpCard ws={ws} />
      </div>
      <EmergencyLine />
    </div>
  );
}
