import { getTranslations } from "next-intl/server";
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
