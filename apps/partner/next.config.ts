import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { staticHeaders } from "@acurexpress/db/security";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Separate build folders for e2e runs (journeys use .next-partner-e2e).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Internal workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@acurexpress/core", "@acurexpress/db", "@acurexpress/ui"],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // Security headers on every response; the proxy sets exactly one CSP per page
  // (docs/specs/partner-t5-screens.md §5). L2 (docs/specs/listing-l2-partner-pins.md): geolocation=(self)
  // so a partner can place their map pin with "Use my current location".
  async headers() {
    return [{ source: "/(.*)", headers: staticHeaders(process.env, { geolocation: true }) }];
  },
};

export default withNextIntl(nextConfig);
