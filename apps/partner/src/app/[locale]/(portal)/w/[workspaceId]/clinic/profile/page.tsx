import { getTranslations } from "next-intl/server";
import { ClinicProfileForm } from "@/features/clinic/profile-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { LocationPanel } from "@/features/map-location/location-panel";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("clinicProfile");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/profile">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        const profile = await (await getPartnerData()).getProfile(ws);
        if (!profile.available || profile.data.type !== "clinic")
          return <ModulePlaceholder ws={ws} navKey="clinicProfile" illustration="storefront" />;
        const t = await getTranslations("portal.clinic.profile");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            {/* L2: a real (approved) clinic's public map pin and "Move my pin". */}
            {!ws.sample && (
              <div className="mb-5">
                <LocationPanel workspaceId={ws.id} />
              </div>
            )}
            <ClinicProfileForm vm={profile.data} reference={ws.reference} />
          </>
        );
      }}
    </PortalPage>
  );
}
