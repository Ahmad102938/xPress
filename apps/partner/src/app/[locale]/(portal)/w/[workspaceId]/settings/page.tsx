import { UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { partnerGate } from "@/features/gate/gate";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { Card } from "@/features/portal-shell/ui/card";
import { LockedField } from "@/features/portal-shell/ui/fields";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { SettingsView } from "@/features/shared/settings-view";
import { getPartnerData } from "@/portal/data";

export const generateMetadata = portalMetadata("settings");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/settings">) {
  return (
    <PortalPage params={params}>
      {async (ws) => {
        const [res, user, gate, t] = await Promise.all([
          (await getPartnerData()).getSettings(ws),
          currentUser(),
          partnerGate(),
          getTranslations("portal.settings"),
        ]);
        // Account details are the user's own real name and sign-in email (brief §6.3); phone is from the view model.
        const email = gate.kind === "signed_in" ? (gate.user.email ?? "") : "";
        const phone = res.available ? res.data.account.phone : "";
        return (
          <>
            <PageHeader title={t("title")} description={t("intro")} />
            <SettingsView
              prefs={res.available ? res.data.emailNotifications : null}
              account={
                <Card title={t("accountTitle")} description={t("accountNote")} icon={UserRound}>
                  <div className="grid gap-4">
                    <LockedField label={t("name")} value={user.name} />
                    <LockedField label={t("email")} value={email} />
                    <LockedField label={t("phone")} value={phone} />
                  </div>
                </Card>
              }
            />
          </>
        );
      }}
    </PortalPage>
  );
}
