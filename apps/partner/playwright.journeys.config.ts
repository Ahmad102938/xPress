import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * Partner journeys against the LOCAL Supabase stack (docs/specs/partner-t5-screens.md §14, T5-6).
 * Run `scripts/journeys-env.sh` first. Own port (3300) and build folder (.next-partner-e2e), serial.
 */
const ENV_FILE = ".env.test.local";
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const PORT = 3300;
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
      name: "partner-journeys",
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
      ]),
      NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
      // L1/L2: no Google calls from tests (empty keys override a developer .env).
      GOOGLE_MAPS_SERVER_KEY: "",
      NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: "",
      NEXT_DIST_DIR: ".next-partner-e2e",
      // Partner portal design samples (docs/specs/partner-portal-seed1.md §11); read at build and runtime.
      VERCEL_ENV: "preview",
      // BP0a B7: booking copy follows the flag AND the database switch (still closed unless a test opens it).
      FLAG_CLINIC_BOOKING: "true",
      // OF1: the opt-in and the offers switch.
      FLAG_OFFERS: "true",
      // VID1: real passes and signatures, no LiveKit server (VIDEO_PROVIDER=fake, never on Vercel).
      FLAG_ONLINE_CONSULTATION: "true",
      VIDEO_PROVIDER: "fake",
      LIVEKIT_URL: "ws://127.0.0.1:9",
      LIVEKIT_API_KEY: "e2e-key",
      LIVEKIT_API_SECRET: "local-e2e-only-not-a-secret-0123456789",
    },
  },
});
