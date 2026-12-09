import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  attachLicenceFile,
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedChangeRequest,
  seedInvitation,
  seedShopFile,
  seedShopRecord,
  staffSignIn,
  uniqueEmail,
  userId,
} from "./helpers";

/**
 * P2 admin journeys (docs/specs/shop-partner-p2-staff-alerts-escalation.md §9) on the LOCAL stack, synthetic
 * data only:
 *   J-A7 a partner's change request reaches the reviewer's alerts → escalated → the senior's alerts →
 *        approved → the partner is told at each step;
 *   J-A8 a senior sends an escalation back; escalation is refused when no other senior can decide.
 */
test.describe.configure({ mode: "serial" });

const seniorEmail = uniqueEmail("esc.senior");
const reviewerEmail = uniqueEmail("esc.reviewer");
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46, 0x0a, 0x0a,
]);
const ids: Record<string, string> = {};
let senior: Page;
let reviewer: Page;

async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
}

async function signInNew(page: Page, email: string, name: string): Promise<void> {
  await staffSignIn(page, email);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
}

async function withReason(page: Page, trigger: string | RegExp, confirm: string, reason: string) {
  await page.getByRole("button", { name: trigger }).first().click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
}

async function expectAxeClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id}: ${v.nodes[0]?.target}`),
  ).toEqual([]);
}

const notices = (shopId: string) =>
  localSql(
    `select coalesce(string_agg(kind::text, ',' order by created_at), '') from public.partner_notifications where partner_id = '${shopId}'`,
  );

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const { shopId } = seedShopRecord(seedApplicant("esc.a"), "E2E Escalation Store", "approved");
  ids.A = shopId;
  attachLicenceFile(shopId, (await seedShopFile(shopId, "licence", "application/pdf", PDF)).id);
  ids.name = seedChangeRequest(
    shopId,
    "display_name",
    { display_name: "E2E Escalation Store Renamed" },
    "Rebranded",
  );
  ids.phone = seedChangeRequest(
    shopId,
    "primary_phone",
    { primary_phone: "+919811111111" },
    "New number",
  );
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("J-A7: alert → escalate → senior alert → approve; the partner is told", async ({
  browser,
}) => {
  bootstrap(seniorEmail);
  senior = await newPage(browser);
  await signInNew(senior, seniorEmail, "Senior Lead");
  seedInvitation(reviewerEmail, "shop_reviewer");
  reviewer = await newPage(browser);
  await signInNew(reviewer, reviewerEmail, "Shop Reviewer");

  // The reviewer's bell counts the two new requests; the list leads to the shop.
  await expect(reviewer.getByRole("link", { name: "Alerts, 2 new" }).first()).toBeVisible();
  await reviewer.getByRole("link", { name: "Alerts, 2 new" }).first().click();
  await expect(reviewer.getByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
  await expect(reviewer.getByText("Change request: Shop name")).toBeVisible();
  await expect(reviewer.getByText("Change request: Main phone")).toBeVisible();
  await expectAxeClean(reviewer);
  await reviewer.getByText("Change request: Shop name").click();
  await expect(reviewer).toHaveURL(new RegExp(`/shops/${ids.A}#change-requests`));
  // Opening the list marked it seen.
  await expect(reviewer.getByRole("link", { name: "Alerts" }).first()).toBeVisible();

  await withReason(
    reviewer,
    /^Escalate to a senior reviewer: Shop name/,
    "Escalate to a senior reviewer",
    "Looks like another brand name",
  );
  await expect(reviewer.getByText("Escalated to a senior reviewer.")).toBeVisible();
  await expect(reviewer.getByText("Only a senior reviewer can decide this.").first()).toBeVisible();
  await expect(reviewer.getByRole("button", { name: /^Approve change: Shop name/ })).toHaveCount(0);
  expect(notices(ids.A!)).toBe("change_escalated");

  await reviewer.goto("/alerts");
  await expect(reviewer.getByText("Change request: Shop name")).toHaveCount(0);
  await expect(reviewer.getByText("Escalated change: Shop name")).toHaveCount(0);

  await senior.goto("/alerts");
  await expect(senior.getByText("Escalated change: Shop name")).toBeVisible();
  await senior.getByText("Escalated change: Shop name").click();
  await expect(
    senior.getByText(/Escalated by Shop Reviewer: Looks like another brand name/),
  ).toBeVisible();
  await senior.getByRole("button", { name: /^Approve change: Shop name/ }).click();
  await senior
    .getByRole("alertdialog")
    .getByRole("button", { name: "Approve change", exact: true })
    .click();
  await expect(
    senior.getByRole("heading", { level: 1, name: "E2E Escalation Store Renamed" }),
  ).toBeVisible();
  expect(notices(ids.A!)).toBe("change_escalated,change_approved");
  await expectAxeClean(senior);
});

test("J-A8: a senior sends an escalation back; no escalation without another senior", async () => {
  await reviewer.goto(`/shops/${ids.A}#change-requests`);
  await withReason(
    reviewer,
    /^Escalate to a senior reviewer: Main phone/,
    "Escalate to a senior reviewer",
    "Number belongs to another shop",
  );
  await expect(reviewer.getByText("Escalated to a senior reviewer.")).toBeVisible();
  await expect
    .poll(() =>
      localSql(
        `select (escalated_at is not null)::text from public.shop_change_requests where id = '${ids.phone}'`,
      ),
    )
    .toBe("true");

  await senior.goto(`/shops/${ids.A}#change-requests`);
  // Same page with a #hash does not reload: reload so the escalation shows.
  await senior.reload();
  await withReason(
    senior,
    /^Send back to reviewers: Main phone/,
    "Send back to reviewers",
    "Checked, a normal review is fine",
  );
  await expect(senior.getByText("Sent back to reviewers.")).toBeVisible();

  await reviewer.goto("/alerts");
  await expect(reviewer.getByText("Change request: Main phone")).toBeVisible();

  // The only senior owns this shop: escalation is refused (E7), nothing changes.
  const { shopId: own } = seedShopRecord(userId(seniorEmail), "E2E Senior Owned Store", "approved");
  seedChangeRequest(own, "display_name", { display_name: "E2E Senior Owned Renamed" }, "Rebranded");
  await reviewer.goto(`/shops/${own}#change-requests`);
  await withReason(
    reviewer,
    /^Escalate to a senior reviewer: Shop name/,
    "Escalate to a senior reviewer",
    "Not sure about this one",
  );
  await expect(
    reviewer
      .getByRole("alertdialog")
      .getByText("No senior reviewer can take this right now. Decide it yourself or ask an Admin."),
  ).toBeVisible();
});
