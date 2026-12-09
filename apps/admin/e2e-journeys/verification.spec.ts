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
  seedShopFile,
  seedShopRecord,
  staffSignIn,
  uniqueEmail,
  uploadDocumentBytes,
} from "./helpers";

/**
 * P3 admin journeys (docs/specs/partner-p3-document-verification.md §9) on the LOCAL stack, synthetic data
 * only. The approval gate is switched on for this file, then restored to its earlier value:
 *   J-A9  approval is refused until every document is verified; the shop's licences start verified;
 *   J-A10 two documents rejected in one step send the application back; replaced files are verified;
 *   J-A11 a licence of an existing shop is rejected (partner told, "Licence needs update" view), then
 *         verified.
 */
test.describe.configure({ mode: "serial" });

const staffEmail = uniqueEmail("p3.lead");
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46, 0x0a, 0x0a,
]);
const DOCS = ["id_proof", "logo", "drug_licence", "shop_registration", "name_board_photo"] as const;
const LABEL: Record<string, string> = {
  id_proof: "ID proof (PAN card, voter ID or passport)",
  logo: "Business logo",
  drug_licence: "Drug licence",
  shop_registration: "Shop registration",
  name_board_photo: "Photo of the shop's name board",
};
const ids: Record<string, string> = {};
let page: Page;
let gateBefore: 0 | 1 = 0;

const gate = (on: 0 | 1) =>
  localSql(
    `update public.app_settings set int_value = ${on} where key = 'partner_require_verified_documents'`,
  );

/** A submitted shop application with complete details and the five shop documents. */
async function seedShopApplication(tag: string, name: string): Promise<string> {
  const owner = seedApplicant(tag);
  const expiry = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${owner}', 'shop', 'submitted', now() - interval '3 hours', 1, '${name}', '+919800000088', '12 Test Street',
      'Bhopal', 'MP', '462001', '{"drug_licence_number":"E2E-DL-9","drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"${expiry}"}')
    returning id;`);
  for (const docType of DOCS) await uploadDocumentBytes(appId, docType, "application/pdf", PDF);
  return appId;
}

async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
}

async function expectAxeClean(p: Page): Promise<void> {
  const results = await new AxeBuilder({ page: p })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id}: ${v.nodes[0]?.target}`),
  ).toEqual([]);
}

async function openDocuments(appId: string): Promise<void> {
  await page.goto(`/queues/shop/${appId}`);
  await page.getByRole("tab", { name: /^Documents/ }).click();
}

async function verifyAll(): Promise<void> {
  for (const docType of DOCS) {
    const button = page.getByRole("button", { name: `Verify: ${LABEL[docType]}` });
    if ((await button.count()) === 0) continue;
    await button.click();
    await expect(page.getByText(`${LABEL[docType]} verified.`)).toBeVisible();
  }
}

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  gateBefore =
    localSql(
      `select int_value from public.app_settings where key = 'partner_require_verified_documents'`,
    ) === "1"
      ? 1
      : 0;
  gate(1);
  ids.A = await seedShopApplication("p3.a", "E2E Verified Pharmacy");
  ids.B = await seedShopApplication("p3.b", "E2E Resubmit Pharmacy");
  const { shopId } = seedShopRecord(seedApplicant("p3.c"), "E2E Licence Store", "approved");
  ids.C = shopId;
  attachLicenceFile(shopId, (await seedShopFile(shopId, "licence", "application/pdf", PDF)).id);
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  gate(gateBefore);
  await purgeReviewData();
  purgeStaff();
});

