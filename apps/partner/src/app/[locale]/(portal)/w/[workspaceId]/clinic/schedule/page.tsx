import { getTranslations } from "next-intl/server";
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
