import { getTranslations } from "next-intl/server";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { LocationPanel } from "@/features/map-location/location-panel";
import { maskEmail } from "@acurexpress/core";
import { partnerGate } from "@/features/gate/gate";
import { completenessKpi } from "@/features/shop/dashboard-sections";
import { CompletenessCard, PatientPreviewCard } from "@/features/shop/profile-aside";
import { loadShopLogoPreviews } from "@/features/shop/logo";
import { RealShopProfileForm, ShopProfileForm } from "@/features/shop/profile-form";
import { loose } from "@/features/portal-shell/format";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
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
          // S-UI1 §6.2: the side column reads the same checklist and today's hours as the dashboard.
          const [dash, logos] = await Promise.all([
            (await getPartnerData()).getDashboard(ws),
            loadShopLogoPreviews(ws.id),
          ]);
          const tPortal = loose(await getTranslations("portal"));
          const tState = await getTranslations("portal.profileState");
          const vmDash = dash.available && dash.data.type === "shop" ? dash.data : null;
          const openSteps = (vmDash?.checklist ?? [])
            .filter((c) => c.required !== false && c.state !== "done")
            .map((c) => ({
              key: c.key,
              label: tPortal(`checklist.${c.key === "address" ? "verifiedAddress" : c.key}.label`),
              href: workspaceHref(ws.id, c.href),
            }));
          const aside = vmDash ? (
            <>
              <PatientPreviewCard
                name={profile.data.name}
                locality={profile.data.address.locality}
                city={profile.data.address.city}
                description={profile.data.description}
                openNow={vmDash.today.open && !vmDash.today.temporarilyClosed}
                from={vmDash.today.from}
                to={vmDash.today.to}
                listed={vmDash.profile?.directory ? vmDash.profile.directory.listed : null}
                onMap={vmDash.profile?.directory ? vmDash.profile.directory.onMap : null}
                photoUrl={logos.current}
              />
              <CompletenessCard
                percent={completenessKpi(vmDash.checklist).value ?? 0}
                open={openSteps}
              />
            </>
          ) : undefined;
          return (
            <>
              <PageHeader
                title={t("title")}
                description={t("introReal")}
                badges={
                  profile.data.real ? (
                    <StatusBadge
                      tone={profile.data.real.profile.state === "approved" ? "success" : "info"}
                      label={tState(`states.${profile.data.real.profile.state}`)}
                    />
                  ) : undefined
                }
              />
              <RealShopProfileForm
                vm={profile.data}
                shopId={ws.id}
                maskedEmail={email ? maskEmail(email) : null}
                aside={aside}
                logo={logos}
                locationSlot={<LocationPanel workspaceId={ws.id} embedded />}
                servicesHref={workspaceHref(ws.id, "shop/services")}
              />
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
