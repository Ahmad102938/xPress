import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { asUser, mail, seed, selfProfile, TOMORROW, type Ids } from "./booking-fixture";
import { deleteTestUsers, panel, resetLimits, signUpInPanel, uniqueEmail } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * DP3 (docs/specs/doctor-dp3-booking-on-page.md): booking from a doctor's page. Each case has its own clinic and doctor,
 * seeded before any visit because directory reads are cached for a minute. LOCAL database only.
 */
test.describe.configure({ mode: "serial" });
const TAGS = ["dbook", "dtaken", "dhold", "dsusp", "dphone"] as const;
type Tag = (typeof TAGS)[number];
const ids = {} as Record<Tag, Ids>;
const page$ = {} as Record<Tag, string>;

test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  for (const tag of TAGS) {
    ids[tag] = seed(tag);
    page$[tag] = `/doctors/${localSql(`select l.reference from public.partner_listings l
      join public.partners p on p.application_id = l.application_id where p.id = '${ids[tag].doctor}'`).trim()}`;
  }
  localSql("update public.app_settings set int_value = 1 where key = 'clinic_booking_open';");
});
test.afterAll(async () => {
  localSql("update public.app_settings set int_value = 0 where key = 'clinic_booking_open';");
  await deleteTestUsers();
  purgeTestUsers();
});

const booking = (page: Page) => page.getByRole("region", { name: "Book a visit" });
/** Tomorrow at 10:00 AM on the doctor's page: the second day in the strip. */
async function chooseTomorrowTen(page: Page, scope = booking(page)) {
  await page.waitForLoadState("networkidle");
  await scope.locator('input[name="day"]').nth(1).check({ force: true });
  await scope.getByRole("radio", { name: /^10:00\sAM$/ }).check({ force: true });
}
/** Another patient (p1 of the same fixture) books tomorrow 10:00 directly; returns the error, if any. */
function otherBooks(tag: Tag): string | null {
  try {
    localSql(`begin; ${asUser(mail(tag, "p1"))}
      select public.book_clinic_appointment('${selfProfile(mail(tag, "p1"))}', '${ids[tag].clinicRef}',
        '${ids[tag].doctorRef}', ${TOMORROW("10:00")}, 50000); commit;`);
    return null;
  } catch (e) {
    return /slot_taken/.test(String(e)) ? "slot_taken" : String(e);
  }
}
/** From the doctor's page to step 3, signing up on the way. */
async function toReview(page: Page, tag: Tag, name: string) {
  await resetLimits();
  await page.goto(page$[tag]);
  await chooseTomorrowTen(page);
  await booking(page)
    .getByRole("button", { name: /^Book \w{3} \d{1,2} \w{3}, 10:00\sAM$/ })
    .click();
  await expect(panel(page)).toBeVisible();
  await signUpInPanel(page, uniqueEmail(tag), name);
  await page.waitForURL(/\/book\/CLN-\w+\/DOC-\w+\?date=[\d-]+&time=10%3A00$/);
  await expect(page.getByRole("radio", { name: `${name} (you)` })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/^Held for you until \d{1,2}:\d{2}\s[AP]M/)).toBeVisible();
}

test("signed out: Book opens sign-in, comes back to the same time, books it, and it is in My appointments", async ({
  page,
}) => {
  await toReview(page, "dbook", "Same Slot");
  const main = page.getByRole("main");
  await expect(main.getByText(/patient's name and phone number/)).toBeVisible();
  await expect(main.getByText("Pay at the clinic. Nothing is charged now.")).toBeVisible();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your visit is booked" })).toBeVisible();
  await expect(main.getByText(/^APT-[A-Z2-9]{8}$/)).toBeVisible();
  await expect(main.getByRole("link", { name: /directions/i })).toBeVisible();
  // Nothing was sent, so nothing says so.
  await expect(main.getByText(/\b(sms|email|message) (was )?sent|we (have )?sent/i)).toHaveCount(0);
  // Booked at the chosen time, and the hold is gone.
  expect(
    localSql(`select (select count(*) from public.appointments where doctor_id = '${ids.dbook.doctor}'
      and starts_at = ${TOMORROW("10:00")} and status = 'confirmed') || '/' ||
      (select count(*) from public.slot_holds where doctor_id = '${ids.dbook.doctor}')`).trim(),
  ).toBe("1/0");
  await page.goto("/appointments");
  await expect(main.getByText("Dr Race dbook").first()).toBeVisible();
});

test("taken while choosing: says so, keeps the day, offers fresh times and chooses none", async ({
  page,
}) => {
  await page.goto(page$.dtaken);
  await chooseTomorrowTen(page);
  expect(otherBooks("dtaken")).toBeNull();
  await booking(page)
    .getByRole("button", { name: /^Book / })
    .click();
  await expect(booking(page).getByRole("alert")).toContainText(
    /10:00\sAM was just taken\. Choose another time\./,
  );
  await expect(booking(page).locator('input[name="day"]').nth(1)).toBeChecked();
  await expect(booking(page).getByRole("radio", { name: /^10:00\sAM$/ })).toHaveCount(0);
  await expect(booking(page).locator('input[name="time"]:checked')).toHaveCount(0);
  await expect(booking(page).getByText("Online consult")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test("a hold keeps the time from others; once it ends, the time can go to someone else", async ({
  page,
}) => {
  await toReview(page, "dhold", "Slow Patient");
  expect(otherBooks("dhold")).toBe("slot_taken");
  localSql(`update public.slot_holds set created_at = now() - interval '10 minutes',
    expires_at = now() - interval '1 second' where doctor_id = '${ids.dhold.doctor}'`);
  expect(otherBooks("dhold")).toBeNull();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "That time was just taken." }),
  ).toBeVisible();
  expect(
    localSql(`select count(*) from public.appointments where doctor_id = '${ids.dhold.doctor}'
      and status = 'confirmed'`).trim(),
  ).toBe("1");
});

test("a doctor suspended between choosing and confirming cannot be booked", async ({ page }) => {
  await toReview(page, "dsusp", "Late Patient");
  localSql(`update public.partner_applications set status = 'suspended'
    where id = (select application_id from public.partners where id = '${ids.dsusp.doctor}')`);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(
    page.getByRole("main").getByText(/no longer available|not taking bookings right now/),
  ).toBeVisible();
  expect(
    localSql(
      `select count(*) from public.appointments where doctor_id = '${ids.dsusp.doctor}'`,
    ).trim(),
  ).toBe("0");
});

test("phones: the sheet has the same picker, no serious axe findings, and gives the focus back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(page$.dphone);
  await page.waitForLoadState("networkidle");
  const opener = page.getByRole("button", { name: "Book visit", exact: true });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Book a visit" });
  await chooseTomorrowTen(page, sheet);
  await expect(sheet.getByRole("button", { name: /^Book .*10:00\sAM$/ })).toBeInViewport();
  const found = await new AxeBuilder({ page })
    .include('[role="dialog"][data-state="open"]')
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(found.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual(
    [],
  );
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();

  // Signed out: the sheet gives way to the sign-in drawer, and the time is kept.
  await opener.click();
  await sheet.getByRole("button", { name: /^Book .*10:00\sAM$/ }).click();
  await expect(sheet).toHaveCount(0);
  await resetLimits();
  await signUpInPanel(page, uniqueEmail("dphone"), "Phone Sheet");
  await page.waitForURL(/\/book\/CLN-\w+\/DOC-\w+\?date=[\d-]+&time=10%3A00$/);
  await expect(page.getByRole("radio", { name: "Phone Sheet (you)" })).toBeChecked();
});
