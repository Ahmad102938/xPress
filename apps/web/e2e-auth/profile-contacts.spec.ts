import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  admin,
  deleteTestUsers,
  emailCode,
  gotoReady,
  logOut,
  resetLimits,
  signUpWithEmail,
  signUpWithPhone,
  TEST_CODE,
  TEST_PHONES,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

test.beforeEach(async () => {
  await deleteTestUsers();
  await resetLimits();
});
test.afterAll(async () => {
  await deleteTestUsers();
});

async function addPhone(page: Page, phone: string) {
  await gotoReady(page, "/account");
  await page.getByRole("button", { name: "Add mobile number" }).click();
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
}

test("T3: an email account adds a free phone after the code", async ({ page }) => {
  await signUpWithEmail(page, uniqueEmail("t3"), "Tara Test");
  await addPhone(page, TEST_PHONES[1]);
  await page.getByLabel(/Enter the 6-digit code/).fill(TEST_CODE);
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("status")).toContainText("Mobile number added.");
  // Shown masked (signed-in-home item 43): the country code and the last four digits only.
  await expect(
    page.getByRole("main").getByText(`+91 •••••• ${TEST_PHONES[1].slice(-4)}`),
  ).toBeVisible();
  await expect(page.getByText(`+91${TEST_PHONES[1]}`)).toHaveCount(0);
});

test("T4: a taken phone shows 'already in use' and changes nothing", async ({ page }) => {
  await signUpWithPhone(page, TEST_PHONES[2], "Owner Test");
  await logOut(page, "Owner Test");
  await signUpWithEmail(page, uniqueEmail("t4"), "Other Test");
  await addPhone(page, TEST_PHONES[2]);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "This number is already in use.",
  );
  await page.reload();
  await expect(
    page.getByRole("main").getByRole("button", { name: "Add mobile number" }),
  ).toBeVisible();
});

test("T5: a phone account adds a free email after verification", async ({ page }) => {
  const email = uniqueEmail("t5");
  await signUpWithPhone(page, TEST_PHONES[3], "Phone Five");
  await gotoReady(page, "/account");
  await page.getByRole("button", { name: "Add email" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel(/Enter the 6-digit code/).fill(await emailCode(email));
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Email added. You can now also use it to log in.",
  );
});

test("T6: a phone account adding a taken email gets 'already in use', no merge", async ({
  page,
}) => {
  const taken = uniqueEmail("t6");
  await signUpWithEmail(page, taken, "Email Owner");
  await logOut(page, "Email Owner");
  await signUpWithPhone(page, TEST_PHONES[4], "Phone Six");
  await gotoReady(page, "/account");
  await page.getByRole("button", { name: "Add email" }).click();
  await page.getByLabel("Email").fill(taken);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "This email is already in use.",
  );
});

test("T8: a raced phone change never attaches the number to the wrong user (CUJ 9)", async ({
  page,
  browser,
}) => {
  await signUpWithEmail(page, uniqueEmail("t8"), "Racer A");
  await addPhone(page, TEST_PHONES[0]);
  await expect(page.getByLabel(/Enter the 6-digit code/)).toBeVisible();

  // User B takes the number first by signing up with it.
  const other = await browser.newContext();
  const pageB = await other.newPage();
  await resetLimits();
  await signUpWithPhone(pageB, TEST_PHONES[0], "Racer B");
  await other.close();

  await page.getByLabel(/Enter the 6-digit code/).fill(TEST_CODE);
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("main").getByRole("button", { name: "Add mobile number" }),
  ).toBeVisible();
});

// ---- Email change with two codes (docs/specs/auth-email-change-two-codes.md) ------------------
// Old addresses start "e2e." and new ones "z." so their masks differ (e••• / z•••). Every journey
// also reads the stored email directly, so a passing screen can never hide an unchanged account.

