import { DashboardPlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { ShopDashboard } from "@/features/shop/dashboard";
import { getPartnerData, preloadShopDashboard } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("dashboard");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/shop">) {
  return (
    <PortalPage params={params} expectedType="shop" preload={preloadShopDashboard}>
      {async (ws) => {
        const dash = await (await getPartnerData()).getDashboard(ws);
        if (!dash.available || dash.data.type !== "shop")
          return <DashboardPlaceholder ws={ws} illustration="storefront" />;
        return <ShopDashboard ws={ws} vm={dash.data} illustrative={isSampleEnv()} />;
      }}
    </PortalPage>
  );
}
