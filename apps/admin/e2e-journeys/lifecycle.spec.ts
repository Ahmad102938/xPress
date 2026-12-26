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
 * C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6) against the LOCAL stack: a Super Admin closes a
 * clinic with a booked visit; the visit shows under "Needs attention"; then reopens the clinic. Synthetic data.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("close.super");
let clinicId = "";
let doctorId = "";
let page: Page;

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const owner = seedApplicant("close.clinic");
  const doctor = seedApplicant("close.doctor");
  const patient = seedApplicant("close.patient");
  const admin = seedApplicant("close.admin");
  const clinicApp =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${owner}', 'clinic', 'submitted', now() - interval '40 days', 1, 'E2E Closing Clinic', '+919800000066', '9 Test Street',
      'Bhopal', 'MP', '462001', '{"clinic_registration_number":"E2E-CL-99","owner_admin_name":"Test Admin","applicant_is_owner":true}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${clinicApp}'`,
  );
  const doctorApp =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at, type_details)
    values ('${doctor}', 'independent_doctor', 'approved', 'Dr E2E Closing', now(), now(),
      '{"full_name":"Dr E2E Closing","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 5511"}')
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
    with p as (insert into public.patient_profiles (full_name) values ('E2E Closing Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patient}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id, status)
    select 'APT-E2ECLOSE', pa.patient_profile_id, '${patient}', 'E2E Closing Patient', l.doctor_id, l.clinic_id, l.id,
      now() + interval '2 days', now() + interval '2 days 30 minutes', 45000, f.id, 'confirmed'
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id join public.profile_access pa on pa.account_id = '${patient}'
    where d.application_id = '${doctorApp}';`);
  clinicId = localSql(`select id from public.partners where application_id = '${clinicApp}'`);
  doctorId = localSql(`select id from public.partners where application_id = '${doctorApp}'`);
  // C10b: an active clinic admin who could take over the clinic.
  localSql(`insert into public.profiles (id, full_name) values ('${admin}', 'E2E Next Holder')
      on conflict (id) do update set full_name = excluded.full_name;
    insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
    select '${clinicId}', u.id, u.email, 'clinic_admin', 'active', '${owner}', now(), now() from auth.users u where u.id = '${admin}';`);
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("C10a: close a clinic with a booked visit, see it flagged, reopen", async ({ browser }) => {
  bootstrap(superEmail);
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await staffSignIn(page, superEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Clinic Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Clinic Lead" })).toBeVisible();

  await page.goto(`/clinics/${clinicId}`);
  const section = page.getByRole("region", { name: "Bookings and closure" });
  await expect(section).toContainText("Open");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => v.id),
  ).toEqual([]);

  await section.getByRole("button", { name: "Close clinic" }).click();
  let dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("The clinic asked HCQ to close it");
  await dialog.getByRole("button", { name: "Close clinic", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section).toContainText("Closed by HCQ: The clinic asked HCQ to close it");

  await page.goto("/clinics/appointments?show=attention");
  await expect(page.getByText("APT-E2ECLOSE")).toBeVisible();

  // Ways in (UX pass): the sidebar item, the Clinics tab, the clinic's own page and the dashboard card.
  await page.goto("/");
  const card = page.getByRole("region", { name: "Clinic appointments" });
  await expect(card.getByRole("link", { name: /Needs attention\s*\d/ })).toBeVisible();
  await card.getByRole("link", { name: "See all appointments" }).click();
  await page.waitForURL("**/clinics/appointments");
  const sideNav = page.getByRole("navigation", { name: "Admin sections" }).first();
  await expect(sideNav.getByRole("link", { name: "Appointments" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto("/clinics/links");
  await page
    .getByRole("navigation", { name: /clinic/i })
    .getByRole("link", { name: "Appointments" })
    .click();
  await page.waitForURL("**/clinics/appointments");
  await page.goto(`/clinics/${clinicId}`);
  await page.getByRole("link", { name: "See appointments" }).click();
  await page.waitForURL(`**/clinics/appointments?partner=${clinicId}`);
  await expect(page.getByText(/^Showing visits for /)).toBeVisible();
  await expect(page.getByText("APT-E2ECLOSE")).toBeVisible();
  await page.getByRole("link", { name: "Cancelled", exact: true }).click();
  await page.waitForURL(`**/clinics/appointments?status=cancelled&partner=${clinicId}`);
  await page.getByRole("link", { name: "Show all visits" }).click();
  await page.waitForURL("**/clinics/appointments?status=cancelled");
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    ),
  ).toEqual([]);

  await page.goto(`/clinics/${clinicId}`);
  await section.getByRole("button", { name: "Reopen" }).click();
  dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("Closed by mistake, reopening");
  await dialog.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section).toContainText("Patients can find and book this clinic.");
});

test("C10b: propose an ownership transfer to a clinic admin, then withdraw it", async () => {
  // Reuses the signed-in page of the C10a test (serial): a second email code would be refused.
  await page.goto(`/clinics/${clinicId}`);
  const section = page.getByRole("region", { name: "Ownership" });
  await expect(section.getByLabel("Takes over the clinic")).toHaveValue(/.+/);
  await section.getByRole("button", { name: "Propose transfer" }).click();
  let dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("The clinic was sold to its manager");
  await dialog.getByRole("button", { name: "Propose transfer", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section).toContainText("Proposed to E2E Next Holder");
  await section.getByRole("button", { name: "Withdraw" }).click();
  dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("The sale was called off");
  await dialog.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole("button", { name: "Propose transfer" })).toBeVisible();
});

test("BP0a B10.2: the booking switch shows the database state and the flag; the doctor panel says why", async () => {
  // Reuses the signed-in Super Admin page (serial). This build runs with FLAG_CLINIC_BOOKING on.
  localSql(`update public.app_settings set int_value = 0 where key = 'clinic_booking_open';`);
  await page.goto("/clinics/appointments");
  // The card is a <details>: expanded on its own while booking is closed.
  const sw = page.locator("details:has(#booking-switch-title)");
  await expect(sw).toHaveAttribute("open", "");
  await expect(sw).toContainText("Booking is closed");
  await expect(sw).toContainText("This admin site: on");
  await expect(sw).toContainText("Can't be checked from this page");
  await expect(sw.getByRole("button", { name: "Open booking" })).toBeVisible();
  const switchAxe = await new AxeBuilder({ page })
    .include("details:has(#booking-switch-title)")
    .analyze();
  expect(
    switchAxe.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
  ).toEqual([]);
  await sw.screenshot({ path: "test-results/booking-switch-closed.png" });

  await page.goto(`/doctors/${doctorId}`);
  const panel = page.getByRole("region", { name: "Can patients book this doctor?" });
  await expect(panel).toContainText("E2E Closing Clinic");
  await expect(panel).toContainText("patients cannot book");
  await expect(panel).toContainText("Clinic booking is closed for everyone (database switch).");
  const results = await new AxeBuilder({ page }).include("#booking-state-title").analyze();
  expect(
    results.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
  ).toEqual([]);
});