/** A fresh new address whose mask differs from the old one. */
function newAddress(tag: string) {
  return `z.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
}

async function storedEmail(id: string) {
  const { data } = await admin().auth.admin.getUserById(id);
  return data.user?.email;
}

/**
 * Clicks send until the code fields show. Supabase refuses a new code to the same address within 30 s
 * of the sign-up code; then the send button is still there, so wait it out and send again.
 */
async function sendUntilCodeStep(page: Page, send: string, codeLabel: RegExp) {
  const field = page.getByLabel(codeLabel);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.getByRole("button", { name: send }).click();
    const shown = await field.waitFor({ state: "visible", timeout: 10_000 }).then(
      () => true,
      () => false,
    );
    if (shown) return;
    await page.waitForTimeout(31_000);
  }
  await expect(field).toBeVisible();
}

/** Opens Change and sends the codes. */
async function startChange(page: Page, to: string) {
  await gotoReady(page, "/account");
  await page.getByRole("main").getByRole("button", { name: "Change" }).click();
  await page.getByLabel("Email").fill(to);
  await sendUntilCodeStep(page, "Send codes", /\(new email\)/);
}

test("T9: changing an email needs a code from each address, then it really changes", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const from = uniqueEmail("t9");
  const to = newAddress("t9");
  await signUpWithEmail(page, from, "Change Nine");
  const id = await userIdByEmail(from);
  await startChange(page, to);
  await page.getByLabel(/\(new email\)/).fill(await emailCode(to));
  await page.getByLabel(/\(current email\)/).fill(await emailCode(from));
  await page.getByRole("button", { name: "Verify codes" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    /Email changed\. Use z•••@example\.test to log in from now on\./,
  );
  expect(await storedEmail(id)).toBe(to);
  await page.reload();
  await expect(page.getByRole("main").getByText("z•••@example.test")).toBeVisible();
});

test("T10: the current address's code may come first", async ({ page }) => {
  test.setTimeout(180_000);
  const from = uniqueEmail("t10");
  const to = newAddress("t10");
  await signUpWithEmail(page, from, "Change Ten");
  const id = await userIdByEmail(from);
  await startChange(page, to);
  await page.getByLabel(/\(current email\)/).fill(await emailCode(from));
  await page.getByRole("button", { name: "Verify codes" }).click();
  await expect(page.getByText("One code confirmed. Enter the other code.")).toBeVisible();
  await expect(page.getByLabel(/\(current email\)/)).toHaveAttribute("readonly", "");
  expect(await storedEmail(id)).toBe(from);
  await page.getByLabel(/\(new email\)/).fill(await emailCode(to));
  await page.getByRole("button", { name: "Verify codes" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Email changed.");
  expect(await storedEmail(id)).toBe(to);
});

test("T11: only the new address's code changes nothing and never claims success", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const from = uniqueEmail("t11");
  const to = newAddress("t11");
  await signUpWithEmail(page, from, "Change Eleven");
  const id = await userIdByEmail(from);
  await startChange(page, to);
  await page.getByLabel(/\(new email\)/).fill(await emailCode(to));
  await page.getByRole("button", { name: "Verify codes" }).click();
  await expect(page.getByText("One code confirmed. Enter the other code.")).toBeVisible();
  await expect(page.getByText(/Email changed/)).toHaveCount(0);
  expect(await storedEmail(id)).toBe(from);
  await page.reload();
  await expect(page.getByRole("main").getByText("e•••@example.test")).toBeVisible();
});

test("T12: the two-code step reads in Hindi and passes axe at 360 px", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 360, height: 800 });
  const from = uniqueEmail("t12");
  await signUpWithEmail(page, from, "Change Twelve");
  await gotoReady(page, "/hi/account");
  await page.getByRole("main").getByRole("button", { name: "बदलें" }).click();
  await page.getByLabel("ईमेल").fill(newAddress("t12"));
  await sendUntilCodeStep(page, "कोड भेजें", /नया ईमेल/);
  await expect(page.getByLabel(/नया ईमेल/)).toBeVisible();
  await expect(page.getByLabel(/मौजूदा ईमेल/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => v.id),
  ).toEqual([]);
});
