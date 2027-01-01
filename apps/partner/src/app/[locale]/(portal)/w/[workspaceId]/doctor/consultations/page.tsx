import { getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { RealAppointmentList } from "@/features/appointments/pages";
import { OnlineConsultations } from "@/features/consultation/consultation-section";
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
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/doctor/consultations">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        // C7c (docs/specs/clinic-c7c-appointment-detail.md §4): real visits as entries, by view.
        if (!ws.sample)
          return (
            <RealAppointmentList
              ws={ws}
              side="doctor"
              searchParams={searchParams}
              top={getFlags().onlineConsultation && <OnlineConsultations workspaceId={ws.id} />}
            />
          );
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
