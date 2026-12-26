import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { NavKey } from "@/portal/nav";

/**
 * Page title from the nav label. Portal pages are never indexed (root layout robots + proxy header).
 * The locale comes from next-intl's request header, not from `params`: with partial prefetching, URL
 * data in generateMetadata blocks the prefetch (Next 16 "blocking-prerender-metadata-runtime").
 */
export function portalMetadata(navKey: NavKey | "notifications") {
  return async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("portal");
    return { title: t(`nav.${navKey}`), robots: { index: false, follow: false } };
  };
}
