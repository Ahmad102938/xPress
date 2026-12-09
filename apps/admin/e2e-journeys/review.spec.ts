import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  bootstrap,
  ensureShopViewerRole,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedInvitation,
  seedSubmittedApplication,
  staffSignIn,
  uniqueEmail,
  uploadDocumentBytes,
  userId,
} from "./helpers";

/**
 * A2 review journeys J1-J12 (docs/specs/admin-a2-review-queues.md §4) against the LOCAL stack.
 * Synthetic data only. One shared story, in order.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("rv.super");
const viewerEmail = uniqueEmail("rv.viewer");
const selfEmail = uniqueEmail("rv.self");
const PAN = "ABCDE1234F";
const GSTIN = "23ABCDE1234F1Z8";
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46, 0x0a, 0x0a,
]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const ids: Record<string, string> = {};
let superPage: Page;

async function newPage(browser: Browser, width = 1280): Promise<Page> {
  const page = await (
    await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true })
  ).newPage();
  return page;
}

async function signInNew(
  page: Page,
  email: string,
  name: string,
  hasDashboard = true,
): Promise<void> {
  await staffSignIn(page, email);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  // A role without dashboard.view (the test-only shop viewer) lands on the no-access content.
  await expect(
    hasDashboard
      ? page.getByRole("heading", { name: `Hello, ${name}` })
      : page.getByRole("heading", { name: "You don't have access to this page" }),
  ).toBeVisible();
}

/** Decision panel (§9.2): pick the decision, then "<Action>…", then confirm in the dialog. */
async function chooseDecision(page: Page, action: string): Promise<void> {
  await page.getByRole("button", { name: action, exact: true }).click();
}
async function confirmDecision(page: Page, action: string): Promise<void> {
  await page.getByRole("button", { name: `${action}…` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: action, exact: true }).click();
}
async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
}

