import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { layoutIssues } from "@acurexpress/config/layout-audit";
import { seed, seedOnline, type Ids } from "./booking-fixture";
import { deleteTestUsers, gotoReady, resetLimits, signUpWithPhone, TEST_PHONES } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * Every patient page: cards side by side start level, edges line up and nothing scrolls sideways, on phone, tablet and
 * desktop widths. LOCAL stack, synthetic data. LAYOUT_DIR=<folder> also saves a picture of every page and width.
 */
const OUT = process.env.LAYOUT_DIR;
const WIDTHS = [360, 768, 1024, 1280, 1536];
let ids: Ids;
let doctor: string;
let clinic: string;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  purgeTestUsers();
  await resetLimits();
  ids = seed("layout");
  const listing = (p: string) =>
    localSql(`select l.reference from public.partner_listings l join public.partners p on p.application_id = l.application_id
      where p.id = '${p}'`).trim();
  doctor = listing(ids.doctor);
  clinic = listing(ids.clinic);
  localSql(`update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
    update public.doctor_profiles set biography = repeat('A made-up biography for this test. ', 30),
      languages = array['Hindi', 'English'], years_experience = 9 where partner_id = '${ids.doctor}';`);
});
test.afterAll(async () => {
  localSql("update public.app_settings set int_value = 0 where key = 'clinic_booking_open';");
  await deleteTestUsers();
  purgeTestUsers();
});

async function check(page: Page, group: string, paths: string[]) {
  if (OUT) mkdirSync(OUT, { recursive: true });
  for (const path of paths) {
    await gotoReady(page, path);
    const name = `${group}${path.replace(/[0-9a-f-]{36}|(CLN|DOC)-\w+/g, "one").replace(/\W+/g, "-")}`;
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      if (OUT) await page.screenshot({ path: join(OUT, `w-${name}-${width}.png`), fullPage: true });
      expect.soft(await page.evaluate(layoutIssues), `${path} ${width}`).toEqual([]);
    }
  }
}

test("layout: public pages line up at every width", async ({ page }) => {
  test.setTimeout(240_000);
  await check(page, "public", [
    "/",
    "/clinics",
    `/clinics/${clinic}`,
    "/doctors",
    `/doctors/${doctor}`,
    "/shops",
    "/login",
    "/sitemap",
    "/about",
  ]);
});

test("layout: signed-in pages line up at every width", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpWithPhone(page, TEST_PHONES[0], "Layout Patient");
  const visit =
    localSql(`insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id,
      link_id, starts_at, ends_at, fee_paise, fee_id)
    select 'APT-LAYVSTB2', pa.patient_profile_id, pa.account_id, 'Layout Patient', l.doctor_id, l.clinic_id, l.id,
      now() + interval '1 day', now() + interval '1 day 30 minutes', 50000, f.id
    from public.clinic_doctor_links l join public.doctor_fees f on f.link_id = l.id,
      public.profile_access pa join public.patient_profiles pp on pp.id = pa.patient_profile_id
    where l.id = '${ids.link}' and pp.full_name = 'Layout Patient' returning id`)
      .trim()
      .split("\n")[0] ?? "";
  // VID1: an online booking of the same patient (a phone account has no email to look up).
  const online = seedOnline(ids, { profile: "Layout Patient" }, 2);
  await check(page, "patient", [
    "/",
    "/profile",
    "/account",
    "/account/saved-doctors",
    "/appointments",
    `/appointments/${visit}`,
    `/consultations/${online}`,
    "/support",
    `/book/${clinic}/${doctor}`,
  ]);
});
