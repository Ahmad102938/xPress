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
 * P1 admin journeys J-A1…J-A6 (docs/specs/shop-partner-p1.md §15, §17.4) against the LOCAL stack.
 * Synthetic data only. One shared story, in order:
 *   J-A2 lists, tabs, search, dashboard card · J-A3 profile review, pause and resume ·
 *   J-A1 licence renewal · J-A4 change approve and reject · J-A5 re-verification ·
 *   J-A6 audited file open and a stale request · plus own_record.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("shops.super");
const reviewerEmail = uniqueEmail("shops.reviewer");
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46, 0x0a, 0x0a,
]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const ids: Record<string, string> = {};
let superPage: Page;

async function newPage(browser: Browser, width = 1280): Promise<Page> {
  return (
    await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true })
  ).newPage();
}

async function signInNew(page: Page, email: string, name: string): Promise<void> {
  await staffSignIn(page, email);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
}

/** Opens the confirm dialog with `trigger`, writes a reason when given, and confirms with `confirm`. */
async function confirmWith(
  page: Page,
  trigger: string | RegExp,
  confirm: string,
  reason?: string,
): Promise<void> {
  await page.getByRole("button", { name: trigger }).first().click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  if (reason !== undefined) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectAxeClean(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(serious.map((v) => `${v.id} (${v.impact}): ${v.nodes[0]?.target}`)).toEqual([]);
}

async function expectNoOverflow(page: Page, width: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  // A and B wait for profile review; C (approved) has four pending changes; D is approved.
  for (const [key, name, state] of [
    ["A", "E2E Alpha Store", "in_review"],
    ["B", "E2E Beta Store", "in_review"],
    ["C", "E2E Gamma Store", "approved"],
    ["D", "E2E Delta Store", "approved"],
  ] as const) {
    const { shopId } = seedShopRecord(seedApplicant(`shop.${key.toLowerCase()}`), name, state);
    ids[key] = shopId;
    const file = await seedShopFile(shopId, "licence", "application/pdf", PDF);
    attachLicenceFile(shopId, file.id);
  }
  ids.renewal = (await seedShopFile(ids.C!, "licence", "application/pdf", PDF)).id;
  const proof = await seedShopFile(ids.C!, "address_proof", "image/png", PNG);
  ids.proof = proof.id;
  ids.proofPath = proof.path;
  seedChangeRequest(
    ids.C!,
    "display_name",
    { display_name: "E2E Gamma Store Renamed" },
    "Rebranded",
  );
  seedChangeRequest(ids.C!, "primary_phone", { primary_phone: "+919811111111" }, "New number");
  const expiry = new Date(Date.now() + 900 * 86_400_000).toISOString().slice(0, 10);
  seedChangeRequest(
    ids.C!,
    "drug_licence",
    {
      number: "E2E-DL-2",
      issuing_authority: "Test Drug Authority",
      issued_on: null,
      expires_on: expiry,
    },
    "Renewed",
    ids.renewal,
  );
  seedChangeRequest(
    ids.C!,
    "address",
    {
      address_line1: "5 New Road",
      address_line2: null,
      landmark: null,
      city: "Bhopal",
      state_code: "MP",
      pincode: "462003",
    },
    "Moved",
    ids.proof,
  );
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("J-A2: dashboard card, shop tabs, lists, search and the sidebar highlight", async ({
  browser,
}) => {
  bootstrap(superEmail);
  superPage = await newPage(browser);
  await signInNew(superPage, superEmail, "Shops Lead");
  const card = superPage.getByRole("region", { name: "Shop profiles" });
  await expect(card.getByRole("link", { name: /Profiles in review\s*2/ })).toBeVisible();
  await expect(card.getByRole("link", { name: /Change requests\s*4/ })).toBeVisible();

  await superPage.goto("/queues/shop");
  const tabs = superPage.getByRole("navigation", { name: "Medical shop sections" });
  await expect(tabs.getByRole("link", { name: "Applications" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tabs.getByRole("link", { name: /^Profiles/ }).click();
  await expect(superPage).toHaveURL(/\/shops$/);
  await expect(superPage.getByRole("heading", { level: 1, name: "Shop profiles" })).toBeVisible();
  await expect(
    superPage
      .getByRole("navigation", { name: "Admin sections" })
      .getByRole("link", { name: "Medical shops" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(superPage.getByRole("table").getByRole("link")).toHaveText([
    "E2E Alpha Store",
    "E2E Beta Store",
  ]);
  await expectAxeClean(superPage);

  const reference = localSql(`select reference from public.partners where id = '${ids.C}'`);
  await superPage.goto(`/shops?view=all&q=${reference}`);
  await expect(superPage.getByRole("table").getByRole("link")).toHaveText(["E2E Gamma Store"]);
  await superPage.goto("/shops?view=all&q=x");
  await expect(superPage.getByText("Enter 2 to 60 characters.")).toBeVisible();

  await superPage.goto("/shops/changes");
  await expect(superPage.getByRole("table").getByRole("row")).toHaveCount(5);
  await expectAxeClean(superPage);

  const small = await newPage(browser, 375);
  await small.context().addCookies(await superPage.context().cookies());
  for (const path of ["/shops", "/shops/changes", `/shops/${ids.C}`]) {
    await small.goto(path);
    await expectNoOverflow(small, 375);
  }
  await small.close();
});

test("J-A3: approve a profile, request changes on another, pause and resume a third", async () => {
  await superPage.goto(`/shops/${ids.A}`);
  await expect(superPage.getByRole("heading", { level: 1, name: "E2E Alpha Store" })).toBeVisible();
  await expectAxeClean(superPage);
  await confirmWith(superPage, "Approve profile", "Approve profile");
  await expect(superPage.getByText("Profile approved.")).toBeVisible();
  await expect(superPage.getByText(/^Verified on /)).toBeVisible();

  await superPage.goto(`/shops/${ids.B}`);
  await superPage.getByRole("button", { name: "Request changes" }).click();
  const dialog = superPage.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("short");
  await expect(dialog.getByRole("button", { name: "Request changes", exact: true })).toBeDisabled();
  await dialog.getByLabel("Reason").fill("Upload a clearer licence scan");
  await dialog.getByRole("button", { name: "Request changes", exact: true }).click();
  await expect(superPage.getByText("Changes requested.")).toBeVisible();
  await expect(superPage.getByText("Reason given: Upload a clearer licence scan")).toBeVisible();

  await superPage.goto(`/shops/${ids.D}`);
  await confirmWith(superPage, "Pause", "Pause", "Complaint under review");
  const header = superPage.locator("main header").first();
  await expect(header.getByText("Paused", { exact: true })).toBeVisible();
  await confirmWith(superPage, "Resume", "Resume", "Complaint closed after a call");
  await expect(header.getByText("Approved", { exact: true })).toBeVisible();
});

test("J-A1: approve a licence renewal; the new number is live", async () => {
  await superPage.goto(`/shops/${ids.C}#change-requests`);
  await confirmWith(superPage, /^Approve change: Drug licence/, "Approve change");
  await expect(superPage.getByText("Change approved.")).toBeVisible();
  await expect(
    superPage.getByRole("region", { name: "Licences" }).getByText("E2E-DL-2"),
  ).toBeVisible();
});

test("J-A4: approve a name change and reject a phone change with a reason", async () => {
  await confirmWith(superPage, /^Approve change: Shop name/, "Approve change");
  await expect(
    superPage.getByRole("heading", { level: 1, name: "E2E Gamma Store Renamed" }),
  ).toBeVisible();
  await confirmWith(
    superPage,
    /^Reject change: Main phone/,
    "Reject change",
    "This number did not answer our call",
  );
  await expect(superPage.getByText("This number did not answer our call").first()).toBeVisible();
  await superPage.goto("/shops/changes?status=decided");
  await expect(superPage.getByRole("table").getByRole("row")).toHaveCount(4);
});

test("J-A5: record a re-verification; history shows it with the reason", async () => {
  await superPage.goto(`/shops/${ids.A}`);
  await confirmWith(
    superPage,
    "Record re-verification",
    "Record re-verification",
    "Visited the shop today",
  );
  await expect(superPage.getByText("Re-verification recorded.")).toBeVisible();
  const history = superPage.getByRole("region", { name: "History" });
  await expect(history.getByText("Shop re-verified")).toBeVisible();
  await expect(history.getByText("Reason: Visited the shop today")).toBeVisible();
});

test("J-A6: an audited file download, and a stale request that must be rejected", async () => {
  await superPage.goto(`/shops/${ids.C}`);
  const downloadPromise = superPage.waitForEvent("download");
  await superPage.getByRole("button", { name: "Download: Licence scan" }).first().click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.pdf$/);
  expect(
    Number(
      localSql(`select count(*) from public.audit_log where action = 'shop_file.opened'
        and actor_id = (select id from auth.users where email = '${superEmail}')`),
    ),
  ).toBe(1);

  // The stored proof is replaced after it was finalised: approving must not apply it.
  localSql(
    `update storage.objects set version = gen_random_uuid()::text where name = '${ids.proofPath}'`,
  );
  await superPage.goto(`/shops/${ids.C}#change-requests`);
  await superPage.getByRole("button", { name: /^Approve change: Address/ }).click();
  const dialog = superPage.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Approve change", exact: true }).click();
  await expect(dialog.getByText(/can't be applied any more/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await confirmWith(
    superPage,
    /^Reject change: Address/,
    "Reject change",
    "The proof changed, please upload it again",
  );
  await expect(superPage.getByText("Change rejected.")).toBeVisible();
  await expect(
    superPage.getByRole("region", { name: "Address" }).getByText("12 Test Street"),
  ).toBeVisible();

  await superPage.goto("/audit?action=shop_file.opened");
  await expect(superPage.getByText("Shop file opened").first()).toBeVisible();
});

test("J-A7: the shop page header shows the approved logo inline, without an audit row (S-UI1c)", async () => {
  // A real, decodable 1x1 PNG (the shared PNG stand-in is only a header).
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const logo = await seedShopFile(ids.D!, "logo", "image/png", new Uint8Array(pixel));
  localSql(
    `update public.shop_profiles set logo_file_id = '${logo.id}' where partner_id = '${ids.D}'`,
  );
  await superPage.setViewportSize({ width: 1280, height: 900 });
  await superPage.goto(`/shops/${ids.D}`);
  const img = superPage.locator(`header img[src^="/api/shops/${ids.D}/logo"]`);
  await expect(img).toHaveCount(1);
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  expect(
    Number(
      localSql(
        `select count(*) from public.audit_log where action = 'shop_file.opened' and subject_id = '${logo.id}'`,
      ),
    ),
  ).toBe(0);
  await expectAxeClean(superPage);
  await superPage.setViewportSize({ width: 360, height: 800 });
  await superPage.reload();
  await expect(img).toBeVisible();
  await expectNoOverflow(superPage, 360);
  await expectAxeClean(superPage);
  await superPage.setViewportSize({ width: 1280, height: 900 });
});

test("own_record: a reviewer's own shop is read-only", async ({ browser }) => {
  seedInvitation(reviewerEmail, "shop_reviewer");
  const reviewer = await newPage(browser);
  await signInNew(reviewer, reviewerEmail, "Shop Reviewer");
  const { shopId } = seedShopRecord(userId(reviewerEmail), "E2E Own Store", "in_review");
  await reviewer.goto(`/shops/${shopId}`);
  await expect(
    reviewer.getByText("This is your own shop, so another reviewer must decide on it."),
  ).toBeVisible();
  await expect(reviewer.getByRole("button", { name: "Approve profile" })).toHaveCount(0);
  await reviewer.goto(`/shops/${ids.B}`);
  await expect(reviewer.getByRole("button", { name: "Pause" })).toBeVisible();
  await reviewer.goto("/shops/not-a-uuid");
  await expect(
    reviewer.getByRole("heading", { name: "You don't have access to this page" }),
  ).toBeVisible();
});
