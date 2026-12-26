import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  ageStaffSessions,
  bootstrap,
  emailCode,
  hasMail,
  purgeStaff,
  resetLimits,
  staffSignIn,
  uniqueEmail,
  waitForEmailWindow,
} from "./helpers";

/**
 * Admin journeys (docs/specs/admin-foundation.md §4) against the LOCAL stack. Synthetic data only.
 * One shared story, in order: the bootstrap Super Admin invites a reviewer, then manages them.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("super");
const reviewerEmail = uniqueEmail("reviewer");
let superPage: Page;

async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test.beforeAll(() => {
  purgeStaff();
  resetLimits();
});
test.beforeEach(() => resetLimits());
test.afterAll(() => purgeStaff());

test("J1: bootstrap, first sign-in, welcome, full dashboard", async ({ browser }) => {
  bootstrap(superEmail);
  superPage = await newPage(browser);
  await staffSignIn(superPage, superEmail);
  await expect(superPage).toHaveURL(/\/welcome$/);
  await superPage.getByLabel("Your name").fill("Super Tester");
  await superPage.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(superPage.getByRole("heading", { name: "Hello, Super Tester" })).toBeVisible();
  const nav = superPage.getByRole("navigation", { name: "Admin sections" });
  for (const item of [
    "Dashboard",
    "Medical shops",
    "Clinics",
    "Doctors",
    "Staff",
    "Roles and permissions",
    "Audit log",
  ])
    await expect(nav.getByRole("link", { name: item })).toBeVisible();
  await expect(superPage.getByText("Staging").filter({ visible: true }).first()).toBeVisible();
});

test("J3: a non-staff email gets the same answer and no email", async ({ browser }) => {
  const page = await newPage(browser);
  const stranger = uniqueEmail("stranger");
  await page.goto("/login");
  await page.getByLabel("Email address").fill(stranger);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("If this email is authorised, we have sent a code.")).toBeVisible();
  await page.waitForTimeout(2000);
  expect(await hasMail(stranger)).toBe(false);
  // Signed-out visitors are sent to /login from every staff page.
  await page.goto("/staff");
  await expect(page).toHaveURL(/\/login$/);
});

test("J2: invite a Medical Shop Admin, who sees only their pages", async ({ browser }) => {
  await superPage.goto("/staff/invite");
  await superPage.getByLabel("Work email").fill(reviewerEmail);
  await superPage.getByRole("checkbox", { name: /Medical Shop Admin/ }).check();
  await superPage.getByRole("button", { name: "Review invitation" }).click();
  await superPage.getByRole("button", { name: "Create invitation" }).click();
  await expect(superPage.getByText(/Invitation created\. Tell them to sign in at/)).toBeVisible();

  const reviewer = await newPage(browser);
  await staffSignIn(reviewer, reviewerEmail);
  await expect(reviewer).toHaveURL(/\/welcome$/);
  await reviewer.getByLabel("Your name").fill("Shop Reviewer");
  await reviewer.getByRole("button", { name: "Continue to the dashboard" }).click();
  const nav = reviewer.getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("link", { name: "Medical shops" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Staff" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  // With Cache Components the shell streams first, so the status stays 200; the content is the
  // no-access page and the database refuses the data anyway (spec §9.3 build note).
  await reviewer.goto("/staff");
  await expect(
    reviewer.getByRole("heading", { name: "You don't have access to this page" }),
  ).toBeVisible();
  await reviewer.goto("/queues/clinic");
  await expect(
    reviewer.getByRole("heading", { name: "You don't have access to this page" }),
  ).toBeVisible();
  await reviewer.context().close();
});

async function openReviewer(): Promise<void> {
  await superPage.goto("/staff");
  await superPage.getByRole("link", { name: "Shop Reviewer" }).click();
  await expect(superPage.getByRole("heading", { name: "Shop Reviewer" })).toBeVisible();
}

test("J6: guard rails on your own page and on short reasons", async () => {
  await superPage.goto("/staff");
  await superPage.getByRole("link", { name: "Super Tester" }).click();
  await expect(superPage.getByText("You cannot change your own roles or status.")).toBeVisible();
  await expect(superPage.getByRole("button", { name: "Deactivate" })).toHaveCount(0);
  await expect(superPage.getByRole("button", { name: "Remove" })).toHaveCount(0);

  await openReviewer();
  await superPage.getByRole("button", { name: "Deactivate" }).click();
  await superPage.getByLabel("Reason").fill("short");
  await expect(
    superPage.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }),
  ).toBeDisabled();
  await superPage.getByRole("button", { name: "Cancel" }).click();
});

test("J5: an old staff sign-in must re-verify before a change", async () => {
  ageStaffSessions(superEmail);
  await openReviewer();
  await superPage.getByLabel("Give a role").selectOption({ label: "Clinic Admin" });
  await superPage.getByRole("button", { name: "Give role" }).click();
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Give role" }).click();
  await expect(superPage).toHaveURL(/\/reverify\?next=/);
  await waitForEmailWindow(superEmail);
  await superPage.getByRole("button", { name: "Send code" }).click();
  await superPage.getByLabel("6-digit code").fill(await emailCode(superEmail));
  await expect(superPage.getByRole("heading", { name: "Shop Reviewer" })).toBeVisible();
  await superPage.getByLabel("Give a role").selectOption({ label: "Clinic Admin" });
  await superPage.getByRole("button", { name: "Give role" }).click();
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Give role" }).click();
  await expect(superPage.getByText("Clinic Admin").first()).toBeVisible();
});

test("J4 + J7: revoke a role, deactivate and reactivate", async ({ browser }) => {
  const reviewer = await newPage(browser);
  await staffSignIn(reviewer, reviewerEmail);
  const nav = reviewer.getByRole("navigation", { name: "Admin sections" });
  await expect(nav.getByRole("link", { name: "Clinics" })).toBeVisible();

  await openReviewer();
  const clinicRow = superPage.getByRole("listitem").filter({ hasText: "Clinic Admin" });
  await clinicRow.getByRole("button", { name: "Remove" }).click();
  await superPage.getByLabel("Reason").fill("Only reviews shops from now on");
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(superPage.getByRole("alertdialog")).toHaveCount(0);
  await reviewer.reload();
  await expect(nav.getByRole("link", { name: "Clinics" })).toHaveCount(0);

  await superPage.getByRole("button", { name: "Deactivate" }).click();
  await superPage.getByLabel("Reason").fill("Left the shop review team");
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(superPage.getByRole("button", { name: "Reactivate" })).toBeVisible();
  await reviewer.reload();
  await expect(
    reviewer.getByRole("heading", { name: "You don't have access to this page" }),
  ).toBeVisible();

  await superPage.getByRole("button", { name: "Reactivate" }).click();
  await superPage.getByLabel("Reason").fill("Back on the shop review team");
  await superPage.getByRole("alertdialog").getByRole("button", { name: "Reactivate" }).click();
  await expect(superPage.getByRole("button", { name: "Deactivate" })).toBeVisible();
  // Old staff sessions stay revoked: the reviewer signs in again and has the shop role back.
  await reviewer.reload();
  await expect(reviewer).toHaveURL(/\/login$/);
  resetLimits(); // the 30 s resend cooldown from this test's first sign-in
  await staffSignIn(reviewer, reviewerEmail);
  await expect(nav.getByRole("link", { name: "Medical shops" })).toBeVisible();
});

test("J8: revoke an open invitation", async () => {
  await superPage.goto("/staff/invite");
  await superPage.getByLabel("Work email").fill(uniqueEmail("tobe.revoked"));
  await superPage.getByRole("checkbox", { name: /Doctor Admin/ }).check();
  await superPage.getByRole("button", { name: "Review invitation" }).click();
  await superPage.getByRole("button", { name: "Create invitation" }).click();
  await superPage.reload();
  await superPage.getByRole("button", { name: "Revoke" }).first().click();
  await superPage
    .getByRole("alertdialog")
    .getByRole("button", { name: "Revoke invitation" })
    .click();
  await expect(superPage.getByText("No open invitations.")).toBeVisible();
});

test("J10: the audit log shows staff events and no patient events", async () => {
  await superPage.goto("/audit");
  await expect(superPage.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(superPage.getByRole("cell", { name: "staff.invited" }).first()).toBeVisible();
  await expect(superPage.getByRole("cell", { name: /^consent\./ })).toHaveCount(0);
  await superPage.getByRole("button", { name: "Details" }).first().click();
  await expect(superPage.getByRole("dialog", { name: "Event details" })).toBeVisible();
  // BP0a B4: booking events can be filtered; the filter is accepted and patients are never named.
  await superPage.goto("/audit?action=appointment.booked");
  await expect(superPage.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(superPage.getByRole("combobox", { name: "Action" })).toHaveValue(
    "appointment.booked",
  );
  await expect(superPage.getByText("Check the filters and try again.")).toHaveCount(0);
});

test("signed-in pages pass axe and do not overflow at 360 and 1280 px", async () => {
  await superPage.goto("/staff");
  const reviewerHref = await superPage
    .getByRole("link", { name: "Shop Reviewer" })
    .getAttribute("href");
  for (const width of [360, 1280]) {
    await superPage.setViewportSize({ width, height: 900 });
    for (const path of [
      "/",
      "/queues/shop",
      "/staff",
      "/staff/invite",
      reviewerHref ?? "/staff",
      "/staff/roles",
      "/audit",
    ]) {
      await superPage.goto(path);
      await expect(superPage.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page: superPage })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const serious = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      expect(serious.map((v) => `${path} ${width}: ${v.id}`)).toEqual([]);
      const wide = await superPage.evaluate((limit) => {
        const found = [...document.querySelectorAll("body *")].find(
          (el) =>
            el.getBoundingClientRect().right > limit + 1 && !el.closest("[class*=overflow-x-auto]"),
        );
        return found ? `${found.tagName}.${(found.className || "").toString().slice(0, 80)}` : "";
      }, width);
      expect(wide, `${path} at ${width}px`).toBe("");
    }
  }
});
