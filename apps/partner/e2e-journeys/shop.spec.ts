import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  asStaff,
  attachLicenceFiles,
  finishSignup,
  localSql,
  pendingRequest,
  purgeJourneyUsers,
  resetLimits,
  review,
  seedShopApplication,
  shopIdFor,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * P1 partner journeys J-P1…J-P11 (docs/specs/shop-partner-p1.md §15, §17.4) against the LOCAL stack.
 * Synthetic users and files only. Staff decisions go through the real database functions on a test staff
 * session (asStaff). One shared story for shop owner A, in order; B and C cover the guard journeys.
 */
test.describe.configure({ mode: "serial" });

/** A decodable 1×1 PNG (the browser re-encodes images before upload) and a minimal PDF. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const ids: Record<string, string> = {};
let owner: Page;

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function newPage(browser: Browser, width = 1280): Promise<Page> {
  return (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
}

async function signUp(page: Page, tag: string, name: string): Promise<string> {
  const email = uniqueEmail(tag);
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, name);
  await page.waitForURL(/\/onboarding/);
  return email;
}

async function axe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes[0]?.target}`);
}

async function expectToast(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
}

const shop = (path = "") => `/w/${ids.A}/shop${path}`;

test.beforeAll(() => {
  purgeJourneyUsers();
  resetLimits();
});
test.beforeEach(() => resetLimits());
test.afterAll(() => purgeJourneyUsers());

test("J-P1: approval creates the shop record; first sign-in lands on it as a draft", async ({
  browser,
}) => {
  owner = await newPage(browser);
  const email = await signUp(owner, "shop.a", "Shop Owner");
  ids.appA = seedShopApplication(userIdByEmail(email), "E2E Owner Store");
  review(ids.appA, "approved", null);
  ids.A = shopIdFor(ids.appA);
  await owner.goto("/dashboard");
  await owner.waitForURL(`**/w/${ids.A}/shop`);
  await expect(owner.getByRole("heading", { name: "Complete your profile" })).toBeVisible();
  await expect(owner.getByText(/SHP-[A-Z2-9]{6}/).first()).toBeVisible();
  await expect(owner.getByRole("button", { name: "Submit profile for review" })).toBeDisabled();
  await expect(owner.getByText("Finish the required steps first.")).toBeVisible();
  // S-UI1: unbuilt blocks show as labelled examples; no sample strip on a database-backed page.
  const requestsCard = owner
    .locator("[data-example]")
    .filter({ has: owner.getByRole("heading", { name: "Recent customer requests" }) });
  await expect(requestsCard.getByText("Example — not your shop's data")).toBeVisible();
  await expect(owner.getByText(/sample/i)).toHaveCount(0);
  expect(await axe(owner)).toEqual([]);
});

test("J-P3: weekly hours with a midnight close, a special day and today's closure", async () => {
  await owner.goto(shop("/hours"));
  await owner.getByRole("switch", { name: "Monday" }).click();
  await owner.getByLabel("Monday: To").selectOption("24:00");
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expectToast(owner, "Changes saved.");
  await owner.reload();
  await expect(owner.getByLabel("Monday: To")).toHaveValue("24:00");

  await owner.getByRole("button", { name: "Add holiday or special day" }).click();
  const dialog = owner.getByRole("dialog");
  await dialog.getByLabel(/^Date/).fill(day(10));
  await dialog.getByLabel(/^Occasion or note/).fill("Test festival");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expectToast(owner, "Special day saved.");
  await expect(owner.getByText("Test festival")).toBeVisible();
  expect(await axe(owner)).toEqual([]);

  await owner.goto(shop());
  await owner.getByRole("switch", { name: "Temporarily closed today" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Close for today" }).click();
  await expectToast(owner, "Closed for today.");
  await owner.getByRole("switch", { name: "Temporarily closed today" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Reopen" }).click();
  await expectToast(owner, "Reopened.");
});

test("J-P2: live details save; a name change waits for review and can be withdrawn", async () => {
  await owner.goto(shop("/profile"));
  await owner.getByLabel("Short description").fill("Family-run test shop");
  await owner.getByLabel(/Alternate phone/).fill("98111 11111");
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expectToast(owner, "Changes saved.");
  await owner.reload();
  await expect(owner.getByLabel("Short description")).toHaveValue("Family-run test shop");
  await expect(owner.getByLabel(/Alternate phone/)).toHaveValue("+919811111111");

  await owner.getByRole("button", { name: "Request change: Shop name" }).click();
  const panel = owner.getByRole("dialog");
  await panel.getByLabel(/^Shop name/).fill("E2E Owner Store Renamed");
  await panel.getByLabel(/Why are you changing this/).fill("Rebranded");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  await expect(owner.getByText("Waiting for HCQ review")).toBeVisible();
  await owner.getByRole("button", { name: "Withdraw request: Shop name" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Withdraw request" }).click();
  await expectToast(owner, "Request withdrawn.");
  await expect(owner.getByText("Waiting for HCQ review")).toHaveCount(0);
});

test("J-P4: with the checklist done the owner submits; the banner shows the review", async () => {
  attachLicenceFiles(ids.A!);
  await owner.goto(shop());
  await owner.getByRole("button", { name: "Submit profile for review" }).click();
  await expectToast(owner, "Profile submitted for review.");
  await expect(
    owner.getByRole("heading", { name: "Your profile is with HCQ for review" }),
  ).toBeVisible();
});

test("J-P5: HCQ approves the profile and a name change; the owner is told", async () => {
  await owner.goto(shop("/profile"));
  await owner.getByRole("button", { name: "Request change: Shop name" }).click();
  const panel = owner.getByRole("dialog");
  await panel.getByLabel(/^Shop name/).fill("E2E Owner Store Renamed");
  await panel.getByLabel(/Why are you changing this/).fill("Rebranded");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  asStaff(
    `select public.admin_decide_shop_change('${pendingRequest(ids.A!, "display_name")}', 'approve', null)`,
  );
  asStaff(`select public.admin_decide_shop_profile('${ids.A}', 'approve', null)`);
  await owner.goto(shop());
  // Setup finished: the status strip ("Profile approved") replaces the approved banner.
  await expect(
    owner.getByRole("heading", { name: /^(Your profile is approved|Profile approved)$/ }),
  ).toBeVisible();
  await expect(owner.getByText(/^Verified on /).first()).toBeVisible();
  await expect(owner.getByText("E2E Owner Store Renamed").first()).toBeVisible();
  await owner.goto(`/w/${ids.A}/notifications`);
  await expect(owner.getByText("Change accepted")).toBeVisible();
  await expect(owner.getByText("Profile approved")).toBeVisible();
  await owner.getByRole("button", { name: "Mark all as read" }).click();
  await expectToast(owner, "All marked as read.");
  expect(await axe(owner)).toEqual([]);
});

test("J-P6: an address change with an uploaded proof; HCQ rejects it with a reason", async () => {
  await owner.goto(shop("/profile"));
  await owner.getByRole("button", { name: "Request address change: Address" }).click();
  const panel = owner.getByRole("dialog");
  await panel.getByLabel(/^Street address/).fill("5 New Road");
  await panel
    .locator('input[type="file"]')
    .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: PNG });
  await expect(panel.getByText("File attached")).toBeVisible();
  await panel.getByLabel(/Why are you changing this/).fill("We moved");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  asStaff(
    `select public.admin_decide_shop_change('${pendingRequest(ids.A!, "address")}', 'reject', 'The proof is not readable, please upload it again')`,
  );
  await owner.reload();
  await expect(owner.getByText(/The proof is not readable/)).toBeVisible();
  await expect(owner.getByText("12 Test Street").first()).toBeVisible();
});

test("J-P7: a licence renewal with a scan; HCQ approves and the new number is live", async () => {
  await owner.goto(shop("/profile"));
  await owner.getByRole("button", { name: "Upload renewed licence: Drug licence" }).click();
  const panel = owner.getByRole("dialog");
  await panel.getByLabel(/^Number/).fill("E2E-DL-2");
  await panel.getByLabel(/^Expiry date/).fill(day(900));
  await panel
    .locator('input[type="file"]')
    .setInputFiles({ name: "licence.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(panel.getByText("File attached")).toBeVisible();
  await panel.getByLabel(/Why are you changing this/).fill("Renewed");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  asStaff(
    `select public.admin_decide_shop_change('${pendingRequest(ids.A!, "drug_licence")}', 'approve', null)`,
  );
  await owner.goto(shop("/profile"));
  await expect(owner.getByText("E2E-DL-2")).toBeVisible();
});

test("J-P14: a new shop photo waits for HCQ, then shows on the profile, dashboard and tiles (S-UI1b/c)", async () => {
  const current = 'img[src^="/api/logo/shop/"]:not([src*="kind=pending"])';
  const pending = 'img[src*="kind=pending"]';
  const loaded = async (selector: string, atLeast: number) => {
    await expect.poll(() => owner.locator(selector).count()).toBeGreaterThanOrEqual(atLeast);
    for (const img of await owner.locator(selector).all())
      await expect
        .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
  };
  await owner.setViewportSize({ width: 1280, height: 900 });
  await owner.goto(shop("/profile"));
  await owner.getByRole("button", { name: /^Change photo/ }).click();
  const panel = owner.getByRole("dialog");
  await panel
    .locator('input[type="file"]')
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(panel.getByText("File attached")).toBeVisible();
  await panel.getByLabel(/Why are you changing this/).fill("New signboard");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  await owner.reload();
  await expect(owner.getByText("New photo waiting for HCQ review")).toBeVisible();
  await loaded(pending, 1);
  await expect(owner.locator(current)).toHaveCount(0); // nothing is current yet: tiles keep initials
  asStaff(
    `select public.admin_decide_shop_change('${pendingRequest(ids.A!, "logo")}', 'approve', null)`,
  );
  await owner.reload();
  await expect(owner.getByText("Current photo").first()).toBeVisible();
  // Basic details tile, the "How patients see you" preview and the sidebar workspace tile.
  await loaded(current, 3);
  await owner.goto(shop());
  await loaded(current, 2); // beside the greeting, and the sidebar tile
  await owner.setViewportSize({ width: 360, height: 800 });
  await owner.reload();
  await expect(owner.locator(current).filter({ visible: true }).first()).toBeVisible();
  await owner.setViewportSize({ width: 1280, height: 900 });
});

test("J-P8: HCQ pauses the profile; the owner sees the reason and can still save hours", async () => {
  asStaff(`select public.admin_decide_shop_profile('${ids.A}', 'pause', 'Complaint under review')`);
  await owner.goto(shop());
  await expect(owner.getByRole("heading", { name: "Your profile is paused" })).toBeVisible();
  await expect(owner.getByText("Reason from HCQ: Complaint under review")).toBeVisible();
  await expect(owner.getByRole("link", { name: "Contact partner support" })).toBeVisible();
  await owner.goto(shop("/hours"));
  await owner.getByRole("switch", { name: "Tuesday" }).click();
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expectToast(owner, "Changes saved.");
  asStaff(
    `select public.admin_decide_shop_profile('${ids.A}', 'resume', 'Complaint closed after a call')`,
  );
});

test("J-P9: a suspended application hides the shop; restoring it brings it back", async () => {
  review(ids.appA!, "suspended", "Investigation");
  await owner.goto("/dashboard");
  await owner.waitForURL(/\/onboarding\/status/);
  // The existing gate sends a suspended partner to the status page before any workspace (journey 10).
  await owner.goto(shop());
  await owner.waitForURL(/\/onboarding\/status/);
  await expect(
    owner.getByRole("heading", { name: "Your partner account is suspended" }),
  ).toBeVisible();
  review(ids.appA!, "approved", "Cleared");
  await owner.goto("/dashboard");
  await owner.waitForURL(`**/w/${ids.A}/shop`);
  expect(
    localSql(`select count(*) from public.partners where application_id = '${ids.appA}'`),
  ).toBe("1");
});

test("J-P11: another user's shop and application ids are not found", async ({ browser }) => {
  const other = await newPage(browser);
  const email = await signUp(other, "shop.b", "Other Owner");
  ids.appB = seedShopApplication(userIdByEmail(email), "E2E Other Store");
  review(ids.appB, "approved", null);
  for (const path of [shop(), shop("/hours"), `/w/${ids.appA}/shop`]) {
    await other.goto(path);
    await expect(other.getByText("Page not found")).toBeVisible();
  }
  await other.close();
});

test("J-P10: after one shop is suspended then rejected, a second approved shop is the landing", async ({
  browser,
}) => {
  const page = await newPage(browser);
  const email = await signUp(page, "shop.c", "Second Owner");
  const uid = userIdByEmail(email);
  const first = seedShopApplication(uid, "E2E First Store");
  review(first, "approved", null);
  const firstShop = shopIdFor(first);
  review(first, "suspended", "Investigation");
  review(first, "rejected", "Closed after investigation");
  const second = seedShopApplication(uid, "E2E Second Store");
  review(second, "approved", null);
  const secondShop = shopIdFor(second);
  await page.goto("/dashboard");
  await page.waitForURL(`**/w/${secondShop}/shop`);
  for (const path of [`/w/${firstShop}/shop`, `/w/${first}/shop`]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
  await page.close();
});

test("J-P12: an escalated change shows 'with a senior reviewer' and the partner is told", async () => {
  await owner.setViewportSize({ width: 1280, height: 900 });
  await owner.goto(shop("/profile"));
  await owner.getByRole("button", { name: "Request change: Main phone" }).click();
  const panel = owner.getByRole("dialog");
  await panel.getByLabel(/^Main phone/).fill("98222 22222");
  await panel.getByLabel(/Why are you changing this/).fill("New number");
  await panel.getByRole("button", { name: "Send request" }).click();
  await expectToast(owner, "Request sent to HCQ.");
  asStaff("select 1"); // a senior exists to take it (E7)
  asStaff(
    `select public.admin_escalate_shop_change('${pendingRequest(ids.A!, "primary_phone")}', 'Number belongs to another shop')`,
    "shop_reviewer",
  );
  await owner.reload();
  await expect(owner.getByText("Waiting for a senior HCQ reviewer")).toBeVisible();
  await expect(owner.getByText(/another shop/)).toHaveCount(0);
  await owner.goto(`/w/${ids.A}/notifications`);
  await expect(owner.getByText("With a senior reviewer").first()).toBeVisible();
  await expect(
    owner.getByText(/Your change to Main phone is with a senior HCQ reviewer/),
  ).toBeVisible();
});

test("J-P13: a rejected licence shows HCQ's reason; verifying it tells the partner", async () => {
  await owner.setViewportSize({ width: 1280, height: 900 });
  asStaff(
    `select public.admin_reject_shop_licence('${ids.A}', 'drug_licence', 'The licence copy is blurred. Please upload a clear copy.')`,
  );
  await owner.goto(`/w/${ids.A}/documents`);
  await expect(
    owner.getByText(
      "HCQ asked for a renewed copy: The licence copy is blurred. Please upload a clear copy.",
    ),
  ).toBeVisible();
  await owner.goto(`/w/${ids.A}/notifications`);
  await expect(owner.getByText("Licence needs an update").first()).toBeVisible();
  await expect(owner.getByText(/HCQ asked for a renewed Drug licence for/)).toBeVisible();
  expect(await axe(owner)).toEqual([]);

  asStaff(`select public.admin_verify_shop_licence('${ids.A}', 'drug_licence')`);
  await owner.goto(`/w/${ids.A}/documents`);
  await expect(owner.getByText(/HCQ asked for a renewed copy/)).toHaveCount(0);
  await owner.goto(`/w/${ids.A}/notifications`);
  await expect(owner.getByText("Licence verified").first()).toBeVisible();
});

test("the real dashboard does not overflow at 375 px after a resize (en)", async () => {
  await owner.setViewportSize({ width: 1280, height: 900 });
  await owner.goto(shop());
  await owner.setViewportSize({ width: 375, height: 800 });
  expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("journey 15: the shop pages in Hindi at 375 px: no overflow, axe clean", async () => {
  await owner.setViewportSize({ width: 375, height: 800 });
  for (const path of ["", "/profile", "/hours"]) {
    await owner.goto(`/hi${shop(path)}`);
    await expect(owner.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    expect(await axe(owner), path).toEqual([]);
  }
  for (const path of [`/hi/w/${ids.A}/documents`, `/hi/w/${ids.A}/notifications`]) {
    await owner.goto(path);
    expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    expect(await axe(owner), path).toEqual([]);
  }
});

test("S-UI1: every shop page fits 360–1440 px, passes axe, and labels its examples", async () => {
  // Journey 15 leaves the Hindi locale cookie; start this sweep in English.
  await owner.context().clearCookies({ name: "NEXT_LOCALE" });
  const pages = [
    shop(),
    shop("/profile"),
    shop("/hours"),
    shop("/services"),
    shop("/requests"),
    `/w/${ids.A}/earnings`,
  ];
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await owner.setViewportSize({ width, height: 900 });
    for (const path of pages) {
      await owner.goto(path);
      await expect(owner.getByRole("heading", { level: 1 })).toBeVisible();
      expect(
        await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `${path} @ ${width}`,
      ).toBe(true);
      if (width === 360 || width === 1280)
        expect(await axe(owner), `${path} @ ${width}`).toEqual([]);
    }
  }
  // Unbuilt sections on a real shop carry the Example pill; built ones never do.
  for (const path of [shop("/services"), shop("/requests"), `/w/${ids.A}/earnings`]) {
    await owner.goto(path);
    await expect(owner.getByText("Example — not your shop's data").first()).toBeVisible();
  }
  for (const path of [shop("/profile"), shop("/hours")]) {
    await owner.goto(path);
    await expect(owner.getByText("Example — not your shop's data")).toHaveCount(0);
  }
  // Hindi at 360 px.
  await owner.setViewportSize({ width: 360, height: 800 });
  for (const path of pages) {
    await owner.goto(`/hi${path}`);
    expect(
      await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `hi${path}`,
    ).toBe(true);
  }
});
