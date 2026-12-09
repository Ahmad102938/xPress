import { Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { todayIso, todayWeekday } from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { HoursForm } from "@/features/shop/hours-form";
import { getPartnerData } from "@/portal/data";
import { isRealShop } from "@/portal/data/composite";

export const generateMetadata = portalMetadata("shopHours");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/shop/hours">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        const hours = await (await getPartnerData()).getHours(ws);
        if (!hours.available)
          return <ModulePlaceholder ws={ws} navKey="shopHours" illustration="calendar" />;
        const t = await getTranslations("portal");
        return (
          <>
            <PageHeader
              eyebrow={t("shop.hours.eyebrow")}
              eyebrowIcon={Clock}
              title={t("shop.hours.title")}
              description={isRealShop(ws) ? t("shop.hours.introReal") : t("shop.hours.intro")}
            />
            <HoursForm
              vm={hours.data}
              businessName={ws.businessName ?? t("identity.fallbackName")}
              today={todayIso()}
              weekday={todayWeekday()}
              shopId={isRealShop(ws) ? ws.id : undefined}
            />
          </>
        );
      }}
    </PortalPage>
  );
}
