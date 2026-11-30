import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** Only the landing page is indexable (docs/specs/partner-t5-screens.md §10). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/hi$"], disallow: ["/"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
