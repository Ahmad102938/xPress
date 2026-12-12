import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadClinicTeam } from "@/features/clinic-team/data";
import { TeamView } from "@/features/clinic-team/team-view";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";

export const generateMetadata = portalMetadata("clinicTeam");

/** C2a (docs/specs/clinic-c2a-record-and-team.md §6.7): the clinic team, from the database only. */
export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/clinic/team">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        if (ws.sample)
          return <ModulePlaceholder ws={ws} navKey="clinicTeam" illustration="storefront" />;
        const [vm, t] = await Promise.all([loadClinicTeam(ws.id), getTranslations("portal.team")]);
        if (!vm) notFound();
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <TeamView workspaceId={ws.id} vm={vm} />
          </>
        );
      }}
    </PortalPage>
  );
}
