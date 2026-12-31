import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * DP4 (docs/specs/doctor-dp4-saved-and-reviews.md §6) against the LOCAL stack: HCQ approves and rejects patient reviews and
 * answers a doctor's report; every decision is in the audit log without the text. Synthetic data only.
 */
test.describe.configure({ mode: "serial" });
const superEmail = uniqueEmail("reviews.super");
const GOOD = "The doctor explained every step and the wait was short.";
const BAD = "This text names a test result and should not be public.";
let page: Page;

/** A review of its own completed visit. */
function seedReview(patient: string, link: string, n: number, body: string): string {
  return localSql(`with a as (insert into public.appointments (reference, patient_profile_id, booked_by, patient_name,
        patient_phone, doctor_id, clinic_id, link_id, starts_at, ends_at, fee_paise, fee_id)
      select 'APT-E2EREV2${n + 1}', pa.patient_profile_id, '${patient}', 'E2E Secret Surname', '+919000000077', l.doctor_id,
        l.clinic_id, l.id, now() - interval '${n + 1} hours', now() - interval '${n + 1} hours' + interval '30 minutes', 50000, f.id
      from public.clinic_doctor_links l join public.doctor_fees f on f.link_id = l.id
      join public.profile_access pa on pa.account_id = '${patient}' where l.id = '${link}' returning id, doctor_id)
    insert into public.doctor_reviews (appointment_id, account_id, doctor_id, body)
    select id, '${patient}', doctor_id, '${body}' from a returning id`);
}

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const [clinicOwner, doctorOwner, patient] = ["rev.clinic", "rev.doctor", "rev.patient"].map(
    seedApplicant,
  ) as [string, string, string];
  const app = (owner: string, type: string, name: string, details: string) => {
    const id =
      localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
        business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
      values ('${owner}', '${type}', 'submitted', now() - interval '3 days', 1, '${name}', '+919800000077', '12 Test Street',
        'Bhopal', 'MP', '462001', '${details}') returning id`);
    localSql(
      `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${id}'`,
    );
    return localSql(`select id from public.partners where application_id = '${id}'`);
  };
  const clinic = app(
    clinicOwner,
    "clinic",
    "E2E Review Clinic",
    '{"clinic_registration_number":"E2E-RV-1","owner_admin_name":"Test Admin","applicant_is_owner":true}',
  );
  const doctor = app(
    doctorOwner,
    "independent_doctor",
    "E2E Review Doctor",
    '{"full_name":"Dr E2E Reviewed","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"E2E-RV-2","state_medical_council":"MP","consult_mode":"at_clinic"}',
  );
  const link =
    localSql(`insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
      values ('${clinic}', '${doctor}', 'pending_hcq', 'clinic', '${clinicOwner}', '${doctorOwner}', now()) returning id`);
  localSql(`update public.clinic_doctor_links set state = 'active', decided_at = now() where id = '${link}';
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by) values ('${doctor}', '${link}', 50000, '${doctorOwner}');
    with p as (insert into public.patient_profiles (full_name) values ('E2E Secret Surname') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patient}', id, 'self' from p;`);
  seedReview(patient, link, 1, GOOD);
  seedReview(patient, link, 2, BAD);
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

const item = (text: string) => page.getByRole("listitem").filter({ hasText: text });
async function confirm(text: string, trigger: RegExp, label: string, reason?: string) {
  await item(text).getByRole("button", { name: trigger }).click();
  const dialog = page.getByRole("alertdialog");
  if (reason) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}
async function axeClean() {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => ["critical", "serious"].includes(v.impact ?? ""))
      .map((v) => v.id),
  ).toEqual([]);
}

test("DP4: HCQ approves one review, rejects another, and answers a report", async ({ browser }) => {
  test.setTimeout(120_000);
  bootstrap(superEmail);
  page = await (await browser.newContext()).newPage();
  await staffSignIn(page, superEmail);
  await page.getByLabel("Your name").fill("Review Tester");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await page.getByRole("link", { name: "Reviews" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Patient reviews" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Waiting \(2\)/ })).toBeVisible();
  // Only what the public would see: never the patient's full name or phone.
  await expect(page.getByText(/Secret Surname|9000000077/)).toHaveCount(0);
  await axeClean();
  await page.screenshot({ path: "test-results/dp4-admin-reviews-1280.png", fullPage: true });

  await confirm(GOOD, /^Approve/, "Approve");
  await expect(item(GOOD)).toHaveCount(0);
  await confirm(BAD, /^Reject/, "Reject", "Please leave out the test result.");
  await expect(page.getByText("No reviews are waiting.")).toBeVisible();

  // The doctor reports the published one (simulated): HCQ keeps it.
  localSql(`update public.doctor_reviews set report_state = 'open', report_code = 'untrue', reported_at = now(),
    version = version + 1 where status = 'approved'`);
  await page.goto("/alerts");
  await page.getByRole("link", { name: /Review reported by the doctor/ }).click();
  await page.waitForURL("**/reviews?tab=reported");
  await expect(page.getByText(/Reported .*: untrue/)).toBeVisible();
  await axeClean();
  await confirm(GOOD, /^Keep/, "Keep it published");
  await expect(page.getByText("No reviews are reported.")).toBeVisible();
  await page.goto("/reviews?tab=approved");
  await expect(page.getByText("The doctor reported this. HCQ kept it.")).toBeVisible();
  await page.goto("/reviews?tab=rejected");
  await expect(page.getByText(/Please leave out the test result/)).toBeVisible();

  const audit =
    localSql(`select string_agg(action, ',' order by action), bool_or(metadata::text ~ 'explained|test result')
    from public.audit_log where action in ('review.approved', 'review.rejected', 'review.report_kept')
      and actor_id = (select id from auth.users where email = '${superEmail}')`);
  expect(audit).toBe("review.approved,review.rejected,review.report_kept|f");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/reviews?tab=approved");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await axeClean();
  await page.screenshot({ path: "test-results/dp4-admin-reviews-360.png", fullPage: true });
});
