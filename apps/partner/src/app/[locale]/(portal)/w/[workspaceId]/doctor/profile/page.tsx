import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadDoctorProfile } from "@/features/doctor-profile/data";
import { DoctorProfileEditor } from "@/features/doctor-profile/editor";
import { DoctorProfileForm } from "@/features/doctor/profile-form";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorProfile");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/profile">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        if (!ws.sample) {
          // C3a: a real doctor edits their own profile; credentials are read-only.
          const [data, t] = await Promise.all([
            loadDoctorProfile(ws.id),
            getTranslations("portal.doctorProfile"),
          ]);
          if (!data) notFound();
          return (
            <>
              <PageHeader title={t("title")} description={t("intro")} />
              <DoctorProfileEditor workspaceId={ws.id} data={data} />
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
