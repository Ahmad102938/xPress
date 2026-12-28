"use client";

import { Bell, Languages, LogOut, ShieldCheck, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/language-switcher";
import type { SettingsVM } from "@/portal/data";
import { useSignOut } from "@/features/portal-shell/use-sign-out";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { Switch } from "@/features/portal-shell/ui/fields";
import { PortalForm, usePortalForm } from "@/features/portal-shell/ui/form";
import { SoonRow } from "@/features/portal-shell/ui/soon";

type Prefs = SettingsVM["emailNotifications"];

/** Settings (brief §10 Shared › Settings): language, email preferences, Soon rows, sign out. */
export function SettingsView({
  prefs,
  account,
}: {
  prefs: Prefs | null;
  account: React.ReactNode;
}) {
  const t = useTranslations("portal.settings");
  const signOut = useSignOut();
  const form = usePortalForm<{ prefs: Prefs }>({ prefs: prefs ?? [] });
  return (
    <PortalForm id="settings" form={form}>
      <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-2">
        {account}
        <Card title={t("languageTitle")} description={t("languageBody")} icon={Languages}>
          <LanguageSwitcher className="w-fit rounded-xl border border-line px-2" />
        </Card>
        <Card
          title={t("notificationsTitle")}
          description={t("notificationsBody")}
          icon={Bell}
          className="lg:col-span-2"
        >
          {prefs && (
            <ul className="divide-y divide-line">
              {form.values.prefs.map((p) => (
                <li key={p.key} className="flex min-h-14 items-center justify-between gap-3 py-2">
                  <span id={`pref-${p.key}`} className="text-sm text-ink">
                    {t(`kinds.${p.key}`)} <span className="text-body">· {t("emailLabel")}</span>
                    {p.key === "security" && (
                      <span className="block text-sm text-body">{t("securityNote")}</span>
                    )}
                  </span>
                  <Switch
                    checked={p.key === "security" ? true : p.enabled}
                    disabled={p.key === "security"}
                    labelledBy={`pref-${p.key}`}
                    onChange={(enabled) =>
                      form.update({
                        prefs: form.values.prefs.map((x) =>
                          x.key === p.key ? { ...x, enabled } : x,
                        ),
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          <SoonRow label={t("otherChannels")} className="mt-2 px-0" />
        </Card>
        <Card title={t("privacyTitle")} icon={ShieldCheck}>
          <SoonRow label={t("privacyRequests")} className="px-0" />
        </Card>
        <Card title={t("teamTitle")} icon={Users}>
          <SoonRow label={t("teamTitle")} description={t("teamBody")} className="px-0" />
        </Card>
        <Card
          title={t("signOutTitle")}
          description={t("signOutBody")}
          icon={LogOut}
          className="lg:col-span-2"
        >
          <button type="button" onClick={() => void signOut()} className={buttonClass.danger}>
            <LogOut aria-hidden="true" className="size-5" />
            {t("signOutTitle")}
          </button>
        </Card>
      </div>
    </PortalForm>
  );
}