/** Optional full-page screenshots for design review: REVIEW_SHOTS=1 (saved under test-results, git-ignored). */
async function shot(page: Page, name: string): Promise<void> {
  if (process.env.REVIEW_SHOTS)
    await page.screenshot({ path: `test-results/review-shots/${name}.png`, fullPage: true });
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

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  ensureShopViewerRole();
  // Applications: A (oldest, with PAN/GSTIN and two documents), B, a clinic, and one approved.
  ids.A = seedSubmittedApplication(
    seedApplicant("a"),
    "shop",
    "E2E Alpha Pharma",
    48,
    `, '${PAN}', '${GSTIN}'`,
  );
  ids.B = seedSubmittedApplication(seedApplicant("b"), "shop", "E2E Beta Medicals", 24);
  ids.C = seedSubmittedApplication(seedApplicant("c"), "clinic", "E2E City Clinic", 30);
  ids.D = seedSubmittedApplication(seedApplicant("d"), "shop", "E2E Delta Chemist", 72);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() - interval '1 hour' where id = '${ids.D}'`,
  );
  ids.licence = await uploadDocumentBytes(ids.A, "drug_licence", "application/pdf", PDF);
  ids.board = await uploadDocumentBytes(ids.A, "name_board_photo", "application/pdf", PNG);
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("J1: the shop queue lists HCQ's work, longest wait first", async ({ browser }) => {
  bootstrap(superEmail);
  superPage = await newPage(browser);
  await signInNew(superPage, superEmail, "Review Lead");
  await superPage.goto("/queues/shop");
  await expect(superPage.getByRole("heading", { level: 1, name: "Medical shops" })).toBeVisible();
  const links = superPage.getByRole("table").getByRole("link");
  await expect(links).toHaveText(["E2E Alpha Pharma", "E2E Beta Medicals"]);
  await expectAxeClean(superPage);
});

test("J12: the Approved view shows closed applications", async () => {
  await superPage.getByRole("link", { name: /^Approved/ }).click();
  await expect(superPage).toHaveURL(/view=approved/);
  await expect(superPage.getByRole("table").getByRole("link")).toHaveText(["E2E Delta Chemist"]);
});

test("J2: start review picks the application up", async () => {
  await superPage.goto(`/queues/shop/${ids.A}`);
  await expect(
    superPage.getByRole("heading", { level: 1, name: "E2E Alpha Pharma" }),
  ).toBeVisible();
  // Applicant account card (§8.5a): the registering account's email, verified.
  await openTab(superPage, "Applicant");
  const applicantCard = superPage.getByRole("region", { name: "Applicant account" });
  await expect(applicantCard.getByText(/admin\.e2e\.applicant\.a\./)).toBeVisible();
  await expect(applicantCard.getByText("Verified").first()).toBeVisible();
  await expectAxeClean(superPage);
  await chooseDecision(superPage, "Start review");
  await confirmDecision(superPage, "Start review");
  await expect(superPage.getByText("Picked up by Review Lead")).toBeVisible();
});

test("J3: download a document; the open is audited", async () => {
  await openTab(superPage, "Documents");
  await expectAxeClean(superPage);
  const downloadPromise = superPage.waitForEvent("download");
  await superPage.getByRole("button", { name: "Download: Drug licence" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  expect(
    localSql(`select count(*) from public.audit_log where action = 'partner_document.opened' and subject_id = '${ids.licence}'
      and actor_id = '${userId(superEmail)}'`),
  ).toBe("1");
});

test("J4: a file whose bytes do not match is refused and pre-ticked", async () => {
  await superPage.getByRole("button", { name: "Download: Photo of the shop's name board" }).click();
  await expect(
    superPage.getByText(
      "This file isn't the type it claims to be. Ask the applicant to upload it again.",
    ),
  ).toBeVisible();
  await expect(
    superPage.getByRole("checkbox", { name: "Photo of the shop's name board" }),
  ).toBeChecked();
  await shot(superPage, "detail-documents-1280");
  await openTab(superPage, "Overview");
  await shot(superPage, "detail-overview-1280");
  await openTab(superPage, "Applicant");
  await shot(superPage, "detail-applicant-1280");
});

test("J5: Reveal shows PAN and GSTIN; the page never contained them before", async () => {
  const html = await (await superPage.request.get(`/queues/shop/${ids.A}`)).text();
  const rsc = await (
    await superPage.request.get(`/queues/shop/${ids.A}`, { headers: { RSC: "1" } })
  ).text();
  expect(html).not.toContain(PAN);
  expect(rsc).not.toContain(PAN);
  expect(html).not.toContain(GSTIN);
  await openTab(superPage, "Overview");
  await superPage.getByRole("button", { name: "Reveal PAN and GSTIN" }).click();
  await expect(superPage.getByText(PAN, { exact: true })).toBeVisible();
  await expect(superPage.getByText(GSTIN, { exact: true })).toBeVisible();
  expect(
    localSql(
      `select count(*) from public.audit_log where action = 'partner_application.tax_ids_revealed' and subject_id = '${ids.A}'`,
    ),
  ).toBe("1");
  expect(
    localSql(`select count(*) from public.audit_log where metadata::text like '%${PAN}%'`),
  ).toBe("0");
});

test("J8: an internal note is listed with its author", async () => {
  await superPage.getByLabel("Add a note").fill("Called the shop; licence renewal in progress");
  await superPage.getByRole("button", { name: "Add note" }).click();
  await expect(superPage.getByText("Called the shop; licence renewal in progress")).toBeVisible();
  await expect(superPage.getByText(/Review Lead ·/).first()).toBeVisible();
});

test("J6: ask for changes on a section and the pre-ticked document", async () => {
  await superPage.getByRole("checkbox", { name: "PAN", exact: true }).check();
  await superPage.getByLabel("Note for PAN").fill("Enter the PAN exactly as on the licence");
  await superPage
    .getByLabel("Reason for the applicant")
    .fill("Two items need fixing before approval.");
  await confirmDecision(superPage, "Ask for changes");
  await expect(
    superPage
      .getByText("Sent back to the applicant.")
      .or(superPage.getByText("Needs changes").first()),
  ).toBeVisible();
  expect(localSql(`select status from public.partner_applications where id = '${ids.A}'`)).toBe(
    "needs_changes",
  );
  expect(
    localSql(`select count(*) from public.partner_review_items where application_id = '${ids.A}'`),
  ).toBe("2");
});

test("J7: approve one application and reject another (a reason is required)", async () => {
  await superPage.goto(`/queues/shop/${ids.B}`);
  await chooseDecision(superPage, "Approve");
  await confirmDecision(superPage, "Approve");
  await expect
    .poll(() => localSql(`select status from public.partner_applications where id = '${ids.B}'`))
    .toBe("approved");

  await superPage.goto(`/queues/clinic/${ids.C}`);
  await chooseDecision(superPage, "Reject");
  await confirmDecision(superPage, "Reject");
  await expect(
    superPage.getByRole("alertdialog").getByText("Write a reason for the applicant."),
  ).toBeVisible();
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await superPage
    .getByLabel("Reason for the applicant")
    .fill("The clinic registration is not valid.");
  await confirmDecision(superPage, "Reject");
  await expect
    .poll(() => localSql(`select status from public.partner_applications where id = '${ids.C}'`))
    .toBe("rejected");
});

test("J9 + J10: a read-only shop viewer reads but cannot decide, and cannot open clinics", async ({
  browser,
}) => {
  seedInvitation(viewerEmail, "e2e_shop_viewer");
  const viewer = await newPage(browser, 360);
  await signInNew(viewer, viewerEmail, "Shop Viewer", false);
  await viewer.goto(`/queues/shop/${ids.B}`);
  await expect(viewer.getByRole("heading", { level: 1, name: "E2E Beta Medicals" })).toBeVisible();
  await expect(
    viewer.getByText("You can read this application but can't decide applications of this type."),
  ).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Approve" })).toHaveCount(0);
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    360,
  );
  await expectAxeClean(viewer);
  await shot(viewer, "detail-viewer-360");
  for (const path of [
    `/queues/clinic/${ids.C}`,
    `/queues/shop/${ids.C}`,
    "/queues/shop/not-a-uuid",
  ]) {
    await viewer.goto(path);
    await expect(
      viewer.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
  }
});

test("J11: a staff member's own application is read-only", async ({ browser }) => {
  seedInvitation(selfEmail, "shop_reviewer");
  const self = await newPage(browser);
  await signInNew(self, selfEmail, "Staff Applicant");
  ids.SELF = seedSubmittedApplication(userId(selfEmail), "shop", "E2E Own Shop", 2);
  await self.goto(`/queues/shop/${ids.SELF}`);
  await expect(
    self.getByText("You cannot decide or add notes on your own application."),
  ).toBeVisible();
  await expect(self.getByRole("button", { name: "Start review" })).toHaveCount(0);
  await expect(self.getByRole("button", { name: "Add note" })).toHaveCount(0);
});
