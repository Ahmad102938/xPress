import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { FinishForm } from "@/features/auth/components/finish-form";
import { safePartnerReturnPath } from "@acurexpress/core";
import { requirePartnerState } from "@/features/gate/gate";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/signup/finish">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "auth.finish" });
  return { title: t("metaTitle") };
}

export default async function FinishSignupPage({
  params,
  searchParams,
}: PageProps<"/[locale]/signup/finish">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <div className="mx-auto max-w-md px-4 py-6 md:py-10">
      <Suspense>
        <FinishBody searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function FinishBody({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/signup/finish">["searchParams"];
}) {
  const gate = await requirePartnerState("signup_finish", "/signup/finish");
  const params = await searchParams;
  const requested = safePartnerReturnPath(
    typeof params.next === "string" ? params.next : undefined,
  );
  const next = requested === "/" ? "/onboarding/start" : requested;
  const t = await getTranslations("auth.finish");
  const metaName = gate.user.user_metadata?.full_name;
  return (
    <div className="panel p-4 md:p-6">
      <h1 className="text-2xl font-extrabold text-ink">{t("title")}</h1>
      <p className="mt-1 text-body">{t("subtitle")}</p>
      <div className="mt-4 md:mt-6">
        <FinishForm defaultName={typeof metaName === "string" ? metaName : ""} next={next} />
      </div>
    </div>
  );
}
