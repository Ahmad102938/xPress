import { expect, test, type Page } from "@playwright/test";
import {
  applicationIdFor,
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
  await page.getByRole("button", { name: /Medical shop/ }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  // J2: fill, save, reload, resume (PAN shown masked from pan_last4).
  await fillShopDetails(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Business name")).toHaveValue("E2E Test Medical Store");
  await expect(page.getByText("Saved: XXXXXX234F")).toBeVisible();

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

  // J4: review and submit.
  await page.getByRole("link", { name: "Continue to review" }).click();
  await page.getByRole("checkbox", { name: /partner agreement/ }).check();
  await page.getByRole("checkbox", { name: /List my business/ }).check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/onboarding\/status$/);
  await expect(page.getByRole("heading", { name: "We received your application" })).toBeVisible();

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

  // J7: approval -> dashboard with the Registered partner badge.
  review(applicationId, "approved", null);
  await page.goto("/dashboard");
  await expect(page.getByText("Registered partner")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your shop dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Opening hours" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Doctors" })).toHaveCount(0);
  await expect(
    page.getByText(
      "Your earnings will show here once you start receiving orders and appointments.",
    ),
  ).toBeVisible();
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
