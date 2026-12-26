import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { bookingOpen } from "@/features/booking/open";
import { loadClinicLogoPreviews, loadClinicProfile } from "@/features/clinic-team/data";
import { ClinicProfileEditor } from "@/features/clinic-team/profile-editor";
import { LifecycleCard } from "@/features/clinic-team/lifecycle-card";
import { ProfileReview } from "@/features/clinic-team/profile-review";
import { RegisteredDetails } from "@/features/clinic-team/registered-details";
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
        if (!ws.sample) {
          // C2a: a real clinic edits its own profile fields; the map card (C1) stays on top.
          const [data, t, logoPreview, open] = await Promise.all([
            loadClinicProfile(ws.id),
            getTranslations("portal.clinicProfile"),
            loadClinicLogoPreviews(ws.id),
            bookingOpen(),
          ]);
          if (!data) notFound();
          const tPage = await getTranslations("portal.clinic.profile");
          return (
            <>
              <PageHeader title={tPage("title")} description={t("realIntro")} />
              {/* C10a: pause or resume bookings; HCQ pauses and closures with their reason. */}
              <div className="mb-5">
                <LifecycleCard workspaceId={ws.id} lifecycle={data.lifecycle} bookingOpen={open} />
              </div>
              {/* C2b-3b: the HCQ review state and checklist first. */}
              <div className="mb-5">
                <ProfileReview workspaceId={ws.id} review={data.review} />
              </div>
              <div className="mb-5">
                <LocationPanel workspaceId={ws.id} />
              </div>
              {/* C2b-2: the reviewed details have their own forms, so they sit beside (not inside) the profile form. */}
              <div className="grid gap-5 lg:grid-cols-12">
                <div className="min-w-0 lg:col-span-8">
                  <ClinicProfileEditor workspaceId={ws.id} data={data} />
                </div>
                <div className="min-w-0 lg:col-span-4">
                  <RegisteredDetails
                    workspaceId={ws.id}
                    data={data}
                    nonce={(await headers()).get("x-nonce") ?? undefined}
                    logoPreview={logoPreview}
                  />
                </div>
              </div>
            </>
          );
        }
        const profile = await (await getPartnerData()).getProfile(ws);
        if (!profile.available || profile.data.type !== "clinic")
          return <ModulePlaceholder ws={ws} navKey="clinicProfile" illustration="storefront" />;
        const t = await getTranslations("portal.clinic.profile");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <ClinicProfileForm vm={profile.data} reference={ws.reference} />
          </>
        );
      }}
    </PortalPage>
  );
}
