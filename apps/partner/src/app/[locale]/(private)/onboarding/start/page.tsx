import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { partnerTypeParam } from "@acurexpress/core";
import { TypeCards } from "@/features/onboarding/components/type-cards";
import { requirePartnerState } from "@/features/gate/gate";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/onboarding/start">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "onboarding.start" });
  return { title: t("metaTitle") };
}

export default async function StartPage({
  params,
  searchParams,
}: PageProps<"/[locale]/onboarding/start">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 md:py-10">
      <Suspense>
        <StartBody searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function StartBody({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/onboarding/start">["searchParams"];
}) {
  const gate = await requirePartnerState("onboarding_start", "/onboarding/start");
  const params = await searchParams;
  const t = await getTranslations("onboarding.start");
  const tPage = await getTranslations("onboarding.page");
  const open = gate.state.onboarding_open === true;
  return (
    <>
      <h1 className="text-2xl font-extrabold text-ink">{t("title")}</h1>
      <p className="mt-2 text-body">{t("body")}</p>
      {!open && (
        <p
          role="status"
          className="mt-3 rounded-md border border-warning bg-warning-bg p-3 text-sm text-ink md:mt-4"
        >
          {tPage("paused")}
        </p>
      )}
      <div className="mt-4 md:mt-6">
        <TypeCards
          preselected={partnerTypeParam(typeof params.type === "string" ? params.type : null)}
          disabled={!open}
        />
      </div>
    </>
  );
}
