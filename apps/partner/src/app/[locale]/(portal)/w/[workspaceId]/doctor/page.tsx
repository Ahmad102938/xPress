import { resolveContext } from "@/features/portal-shell/ui/context-switcher";
import { DoctorDashboard } from "@/features/doctor/dashboard";
import { RealDoctorDashboard } from "@/features/dashboard/doctor-dashboard";
import { DashboardPlaceholder } from "@/features/portal-shell/module-placeholder";
import { DirectoryStatusCard } from "@/features/portal-shell/directory-status-card";
import { myListingStatus } from "@/portal/listing-status";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { getPartnerData } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("dashboard");

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/doctor">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        // D2 (docs/specs/doctor-d2-dashboard.md): real doctors get the real dashboard; samples keep theirs.
        if (!ws.sample) return <RealDoctorDashboard ws={ws} />;
        const dash = await (await getPartnerData()).getDashboard(ws);
        if (!dash.available || dash.data.type !== "doctor")
          return (
            <DashboardPlaceholder
              ws={ws}
              illustration="calendar"
              before={
                ws.sample ? undefined : (
                  <DirectoryStatusCard status={await myListingStatus(ws.id)} type="doctor" />
                )
              }
            />
          );
        // ?ctx= is a display filter, validated against the view model (invalid → all).
        const allowed =
          ws.doctorMode === "clinic_linked"
            ? ["all", "online", ...dash.data.contexts.map((c) => c.id)]
            : ["all"];
        const ctx = resolveContext((await searchParams).ctx, allowed);
        return <DoctorDashboard ws={ws} vm={dash.data} ctx={ctx} illustrative={isSampleEnv()} />;
      }}
    </PortalPage>
  );
}
