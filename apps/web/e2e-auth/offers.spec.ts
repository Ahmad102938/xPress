import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seed, type Ids } from "./booking-fixture";
import { deleteTestUsers, panel, resetLimits, signUpInPanel, uniqueEmail } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * OF1 (docs/specs/offers-of1-discounts.md): offers on Home and the doctor page, codes at the check step, and the reduced
 * price on the confirmation, in My appointments and after a move. Synthetic offers, LOCAL database only.
 */
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 10_000 });
const TAGS = ["offer", "ostop"] as const;
type Tag = (typeof TAGS)[number];
const ids = {} as Record<Tag, Ids>;
const doctorPage = {} as Record<Tag, string>;

const offer = (ref: string, title: string, paise: number, clinic: string, code: string | null) =>
  localSql(`insert into public.offers (reference, state, name, title_en, title_hi, line_en, line_hi, kind, code, amount_paise,
      starts_at, ends_at, max_uses, max_uses_per_account, budget_paise, clinic_budget_paise, clinics, on_site, created_by, activated_at)
    values ('${ref}', 'active', 'E2E ${title}', '${title}', '${title} (hi)', 'Sample offer for tests', 'Sample offer for tests',
      '${code ? "code" : "automatic"}', ${code ? `'${code}'` : "null"}, ${paise}, now() - interval '1 day', now() + interval '9 days',
      100, 5, 1000000, 500000, array['${clinic}']::uuid[], true, gen_random_uuid(), now())`);

test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  for (const tag of TAGS) {
    ids[tag] = seed(tag);
    doctorPage[tag] = `/doctors/${ids[tag].doctorRef}`;
    localSql(
      `update public.clinic_profiles set accepts_offers = true where partner_id = '${ids[tag].clinic}'`,
    );
  }
  offer("OFR-E2EAAA", "E2E 100 off", 10000, ids.offer.clinic, null);
  offer("OFR-E2EBBB", "E2E 150 off", 15000, ids.offer.clinic, "E2EBIG");
  offer("OFR-E2ECCC", "E2E 50 off", 5000, ids.offer.clinic, "E2ESMALL");
  offer("OFR-E2EDDD", "E2E stop 100", 10000, ids.ostop.clinic, null);
  localSql(
    "update public.app_settings set int_value = 1 where key in ('clinic_booking_open', 'offers_open');",
  );
});
test.afterAll(async () => {
  localSql(
    "update public.app_settings set int_value = 0 where key in ('clinic_booking_open', 'offers_open');",
  );
  await deleteTestUsers();
  purgeTestUsers();
});

