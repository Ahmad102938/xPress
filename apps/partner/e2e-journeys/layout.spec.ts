import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { layoutIssues } from "@acurexpress/config/layout-audit";
import {
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * Every partner page: cards side by side start level, edges line up and nothing scrolls sideways, on phone, tablet and
 * desktop widths. LOCAL stack, synthetic data. LAYOUT_DIR=<folder> also saves a picture of every page and width.
 */
const OUT = process.env.LAYOUT_DIR;
const WIDTHS = [360, 768, 1024, 1280, 1536];
type Kind = "doctor" | "clinic" | "shop";
const pages = {} as Record<Kind, Page>;
const ids = { doctor: "", clinic: "", shop: "" };
let online = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  purgeJourneyUsers();
  resetLimits();
  const details: Record<Kind, string> = {
    doctor:
      '{"full_name":"Layout Doctor","qualifications":"MBBS, MD","speciality":"General physician","consult_mode":"both","medical_registration_number":"LAY-REG-1","state_medical_council":"Test Medical Council"}',
    clinic:
      '{"clinic_registration_number":"LAY-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true}',
    shop: "{}",
  };
  const owners = {} as Record<Kind, string>;
  for (const kind of ["doctor", "clinic", "shop"] as const) {
    const email = uniqueEmail(`layout.${kind}`);
    const page = await (await browser.newContext()).newPage();
    await page.goto("/login");
    await signInWithEmail(page, email);
    await finishSignup(page, "Layout Partner");
    await page.waitForURL(/\/onboarding/);
    pages[kind] = page;
    owners[kind] = userIdByEmail(email);
    const type = kind === "doctor" ? "independent_doctor" : kind;
    ids[kind] = localSql(`
      with a as (
        insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at,
          address_line1, city, state_code, pincode, type_details)
        values ('${owners[kind]}', '${type}', 'approved', 'Layout ${kind}', now(), now(), '12 Layout Road', 'Bhopal', 'MP', '462001',
          '${details[kind]}') returning id
      ), r as (insert into public.user_roles (user_id, role) values ('${owners[kind]}', 'partner') on conflict do nothing)
      select id from a;`);
  }
  const patient = uniqueEmail("layout.patient");
  localSql(`select public.partner_listing_ensure('${ids.doctor}');
    select public.partner_create_doctor_record('${ids.doctor}');
    select public.partner_listing_ensure('${ids.clinic}');
    select public.partner_create_clinic_record('${ids.clinic}');
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${patient}', now(), '{}', now(), now());
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${owners.clinic}', '${owners.doctor}', now()
    from public.partners c, public.partners d where c.application_id = '${ids.clinic}' and d.application_id = '${ids.doctor}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${ids.doctor}');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 50000, '${owners.doctor}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${ids.doctor}';`);
  const patientId = userIdByEmail(patient);
  localSql(`with p as (insert into public.patient_profiles (full_name) values ('Layout Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patientId}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-LAYVSTA2', pa.patient_profile_id, '${patientId}', 'Layout Patient', '+919000000077', l.doctor_id, l.clinic_id, l.id,
      now() + interval '10 minutes', now() + interval '40 minutes', 50000, f.id
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id join public.doctor_fees f on f.link_id = l.id
    join public.profile_access pa on pa.account_id = '${patientId}' where d.application_id = '${ids.doctor}';
    select public.appointment_notify(id, 'booked') from public.appointments where reference = 'APT-LAYVSTA2';
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select id, null, 40000, '${owners.doctor}' from public.partners where application_id = '${ids.doctor}';
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, payment_mode,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-LAYVSTV2', pa.patient_profile_id, '${patientId}', 'Layout Patient', f.doctor_id, 'online', 'prepaid',
      now() + interval '2 hours', now() + interval '150 minutes', 40000, f.id
    from public.doctor_fees f join public.partners d on d.id = f.doctor_id, public.profile_access pa
    where d.application_id = '${ids.doctor}' and f.link_id is null and pa.account_id = '${patientId}';
    select public.partner_backfill_shop_records()`);
  online =
    localSql(`select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
    where a.reference = 'APT-LAYVSTV2'`).trim();
  ids.shop = localSql(`select id from public.partners where application_id = '${ids.shop}'`);
});
test.afterAll(() => purgeJourneyUsers());

