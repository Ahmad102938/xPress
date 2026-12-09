import { ClipboardList } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { RequestDetail } from "@/portal/data";
import { nowMs, todayIso } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { RequestsView } from "@/features/shop/requests-view";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("shopRequests");

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/shop/requests">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        const data = await getPartnerData();
        const list = await data.getRequests(ws);
        if (!list.available)
          return <ModulePlaceholder ws={ws} navKey="shopRequests" illustration="mailbox" />;
        const details = (
          await Promise.all(list.data.map((r) => data.getRequest(ws, r.id)))
        ).flatMap((d) => (d.available ? [d.data] : [])) as RequestDetail[];
        const { id } = await searchParams;
        const t = await getTranslations("portal.shop.requests");
        return (
          <>
            <PageHeader
              eyebrow={t("eyebrow")}
              eyebrowIcon={ClipboardList}
              title={t("title")}
              description={t("intro")}
            />
            <RequestsView
              rows={details}
              initialId={typeof id === "string" ? id : null}
              today={todayIso()}
              now={nowMs()}
            />
          </>
        );
      }}
    </PortalPage>
  );
}
