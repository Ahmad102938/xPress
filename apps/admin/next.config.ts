import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { staticHeaders } from "@acurexpress/db/security";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Separate build folders for e2e runs (journeys use .next-admin-e2e).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Internal workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@acurexpress/core", "@acurexpress/db", "@acurexpress/ui"],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // forbidden() renders app/forbidden.tsx with a 403 (docs/specs/admin-foundation.md §9.3).
  experimental: { authInterrupts: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Security headers on every response (incl. X-Frame-Options DENY); the proxy sets the CSP, the
  // private no-store cache header and X-Robots-Tag noindex on every page (§9.7).
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          ...staticHeaders(process.env),
          // Files the proxy skips (robots.txt, icons) are never indexed either.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
