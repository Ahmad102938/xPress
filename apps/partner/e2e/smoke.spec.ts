import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Public partner pages without a database (docs/specs/partner-t5-screens.md §14 J11, §10): the
 * landing page is indexable, sign-in pages are not, nothing overflows at 360 px, and axe finds no
 * critical or serious issues, in English and Hindi.
 */
async function expectNoSeriousAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(serious.map((v) => `${v.id} (${v.impact})`)).toEqual([]);
}

for (const width of [360, 1280]) {
  for (const locale of ["", "/hi"]) {
    test(`landing ${locale || "/"} at ${width}px: indexable, no overflow, axe clean`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(locale || "/");
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await expectNoSeriousAxeViolations(page);
    });
  }
}

test("landing cards carry the partner type through sign-up", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Register as a clinic" })).toHaveAttribute(
    "href",
    "/signup?next=%2Fonboarding%2Fstart%3Ftype%3Dclinic",
  );
  // The landing page keeps documents to a friendly summary; formats and sizes live on the Documents step.
  for (const item of ["Drug licence", "Clinic registration certificate", "Medical registration"]) {
    await expect(page.locator("#need").getByText(item, { exact: true })).toBeVisible();
  }
  await expect(page.getByText(/5 MB/)).toHaveCount(0);
});

for (const path of ["/signup", "/login", "/paused", "/error"]) {
  test(`${path} is not indexed and passes axe`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
    await expectNoSeriousAxeViolations(page);
  });
}

test("the signup page says the partner account is separate from patient records", async ({
  page,
}) => {
  await page.goto("/signup");
  await expect(
    page.getByText("Your partner account is separate from patient records."),
  ).toBeVisible();
});

test("a signed-out visitor opening /onboarding is sent to login with next", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/login\?next=%2Fonboarding$/);
});

test("private pages are never cached or indexed", async ({ request }) => {
  const response = await request.get("/onboarding", { maxRedirects: 0 });
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
});

test("robots and sitemap cover the landing page only", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).not.toContain("/onboarding");
  expect(sitemap).not.toContain("/signup");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /");
});
