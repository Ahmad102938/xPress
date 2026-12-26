import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  review,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * UI preservation captures (docs/specs/shop-partner-p1.md §18.2), LOCAL stack, synthetic data only.
 * Skipped unless P1_SNAPSHOT_DIR is set, for example:
 *   P1_SNAPSHOT_DIR=~/acurexpress-ui-snapshots/p1/before pnpm --filter @acurexpress/partner \
 *     exec playwright test -c playwright.journeys.config.ts snapshots.spec.ts
 * The real shop workspace is reached through /dashboard (its id changes from the application id to the
 * shop record id in P1-T3). Sample clinic and doctor pages are the controls. en and hi, 375/768/1280.
 */
const OUT = process.env.P1_SNAPSHOT_DIR?.replace(/^~/, process.env.HOME ?? "~");
// BP0a B9.2: SNAPSHOT_WIDTHS (comma-separated px) overrides the default widths, e.g. "320,375,768,1024,1280".
const WIDTHS: readonly number[] = process.env.SNAPSHOT_WIDTHS
  ? process.env.SNAPSHOT_WIDTHS.split(",")
      .map(Number)
      .filter((w) => w >= 320)
  : [375, 768, 1280];

test.describe.configure({ mode: "serial" });
test.skip(!OUT, "P1_SNAPSHOT_DIR not set");

let page: Page;
let base = "";

test.beforeAll(async ({ browser }) => {
  purgeJourneyUsers();
  resetLimits();
  const email = uniqueEmail("snap.shop");
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, "Snapshot Partner");
  await page.waitForURL(/\/onboarding/);
  const uid = userIdByEmail(email);
  const expiry = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${uid}', 'shop', 'submitted', now() - interval '1 day', 1, 'E2E Snapshot Store', '+919800000055', '12 Test Street',
      'Bhopal', 'MP', '462001', '{"drug_licence_number":"E2E-DL-9","drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"${expiry}"}')
    returning id;`);
  review(appId, "approved", null);
  await page.goto("/dashboard");
  await page.waitForURL(/\/w\/[^/]+\/shop$/);
  base = new URL(page.url()).pathname.replace(/\/shop$/, "");
});

test.afterAll(() => purgeJourneyUsers());

const PAGES: Array<{ name: string; path: () => string }> = [
  { name: "shop-dashboard", path: () => `${base}/shop` },
  { name: "shop-profile", path: () => `${base}/shop/profile` },
  { name: "shop-hours", path: () => `${base}/shop/hours` },
  { name: "shop-documents", path: () => `${base}/documents` },
  { name: "shop-notifications", path: () => `${base}/notifications` },
  { name: "control-sample-shop", path: () => "/w/sample-shop/shop" },
  { name: "control-sample-clinic", path: () => "/w/sample-clinic/clinic" },
  { name: "control-sample-doctor", path: () => "/w/sample-doctor/doctor" },
];

test("capture partner pages in en and hi at 375, 768 and 1280 px", async () => {
  const dir = join(OUT ?? ".", "partner");
  mkdirSync(dir, { recursive: true });
  for (const locale of ["en", "hi"] as const) {
    for (const { name, path } of PAGES) {
      const target = `${locale === "hi" ? "/hi" : ""}${path()}`;
      const response = await page.goto(target);
      expect(response?.status() ?? 0).toBeLessThan(500);
      await page.waitForLoadState("networkidle");
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        await page.screenshot({
          path: join(dir, `${name}.${locale}.${width}.png`),
          fullPage: true,
        });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    }
  }
});