test("J-A9: approval waits for every document; the shop's licences start verified", async ({
  browser,
}) => {
  bootstrap(staffEmail);
  page = await newPage(browser);
  await staffSignIn(page, staffEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Docs Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Docs Lead" })).toBeVisible();

  await openDocuments(ids.A!);
  await expect(page.getByText("Not verified yet")).toHaveCount(5);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Verify every document first. Still to verify:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve…" })).toHaveCount(0);
  await expectAxeClean(page);

  await verifyAll();
  await expect(page.getByText("Verified by HCQ")).toHaveCount(5);
  await page.reload();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Approve…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect
    .poll(() => localSql(`select status from public.partner_applications where id = '${ids.A}'`))
    .toBe("approved");

  const shopId = localSql(`select id from public.partners where application_id = '${ids.A}'`);
  expect(
    localSql(
      `select count(*) from public.shop_licences where partner_id = '${shopId}' and last_verified_at is not null`,
    ),
  ).toBe("2");
});

test("J-A10: two documents rejected in one step go back; replacements are verified", async () => {
  await openDocuments(ids.B!);
  await page.getByRole("button", { name: `Verify: ${LABEL.drug_licence}` }).click();
  await expect(page.getByText(`${LABEL.drug_licence} verified.`)).toBeVisible();

  for (const [docType, note] of [
    ["id_proof", "The ID proof is cut off."],
    ["name_board_photo", "Show the whole name board."],
  ] as const) {
    await page.getByRole("button", { name: `Reject: ${LABEL[docType]}` }).click();
    await page
      .getByRole("button", { name: `Reject: ${LABEL[docType]}` })
      .locator("xpath=ancestor::li[1]")
      .getByLabel("What should the partner fix? (shown to the partner)")
      .fill(note);
  }
  await page.getByRole("button", { name: "Send back 2 rejected documents" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Send back 2 rejected documents" })
    .click();
  await expect(page.getByText("Sent back with 2 rejected documents.")).toBeVisible();
  expect(localSql(`select status from public.partner_applications where id = '${ids.B}'`)).toBe(
    "needs_changes",
  );
  expect(
    localSql(`select string_agg(partner_note, ' / ' order by partner_note) from public.partner_review_items
      where application_id = '${ids.B}' and target_type = 'document'`),
  ).toBe("Show the whole name board. / The ID proof is cut off.");
  expect(
    localSql(`select verified_at is not null from public.partner_documents
      where application_id = '${ids.B}' and doc_type = 'drug_licence' and deleted_at is null`),
  ).toBe("t");

  // The partner replaces both files and resubmits (the partner journeys cover the upload screens).
  for (const docType of ["id_proof", "name_board_photo"])
    await uploadDocumentBytes(ids.B!, docType, "application/pdf", PDF);
  localSql(`update public.partner_documents set deleted_at = now()
      where application_id = '${ids.B}' and review_state = 'needs_replacement';
    update public.partner_applications set status = 'submitted', submitted_at = now(), review_round = 2
      where id = '${ids.B}';`);

  await openDocuments(ids.B!);
  await expect(page.getByText("Verified by HCQ")).toHaveCount(1);
  await verifyAll();
  await page.reload();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Approve…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect
    .poll(() => localSql(`select status from public.partner_applications where id = '${ids.B}'`))
    .toBe("approved");
});

test("J-A11: reject a licence of an existing shop, then verify it; the partner is told", async () => {
  await page.goto(`/shops/${ids.C}`);
  await page.getByRole("button", { name: "Reject licence: Drug licence" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog
    .getByLabel("Reason")
    .fill("The licence copy is blurred. Please upload a clear copy.");
  await dialog.getByRole("button", { name: "Reject licence", exact: true }).click();
  await expect(
    page.getByText("Needs update: The licence copy is blurred. Please upload a clear copy."),
  ).toBeVisible();
  await expectAxeClean(page);

  await page.goto("/shops?view=licence_needs_update");
  const row = page.getByRole("table").getByRole("row").filter({ hasText: "E2E Licence Store" });
  await expect(row).toBeVisible();
  await expect(row.getByText("Needs update")).toBeVisible();

  await page.goto(`/shops/${ids.C}`);
  await page.getByRole("button", { name: "Verify: Drug licence" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByText("Drug licence verified.")).toBeVisible();
  await expect(page.getByText(/^Needs update/)).toHaveCount(0);
  expect(
    localSql(
      `select string_agg(kind::text, ',' order by created_at) from public.partner_notifications where partner_id = '${ids.C}'`,
    ),
  ).toBe("licence_rejected,licence_verified");
});
