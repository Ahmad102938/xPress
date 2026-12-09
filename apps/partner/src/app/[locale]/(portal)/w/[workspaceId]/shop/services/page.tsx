import { getTranslations } from "next-intl/server";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { ShopServicesForm } from "@/features/shop/services-form";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("shopServices");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/shop/services">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        const services = await (await getPartnerData()).getServices(ws);
        if (!services.available || services.data.type !== "shop")
          return <ModulePlaceholder ws={ws} navKey="shopServices" illustration="storefront" />;
        const t = await getTranslations("portal.shop.services");
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <ShopServicesForm vm={services.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
