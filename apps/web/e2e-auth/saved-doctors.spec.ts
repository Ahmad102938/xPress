import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mail, seed, type Ids } from "./booking-fixture";
import {
  deleteTestUsers,
  gotoReady,
  logOut,
  panel,
  resetLimits,
  signUpInPanel,
  signUpWithEmail,
  uniqueEmail,
} from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md §5): save a doctor, and the private list. LOCAL database only. */
test.describe.configure({ mode: "serial" });
let ids: Ids;
let path = "";
const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save this doctor: Dr Race dsave" });
const savedButton = (page: Page) =>
  page.getByRole("button", { name: "Saved. Remove from your saved doctors: Dr Race dsave" });
const savedCount = () =>
  Number(localSql(`select count(*) from public.saved_doctors where doctor_id = '${ids.doctor}'`));

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => ["critical", "serious"].includes(v.impact ?? ""))
      .map((v) => v.id),
  ).toEqual([]);
}

test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  ids = seed("dsave");
  path = `/doctors/${ids.doctorRef}`;
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  await deleteTestUsers();
  purgeTestUsers();
});

test("signed out: Save opens sign-in, then the save completes; the list removes and undoes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await gotoReady(page, path);
  await saveButton(page).click();
  await expect(panel(page)).toBeVisible();
  expect(page.url()).not.toMatch(/save/i);
  expect(savedCount()).toBe(0);
  await signUpInPanel(page, uniqueEmail("dsave"), "Saver Patient");
  await expect(savedButton(page)).toBeVisible();
  expect(savedCount()).toBe(1);

  // Still saved after a reload; the account menu leads to the list.
  await gotoReady(page, path);
  await expect(savedButton(page)).toBeVisible();
  await page.getByRole("button", { name: "Account menu for Saver" }).click();
  await page.getByRole("menuitem", { name: "Saved doctors" }).click();
  await page.waitForURL("**/account/saved-doctors");
  await expect(page.getByRole("heading", { name: "Dr Race dsave" })).toBeVisible();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await axeClean(page);
    await page.screenshot({ path: `test-results/dp4-saved-${width}.png`, fullPage: true });
  }

  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /^Remove/ }).click();
  await expect(page.getByText("You have no saved doctors yet.")).toBeVisible();
  expect(savedCount()).toBe(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Dr Race dsave" })).toBeVisible();
  expect(savedCount()).toBe(1);

  // A doctor who leaves the directory: no name, no link, and it can still be removed.
  localSql(`update public.partner_listings set hidden_at = now(), hidden_reason = 'Test only hide',
    hidden_by = (select id from auth.users where email = '${mail("dsave", "staff")}')
    where reference = '${ids.doctorRef}'`);
  await gotoReady(page, "/hi/account/saved-doctors");
  await expect(page.getByText("Dr Race dsave")).toHaveCount(0);
  await expect(page.locator("main h2")).toHaveCount(1);
  await axeClean(page);
  localSql(`update public.partner_listings set hidden_at = null, hidden_reason = null, hidden_by = null
    where reference = '${ids.doctorRef}'`);
});

test("closing sign-in forgets the save; the list is private to each account", async ({ page }) => {
  test.setTimeout(120_000);
  await gotoReady(page, path);
  await saveButton(page).click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  const before = savedCount();
  await signUpWithEmail(page, uniqueEmail("dsave-other"), "Other Saver");
  await gotoReady(page, path);
  await expect(saveButton(page)).toBeVisible();
  expect(savedCount()).toBe(before);
  await gotoReady(page, "/account/saved-doctors");
  await expect(page.getByText("You have no saved doctors yet.")).toBeVisible();
  await logOut(page, "Other Saver");
  await page.goto("/account/saved-doctors");
  await expect(page).not.toHaveURL(/account\/saved-doctors$/);
});
