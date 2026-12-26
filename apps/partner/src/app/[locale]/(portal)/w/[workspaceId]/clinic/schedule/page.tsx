import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { bookingOpen } from "@/features/booking/open";
import { BookingOpenProvider } from "@/features/booking/open-context";
import { loadClinicHours } from "@/features/clinic-team/data";
import { loadClinicTimings } from "@/features/timings/data";
import { ClinicTimingsView } from "@/features/timings/clinic-timings";
import { DoctorScheduleOverview } from "@/features/clinic/schedule-overview";
import { todayIso, todayWeekday } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { HoursForm } from "@/features/shop/hours-form";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("clinicSchedule");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/schedule">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        if (!ws.sample) {
          // C2b-1: a real clinic's opening hours (weekly, special days, temporary closure), live on save.
          const [hours, timings, t, open] = await Promise.all([
            loadClinicHours(ws.id),
            loadClinicTimings(ws.id),
            getTranslations("portal"),
            bookingOpen(),
          ]);
          if (!hours) notFound();
          return (
            <>
              <PageHeader title={t("clinicHours.title")} description={t("clinicHours.intro")} />
              <HoursForm
                formId="clinic-hours"
                vm={hours}
                businessName={ws.businessName ?? t("identity.fallbackName")}
                today={todayIso()}
                weekday={todayWeekday()}
                clinicId={ws.id}
              />
              {/* C5a: each linked doctor's timings at this clinic. */}
              {timings && (
                <BookingOpenProvider open={open}>
                  <ClinicTimingsView workspaceId={ws.id} data={timings} />
                </BookingOpenProvider>
              )}
            </>
          );
        }
        const schedule = await (await getPartnerData()).getSchedule(ws);
        if (!schedule.available)
          return <ModulePlaceholder ws={ws} navKey="clinicSchedule" illustration="calendar" />;
        const t = await getTranslations("portal");
        return (
          <>
            <PageHeader
              title={t("clinic.schedule.title")}
              description={t("clinic.schedule.intro")}
            />
            <HoursForm
              formId="clinic-hours"
              vm={{
                weekly: schedule.data.clinicHours,
                specialDays: [],
                temporarilyClosed: { on: false, from: null, to: null, note: "" },
              }}
              businessName={ws.businessName ?? t("identity.fallbackName")}
              today={todayIso()}
              weekday={todayWeekday()}
              showTemporarilyClosed={false}
              showSpecialDays={false}
              below={<DoctorScheduleOverview vm={schedule.data} />}
            />
          </>
        );
      }}
    </PortalPage>
  );
}
