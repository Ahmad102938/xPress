import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedSubmittedApplication,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * UI preservation captures (docs/specs/shop-partner-p1.md §18.2), LOCAL stack, synthetic data only.
 * Skipped unless P1_SNAPSHOT_DIR is set, for example:
 *   P1_SNAPSHOT_DIR=~/acurexpress-ui-snapshots/p1/before pnpm --filter @acurexpress/admin \
 *     exec playwright test -c playwright.journeys.config.ts snapshots.spec.ts
 * Pages that do not exist yet (before P1-T2) are skipped. Admin is English only.
 */
const OUT = process.env.P1_SNAPSHOT_DIR?.replace(/^~/, process.env.HOME ?? "~");
const WIDTHS = [375, 768, 1280] as const;

test.describe.configure({ mode: "serial" });
test.skip(!OUT, "P1_SNAPSHOT_DIR not set");

const superEmail = uniqueEmail("snap.super");
const ids: Record<string, string> = {};
let page: Page;

test.beforeAll(async ({ browser }) => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  ids.shopApp = seedSubmittedApplication(
    seedApplicant("snap.a"),
    "shop",
    "E2E Snapshot Pharma",
    30,
  );
  seedSubmittedApplication(seedApplicant("snap.b"), "shop", "E2E Snapshot Medicals", 6);
  seedSubmittedApplication(seedApplicant("snap.c"), "clinic", "E2E Snapshot Clinic", 12);
  // An approved shop: since P1-T1 approval creates its shop record (used by the P1 pages).
  ids.approvedApp = seedSubmittedApplication(
    seedApplicant("snap.d"),
    "shop",
    "E2E Snapshot Chemist",
    50,
  );
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${ids.approvedApp}'`,
  );
  ids.shop =
    localSql(
      `select coalesce((select id::text from public.partners where application_id = '${ids.approvedApp}'), '')`,
    ) || "";
  bootstrap(superEmail);
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await staffSignIn(page, superEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Snapshot Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Snapshot Lead" })).toBeVisible();
});

test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

const PAGES: Array<{ name: string; path: () => string | null }> = [
  { name: "dashboard", path: () => "/" },
  { name: "queue-shop", path: () => "/queues/shop" },
  { name: "queue-shop-detail", path: () => `/queues/shop/${ids.shopApp}` },
  { name: "control-queue-clinic", path: () => "/queues/clinic" },
  { name: "control-audit", path: () => "/audit" },
  { name: "control-staff", path: () => "/staff" },
  { name: "shops", path: () => "/shops" },
  { name: "shops-changes", path: () => "/shops/changes" },
  { name: "shops-detail", path: () => (ids.shop ? `/shops/${ids.shop}` : null) },
];

test("capture admin pages at 375, 768 and 1280 px", async () => {
  const dir = join(OUT ?? ".", "admin");
  mkdirSync(dir, { recursive: true });
  for (const { name, path } of PAGES) {
    const target = path();
    if (!target) continue;
    const response = await page.goto(target);
    if (!response || response.status() === 404) continue;
    await page.waitForLoadState("networkidle");
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(dir, `${name}.en.${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});
