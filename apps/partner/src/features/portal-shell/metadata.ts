import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import type { NavKey } from "@/portal/nav";

/** Page title from the nav label. Portal pages are never indexed (root layout robots + proxy header). */
export function portalMetadata(navKey: NavKey | "notifications") {
  return async function generateMetadata({
    params,
  }: {
    params: Promise<{ locale: string }>;
  }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "portal" });
    return { title: t(`nav.${navKey}`), robots: { index: false, follow: false } };
  };
}
