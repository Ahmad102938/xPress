import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** The landing page in both languages, nothing else. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl(), alternates: { languages: { hi: `${siteUrl()}/hi` } } },
    { url: `${siteUrl()}/hi` },
  ];
}
