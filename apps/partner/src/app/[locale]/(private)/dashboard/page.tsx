import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  PARTNER_APPLICATION_SELECT,
  firstName,
  getFlags,
  partnerDashboardCards,
  type PartnerType,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { RegisteredPartnerBadge } from "@acurexpress/ui";
import { requirePartnerState } from "@/features/gate/gate";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/dashboard">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "dashboard" });
  return { title: t("metaTitle") };
}

export default async function DashboardPage({ params }: PageProps<"/[locale]/dashboard">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Suspense>
        <Body />
      </Suspense>
    </div>
  );
}

async function Body() {
  const gate = await requirePartnerState("dashboard", "/dashboard");
  const t = await getTranslations("dashboard");
  const tTypes = await getTranslations("partnerTypes");
  const supabase = await createClient();
  const [{ data: profile }, { data: app }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", gate.user.id).maybeSingle(),
    gate.state.application
      ? supabase
          .from("partner_applications")
          .select(PARTNER_APPLICATION_SELECT)
          .eq("id", gate.state.application.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const name = profile?.full_name ? firstName(profile.full_name) : null;
  const flags = getFlags();
  const type = (app?.partner_type ?? gate.state.application?.partner_type) as
    PartnerType | undefined;
  // One dashboard per partner type (shop, clinic, independent doctor); the card rule lives in core.
  const cards = type ? partnerDashboardCards(type, flags) : (["earnings"] as const);
  return (
    <>
      <h1 className="text-2xl font-extrabold text-ink">
        {name ? t("greeting", { name }) : t("greetingNoName")}
      </h1>
      {app && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-lg font-semibold text-ink">{app.business_name}</p>
          <span className="text-body">{tTypes(app.partner_type as PartnerType)}</span>
          <RegisteredPartnerBadge label={t("badge")} hint={t("badgeHint")} />
        </div>
      )}
      {type && <h2 className="mt-6 text-xl font-bold text-ink">{t(`title.${type}`)}</h2>}
      <p className="mt-1 text-body">{t("intro")}</p>
      <ul className="mt-4 grid gap-4 md:grid-cols-2" data-partner-type={type}>
        {cards.map((card) => (
          <li key={card} className="panel p-5">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-bold text-ink">{t(`cards.${card}.title`)}</h3>
              <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-body">
                {t("comingNext")}
              </span>
            </div>
            <p className="mt-2 text-sm text-body">{t(`cards.${card}.body`)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
