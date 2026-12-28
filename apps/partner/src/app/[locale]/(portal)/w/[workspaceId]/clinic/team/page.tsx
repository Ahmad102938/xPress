import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadClinicTeam, loadOwnerTransfer } from "@/features/clinic-team/data";
import { OwnerTransferBanner } from "@/features/clinic-team/owner-transfer-banner";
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
        const [vm, t, transfer] = await Promise.all([
          loadClinicTeam(ws.id),
          getTranslations("portal.team"),
          loadOwnerTransfer(ws.id),
        ]);
        if (!vm) notFound();
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            {/* C10b: HCQ's ownership proposal, for the owner and the proposed clinic admin. */}
            {transfer && (
              <div className="mb-3.5 md:mb-5">
                <OwnerTransferBanner workspaceId={ws.id} transfer={transfer} />
              </div>
            )}
            <TeamView workspaceId={ws.id} vm={vm} />
          </>
        );
      }}
    </PortalPage>
  );
}
