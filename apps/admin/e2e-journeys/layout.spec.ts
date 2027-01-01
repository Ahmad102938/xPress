import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { layoutIssues } from "@acurexpress/config/layout-audit";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedSubmittedApplication,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * Every admin page: cards side by side start level, edges line up and nothing scrolls sideways, on phone, tablet and
 * desktop widths. LOCAL stack, synthetic data. LAYOUT_DIR=<folder> also saves a picture of every page and width.
 */
const OUT = process.env.LAYOUT_DIR;
const WIDTHS = [360, 768, 1024, 1280, 1536];
const email = uniqueEmail("layout.staff");
let page: Page;
let paths: [string, string][] = [];

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const waiting = seedSubmittedApplication(seedApplicant("lay.a"), "shop", "E2E Layout Shop", 30);
  const approved = (tag: string, type: string, name: string, details: string) => {
    const id =
      localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
        business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
      values ('${seedApplicant(tag)}', '${type}', 'submitted', now() - interval '3 days', 1, '${name}', '+919800000077',
        '12 Test Street', 'Bhopal', 'MP', '462001', '${details}') returning id`);
    localSql(
      `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${id}'`,
    );
    return localSql(`select id from public.partners where application_id = '${id}'`);
  };
  const clinic = approved(
    "lay.clinic",
    "clinic",
    "E2E Layout Clinic",
    '{"clinic_registration_number":"E2E-LAY-1","owner_admin_name":"Test Admin","applicant_is_owner":true}',
  );
  const doctor = approved(
    "lay.doctor",
    "independent_doctor",
    "E2E Layout Doctor",
    '{"full_name":"Dr E2E Layout","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"E2E-LAY-2","state_medical_council":"MP","consult_mode":"both"}',
  );
  const shopApp = seedSubmittedApplication(seedApplicant("lay.b"), "shop", "E2E Layout Chemist", 9);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${shopApp}'`,
  );
  const shop = localSql(`select id from public.partners where application_id = '${shopApp}'`);
  localSql(`insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select '${clinic}', '${doctor}', 'pending_hcq', 'clinic', c.owner_user_id, d.owner_user_id, now()
    from public.partners c, public.partners d where c.id = '${clinic}' and d.id = '${doctor}'`);
  const reference = localSql(`select reference from public.partners where id = '${clinic}'`);
  bootstrap(email);
  const staff = localSql(`select id from auth.users where email = '${email}'`);
  page = await (await browser.newContext()).newPage();
  await staffSignIn(page, email);
  await page.getByLabel("Your name").fill("Layout Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Layout Lead" })).toBeVisible();
  paths = [
    "/",
    "/alerts",
    "/queues/shop",
    `/queues/shop/${waiting}`,
    "/shops",
    "/shops/changes",
    `/shops/${shop}`,
    "/clinics",
    "/clinics/links",
    "/clinics/appointments",
    `/clinics/${clinic}`,
    "/doctors",
    `/doctors/${doctor}`,
    "/listings",
    `/listings/${reference}`,
    "/listings/requests",
    "/reviews",
    "/consultations",
    "/staff",
    "/staff/invite",
    "/staff/roles",
    `/staff/${staff}`,
    "/audit",
    "/settlements",
    "/offers",
    "/offers/new",
  ].map((p) => [p.replace(/[0-9a-f-]{36}|CLN-\w+/, "one").replace(/\W+/g, "-"), p]);
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

test("layout: admin pages line up at every width", async () => {
  test.setTimeout(240_000);
  if (OUT) mkdirSync(OUT, { recursive: true });
  for (const [name, path] of paths) {
    const response = await page.goto(path);
    expect(response?.status() ?? 0, path).toBeLessThan(400);
    await page.waitForLoadState("networkidle");
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      if (OUT) await page.screenshot({ path: join(OUT, `a${name}-${width}.png`), fullPage: true });
      expect.soft(await page.evaluate(layoutIssues), `${path} ${width}`).toEqual([]);
    }
  }
});
