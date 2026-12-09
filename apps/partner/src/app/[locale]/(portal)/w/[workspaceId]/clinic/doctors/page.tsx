import { getTranslations } from "next-intl/server";
import { DoctorsView } from "@/features/clinic/doctors-view";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";

export const generateMetadata = portalMetadata("clinicDoctors");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/doctors">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        const roster = await (await getPartnerData()).getRoster(ws);
        if (!roster.available)
          return <ModulePlaceholder ws={ws} navKey="clinicDoctors" illustration="folder" />;
        const t = await getTranslations("portal.clinic.doctors");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <DoctorsView
              roster={roster.data}
              scheduleHref={workspaceHref(ws.id, "clinic/schedule")}
            />
          </>
        );
      }}
    </PortalPage>
  );
}
