import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { staticHeaders } from "@acurexpress/db/security";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Separate build folders for e2e runs (journeys use .next-partner-e2e).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Internal workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: [
    "@acurexpress/api-contract",
    "@acurexpress/core",
    "@acurexpress/db",
    "@acurexpress/ui",
    "@acurexpress/video",
  ],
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
    // VID1: camera and microphone on the doctor's call page only; a later rule wins over the first.
    const call = staticHeaders(process.env, { geolocation: true, callMedia: true });
    return [
      { source: "/(.*)", headers: staticHeaders(process.env, { geolocation: true }) },
      { source: "/w/:workspaceId/doctor/consultations/online/:id", headers: call },
      { source: "/:locale(en|hi)/w/:workspaceId/doctor/consultations/online/:id", headers: call },
    ];
  },
};

export default withNextIntl(nextConfig);
