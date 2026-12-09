import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * Partner portal Seed 1 (docs/specs/partner-portal-seed1.md §11) against the LOCAL stack. Approved
 * applications are seeded with local SQL (test-only, synthetic names); the server runs with
 * VERCEL_ENV=preview so the design samples are available.
 */

test.beforeEach(() => {
  resetLimits();
});
test.afterAll(() => {
  purgeJourneyUsers();
});

async function signUp(page: Page, tag: string): Promise<string> {
  const email = uniqueEmail(tag);
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, "Portal Tester");
  await page.waitForURL(/\/onboarding/);
  return email;
}

/**
 * Local-only seed: an approved application of `type` plus the partner role (what approval grants).
 * Returns the workspace id: the application id for clinics and doctors; for a shop, the shop record
 * that approval creates (P1, docs/specs/shop-partner-p1.md §14.2), made here by the recovery backfill
 * because the row is inserted already approved.
 */
function approve(email: string, type: "shop" | "clinic" | "independent_doctor"): string {
  const uid = userIdByEmail(email);
  const appId = localSql(`
    with a as (
      insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at)
      values ('${uid}', '${type}', 'approved', 'E2E Portal ${type}', now(), now()) returning id
    ), r as (insert into public.user_roles (user_id, role) values ('${uid}', 'partner') on conflict do nothing)
    select id from a;
  `);
  if (type !== "shop") return appId;
  localSql("select public.partner_backfill_shop_records()");
  return localSql(`select id from public.partners where application_id = '${appId}'`);
}

function applicationOf(shopId: string): string {
  return localSql(`select application_id from public.partners where id = '${shopId}'`);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.length}`);
}

for (const [type, segment] of [
  ["shop", "shop"],
  ["clinic", "clinic"],
  ["independent_doctor", "doctor"],
] as const) {
  test(`an approved ${type} lands on its own dashboard`, async ({ page }) => {
    const email = await signUp(page, `portal-${segment}`);
    const id = approve(email, type);
    await page.goto("/dashboard");
    await page.waitForURL(`**/w/${id}/${segment}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
    await expect(page.getByText(`E2E Portal ${type}`).first()).toBeVisible();
    await expect(page.getByText("Registered partner").first()).toBeVisible();
    // The real workspace's own identity never shows the Verified badge in Seed 1 (sample rows such as
    // a sample clinic roster may, in preview only).
    await expect(page.locator("h1 + p")).toContainText("Registered partner");
    await expect(page.locator("h1 + p")).not.toContainText("Verified");
  });
}

test("guard: wrong type redirects, foreign and malformed ids are not found", async ({ page }) => {
  const email = await signUp(page, "portal-guard");
  const id = approve(email, "shop");
  await page.goto(`/w/${id}/clinic`);
  await page.waitForURL(`**/w/${id}/shop`);
  // P1: the shop's own application id redirects to its shop record's home.
  await page.goto(`/w/${applicationOf(id)}/shop/hours`);
  await page.waitForURL(`**/w/${id}/shop`);
  for (const other of ["22222222-2222-4222-8222-222222222222", "not-a-uuid"]) {
    await page.goto(`/w/${other}/shop`);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
  await page.goto(`/w/${id}/shop/nope`);
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("portal pages are private, noindex and pass axe", async ({ page }) => {
  const email = await signUp(page, "portal-axe");
  const id = approve(email, "shop");
  const res = await page.request.get(`/w/${id}/shop`);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
  const paths = [
    "/w/sample-shop/shop",
    "/w/sample-shop/shop/profile",
    "/w/sample-shop/shop/hours",
    "/w/sample-shop/shop/requests",
    "/w/sample-clinic/clinic",
    "/w/sample-clinic/clinic/appointments",
    "/w/sample-doctor-linked/doctor",
    "/w/sample-doctor/doctor/consultations",
    "/w/sample-shop/earnings",
    "/w/sample-shop/settings",
  ];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await axe(page), `${path} at ${width}`).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `${path} overflows at ${width}`).toBe(false);
    }
  }
});

test("mobile More sheet works with the keyboard and saving is not switched on", async ({
  page,
}) => {
  await signUp(page, "portal-mobile");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/w/sample-shop/shop");
  const more = page.getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Opening hours and holidays" })).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();

  // A save makes no request and shows the toast.
  await page.goto("/w/sample-shop/shop/profile");
  const name = page.getByLabel("Shop name");
  await name.fill("Sample Medical Shop 2");
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") requests.push(`${r.method()} ${r.url()}`);
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saving is not switched on yet" }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test("an applicant without approval can preview samples but has no workspace", async ({ page }) => {
  await signUp(page, "portal-applicant");
  await page.goto("/workspaces");
  await expect(page.getByText("You have no approved business yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Sample Clinic/ })).toBeVisible();
  await page.goto("/dashboard");
  await page.waitForURL(/\/onboarding/);
});
