import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadDoctorProfile, type DoctorPreviewPlaces } from "@/features/doctor-profile/data";
import { loadDoctorTimings } from "@/features/timings/data";
import { myListingStatus } from "@/portal/listing-status";
import { DoctorProfileEditor } from "@/features/doctor-profile/editor";
import { DoctorProfileSkeleton } from "@/features/doctor-profile/skeleton";
import { DoctorProfileForm } from "@/features/doctor/profile-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorProfile");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/profile">) {
  return (
    <PortalPage params={params} expectedType="doctor" skeleton={<DoctorProfileSkeleton />}>
      {async (ws) => {
        if (!ws.sample) {
          // C3a: a real doctor edits their own profile; credentials are read-only.
          const [data, t, timings, listing] = await Promise.all([
            loadDoctorProfile(ws.id),
            getTranslations("portal.doctorProfile"),
            // UI-R1: the preview's "Where you consult" and "Open public page" (read-only, existing loaders).
            loadDoctorTimings(ws.id).catch(() => null),
            myListingStatus(ws.id),
          ]);
          if (!data) notFound();
          const base = process.env.NEXT_PUBLIC_PATIENT_URL?.trim().replace(/\/+$/, "");
          const places: DoctorPreviewPlaces | null = timings && {
            clinics: timings.clinics
              .filter((c) => c.live)
              .map((c) => ({
                reference: c.clinic.reference,
                name: c.clinic.name,
                feePaise: c.feePaise,
              })),
            online: timings.online.modeOffered ? { feePaise: timings.online.feePaise } : null,
            publicUrl:
              base && listing?.listed
                ? `${base}/doctors/${encodeURIComponent(data.reference)}`
                : null,
          };
          return (
            <>
              <PageHeader title={t("title")} description={t("intro")} />
              <DoctorProfileEditor workspaceId={ws.id} data={data} places={places} />
            </>
          );
        }
        const res = await (await getPartnerData()).getProfile(ws);
        if (!res.available || res.data.type !== "doctor")
          return <ModulePlaceholder ws={ws} navKey="doctorProfile" illustration="folder" />;
        const t = await getTranslations("portal.doctor.profile");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <DoctorProfileForm vm={res.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
