import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedInvitation,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * OF1 (docs/specs/offers-of1-discounts.md §2) against the LOCAL stack: a small offer starts at once, a large one needs a
 * second Super Admin, a live offer can only be paused, ended or copied, and the switch is audited. Synthetic data only.
 */
test.describe.configure({ mode: "serial" });
const firstEmail = uniqueEmail("offers.first");
const secondEmail = uniqueEmail("offers.second");

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

async function signIn(page: Page, email: string, name: string) {
  await staffSignIn(page, email);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
}
async function confirm(page: Page, label: string, reason?: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  if (reason) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}
async function clean(page: Page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    r.violations.filter((v) => ["critical", "serious"].includes(v.impact ?? "")).map((v) => v.id),
  ).toEqual([]);
}
async function draft(page: Page, name: string, code: string, budget: string) {
  await page.goto("/offers/new");
  const fill = (label: string, value: string) =>
    page.getByLabel(label, { exact: true }).fill(value);
  await fill("Internal name", name);
  await fill("Title for patients (English)", "E2E 100 off your visit");
  await fill("Title for patients (Hindi)", "E2E विज़िट पर 100 की छूट");
  await fill("Code", code);
  await fill("Amount off (₹)", "100");
  await fill("Total budget (₹)", budget);
  await fill("Budget per clinic (₹)", "1000");
  await fill("Uses in total", "50");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/\/offers\/[0-9a-f-]{36}$/);
}

test("OF1: small offers start at once, large ones need a second person", async ({ browser }) => {
  test.setTimeout(240_000);
  bootstrap(firstEmail);
  const page = await (await browser.newContext()).newPage();
  await signIn(page, firstEmail, "Offer Maker");
  await page.getByRole("link", { name: "Offers" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Offers" })).toBeVisible();
  await clean(page);

  await draft(page, "E2E small", "E2ESMALL", "5000");
  await clean(page);
  await page.screenshot({ path: "test-results/of1-admin-draft-1280.png", fullPage: true });
  await confirm(page, "Start offer");
  await expect(page.getByText("Running", { exact: true }).first()).toBeVisible();
  await expect(page.locator("form:visible").getByLabel("Internal name")).toHaveCount(0);
  await clean(page);
  await page.screenshot({ path: "test-results/of1-admin-live-1280.png", fullPage: true });
  await confirm(page, "Pause");
  await expect(page.getByText("Paused", { exact: true }).first()).toBeVisible();
  await confirm(page, "Resume");
  await expect(page.getByText("Running", { exact: true }).first()).toBeVisible();

  // ₹20,000 is above one person's limit: it waits, and its maker cannot approve it.
  await draft(page, "E2E large", "E2ELARGE", "20000");
  const large = page.url();
  await confirm(page, "Start offer");
  await expect(page.getByText("Waiting for approval", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

  seedInvitation(secondEmail, "super_admin");
  const other = await (await browser.newContext()).newPage();
  await signIn(other, secondEmail, "Offer Checker");
  await other.goto(large);
  await confirm(other, "Send back", "Please shorten the title first.");
  await expect(other.getByText("Sent back: Please shorten the title first.")).toBeVisible();
  await page.goto(large);
  await confirm(page, "Start offer");
  await other.goto(large);
  await clean(other);
  await confirm(other, "Approve");
  await expect(other.getByText("Running", { exact: true }).first()).toBeVisible();

  // The same code is refused, in words, next to nothing lost.
  await draft(page, "E2E copycat", "E2ESMALL", "5000");
  await page.getByRole("button", { name: "Start offer", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Start offer", exact: true }).click();
  await expect(dialog.getByText(/This code was used before/)).toBeVisible();

  await page.goto("/offers");
  await confirm(page, "Switch offers on");
  await expect(page.getByText("Offers are switched on")).toBeVisible();
  await page.screenshot({ path: "test-results/of1-admin-offers-1280.png", fullPage: true });
  await confirm(page, "Switch offers off");
  await expect(page.getByText("Offers are switched off")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ["/offers", "/offers/new", large]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await clean(page);
  }
  await page.goto("/audit");
  await expect(page.getByText("Offer approved").first()).toBeVisible();
  expect(
    localSql(`select count(distinct action) from public.audit_log where action in
      ('offer.created', 'offer.activated', 'offer.submitted', 'offer.rejected', 'offer.approved', 'offer.paused', 'offer.resumed')`),
  ).toBe("7");
});
