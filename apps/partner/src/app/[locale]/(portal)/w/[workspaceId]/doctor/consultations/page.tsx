import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadPartnerAppointments } from "@/features/appointments/data";
import { AppointmentsList } from "@/features/appointments/appointments-list";
import { ConsultationsView } from "@/features/doctor/consultations-view";
import { todayIso } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorConsultations");

export default function Page({
  params,
}: PageProps<"/[locale]/w/[workspaceId]/doctor/consultations">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        if (!ws.sample) {
          // C7a (docs/specs/clinic-c7a-at-clinic-booking.md): real appointments, today and the next 6 days.
          const [items, ta] = await Promise.all([
            loadPartnerAppointments("doctor", ws.id, todayIso(), 7),
            getTranslations("portal.appointments"),
          ]);
          if (!items) notFound();
          return (
            <>
              <PageHeader title={ta("pageTitle.doctor")} description={ta("pageIntro")} />
              <AppointmentsList workspaceId={ws.id} side="doctor" items={items} />
            </>
          );
        }
        const data = await getPartnerData();
        const [res, clinics] = await Promise.all([
          data.getConsultations(ws),
          data.getLinkedClinics(ws),
        ]);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="doctorConsultations" illustration="calendar" />;
        const t = await getTranslations("portal.doctor");
        const contexts: Record<string, string> = { online: t("context.online") };
        if (clinics.available) for (const c of clinics.data) contexts[c.id] = c.name;
        return (
          <>
            <PageHeader title={t("consultations.title")} description={t("consultations.intro")} />
            <ConsultationsView rows={res.data} today={todayIso()} contexts={contexts} />
          </>
        );
      }}
    </PortalPage>
  );
}
