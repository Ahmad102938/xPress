import { ClipboardList } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { RequestDetail } from "@/portal/data";
import { nowMs, todayIso } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import { RequestsView } from "@/features/shop/requests-view";
import { exampleRequests } from "@/features/shop/examples";
import { getPartnerData } from "@/portal/data";
import { isRealShop } from "@/portal/data/composite";

export const generateMetadata = portalMetadata("shopRequests");

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/w/[workspaceId]/shop/requests">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        // S-UI1 §6.5: requests are not built for real shops yet; they see labelled example rows.
        if (isRealShop(ws)) {
          const [{ id }, t] = await Promise.all([
            searchParams,
            getTranslations("portal.shop.requests"),
          ]);
          const rows = exampleRequests(new Date(nowMs()));
          return (
            <>
              <PageHeader
                className={headerGap}
                eyebrow={t("eyebrow")}
                eyebrowIcon={ClipboardList}
                title={t("title")}
                description={t("intro")}
              />
              <RequestsView
                rows={rows}
                initialId={typeof id === "string" ? id : null}
                today={todayIso()}
                now={nowMs()}
                example
              />
            </>
          );
        }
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
              className={headerGap}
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
