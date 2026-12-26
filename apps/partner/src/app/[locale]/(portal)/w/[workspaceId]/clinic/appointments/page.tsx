import { getTranslations } from "next-intl/server";
import { RealAppointmentList } from "@/features/appointments/pages";
import { AppointmentsView } from "@/features/clinic/appointments-view";
import { todayIso } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("clinicAppointments");

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/clinic/appointments">) {
  return (
    <PortalPage frontDeskAllowed params={params} expectedType="clinic">
      {async (ws) => {
        // C7c (docs/specs/clinic-c7c-appointment-detail.md §4): real visits as entries, by view.
        if (!ws.sample)
          return <RealAppointmentList ws={ws} side="clinic" searchParams={searchParams} />;
        const data = await getPartnerData();
        const [list, services] = await Promise.all([
          data.getAppointments(ws),
          data.getServices(ws),
        ]);
        if (!list.available)
          return <ModulePlaceholder ws={ws} navKey="clinicAppointments" illustration="calendar" />;
        const usesCheckIn =
          services.available && services.data.type === "clinic" && services.data.usesCheckIn;
        const t = await getTranslations("portal.clinic.appointments");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <AppointmentsView rows={list.data} usesCheckIn={usesCheckIn} today={todayIso()} />
          </>
        );
      }}
    </PortalPage>
  );
}
