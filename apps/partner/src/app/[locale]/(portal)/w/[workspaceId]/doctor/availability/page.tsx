import { getTranslations } from "next-intl/server";
import { AvailabilityForm } from "@/features/doctor/availability-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorAvailability");

export default function Page({
  params,
}: PageProps<"/[locale]/w/[workspaceId]/doctor/availability">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        const res = await (await getPartnerData()).getAvailability(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="doctorAvailability" illustration="calendar" />;
        const t = await getTranslations("portal.doctor.availability");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <AvailabilityForm vm={res.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
