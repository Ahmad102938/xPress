import {
  ArrowRight,
  BriefcaseMedical,
  Building2,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  Gauge,
  MapPin,
  Settings2,
  Stethoscope,
  Accessibility,
  UserPlus,
} from "lucide-react";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ClinicDashboardVM } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";
import type { Workspace } from "@/portal/types";
import * as f from "@/features/portal-shell/format";
import { IdentityHeader } from "@/features/portal-shell/identity-header";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { Card } from "@/features/portal-shell/ui/card";
import { ListingBanner } from "@/features/portal-shell/ui/listing-banner";
import { FOLD_COOKIE, foldOpen, parseFoldPrefs } from "@/features/portal-shell/fold-pref";
import { SetupChecklist } from "@/features/portal-shell/ui/setup-checklist";
import {
  DocumentsSummaryCard,
  EarningsSnapshotCard,
  EmergencyLine,
  HelpCard,
  KpiRow,
  MessagesCard,
} from "@/features/shared/dashboard-blocks";
import { BookingModesCard } from "./booking-modes-card";
import { AppointmentItem, RosterItem } from "./rows";

const CHECK_ICONS = {
  clinicProfile: Building2,
  address: MapPin,
  hours: CalendarClock,
  specialities: BriefcaseMedical,
  facilities: Accessibility,
  bookingModes: Settings2,
  cancellation: ClipboardList,
  addDoctors: UserPlus,
} as const;
const KPI_ICONS = {
  appointmentsToday: CalendarCheck,
  upcomingWeek: CalendarClock,
  doctorsLinked: Stethoscope,
  completeness: Gauge,
};

export async function ClinicDashboard({
  ws,
  vm,
  illustrative,
}: {
  ws: Workspace;
  vm: ClinicDashboardVM;
  illustrative: boolean;
}) {
  const [tp, user, jar] = await Promise.all([getTranslations("portal"), currentUser(), cookies()]);
  const folds = parseFoldPrefs(jar.get(FOLD_COOKIE)?.value);
  const t = f.loose(tp);
  const done = vm.checklist.filter((c) => c.state === "done").length;
  const firstOpen = vm.checklist.find((c) => c.state !== "done");
  const link = (label: string, seg: string) => (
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
      <ListingBanner
        state={vm.listing}
        stepsDone={done}
        stepsTotal={vm.checklist.length}
        continueHref={workspaceHref(ws.id, firstOpen?.href ?? "clinic/profile")}
        helpHref={workspaceHref(ws.id, "help")}
      />
      <KpiRow kpis={vm.kpis} icons={KPI_ICONS} illustrative={illustrative} />
      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Card
            title={t("clinic.dashboard.todayTitle")}
            description={t("clinic.dashboard.todaySub")}
            icon={CalendarCheck}
            className="h-full"
            action={link(t("clinic.dashboard.viewAll"), "clinic/appointments")}
          >
            {vm.todayAppointments.length === 0 ? (
              <p className="text-body">{t("clinic.dashboard.noneToday")}</p>
            ) : (
              <ul className="grid gap-3">
                {vm.todayAppointments.map((a) => (
                  <li key={a.id}>
                    <AppointmentItem a={a} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="lg:col-span-4">
          <BookingModesCard
            offline={vm.bookingModes.offline}
            online={vm.bookingModes.online}
            href={workspaceHref(ws.id, "clinic/services#modes")}
          />
        </div>
      </div>
      <div className="grid gap-3.5 md:gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Card
            title={t("clinic.dashboard.rosterTitle")}
            description={t("clinic.dashboard.rosterSub")}
            icon={Stethoscope}
            className="h-full"
            action={link(t("clinic.dashboard.manageDoctors"), "clinic/doctors")}
          >
            <ul className="grid gap-3">
              {vm.roster.map((d) => (
                <li key={d.id}>
                  <RosterItem d={d} />
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-xl bg-page p-3 text-sm text-body">
              {t("clinic.doctors.verifyNote")}
            </p>
          </Card>
        </div>
        <div className="lg:col-span-4">
          {vm.earnings && (
            <EarningsSnapshotCard earnings={vm.earnings} ws={ws} illustrative={illustrative} />
          )}
        </div>
      </div>
      {done < vm.checklist.length && (
        <SetupChecklist
          title={t("dash.checklistTitle.clinic")}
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
            icon: CHECK_ICONS[c.key as keyof typeof CHECK_ICONS] ?? Building2,
          }))}
        />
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
