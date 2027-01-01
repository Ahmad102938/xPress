import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadLinks } from "@/features/links/data";
import { bookingOpen } from "@/features/booking/open";
import { LinksView } from "@/features/links/links-view";
import { DoctorsView } from "@/features/clinic/doctors-view";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import { getPartnerData } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";

export const generateMetadata = portalMetadata("clinicDoctors");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/doctors">) {
  return (
    <PortalPage params={params} expectedType="clinic">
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
        const roster = await (await getPartnerData()).getRoster(ws);
        if (!roster.available)
          return <ModulePlaceholder ws={ws} navKey="clinicDoctors" illustration="folder" />;
        const t = await getTranslations("portal.clinic.doctors");
        return (
          <>
            <PageHeader className={headerGap} title={t("title")} description={t("intro")} />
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
