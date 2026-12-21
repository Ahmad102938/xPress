import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadPartnerAppointments } from "@/features/appointments/data";
import { AppointmentsList } from "@/features/appointments/appointments-list";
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
}: PageProps<"/[locale]/w/[workspaceId]/clinic/appointments">) {
  return (
    <PortalPage frontDeskAllowed params={params} expectedType="clinic">
      {async (ws) => {
        if (!ws.sample) {
          // C7a (docs/specs/clinic-c7a-at-clinic-booking.md): real appointments, today and the next 6 days.
          const [items, ta] = await Promise.all([
            loadPartnerAppointments("clinic", ws.id, todayIso(), 7),
            getTranslations("portal.appointments"),
          ]);
          if (!items) notFound();
          return (
            <>
              <PageHeader title={ta("pageTitle.clinic")} description={ta("pageIntro")} />
              <AppointmentsList workspaceId={ws.id} side="clinic" items={items} />
            </>
          );
        }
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
