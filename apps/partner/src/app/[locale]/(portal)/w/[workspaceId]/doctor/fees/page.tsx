import { getTranslations } from "next-intl/server";
import { FeesForm } from "@/features/doctor/fees-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorFees");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/fees">) {
  return (
    <PortalPage params={params} expectedType="doctor" navKey="doctorFees">
      {async (ws) => {
        const res = await (await getPartnerData()).getFees(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="doctorFees" illustration="wallet" />;
        const t = await getTranslations("portal.doctor.fees");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <FeesForm vm={res.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
