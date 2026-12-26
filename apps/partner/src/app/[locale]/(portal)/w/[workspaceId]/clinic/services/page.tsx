import { getTranslations } from "next-intl/server";
import { ClinicServicesForm } from "@/features/clinic/services-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("clinicServices");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/services">) {
  return (
    <PortalPage params={params} expectedType="clinic" navKey="clinicServices">
      {async (ws) => {
        const services = await (await getPartnerData()).getServices(ws);
        if (!services.available || services.data.type !== "clinic")
          return <ModulePlaceholder ws={ws} navKey="clinicServices" illustration="folder" />;
        const t = await getTranslations("portal.clinic.services");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <ClinicServicesForm vm={services.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
