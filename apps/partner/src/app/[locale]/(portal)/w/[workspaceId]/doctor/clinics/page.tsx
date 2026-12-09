import { getTranslations } from "next-intl/server";
import { ClinicsView } from "@/features/doctor/clinics-view";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorClinics");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/clinics">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        const res = await (await getPartnerData()).getLinkedClinics(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="doctorClinics" illustration="storefront" />;
        const t = await getTranslations("portal.doctor.clinics");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <ClinicsView clinics={res.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
