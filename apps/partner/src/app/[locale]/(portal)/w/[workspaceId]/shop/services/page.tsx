import { getTranslations } from "next-intl/server";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import { ShopServicesForm } from "@/features/shop/services-form";
import { EXAMPLE_SERVICES } from "@/features/shop/examples";
import { getPartnerData } from "@/portal/data";
import { isRealShop } from "@/portal/data/composite";

export const generateMetadata = portalMetadata("shopServices");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/shop/services">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        // S-UI1 §6.4: services are not built for real shops yet; they see the labelled example.
        if (isRealShop(ws)) {
          const t = await getTranslations("portal.shop.services");
          return (
            <>
              <PageHeader className={headerGap} title={t("title")} description={t("intro")} />
              <ShopServicesForm vm={EXAMPLE_SERVICES} example />
            </>
          );
        }
        const services = await (await getPartnerData()).getServices(ws);
        if (!services.available || services.data.type !== "shop")
          return <ModulePlaceholder ws={ws} navKey="shopServices" illustration="storefront" />;
        const t = await getTranslations("portal.shop.services");
        return (
          <>
            <PageHeader className={headerGap} title={t("title")} description={t("intro")} />
            <ShopServicesForm vm={services.data} />
          </>
        );
      }}
    </PortalPage>
  );
}
