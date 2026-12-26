import { ClinicDashboard } from "@/features/clinic/dashboard";
import { RealClinicDashboard } from "@/features/dashboard/dashboard";
import { DashboardPlaceholder } from "@/features/portal-shell/module-placeholder";
import { DirectoryStatusCard } from "@/features/portal-shell/directory-status-card";
import { myListingStatus } from "@/portal/listing-status";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { getPartnerData } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("dashboard");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        // D1 (docs/specs/clinic-d1-dashboard.md): real clinics get the real dashboard; samples keep theirs.
        if (!ws.sample) return <RealClinicDashboard ws={ws} />;
        const dash = await (await getPartnerData()).getDashboard(ws);
        if (!dash.available || dash.data.type !== "clinic")
          return (
            <DashboardPlaceholder
              ws={ws}
              illustration="calendar"
              before={
                ws.sample ? undefined : (
                  <DirectoryStatusCard status={await myListingStatus(ws.id)} type="clinic" />
                )
              }
            />
          );
        return <ClinicDashboard ws={ws} vm={dash.data} illustrative={isSampleEnv()} />;
      }}
    </PortalPage>
  );
}
