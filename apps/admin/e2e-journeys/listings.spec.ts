import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedShopRecord,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * L1 admin listings journey J-A12 (docs/specs/listing-l1-public-directory.md §5, §9) on the LOCAL stack,
 * synthetic data only. Google Maps is blocked in the browser and the Geocoding API is never called: the
 * suggested pin is seeded, staff confirm it, then hide and show the listing.
 */
test.describe.configure({ mode: "serial" });

const staffEmail = uniqueEmail("l1.lead");
const ids: Record<string, string> = {};
let page: Page;

const listing = (column: string) =>
  localSql(`select ${column} from public.partner_listings where application_id = '${ids.app}'`);

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const owner = seedApplicant("l1.shop");
  const { shopId, appId } = seedShopRecord(owner, "E2E Directory Store", "approved");
  ids.shop = shopId;
  ids.app = appId;
  localSql(`insert into public.consents (user_id, consent_type, document_version, granted, source)
      values ('${owner}', 'partner_listing', 'draft-2026-11', true, 'email');
    update public.partner_listings l set lat = 23.2599, lng = 77.4126, pin_state = 'suggested',
      pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
    where l.application_id = '${appId}';`);
  ids.ref = listing("reference");
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("J-A12: confirm a suggested pin, then hide and show the listing", async ({ browser }) => {
  bootstrap(staffEmail);
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.route("https://maps.googleapis.com/**", (route) => route.abort());
  await staffSignIn(page, staffEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Listing Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Listing Lead" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Listings" })).toBeVisible();

  await page.getByRole("link", { name: "Listings" }).first().click();
  await expect(page).toHaveURL(/\/listings$/);
  await page.getByRole("link", { name: /E2E Directory Store/ }).click();
  await expect(page).toHaveURL(new RegExp(`/listings/${ids.ref}$`));
  await expect(page.getByText(/Map unavailable/)).toBeVisible();
  await expect(page.getByText("Pin at 23.259900, 77.412600.")).toBeVisible();
  await expect(
    new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze()
      .then((r) =>
        r.violations
          .filter((v) => v.impact === "critical" || v.impact === "serious")
          .map((v) => v.id),
      ),
  ).resolves.toEqual([]);

  await page.getByRole("button", { name: "Confirm pin" }).click();
  await expect(page.getByText(/Pin confirmed/)).toBeVisible();
  expect(listing("pin_state")).toBe("confirmed");
  expect(
    localSql(`select count(*) from public.audit_log where action = 'listing.pin_confirmed' and subject_id = '${ids.app}'
      and metadata::text !~ '23\\.25'`),
  ).toBe("1");

  await page.getByRole("button", { name: "Hide listing" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("Phone number is not answered.");
  await dialog.getByRole("button", { name: "Hide listing", exact: true }).click();
  await expect(
    page.getByText(/Hidden by Listing Lead: Phone number is not answered\./),
  ).toBeVisible();
  expect(listing("hidden_at is not null")).toBe("t");

  await page.goto("/listings?view=hidden");
  await expect(page.getByRole("link", { name: /E2E Directory Store/ })).toBeVisible();
  await page.goto(`/listings/${ids.ref}`);
  await page.getByRole("button", { name: "Show listing" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Show listing", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Hide listing" })).toBeVisible();
  expect(listing("hidden_at is null")).toBe("t");
});
