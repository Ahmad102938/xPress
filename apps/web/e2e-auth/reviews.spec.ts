import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { asUser, mail, seed, TOMORROW, type Ids } from "./booking-fixture";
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
 * DP4 (docs/specs/doctor-dp4-saved-and-reviews.md §5): a review of a completed visit, HCQ's decision and the public view.
 * The clinic's Completed and HCQ's decision run in SQL. Public reads are cached for up to a minute, so the doctor's page
 * is first opened after the approval. LOCAL database only.
 */
test.describe.configure({ mode: "serial" });
let ids: Ids;
let visit = "";
const email = uniqueEmail("dreview");
const TEXT = "The doctor listened, explained each step and the wait was short.";
const review = (page: Page) => page.locator("#review");
const field = (column: string) =>
  localSql(`select ${column} from public.doctor_reviews where appointment_id = '${visit}'`).trim();

/** HCQ decides the current version, as the fixture's staff member. */
function decide(decision: "approve" | "reject", reason = "") {
  const [id, version] = field("id || ' ' || version").split(" ");
  localSql(`begin; ${asUser(mail("dreview", "staff"))}
    select public.admin_decide_review('${id}', ${version}, '${decision}', ${reason ? `'${reason}'` : "null"}); commit;`);
}
async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => ["critical", "serious"].includes(v.impact ?? ""))
      .map((v) => v.id),
  ).toEqual([]);
}
const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  ids = seed("dreview");
  localSql("update public.app_settings set int_value = 1 where key = 'clinic_booking_open';");
});
test.beforeEach(() => resetLimits());
test.afterAll(async () => {
  localSql("update public.app_settings set int_value = 0 where key = 'clinic_booking_open';");
  await deleteTestUsers();
  purgeTestUsers();
});

test("only a completed visit can be reviewed; the review waits for HCQ, is corrected, published, then deleted", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signUpWithEmail(page, email, "Reviewer Fullname");
  localSql(`begin; ${asUser(email)}
    select public.book_clinic_appointment((select pa.patient_profile_id from public.profile_access pa
        where pa.account_id = auth.uid() and pa.relationship = 'self'),
      '${ids.clinicRef}', '${ids.doctorRef}', ${TOMORROW("10:00")}, 50000); commit;`);
  visit = localSql(`select a.id from public.appointments a join auth.users u on u.id = a.booked_by
    where u.email = '${email}'`).trim();

  // Booked, not completed: nothing to review.
  await gotoReady(page, `/appointments/${visit}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(review(page)).toHaveCount(0);

  localSql(`update public.appointments set status = 'checked_in', status_changed_at = now() where id = '${visit}';
    update public.appointments set status = 'completed', status_changed_at = now() where id = '${visit}';`);
  await gotoReady(page, "/appointments?tab=past");
  await page.getByRole("link", { name: /Write a review/ }).click();
  await page.waitForURL(`**/appointments/${visit}#review`);
  await page.waitForLoadState("networkidle");
  await expect(review(page).getByText(/Do not write about your illness/)).toBeVisible();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await noSideScroll(page)).toBe(true);
    await axeClean(page);
    await review(page).screenshot({ path: `test-results/dp4-review-form-${width}.png` });
  }

  // A phone number is refused and the text stays.
  const text = review(page).getByRole("textbox");
  await text.fill(`${TEXT} Call 98765 43210`);
  await review(page).getByRole("button", { name: "Send to HCQ" }).click();
  await expect(review(page).getByRole("alert")).toContainText("Leave out phone numbers");
  expect(field("count(*)")).toBe("0");
  await text.fill(TEXT);
  await review(page).getByRole("button", { name: "Send to HCQ" }).click();
  await expect(review(page).getByText("HCQ is reading it")).toBeVisible();
  await expect(text).toHaveCount(0);
  expect(field("status")).toBe("pending");

  // Rejected with a reason: the patient reads it and sends a new text, which waits again.
  decide("reject", "Please leave out the waiting time.");
  await gotoReady(page, `/appointments/${visit}`);
  await expect(review(page).getByText("Please leave out the waiting time.")).toBeVisible();
  await axeClean(page);
  await review(page).getByRole("button", { name: "Edit and send again" }).click();
  await text.fill("The doctor listened and explained each step.");
  await review(page).getByRole("button", { name: "Send to HCQ" }).click();
  await expect(review(page).getByText("HCQ is reading it")).toBeVisible();
  expect(field("status")).toBe("pending");

  // Published: first name, month, "Verified visit" and the text; never the full name, the visit or a score.
  decide("approve");
  await gotoReady(page, `/hi/appointments/${visit}`);
  await axeClean(page);
  await page.context().clearCookies({ name: "NEXT_LOCALE" }); // a /hi page keeps later pages in Hindi
  await gotoReady(page, `/doctors/${ids.doctorRef}`);
  const section = page.locator("section#reviews");
  await expect(section.getByText("The doctor listened and explained each step.")).toBeVisible();
  await expect(section.getByText("Verified visit", { exact: true })).toBeVisible();
  await expect(section.getByText("Reviewer", { exact: true })).toBeVisible();
  const html = await page.content();
  const reference = localSql(
    `select reference from public.appointments where id = '${visit}'`,
  ).trim();
  for (const hidden of ["Reviewer Fullname", visit, reference, field("id")])
    expect(html).not.toContain(hidden);
  await expect(section.getByText(/out of 5|average/i)).toHaveCount(0);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await noSideScroll(page)).toBe(true);
    await axeClean(page);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/dp4-doctor-${width}.png`, fullPage: true });
  }

  // Deleting leaves the public page at once.
  await gotoReady(page, `/appointments/${visit}`);
  await review(page).getByRole("button", { name: "Delete review" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete review" }).click();
  await expect(page.getByText("Review deleted").first()).toBeVisible();
  expect(field("status || coalesce(body, '')")).toBe("deleted");
  await gotoReady(page, `/doctors/${ids.doctorRef}`);
  await expect(page.locator("section#reviews")).toHaveCount(0);
  await logOut(page, "Reviewer Fullname");
});

test("another account cannot see or review the visit", async ({ page }) => {
  await signUpWithEmail(page, uniqueEmail("dreview-other"), "Other Reader");
  await gotoReady(page, `/appointments/${visit}`);
  await expect(page.getByRole("heading", { name: "Appointment not found" })).toBeVisible();
  await expect(review(page)).toHaveCount(0);
});
