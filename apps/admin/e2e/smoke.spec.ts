import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Admin pages without a database (docs/specs/admin-foundation.md §13.4). */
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
  test(`staff sign-in at ${width}px: never indexed, never cached, no overflow, axe clean`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/login");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    await expect(page.getByRole("heading", { level: 1, name: "Staff sign in" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow, nocache",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await expectNoSeriousAxeViolations(page);
  });
}

for (const path of ["/", "/staff", "/audit", "/reverify", "/welcome", "/queues/shop"]) {
  test(`${path} sends a signed-out visitor to /login with private headers`, async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()["location"]).toMatch(/\/login$/);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
  });
}

test("there is no Hindi route and no sign-up page", async ({ request }) => {
  for (const path of ["/hi", "/signup"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect([307, 404]).toContain(response.status());
  }
});

test("robots.txt disallows everything", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(await response.text()).toContain("Disallow: /");
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
});
