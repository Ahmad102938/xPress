import { expect, test, type Page } from "@playwright/test";
import {
  applicationIdFor,
  asStaff,
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  review,
  shopIdFor,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * Partner journeys (docs/specs/partner-t5-screens.md §14) against the LOCAL stack. Synthetic data
 * only: example.test emails, made-up PAN and licence numbers.
 */

const PDF = Buffer.from(
  "%PDF-1.4\n% partner e2e fixture\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n",
);
// 1x1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Optional design screenshots (PARTNER_SHOTS=1), desktop and phone, saved under the git-ignored
 * test-results folder. Off by default, so the journeys stay fast.
 */
async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.PARTNER_SHOTS) return;
  const size = page.viewportSize();
  await page.screenshot({ path: `test-results/partner-shots/${name}-desktop.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `test-results/partner-shots/${name}-phone.png`, fullPage: true });
  if (size) await page.setViewportSize(size);
}

test.beforeEach(() => {
  resetLimits();
});
test.afterAll(() => {
  purgeJourneyUsers();
});

async function upload(page: Page, label: string, name: string, mimeType: string, buffer: Buffer) {
  const card = page
    .locator("li")
    .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  await card.locator('input[type="file"]:not([capture])').setInputFiles({ name, mimeType, buffer });
}

async function fillShopDetails(page: Page) {
  await page.getByLabel("Business name").fill("E2E Test Medical Store");
  await page
    .getByLabel("Description")
    .fill("A neighbourhood medical store used only for automated tests.");
  await page.getByLabel(/^PAN/).fill("ABCDE1234F");
  await page.getByLabel("Address line 1").fill("1 Test Street");
  await page.getByLabel("City").fill("Bhopal");
  await page.getByLabel("State").selectOption("MP");
  await page.getByLabel("Pincode").fill("462001");
  await page.getByLabel("Contact person").fill("Partner Tester");
  await page.getByLabel("Designation").fill("Owner");
  await page.getByLabel("Business mobile").fill("9000000101");
  await page.getByLabel("Business email").fill("store@example.test");
  await page.getByRole("radio", { name: "Both" }).check();
  await page.getByLabel("Owner name").fill("Partner Tester");
  await page.getByLabel("Drug licence number").fill("DL-E2E-1");
  await page.getByLabel("Issuing authority").fill("Test Drug Authority");
  await page.getByLabel("Licence expiry date").fill("2099-12-31");
  await page.getByLabel("Registered pharmacist name").fill("Phil Tester");
  await page.getByLabel("Pharmacist registration number").fill("PH-E2E-1");
}

test("J1: landing card -> sign up -> finish -> type preselected", async ({ page }) => {
  const email = uniqueEmail("j1");
  await page.goto("/");
  await page.getByRole("link", { name: "Register as a clinic" }).click();
  await expect(page).toHaveURL(/\/signup\?next=/);
  await signInWithEmail(page, email);
  await finishSignup(page);
  await expect(page).toHaveURL(/\/onboarding\/start\?type=clinic/);
  await expect(page.getByRole("button", { name: /Clinic/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("J2-J4, J6, J7: shop applicant from draft to Registered partner", async ({ page }) => {
  const email = uniqueEmail("shop");
  await page.goto("/signup");
  await signInWithEmail(page, email);
  await finishSignup(page);
  await expect(page).toHaveURL(/\/onboarding\/start/);
  await shot(page, "1-start");
  await page.getByRole("button", { name: /Medical shop/ }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  // J2: fill, save, reload, resume (PAN shown masked from pan_last4).
  await fillShopDetails(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Business name")).toHaveValue("E2E Test Medical Store");
  await expect(page.getByText("Saved: XXXXXX234F")).toBeVisible();
  await shot(page, "2-details");

  // L2 (docs/specs/listing-l2-partner-pins.md): place the map pin. Google is blocked in tests, so the
  // device position (set by Playwright) is used, then saved.
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 23.2599, longitude: 77.4126 });
  await page.getByRole("button", { name: "Use my current location" }).click();
  await expect(page.getByText("Pin at 23.259900, 77.412600.")).toBeVisible();
  await page.getByRole("button", { name: "Save location" }).click();
  await expect(page.getByText("Location saved.")).toBeVisible();

  // J3: documents; a renamed HTML file is refused by the UX check.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/onboarding\/documents$/);
  await upload(
    page,
    "ID proof (PAN card, voter ID or passport)",
    "fake.pdf",
    "application/pdf",
    Buffer.from("<html>not a pdf</html>"),
  );
  await expect(
    page.getByText("This file could not be read. Upload a PDF, JPG or PNG under 5 MB."),
  ).toBeVisible();
  await upload(page, "ID proof (PAN card, voter ID or passport)", "id.pdf", "application/pdf", PDF);
  await upload(page, "Business logo", "logo.png", "image/png", PNG);
  await upload(page, "Drug licence", "licence.pdf", "application/pdf", PDF);
  await upload(page, "Shop registration", "registration.pdf", "application/pdf", PDF);
  await upload(page, "Photo of the shop's name board", "board.png", "image/png", PNG);
  await expect(page.getByText("Uploaded")).toHaveCount(5);
  await shot(page, "3-documents");

  // J4: review and submit.
  await page.getByRole("link", { name: "Continue to review" }).click();
  await shot(page, "4-review");
  await page.getByRole("checkbox", { name: /partner agreement/ }).check();
  await page.getByRole("checkbox", { name: /List my business/ }).check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/onboarding\/status$/);
  await expect(page.getByRole("heading", { name: "We received your application" })).toBeVisible();
  await shot(page, "5-status");

  // P3 (docs/specs/partner-p3-document-verification.md §7): each document's check by HCQ.
  await expect(page.getByRole("heading", { name: "Your documents" })).toBeVisible();
  await expect(page.getByText("Waiting for HCQ to check")).toHaveCount(5);
  const drugLicence = localSql(
    `select d.id from public.partner_documents d join public.partner_applications a on a.id = d.application_id
     where a.owner_user_id = '${userIdByEmail(email)}' and d.doc_type = 'drug_licence' and d.deleted_at is null`,
  );
  asStaff(`select public.admin_verify_partner_document('${drugLicence}')`);
  await page.reload();
  await expect(page.getByText("Verified by HCQ")).toHaveCount(1);
  await expect(page.getByText("Waiting for HCQ to check")).toHaveCount(4);

  // J6: needs changes on the PAN section and the ID proof document.
  const userId = userIdByEmail(email);
  const applicationId = applicationIdFor(userId);
  const idProof = localSql(
    `select id from public.partner_documents where application_id = '${applicationId}' and doc_type = 'id_proof' and review_state = 'uploaded' and deleted_at is null`,
  );
  review(
    applicationId,
    "needs_changes",
    "PAN and ID proof need attention",
    JSON.stringify([
      {
        target_type: "section",
        target_key: "pan",
        partner_note: "Re-enter the licence holder's PAN",
      },
      { target_type: "document", target_key: idProof, partner_note: "Upload a clearer scan" },
    ]),
  );
  await page.goto("/onboarding");
  await expect(page.getByText("PAN and ID proof need attention")).toBeVisible();
  await expect(page.getByText("Re-enter the licence holder's PAN")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).first().click();
  await page.getByLabel(/^PAN/).fill("ABCDE1234F");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/HCQ asked for a new file/)).toBeVisible();
  await upload(
    page,
    "ID proof (PAN card, voter ID or passport)",
    "id-clear.pdf",
    "application/pdf",
    PDF,
  );
  await expect(page.getByText(/HCQ asked for a new file/)).toHaveCount(0);
  await page.getByRole("link", { name: "Continue to review" }).click();
  await page.getByRole("checkbox", { name: /partner agreement/ }).check();
  await page.getByRole("checkbox", { name: /List my business/ }).check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/onboarding\/status$/);

  // J7: approval -> /dashboard resolves to the shop workspace (docs/specs/partner-portal-seed1.md §5)
  // with the Registered partner badge and the shop menu only.
  review(applicationId, "approved", null);
  // P3: the licences of the new shop carry the verification of their documents.
  expect(
    localSql(
      `select count(*) from public.shop_licences where partner_id = '${shopIdFor(applicationId)}' and last_verified_at is not null`,
    ),
  ).toBe("2");
  await page.goto("/dashboard");
  // P1 (docs/specs/shop-partner-p1.md §14.2): the shop workspace is the record approval created.
  await expect(page).toHaveURL(new RegExp(`/w/${shopIdFor(applicationId)}/shop$`));
  await expect(page.getByText("Registered partner").first()).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Workspace menu" }).first();
  await expect(menu.getByRole("link", { name: "Opening hours and holidays" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Doctors" })).toHaveCount(0);
});

test("J5: an old sign-in must re-verify by email code before submit", async ({ page }) => {
  const email = uniqueEmail("reverify");
  await page.goto("/signup");
  await signInWithEmail(page, email);
  await finishSignup(page);
  await page.getByRole("button", { name: /Independent doctor/ }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const userId = userIdByEmail(email);
  localSql(
    `update auth.sessions set created_at = now() - interval '2 hours' where user_id = '${userId}'`,
  );
  await page.goto("/onboarding/review");
  await expect(
    page.getByText("For your security, confirm it's you before submitting."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit application" })).toBeDisabled();
});

test("J8: an applicant without approval cannot open the dashboard", async ({ page }) => {
  const email = uniqueEmail("gate");
  await page.goto("/signup");
  await signInWithEmail(page, email);
  await finishSignup(page);
  await page.getByRole("button", { name: /Clinic/ }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("J9: a signed-out visitor is sent to login with next", async ({ page }) => {
  await page.goto("/onboarding/documents");
  await expect(page).toHaveURL(/\/login\?next=%2Fonboarding%2Fdocuments$/);
});

test("J10: with onboarding closed a new applicant reaches the paused page", async ({ page }) => {
  localSql(
    `select vault.update_secret((select id from vault.secrets where name = 'partner_onboarding_env_enabled'), 'no')`,
  );
  try {
    const email = uniqueEmail("paused");
    await page.goto("/signup");
    await signInWithEmail(page, email);
    await expect(page).toHaveURL(/\/paused$/);
    await expect(
      page.getByRole("heading", { name: "Partner registrations are paused" }),
    ).toBeVisible();
  } finally {
    localSql(
      `select vault.update_secret((select id from vault.secrets where name = 'partner_onboarding_env_enabled'), 'yes')`,
    );
  }
});

test("J11: a too-short description is marked on the field and named on the review page", async ({
  page,
}) => {
  const email = uniqueEmail("short");
  await page.goto("/signup");
  await signInWithEmail(page, email);
  await finishSignup(page);
  await page.getByRole("button", { name: /Clinic/ }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  // Leaving the field with fewer than 20 characters shows the rule on the field itself.
  await page.getByLabel("Business name").fill("E2E Short Description Clinic");
  const description = page.getByLabel("Description");
  await description.fill("Too short");
  await description.blur();
  await expect(page.getByText("Add at least 20 characters (11 more needed).")).toBeVisible();
  await expect(description).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();

  // The review page names the exact field and links straight to it.
  await page.goto("/onboarding/review");
  await expect(page.getByText("Before you submit, please fix these")).toBeVisible();
  const link = page.getByRole("link", {
    name: "Description: add at least 20 characters (you have 9)",
  });
  await expect(link).toBeVisible();
  // The clinic owner answer defaults to "I am the owner" and is never reported as missing.
  await expect(page.getByRole("link", { name: /Owner of the business/ })).toHaveCount(0);
  await link.click();
  await expect(page).toHaveURL(/\/onboarding#field-business-description$/);
  await expect(page.getByLabel("Description")).toBeFocused();
});
