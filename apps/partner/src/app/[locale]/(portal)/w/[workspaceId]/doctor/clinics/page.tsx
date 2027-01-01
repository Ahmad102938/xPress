import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadLinks } from "@/features/links/data";
import { bookingOpen } from "@/features/booking/open";
import { LinksView } from "@/features/links/links-view";
import { ClinicsView } from "@/features/doctor/clinics-view";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("doctorClinics");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/doctor/clinics">) {
  return (
    <PortalPage params={params} expectedType="doctor">
      {async (ws) => {
        if (!ws.sample) {
          // C4 (docs/specs/clinic-c4-doctor-links.md): real links from the database only.
          const [data, tl, open] = await Promise.all([
            loadLinks(ws.id),
            getTranslations("portal.links"),
            bookingOpen(),
          ]);
          if (!data) notFound();
          return (
            <>
              <PageHeader
                className={headerGap}
                title={tl(`pageTitle.${data.side}`)}
                description={tl(`pageIntro.${data.side}`)}
              />
              <LinksView workspaceId={ws.id} data={data} bookingOpen={open} />
            </>
          );
        }
        const res = await (await getPartnerData()).getLinkedClinics(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="doctorClinics" illustration="storefront" />;
        const t = await getTranslations("portal.doctor.clinics");
        return (
          <>
            <PageHeader className={headerGap} title={t("title")} description={t("intro")} />
            <ClinicsView clinics={res.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
