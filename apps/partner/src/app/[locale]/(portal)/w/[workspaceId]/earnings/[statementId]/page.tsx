import { notFound } from "next/navigation";
import { loadClinicStatement } from "@/features/appointments/data";
import { StatementView } from "@/features/appointments/statement-view";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";

export const generateMetadata = portalMetadata("earnings");

/** OF1 (docs/specs/offers-of1-discounts.md §10): one weekly statement, visit by visit. */
export default function Page({
  params,
}: PageProps<"/[locale]/w/[workspaceId]/earnings/[statementId]">) {
  return (
    <PortalPage params={params} expectedType="clinic">
      {async (ws) => {
        if (ws.sample) notFound();
        const statement = await loadClinicStatement(ws.id, (await params).statementId);
        if (!statement) notFound();
        return <StatementView workspaceId={ws.id} s={statement} />;
      }}
    </PortalPage>
  );
}