const own = (as: Kind, ...segments: string[]) =>
  segments.map((s) => ({
    name: `${as}-${s.replace(/\W+/g, "-")}`,
    as,
    path: () => `/w/${ids[as]}/${s}`,
  }));
const PAGES = [
  ...own(
    "doctor",
    "doctor",
    "doctor/profile",
    "doctor/consultations",
    "doctor/consultations/APT-LAYVSTA2",
    "doctor/availability",
    "doctor/clinics",
    "doctor/fees",
    "doctor/reviews",
    "earnings",
    "notifications",
    "settings",
    "help",
  ),
  ...own(
    "clinic",
    "clinic",
    "clinic/profile",
    "clinic/appointments",
    "clinic/appointments/APT-LAYVSTA2",
    "clinic/doctors",
    "clinic/schedule",
    "clinic/team",
    "earnings",
    "notifications",
    "settings",
    "help",
  ),
  ...own(
    "shop",
    "shop",
    "shop/profile",
    "shop/hours",
    "shop/requests",
    "shop/services",
    "documents",
    "earnings",
    "notifications",
    "settings",
    "help",
  ),
  {
    name: "doctor-online",
    as: "doctor" as Kind,
    path: () => `/w/${ids.doctor}/doctor/consultations/online/${online}`,
  },
  ...[
    ["workspaces", "/workspaces"],
    ["landing", "/"],
    ["terms", "/legal/terms"],
    ["sample-shop", "/w/sample-shop/shop"],
    ["sample-clinic", "/w/sample-clinic/clinic"],
    ["sample-doctor", "/w/sample-doctor/doctor"],
  ].map(([name, path]) => ({
    name: name as string,
    as: "doctor" as Kind,
    path: () => path as string,
  })),
];

test("layout: partner pages line up at every width", async () => {
  test.setTimeout(300_000);
  if (OUT) mkdirSync(OUT, { recursive: true });
  for (const { name, as, path } of PAGES) {
    const page = pages[as];
    const response = await page.goto(path());
    expect(response?.status() ?? 0, name).toBeLessThan(400);
    await page.waitForLoadState("networkidle");
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      if (OUT) await page.screenshot({ path: join(OUT, `p-${name}-${width}.png`), fullPage: true });
      expect.soft(await page.evaluate(layoutIssues), `${name} ${width}`).toEqual([]);
    }
  }
});

// The owner's case (2027-01-01): with nothing under "Needs attention", its empty box must not push the right column down.
test("layout: the clinic dashboard is level when nothing needs attention", async () => {
  localSql(`set session_replication_role = replica;
    delete from public.appointments where reference = 'APT-LAYVSTA2';
    delete from public.doctor_fees where link_id in (select id from public.clinic_doctor_links where clinic_id = (select id from public.partners where application_id = '${ids.clinic}'));
    delete from public.clinic_doctor_links where clinic_id = (select id from public.partners where application_id = '${ids.clinic}');`);
  const page = pages.clinic;
  await page.goto(`/w/${ids.clinic}/clinic`);
  const week = page.locator("section[aria-labelledby=week-title]");
  const schedule = page.locator("section[aria-labelledby=schedule-title]");
  await expect(week).toBeVisible();
  await expect(schedule).toBeVisible();
  await expect(page.locator("#attention-title")).toHaveCount(0);
  for (const width of [1024, 1280, 1470, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(120);
    if (OUT)
      await page.screenshot({ path: join(OUT, `p-clinic-calm-${width}.png`), fullPage: true });
    const [a, b] = [await schedule.boundingBox(), await week.boundingBox()];
    expect.soft(Math.abs((a?.y ?? 0) - (b?.y ?? 99)), `${width}`).toBeLessThan(1);
    expect.soft(await page.evaluate(layoutIssues), `${width}`).toEqual([]);
  }
});
