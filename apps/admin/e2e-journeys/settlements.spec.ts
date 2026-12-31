import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedInvitation,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * C8a (docs/specs/clinic-c8a-weekly-statements.md §6) against the LOCAL stack: a Super Admin issues a
 * finished week's statements, downloads the CSV and marks the clinic's statement settled. Synthetic data.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("settle.super");
const secondEmail = uniqueEmail("settle.second");
let week = "";

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const owner = seedApplicant("settle.clinic");
  const doctor = seedApplicant("settle.doctor");
  const patient = seedApplicant("settle.patient");
  week = localSql(
    `select (date_trunc('week', public.ist_today()::timestamp) - interval '21 days')::date`,
  );
  const clinicApp =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${owner}', 'clinic', 'submitted', now() - interval '40 days', 1, 'E2E Ledger Clinic', '+919800000077', '9 Test Street',
      'Bhopal', 'MP', '462001', '{"clinic_registration_number":"E2E-CL-88","owner_admin_name":"Test Admin","applicant_is_owner":true}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${clinicApp}'`,
  );
  const doctorApp =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at, type_details)
    values ('${doctor}', 'independent_doctor', 'approved', 'Dr E2E Ledger', now(), now(),
      '{"full_name":"Dr E2E Ledger","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 3311"}')
    returning id;`);
  localSql(
    `select public.partner_listing_ensure('${doctorApp}'); select public.partner_create_doctor_record('${doctorApp}');`,
  );
  localSql(`insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at, decided_at)
    select c.id, d.id, 'active', 'clinic', '${owner}', '${doctor}', now(), now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 45000, '${doctor}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';
    with p as (insert into public.patient_profiles (full_name) values ('E2E Ledger Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patient}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id, status)
    select 'APT-E2ELEDGR', pa.patient_profile_id, '${patient}', 'E2E Ledger Patient', l.doctor_id, l.clinic_id, l.id,
      ('${week}'::date + 1 + time '10:00') at time zone 'Asia/Kolkata', ('${week}'::date + 1 + time '10:30') at time zone 'Asia/Kolkata',
      45000, f.id, 'completed'
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id join public.profile_access pa on pa.account_id = '${patient}'
    where d.application_id = '${doctorApp}';`);
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

async function welcome(page: Page, email: string, name: string) {
  await staffSignIn(page, email);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
}
async function axeClean(page: Page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    r.violations.filter((v) => ["critical", "serious"].includes(v.impact ?? "")).map((v) => v.id),
  ).toEqual([]);
}

