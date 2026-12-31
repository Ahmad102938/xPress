import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seed } from "./booking-fixture";
import { deleteTestUsers, resetLimits } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * DP2: the public doctor page. One doctor has every section, the other only what registration gives. Both are seeded
 * before any visit, because directory reads are cached for a minute. LOCAL database only.
 */
test.describe.configure({ mode: "serial" });
let full: string;
let minimal: string;
const listing = (doctor: string) =>
  localSql(`select l.reference from public.partner_listings l join public.partners p on p.application_id = l.application_id
    where p.id = '${doctor}'`).trim();

test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  const a = seed("dpfull");
  const b = seed("dpmin");
  localSql(`
    update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
    update public.doctor_profiles set biography = repeat('A made-up biography for this test. ', 30),
      languages = array['Hindi', 'English'], years_experience = 9 where partner_id = '${a.doctor}';
    insert into public.doctor_conditions (partner_id, condition_slug, position)
    values ('${a.doctor}', 'diabetes', 1);
    insert into public.doctor_experience (partner_id, position, role, place, start_year)
    values ('${a.doctor}', 1, 'Consultant', 'Test Hospital', 2016);`);
  full = listing(a.doctor);
  minimal = listing(b.doctor);
});
test.afterAll(async () => {
  localSql("update public.app_settings set int_value = 0 where key = 'clinic_booking_open';");
  await deleteTestUsers();
  purgeTestUsers();
});

const axe = async (page: Page) =>
  (
    await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()
  ).violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => v.id);
const tabs = (page: Page) => page.getByRole("navigation", { name: "On this page" });

test("the public facts are in the server's HTML, with title, description and canonical", async ({
  request,
}) => {
  const html = await (await request.get(`/doctors/${full}`)).text();
  for (const fact of ["Dr Race dpfull", "BP0A-dpfull-D", "Diabetes", "Test Hospital"])
    expect(html).toContain(fact);
  expect(html).toMatch(/<title>Dr Race dpfull, General physician in Bhopal/);
  expect(html).toMatch(/<meta name="description" content="[^"]*Dr Race dpfull/);
  expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]*/doctors/${full}"`));
  // Nothing private: owner email, file paths, the clinic's or the doctor's own phone.
  expect(html).not.toMatch(/bp0a\.dpfull\.|bp0a\.pdf|9811100009/);
});

test("all sections, tabs that follow the page, and the way into booking", async ({ page }) => {
  await page.goto(`/doctors/${full}`);
  await expect(tabs(page).getByRole("link")).toHaveText(["About", "Clinic", "Education", "FAQs"]);
  const more = page.getByRole("button", { name: "Read more" });
  await more.click();
  await expect(page.getByRole("button", { name: "Read less" })).toBeVisible();
  await tabs(page).getByRole("link", { name: "Education" }).click();
  await expect(tabs(page).getByRole("link", { name: "Education" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  // The heading is below the sticky header and tabs, not under them.
  const heading = await page
    .getByRole("heading", { name: "Education and experience" })
    .boundingBox();
  const bar = await tabs(page).boundingBox();
  expect(heading!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  const similar = page.getByRole("region", { name: "Similar doctors in Bhopal" });
  await expect(similar.getByRole("link", { name: /^View profile/ }).first()).toBeVisible();
  // Not built until task 4: no save, no reviews.
  await expect(page.locator("main").getByText(/reviews|save doctor/i)).toHaveCount(0);
  await expect(page.locator("main").getByRole("button", { name: "Choose a time" })).toBeVisible();
});

test("a doctor with little data: no empty section and no tab for it", async ({ page }) => {
  await page.goto(`/doctors/${minimal}`);
  await expect(tabs(page).getByRole("link")).toHaveText(["Clinic", "FAQs"]);
  await expect(page.getByRole("heading", { name: /^About|Education/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Registration" })).toContainText("BP0A-dpmin-D");
});

test("phones: one bar with the fee and Book, and the menu holds location and language", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/doctors/${full}`);
  await expect(page.getByRole("button", { name: "Book visit", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Quick navigation" })).toBeHidden();
  await expect(page.getByRole("region", { name: "Similar doctors in Bhopal" })).toBeAttached();
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: "My Appointments" })).toBeVisible();
  await expect(menu.getByRole("button", { name: /Deliver to/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: "हिन्दी" })).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test("Hindi is Hindi, and no width scrolls sideways", async ({ page }) => {
  await page.goto(`/hi/doctors/${full}`);
  await expect(page.getByRole("heading", { name: "शिक्षा और अनुभव" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "डॉक्टर खोजें" })).toBeVisible();
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}`,
    ).toBe(true);
    expect(await axe(page), `${width}`).toEqual([]);
  }
});

test("not found and unavailable: say so, offer another doctor, and stay out of search", async ({
  page,
}) => {
  for (const [ref, title] of [
    ["not-a-reference", "We couldn't find this doctor"],
    ["DOC-ZZZZZZ", "This doctor isn't available right now"],
  ]) {
    await page.goto(`/doctors/${ref}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: "Find another doctor" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  }
});
