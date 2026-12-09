import { ClinicDashboard } from "@/features/clinic/dashboard";
import { DashboardPlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { getPartnerData } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("dashboard");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        const dash = await (await getPartnerData()).getDashboard(ws);
        if (!dash.available || dash.data.type !== "clinic")
          return <DashboardPlaceholder ws={ws} illustration="calendar" />;
        return <ClinicDashboard ws={ws} vm={dash.data} illustrative={isSampleEnv()} />;
      }}
    </PortalPage>
  );
}
