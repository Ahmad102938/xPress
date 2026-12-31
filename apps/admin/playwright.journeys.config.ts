import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * Admin journeys against the LOCAL Supabase stack (docs/specs/admin-foundation.md §13.4).
 * Run `scripts/journeys-env.sh` first. Own port (3400) and build folder (.next-admin-e2e), serial.
 */
const ENV_FILE = ".env.test.local";
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const PORT = 3400;
const pass = (names: string[]) =>
  Object.fromEntries(
    names.flatMap((name) => (process.env[name] ? [[name, process.env[name] as string]] : [])),
  );

export default defineConfig({
  testDir: "./e2e-journeys",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 120_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "admin-journeys",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 600_000,
    env: {
      ...pass([
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        "SUPABASE_SERVICE_ROLE_KEY",
        "AUTH_METHODS",
        "RATE_LIMIT_HMAC_SECRET",
        "RECENT_AUTH_SECRET",
      ]),
      NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
      // L1/L2: no Google calls from tests (empty keys override a developer .env).
      GOOGLE_MAPS_SERVER_KEY: "",
      NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: "",
      NEXT_DIST_DIR: ".next-admin-e2e",
      // BP0a B7: the booking switch can open only while this flag is on (B10.2; refusal is unit-tested).
      FLAG_CLINIC_BOOKING: "true",
      // OF1: the opt-in and the offers switch.
      FLAG_OFFERS: "true",
    },
  },
});
