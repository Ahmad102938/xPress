import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/paused">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "paused" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/** Shown when partner onboarding is closed (kill switch off; docs/specs/partner-t5-screens.md §4). */
export default async function PausedPage({ params }: PageProps<"/[locale]/paused">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("paused");
  return (
    <div className="mx-auto max-w-xl px-4 py-9 md:py-16">
      <div className="panel p-4 md:p-6">
        <h1 className="text-2xl font-extrabold text-ink">{t("title")}</h1>
        <p className="mt-2 text-body">{t("body")}</p>
      </div>
    </div>
  );
}