test("C8a: issue a week's statements, download the CSV, mark one settled", async ({ browser }) => {
  bootstrap(superEmail);
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  await staffSignIn(page, superEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Finance Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Finance Lead" })).toBeVisible();

  await page.getByRole("link", { name: "Settlements" }).click();
  await page.goto(`/settlements?week=${week}`);
  await expect(page.getByRole("heading", { level: 1, name: "Settlements" })).toBeVisible();
  const row = page.getByRole("row", { name: /E2E Ledger Clinic/ });
  await expect(row).toContainText("₹450.00");
  await expect(row).toContainText("₹45.00");
  await expect(row).toContainText("Not issued");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => v.id),
  ).toEqual([]);

  await page.getByRole("button", { name: "Issue statements" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Issue statements", exact: true }).click();
  await expect(dialog).toBeHidden();

  const csv = await page.request.get(`/settlements/export?week=${week}`);
  expect(csv.status()).toBe(200);
  const body = await csv.text();
  expect(body).toContain(`"E2E Ledger Clinic"`);
  expect(body).toContain(`"450.00"`);
  expect(body).not.toContain("E2E Ledger Patient");

  const settledRow = page.getByRole("row", { name: /E2E Ledger Clinic/ });
  await settledRow.getByLabel("Bank reference").fill("UTR E2E 4455");
  await settledRow.getByRole("button", { name: /^Mark settled/ }).click();
  await expect(settledRow).toContainText("UTR E2E 4455");
  await expect(settledRow).toContainText("Settled on");
  expect(
    localSql(`select status from public.settlement_statements s join public.partners p on p.id = s.partner_id
    where s.week_start = '${week}' and p.application_id is not null limit 1`),
  ).toBe("settled");
});

/** OF1 (docs/specs/offers-of1-discounts.md §4): HCQ repays offers; two people for every payment to a clinic. */
test("OF1: HCQ owes a clinic; one person records the payment and another confirms it", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  // The week before: the same clinic, one completed visit of ₹450 booked with ₹100 off.
  const earlier = localSql(`select '${week}'::date - 7`);
  localSql(`insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id, status)
    select 'APT-E2ELEDGS', patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
      starts_at - interval '7 days', ends_at - interval '7 days', fee_paise, fee_id, status
    from public.appointments where reference = 'APT-E2ELEDGR';
    with o as (insert into public.offers (reference, state, name, title_en, title_hi, kind, amount_paise, starts_at, ends_at,
        max_uses, max_uses_per_account, budget_paise, clinic_budget_paise, created_by, activated_at)
      values ('OFR-E2ELDG', 'active', 'E2E offer', 'E2E 100 off', 'E2E 100 off', 'automatic', 10000, now() - interval '40 days',
        now() + interval '9 days', 100, 5, 1000000, 500000, gen_random_uuid(), now()) returning id)
    insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise)
    select a.id, o.id, a.booked_by, 10000 from public.appointments a, o where a.reference = 'APT-E2ELEDGS'`);
  const wide = { viewport: { width: 1280, height: 900 } };
  const first = await (await browser.newContext(wide)).newPage();
  await staffSignIn(first, superEmail);
  await expect(first.getByRole("heading", { name: "Hello, Finance Lead" })).toBeVisible();
  await first.goto(`/settlements?week=${earlier}`);
  const row = (p: Page) => p.getByRole("row", { name: /E2E Ledger Clinic/ });
  await expect(row(first)).toContainText("₹55.00");
  await expect(row(first)).toContainText("HCQ pays the clinic");
  await first.getByRole("button", { name: "Issue statements" }).click();
  await first
    .getByRole("alertdialog")
    .getByRole("button", { name: "Issue statements", exact: true })
    .click();
  await row(first).getByLabel("Bank reference").fill("UTR E2E 5500");
  await row(first)
    .getByRole("button", { name: /^Record payment/ })
    .click();
  await expect(row(first)).toContainText("A different Super Admin must confirm it.");
  await expect(row(first).getByRole("button", { name: /^Confirm payment/ })).toHaveCount(0);
  await axeClean(first);
  await first.screenshot({ path: "test-results/of1-admin-settlements-1280.png", fullPage: true });

  seedInvitation(secondEmail, "super_admin");
  const second = await (await browser.newContext(wide)).newPage();
  await welcome(second, secondEmail, "Second Person");
  await second.goto(`/settlements?week=${earlier}`);
  await row(second)
    .getByRole("button", { name: /^Confirm payment/ })
    .click();
  const dialog = second.getByRole("alertdialog");
  await expect(dialog).toContainText("₹55.00");
  await expect(dialog).toContainText("UTR E2E 5500");
  await dialog.getByRole("button", { name: "Confirm payment", exact: true }).click();
  await expect(row(second)).toContainText("Settled on");

  // The visits behind it: no patient, and a correction for the next statement.
  await row(second)
    .getByRole("link", { name: /^Visits and corrections/ })
    .click();
  await expect(second.getByText(/APT-E2ELEDGS/).first()).toBeVisible();
  await expect(second.getByText("E2E Ledger Patient")).toHaveCount(0);
  await second.locator("summary", { hasText: "Add correction" }).click();
  await second.getByRole("radio", { name: "HCQ gets more" }).check();
  await second.getByLabel("Amount (₹)").fill("100");
  await second.getByLabel("Reason", { exact: true }).fill("The patient did not come that day.");
  await second.getByRole("button", { name: "Add correction", exact: true }).click();
  await expect(second.getByText(/₹100\.00 to HCQ: The patient did not come/)).toBeVisible();
  await axeClean(second);
  await second.setViewportSize({ width: 360, height: 800 });
  expect(
    await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
});
