import { getTranslations } from "next-intl/server";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { LocationPanel } from "@/features/map-location/location-panel";
import { maskEmail } from "@acurexpress/core";
import { partnerGate } from "@/features/gate/gate";
import { RealShopProfileForm, ShopProfileForm } from "@/features/shop/profile-form";
import { getPartnerData } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";

export const generateMetadata = portalMetadata("shopProfile");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/shop/profile">) {
  return (
    <PortalPage params={params} expectedType="shop">
      {async (ws) => {
        const profile = await (await getPartnerData()).getProfile(ws);
        if (!profile.available || profile.data.type !== "shop")
          return <ModulePlaceholder ws={ws} navKey="shopProfile" illustration="storefront" />;
        const t = await getTranslations("portal.shop.profile");
        if (profile.data.real) {
          // P1 real shop (docs/specs/shop-partner-p1.md §14.3): the re-verify step needs the masked email.
          const gate = await partnerGate();
          const email =
            gate.kind === "signed_in" && gate.user.email_confirmed_at ? gate.user.email : undefined;
          return (
            <>
              <PageHeader title={t("title")} description={t("introReal")} />
              <RealShopProfileForm
                vm={profile.data}
                shopId={ws.id}
                maskedEmail={email ? maskEmail(email) : null}
              />
              {/* L2: the public map pin and "Move my pin" (request to HCQ). */}
              <div className="mt-5">
                <LocationPanel workspaceId={ws.id} />
              </div>
            </>
          );
        }
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <ShopProfileForm
              vm={profile.data}
              reference={ws.reference}
              servicesHref={workspaceHref(ws.id, "shop/services")}
            />
          </>
        );
      }}
    </PortalPage>
  );
}
