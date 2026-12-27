import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { asUser, seed, TOMORROW, type Ids } from "./booking-fixture";
import {
  deleteTestUsers,
  gotoReady,
  logOut,
  resetLimits,
  signUpWithEmail,
  uniqueEmail,
} from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * PA1 (docs/specs/patient-appointment-detail.md §9): the patient's appointment page, its timeline and directions.
 * Visits are booked in SQL as the signed-up patient (book_clinic_appointment writes the "booked" history); the
 * clinic's check-in is simulated as postgres. LOCAL database only (localSql guards it).
 */

test.describe.configure({ mode: "serial" });

let ids: Ids;
const setOpen = (on: boolean) =>
  localSql(
    `update public.app_settings set int_value = ${on ? 1 : 0} where key = 'clinic_booking_open';`,
  );
const selfProfileOf = (email: string) =>
  localSql(`select pa.patient_profile_id from public.profile_access pa join auth.users u on u.id = pa.account_id
    where u.email = '${email}' and pa.relationship = 'self'`).trim();
function book(email: string, time: string): string {
  localSql(`begin; ${asUser(email)}
    select public.book_clinic_appointment('${selfProfileOf(email)}', '${ids.clinicRef}', '${ids.doctorRef}', ${TOMORROW(time)}, 50000);
    commit;`);
  return localSql(`select a.id from public.appointments a join auth.users u on u.id = a.booked_by
    where u.email = '${email}' and a.starts_at = ${TOMORROW(time)} and a.status = 'confirmed'`).trim();
}

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => v.id),
  ).toEqual([]);
}

test.beforeAll(() => {
  purgeTestUsers();
  setOpen(true);
  ids = seed("pa1");
});

test.afterAll(async () => {
  setOpen(false);
  await deleteTestUsers();
  purgeTestUsers();
});

test("PA1: home directions go to Google Maps; the page shows the visit, its timeline, and cancels", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await resetLimits();
  const email = uniqueEmail("pa1-own");
  await signUpWithEmail(page, email, "Detail Patient");
  const id = book(email, "10:00");
  expect(id).toMatch(/^[0-9a-f-]{36}$/);

  // Home "Up next": Get directions opens Google Maps in a new tab, by the clinic's address.
  await gotoReady(page, "/");
  const directions = page.getByRole("link", { name: /Get directions/ }).first();
  await expect(directions).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/,
  );
  await expect(directions).toHaveAttribute("target", "_blank");
  const upNext = page.locator("section[aria-labelledby='home-up-next']");
  await upNext.screenshot({ path: "test-results/pa1-upnext-1280.png" });
  await page.setViewportSize({ width: 360, height: 800 });
  await upNext.screenshot({ path: "test-results/pa1-upnext-360.png" });
  await page.setViewportSize({ width: 1280, height: 800 });

  // My appointments: the card opens the page.
  await gotoReady(page, "/appointments");
  await page.screenshot({ path: "test-results/pa1-list-1280.png", fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await axeClean(page);
  await page.screenshot({ path: "test-results/pa1-list-360.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page
    .getByRole("link", { name: /View details/ })
    .first()
    .click();
  await page.waitForURL(`**/appointments/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(`BP0a pa1 Clinic`).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Doctor" }).getByText("Dr Race pa1")).toBeVisible();
  const timeline = page.getByRole("region", { name: "What happened" });
  await expect(timeline.getByText(/^Booked/)).toBeVisible();
  await expect(timeline.getByText("Arrive at the clinic")).toBeVisible();
  await expect(page.getByRole("link", { name: /Get directions/ })).toHaveAttribute(
    "href",
    /google\.com\/maps\/dir/,
  );
  await axeClean(page);

  // Cancel from the page: the status and the timeline update.
  await page.getByRole("button", { name: /Cancel visit/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel visit" }).click();
  await expect(timeline.getByText("Cancelled from a patient account")).toBeVisible();
  await expect(page.getByRole("link", { name: /Get directions/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Cancel visit/ })).toHaveCount(0);
});

test("PA1: an arrival shows on the timeline; phone and desktop layouts pass axe; Hindi renders", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await resetLimits();
  const email = uniqueEmail("pa1-arrive");
  await signUpWithEmail(page, email, "Arrival Patient");
  const id = book(email, "11:00");
  // The clinic checks the patient in (simulated as postgres, with the same history row the real action writes).
  localSql(`update public.appointments set status = 'checked_in', status_changed_at = now() where id = '${id}';
    insert into public.audit_log (action, subject_type, subject_id, metadata)
    values ('appointment.checked_in', 'appointment', '${id}', '{"side":"clinic"}');`);

  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoReady(page, `/appointments/${id}`);
    const timeline = page.getByRole("region", { name: "What happened" });
    await expect(timeline.getByText("Arrived at the clinic")).toBeVisible();
    await expect(timeline.getByText("Visit with the doctor")).toBeVisible();
    await expect(timeline.getByText("Arrive at the clinic")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await axeClean(page);
    await page.screenshot({ path: `test-results/pa1-detail-${width}.png`, fullPage: true });
  }

  await gotoReady(page, `/hi/appointments/${id}`);
  await expect(page.getByRole("region", { name: "क्या हुआ" }).getByText("क्लिनिक पहुँचे")).toBeVisible();
});

test("PA1: another account opening the page sees 'not found'", async ({ page }) => {
  await resetLimits();
  const owner = uniqueEmail("pa1-owner");
  await signUpWithEmail(page, owner, "Owner Patient");
  const id = book(owner, "11:30");
  await logOut(page, "Owner Patient");
  await signUpWithEmail(page, uniqueEmail("pa1-other"), "Other Patient");
  await gotoReady(page, `/appointments/${id}`);
  await expect(page.getByRole("heading", { name: "Appointment not found" })).toBeVisible();
});
