import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { bookingOpen } from "@/features/booking/open";
import {
  loadClinicLogoPreviews,
  loadClinicPhotos,
  loadClinicProfile,
} from "@/features/clinic-team/data";
import { ClinicPhotosPanel } from "@/features/clinic-team/photos-panel";
import { ClinicProfileEditor } from "@/features/clinic-team/profile-editor";
import type { ClinicPreviewFacts } from "@/features/clinic-team/preview";
import { ClinicProfileSkeleton } from "@/features/clinic-team/skeleton";
import { ClinicStatusStrip } from "@/features/clinic-team/status-strip";
import * as loaders from "@/features/dashboard/loaders";
import { todayHours } from "@/features/dashboard/summary";
import { RegisteredDetails } from "@/features/clinic-team/registered-details";
import { ClinicProfileForm } from "@/features/clinic/profile-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { offersOn } from "@/features/offers/flag";
import { OffersPanel } from "@/features/offers/offers-panel";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { LocationPanel } from "@/features/map-location/location-panel";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("clinicProfile");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/profile">) {
  return (
    <PortalPage params={params} expectedType="clinic" skeleton={<ClinicProfileSkeleton />}>
      {async (ws) => {
        if (!ws.sample) {
          // C2a: a real clinic edits its own profile fields. UI-R2 (docs/specs/partner-ui-r2-clinic.md §7): the
          // status strip, the form beside a live preview and the map card, then the registered details.
          const [data, t, logoPreview, open, listing, hours, doctors, tDash, nonce, photos] =
            await Promise.all([
              loadClinicProfile(ws.id),
              getTranslations("portal.clinicProfile"),
              loadClinicLogoPreviews(ws.id),
              bookingOpen(),
              loaders.listing(ws.id),
              loaders.hours(ws.id),
              loaders.doctors(ws.id),
              getTranslations("portal.clinicDashboard.setup"),
              headers().then((h) => h.get("x-nonce") ?? undefined),
              loadClinicPhotos(ws.id), // C11
            ]);
          if (!data) notFound();
          const tPage = await getTranslations("portal.clinic.profile");
          const base = process.env.NEXT_PUBLIC_PATIENT_URL?.trim().replace(/\/+$/, "");
          const publicUrl =
            base && listing?.listed
              ? `${base}/clinics/${encodeURIComponent(data.reference)}`
              : null;
          // Today's line for the preview, from the same hours the dashboard reads.
          let hoursText: string | null = null;
          if (hours.ok) {
            const h = todayHours(hours.data, new Date());
            hoursText = !hours.data.weekly.some((d) => d.open)
              ? t("preview.hoursNotSet")
              : h.kind === "open"
                ? tDash("openToday", { from: h.from, to: h.to })
                : h.kind === "closedTemporarily"
                  ? tDash("closedTemporarily")
                  : tDash("closedToday");
          }
          const facts: ClinicPreviewFacts = {
            name: data.name,
            address: data.address,
            logoUrl: logoPreview.current,
            hoursText,
            doctors: doctors.ok
              ? doctors.data.rows.map((d) => ({
                  key: d.linkId,
                  name: d.name,
                  speciality: d.speciality,
                  feePaise: d.feePaise,
                }))
              : null,
          };
          return (
            <div className="grid gap-3.5 md:gap-6">
              <PageHeader
                title={tPage("title")}
                description={t("realIntro")}
                badges={
                  <span className="rounded-md bg-panel px-2 py-0.5 text-xs font-medium tracking-wide text-ink ring-1 ring-line">
                    {t("strip.reference", { reference: data.reference })}
                  </span>
                }
              />
              <ClinicStatusStrip
                workspaceId={ws.id}
                data={data}
                bookingOpen={open}
                listing={listing}
                publicUrl={publicUrl}
              />
              <ClinicProfileEditor
                workspaceId={ws.id}
                data={data}
                facts={facts}
                map={<LocationPanel workspaceId={ws.id} />}
                photos={(photos ?? []).filter((p) => p.available).map((p) => p.id)}
              />
              {photos && (
                <ClinicPhotosPanel workspaceId={ws.id} clinicName={data.name} photos={photos} />
              )}
              {offersOn() && data.lifecycle.state !== "closed" && (
                <OffersPanel
                  workspaceId={ws.id}
                  on={data.acceptsOffers}
                  owner={data.role === "owner"}
                />
              )}
              <RegisteredDetails
                workspaceId={ws.id}
                data={data}
                nonce={nonce}
                logoPreview={logoPreview}
              />
            </div>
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