const axe = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/of1-web-${name}.png`, fullPage: true });
/** The amount to pay is the same everywhere it is shown (the check step and the summary beside it). */
const expectToPay = async (page: Page, amount: string) =>
  expect(async () => {
    const shown = await page
      .getByRole("main")
      .locator('dl:visible div:has(> dt:text-is("Pay at the clinic")) > dd')
      .allTextContents();
    expect(new Set(shown)).toEqual(new Set([amount]));
  }).toPass({ timeout: 7000 });

/** From the doctor's page to the check step, signing up on the way. */
async function toCheck(page: Page, tag: Tag, name: string) {
  await resetLimits();
  await page.goto(doctorPage[tag]);
  await page.waitForLoadState("networkidle");
  const booking = page.getByRole("region", { name: "Book a visit" });
  await booking.locator('input[name="day"]').nth(1).check({ force: true });
  await booking.getByRole("radio", { name: /^10:00\sAM$/ }).check({ force: true });
  await booking.getByRole("button", { name: /^Book .*10:00\sAM$/ }).click();
  await expect(panel(page)).toBeVisible();
  await signUpInPanel(page, uniqueEmail(tag), name);
  await page.waitForURL(/\/book\/CLN-\w+\/DOC-\w+\?date=[\d-]+&time=10%3A00$/);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/^Held for you until/)).toBeVisible();
}

test("Home and the doctor page name the offers, with their conditions and no pressure", async ({
  page,
}) => {
  // Read through a one-minute cache that an earlier spec may have filled.
  await expect(async () => {
    await page.goto("/");
    await expect(page.getByTestId("home-offers")).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 90_000 });
  const home = page.getByTestId("home-offers");
  await expect(home.getByRole("heading", { name: "E2E 150 off" })).toBeVisible();
  await expect(home.getByRole("button", { name: "Copy code E2EBIG" })).toBeVisible();
  await expect(home.getByText(/^Until \w/).first()).toBeVisible();
  await expect(home.getByText(/HCQ/)).toHaveCount(0);
  await expect(home.getByText(/hurry|only \d+ left|ends in/i)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await home.screenshot({ path: "test-results/of1-web-home-1280.png" });

  await page.goto(doctorPage.offer);
  await page.waitForLoadState("networkidle");
  const booking = page.getByRole("region", { name: "Book a visit" });
  await expect(booking.getByText(/^E2E \d+ off/)).toHaveCount(1);
  await expect(booking.getByText(/₹500/).first()).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.locator("#clinics").getByText(/^E2E \d+ off/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, "doctor-360");
  await page.goto("/hi");
  await expect(page.getByRole("heading", { name: "E2E 150 off (hi)" })).toBeVisible();
});

test("automatic offer, codes, booking, My appointments and a move all show one price", async ({
  page,
}) => {
  await toCheck(page, "offer", "Offer Patient");
  const main = page.getByRole("main");
  await expect(main.getByText("You save ₹100 on this visit.")).toBeVisible();
  await expect(main.getByText("We check the offer again when you confirm.")).toHaveCount(0);
  await expectToPay(page, "₹400");

  // A code nobody has, one worth less, then the better one.
  const apply = async (code: string) => {
    await main.getByLabel("Offer code").fill(code);
    await main.getByRole("button", { name: "Apply", exact: true }).click();
  };
  await main.getByRole("button", { name: "Have a code?" }).click();
  await expect(main.getByLabel("Offer code")).toBeFocused();
  await apply("nothere");
  await expect(main.getByText("This code does not work for this visit.")).toBeVisible();
  await expectToPay(page, "₹400");
  await apply("e2esmall");
  await expect(main.getByText(/takes more off, so we kept it/)).toBeVisible();
  await expectToPay(page, "₹400");
  expect(await axe(page)).toEqual([]);
  await main.getByRole("button", { name: /^Use ?: ?E2EBIG$/ }).click();
  await expect(main.getByText("Code E2EBIG applied. You save ₹150 on this visit.")).toBeVisible();
  await expectToPay(page, "₹350");
  await shot(page, "check-1280");
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await axe(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await shot(page, "check-360");
  await page.setViewportSize({ width: 1280, height: 900 });

  // Taken off, the automatic offer is back; then the code again.
  await main.getByRole("button", { name: /^Remove ?: ?E2EBIG$/ }).click();
  await expectToPay(page, "₹400");
  if (await main.getByRole("button", { name: "Have a code?" }).isVisible())
    await main.getByRole("button", { name: "Have a code?" }).click();
  await apply("E2EBIG");
  await expectToPay(page, "₹350");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your visit is booked" })).toBeVisible();
  await expect(main.getByText("Pay ₹350 at the clinic", { exact: true })).toBeVisible();
  await expect(main.getByText("−₹150")).toBeVisible();
  await shot(page, "booked-1280");
  const uses = () =>
    localSql(`select a.status || ':' || o.reference || ':' || u.discount_paise from public.offer_uses u
      join public.appointments a on a.id = u.appointment_id join public.offers o on o.id = u.offer_id
      where a.doctor_id = '${ids.offer.doctor}' order by a.created_at`)
      .trim()
      .split("\n");
  expect(uses()).toEqual(["confirmed:OFR-E2EBBB:15000"]);

  await page.goto("/appointments");
  await expect(main.getByText("Pay ₹350 at the clinic (fee ₹500, offer −₹150)")).toBeVisible();
  await shot(page, "list-1280");
  await main.getByRole("link", { name: /^View details/ }).click();
  await main.getByRole("link", { name: /^Change time/ }).click();
  await page.waitForURL(/change=/);
  // A move keeps the discount, offers no code, and works while offers are off.
  localSql("update public.app_settings set int_value = 0 where key = 'offers_open';");
  await main.locator('input[name="day"]:visible').nth(1).check({ force: true });
  await main.getByRole("radio", { name: /^10:30\sAM$/ }).check({ force: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expectToPay(page, "₹350");
  await expect(main.getByRole("button", { name: "Have a code?" })).toHaveCount(0);
  await page.getByRole("button", { name: "Move my visit" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Your visit has been moved" }),
  ).toBeVisible();
  await expect(main.getByText("Pay ₹350 at the clinic", { exact: true })).toBeVisible();
  expect(uses()).toEqual(["cancelled:OFR-E2EBBB:15000", "confirmed:OFR-E2EBBB:15000"]);

  await main.getByRole("link", { name: "Change the time or cancel" }).click();
  await expectToPay(page, "₹350");
  expect(await axe(page)).toEqual([]);
  await shot(page, "visit-1280");
  localSql("update public.app_settings set int_value = 1 where key = 'offers_open';");
});

test("an offer stopped before confirming books nothing at another price", async ({ page }) => {
  await toCheck(page, "ostop", "Stopped Offer");
  await expectToPay(page, "₹400");
  localSql(
    "update public.offers set state = 'paused', version = version + 1 where reference = 'OFR-E2EDDD'",
  );
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The offer has changed." })).toBeVisible();
  const count = () =>
    localSql(
      `select count(*) from public.appointments where doctor_id = '${ids.ostop.doctor}'`,
    ).trim();
  expect(count()).toBe("0");
  await page.getByRole("button", { name: "Confirm at ₹500" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your visit is booked" })).toBeVisible();
  await expect(
    page.getByRole("main").getByText("Pay ₹500 at the clinic", { exact: true }),
  ).toBeVisible();
  expect(count()).toBe("1");
});
