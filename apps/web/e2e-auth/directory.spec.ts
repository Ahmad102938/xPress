import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { localSql } from "./local-db";

/**
 * L1 public directory (docs/specs/listing-l1-public-directory.md §9) on the LOCAL stack, synthetic data
 * only (owners on the reserved @directory.test domain, PIN 845401 so no other suite's data mixes in).
 * Google Maps is blocked in the browser, so the "Map unavailable" fallback is what renders.
 */
test.describe.configure({ mode: "serial" });

const PIN = "845401";
const OWNERS = ["shop", "quiet", "clinic", "doctor", "rosterdoc"] as const;
const email = (who: string) => `dir.e2e.${who}@directory.test`;

function cleanup(): void {
  localSql(`
    begin;
    create temporary table doomed on commit drop as select id from auth.users where email like 'dir.e2e.%@directory.test';
    create temporary table doomed_apps on commit drop as select id from public.partner_applications where owner_user_id in (select id from doomed);
    create temporary table doomed_shops on commit drop as select id from public.partners where application_id in (select id from doomed_apps);
    alter table public.partner_decisions disable trigger partner_decisions_append_only;
    delete from public.partner_decisions where application_id in (select id from doomed_apps);
    alter table public.partner_decisions enable trigger partner_decisions_append_only;
    alter table public.shop_hours_versions disable trigger shop_hours_versions_append_only;
    alter table public.shop_licences disable trigger shop_licences_no_delete;
    alter table public.shop_profiles disable trigger shop_profiles_no_delete;
    alter table public.partners disable trigger partners_no_delete;
    alter table public.partner_listings disable trigger partner_listings_no_delete;
    delete from public.shop_hours_versions where partner_id in (select id from doomed_shops);
    delete from public.shop_licences where partner_id in (select id from doomed_shops);
    delete from public.shop_profiles where partner_id in (select id from doomed_shops);
    delete from public.partner_listings where application_id in (select id from doomed_apps);
    -- C2a: clinic profiles and clinic team rows (no-delete guard paused here).
    delete from public.clinic_profiles where partner_id in (select id from doomed_shops);
    -- C5b: fees and visit switches reference links, records and users.
    alter table public.doctor_fees disable trigger doctor_fees_no_update;
    delete from public.doctor_fees where doctor_id in (select id from doomed_shops) or set_by in (select id from doomed)
      or link_id in (select id from public.clinic_doctor_links where clinic_id in (select id from doomed_shops));
    alter table public.doctor_fees enable trigger doctor_fees_no_update;
    alter table public.clinic_link_switches disable trigger clinic_link_switches_no_delete;
    delete from public.clinic_link_switches where changed_by in (select id from doomed) or link_id in (select id from public.clinic_doctor_links
      where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops));
    alter table public.clinic_link_switches enable trigger clinic_link_switches_no_delete;
    -- C5a: doctor timings and leave reference links, records and users.
    alter table public.doctor_schedule_versions disable trigger doctor_schedule_versions_no_delete;
    delete from public.doctor_schedule_versions where doctor_id in (select id from doomed_shops)
      or link_id in (select id from public.clinic_doctor_links where clinic_id in (select id from doomed_shops))
      or proposed_by in (select id from doomed) or decided_by in (select id from doomed);
    alter table public.doctor_schedule_versions enable trigger doctor_schedule_versions_no_delete;
    alter table public.doctor_leave disable trigger doctor_leave_no_delete;
    delete from public.doctor_leave where doctor_id in (select id from doomed_shops) or created_by in (select id from doomed)
      or removed_by in (select id from doomed);
    alter table public.doctor_leave enable trigger doctor_leave_no_delete;
    -- C4: doctor-clinic links reference both records and their users.
    alter table public.clinic_doctor_links disable trigger clinic_doctor_links_no_delete;
    delete from public.clinic_doctor_links where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops)
      or requested_by in (select id from doomed) or responded_by in (select id from doomed) or ended_by in (select id from doomed);
    alter table public.clinic_doctor_links enable trigger clinic_doctor_links_no_delete;
    -- C3b-2: doctor change requests, agreements and verifications reference files, records and users.
    update public.doctor_profiles set agreement_file_id = null where partner_id in (select id from doomed_shops);
    alter table public.doctor_change_requests disable trigger doctor_change_requests_no_delete;
    delete from public.doctor_change_requests where partner_id in (select id from doomed_shops)
      or requested_by in (select id from doomed) or decided_by in (select id from doomed);
    alter table public.doctor_change_requests enable trigger doctor_change_requests_no_delete;
    alter table public.doctor_verifications disable trigger doctor_verifications_no_delete;
    delete from public.doctor_verifications where partner_id in (select id from doomed_shops) or verified_by in (select id from doomed);
    alter table public.doctor_verifications enable trigger doctor_verifications_no_delete;
    alter table public.doctor_verifications disable trigger doctor_verifications_no_delete;  -- C3b-1
    delete from public.doctor_verifications where partner_id in (select id from doomed_shops) or verified_by in (select id from doomed);
    alter table public.doctor_verifications enable trigger doctor_verifications_no_delete;
    delete from public.doctor_profiles where partner_id in (select id from doomed_shops);  -- C3a
    update public.doctor_profiles set updated_by = null where updated_by in (select id from doomed);
    update public.clinic_profiles set updated_by = null where updated_by in (select id from doomed);
    alter table public.partner_members disable trigger partner_members_no_delete;
    delete from public.partner_members where partner_id in (select id from doomed_shops) or user_id in (select id from doomed)
      or invited_by in (select id from doomed) or ended_by in (select id from doomed);
    alter table public.partner_members enable trigger partner_members_no_delete;
    alter table public.clinic_change_requests disable trigger clinic_change_requests_no_delete;
    delete from public.clinic_change_requests where partner_id in (select id from doomed_shops);
    alter table public.clinic_change_requests enable trigger clinic_change_requests_no_delete;
    delete from public.partners where id in (select id from doomed_shops);
    alter table public.shop_hours_versions enable trigger shop_hours_versions_append_only;
    alter table public.shop_licences enable trigger shop_licences_no_delete;
    alter table public.shop_profiles enable trigger shop_profiles_no_delete;
    alter table public.partners enable trigger partners_no_delete;
    alter table public.partner_listings enable trigger partner_listings_no_delete;
    delete from public.partner_documents where application_id in (select id from doomed_apps);
    delete from public.user_roles where user_id in (select id from doomed);
    delete from public.partner_applications where id in (select id from doomed_apps);
    -- consents are append-only; deleting the user sets their user_id to null.
    delete from public.staff_members where user_id in (select id from doomed);  -- C3b-1 test verifier
    delete from auth.users where id in (select id from doomed);
    commit;
  `);
}

function seed(): void {
  const expiry = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  localSql(`
    begin;
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', e, now(), '{}', now(), now()
    from unnest(array[${OWNERS.map((o) => `'${email(o)}'`).join(",")}]) e;
    insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, address_line2, city, state_code, pincode, type_details)
    select u.id, x.ptype::public.partner_type, 'submitted', now(), 1, x.name, '+919811100001', '7 Station Road',
      'Near Clock Tower', 'Motihari', 'BR', '${PIN}', x.details::jsonb
    from (values
      ('${email("shop")}', 'shop', 'Directory Test Medicals',
       '{"drug_licence_number":"DIR-DL-1","drug_licence_issuing_authority":"Test Authority","drug_licence_expiry":"${expiry}"}'),
      ('${email("quiet")}', 'shop', 'Directory Unlisted Medicals',
       '{"drug_licence_number":"DIR-DL-2","drug_licence_issuing_authority":"Test Authority","drug_licence_expiry":"${expiry}"}'),
      ('${email("clinic")}', 'clinic', 'Directory Test Clinic',
       '{"clinic_registration_number":"DIR-CL-1","owner_admin_name":"Test Admin","applicant_is_owner":true,"specialities":["General medicine"]}'),
      ('${email("doctor")}', 'independent_doctor', 'Directory Test Doctor',
       '{"full_name":"Dr Directory Test","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"DIR-REG-1","state_medical_council":"BR","consult_mode":"online"}'),
      ('${email("rosterdoc")}', 'independent_doctor', 'Directory Roster Doctor',
       '{"full_name":"Dr Roster Test","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"DIR-REG-2","state_medical_council":"BR","consult_mode":"at_clinic"}')
    ) as x(mail, ptype, name, details)
    join auth.users u on u.email = x.mail;
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
      declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    select a.id, a.owner_user_id, case a.partner_type when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
      a.owner_user_id::text || '/dir-reg.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
    from public.partner_applications a join auth.users u on u.id = a.owner_user_id
    where u.email in ('${email("clinic")}', '${email("doctor")}', '${email("rosterdoc")}');
    update public.partner_documents set verified_at = now()
    where owner_user_id in (select id from auth.users where email in ('${email("clinic")}', '${email("doctor")}', '${email("rosterdoc")}'));
    update public.partner_applications set status = 'approved', reviewed_at = now()
    where owner_user_id in (select id from auth.users where email like 'dir.e2e.%@directory.test');
    update public.partners set profile_state = 'approved', state_changed_at = now()
    where application_id in (select a.id from public.partner_applications a join auth.users u on u.id = a.owner_user_id
                             where u.email in ('${email("shop")}', '${email("quiet")}', '${email("clinic")}'));  -- C2b-3b: reviewed clinic profile
    insert into public.shop_hours_versions (partner_id, week)
    select p.id, '{"1":[["00:00","24:00"]],"2":[["00:00","24:00"]],"3":[["00:00","24:00"]],"4":[["00:00","24:00"]],"5":[["00:00","24:00"]],"6":[["00:00","24:00"]],"7":[["00:00","24:00"]]}'
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where u.email = '${email("shop")}';
    -- C2b-1: the clinic (its record is made on approval) is open all week and has a profile.
    insert into public.shop_hours_versions (partner_id, week)
    select p.id, '{"1":[["00:00","24:00"]],"2":[["00:00","24:00"]],"3":[["00:00","24:00"]],"4":[["00:00","24:00"]],"5":[["00:00","24:00"]],"6":[["00:00","24:00"]],"7":[["00:00","24:00"]]}'
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where u.email = '${email("clinic")}';
    update public.clinic_profiles c set description = 'A test family clinic.', facilities = '{parking}',
      appointment_instructions = 'Bring earlier reports.'
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where c.partner_id = p.id and u.email = '${email("clinic")}';
    -- Listing consent for everyone except the "quiet" shop.
    insert into public.consents (user_id, consent_type, document_version, granted, source)
    select id, 'partner_listing', 'draft-2026-11', true, 'email' from auth.users
    where email in ('${email("shop")}', '${email("clinic")}', '${email("doctor")}', '${email("rosterdoc")}');
    -- A staff-confirmed pin for the listed shop.
    update public.partner_listings l set lat = 26.6470, lng = 84.9089, pin_state = 'confirmed',
      pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
    where l.application_id = (select a.id from public.partner_applications a join auth.users u on u.id = a.owner_user_id
                              where u.email = '${email("shop")}');
    -- C6: the roster doctor lives elsewhere, so the PIN searches above stay as they were.
    update public.partner_applications set city = 'Patna', pincode = '800001'
    where owner_user_id = (select id from auth.users where email = '${email("rosterdoc")}');
    -- C6: the roster doctor is linked to the clinic, with timings (Mon-Sun 10:00-12:00) and a fee of Rs 600 there.
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', ca.owner_user_id, da.owner_user_id, now()
    from public.partners c join public.partner_applications ca on ca.id = c.application_id join auth.users cu on cu.id = ca.owner_user_id,
         public.partners d join public.partner_applications da on da.id = d.application_id join auth.users du on du.id = da.owner_user_id
    where cu.email = '${email("clinic")}' and du.email = '${email("rosterdoc")}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id in (select p.id from public.partners p join public.partner_applications a on a.id = p.application_id
                        join auth.users u on u.id = a.owner_user_id where u.email = '${email("rosterdoc")}');
    insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
    select l.doctor_id, l.id, '{"1":[["10:00","12:00"]],"2":[["10:00","12:00"]],"3":[["10:00","12:00"]],"4":[["10:00","12:00"]],"5":[["10:00","12:00"]],"6":[["10:00","12:00"]],"7":[["10:00","12:00"]]}',
      30, public.ist_today(), 'active', 'clinic', l.requested_by
    from public.clinic_doctor_links l join public.partners p on p.id = l.doctor_id join public.partner_applications a on a.id = p.application_id
    join auth.users u on u.id = a.owner_user_id where u.email = '${email("rosterdoc")}';
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 60000, l.responded_by
    from public.clinic_doctor_links l join public.partners p on p.id = l.doctor_id join public.partner_applications a on a.id = p.application_id
    join auth.users u on u.id = a.owner_user_id where u.email = '${email("rosterdoc")}';
    commit;
  `);
}

async function blockMaps(page: Page): Promise<void> {
  await page.route("https://maps.googleapis.com/**", (route) => route.abort());
}

test.beforeAll(() => {
  cleanup();
  seed();
});
test.afterAll(() => cleanup());

test("shops near a PIN: the listed shop with open state, call, directions; the unlisted one is absent", async ({
  page,
}) => {
  await blockMaps(page);
  const response = await page.goto(`/shops?pin=${PIN}`);
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("https://maps.googleapis.com");
  expect(csp).toMatch(/'nonce-[^']+'/);
  await expect(page.getByRole("heading", { level: 1, name: "Medical shops" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Directory Test Medicals", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Directory Unlisted Medicals")).toHaveCount(0);
  await expect(page.getByText("Open now").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Call Directory Test Medicals" })).toHaveAttribute(
    "href",
    "tel:+919811100001",
  );
  await expect(
    page.getByRole("link", { name: "Directions to Directory Test Medicals" }),
  ).toHaveAttribute("href", /destination=26\.647000,84\.908900/);
  await expect(page.getByText(/Map unavailable/).first()).toBeVisible();
});

test("shop details: address, hours, licence line only when checked, stock wording", async ({
  page,
}) => {
  await blockMaps(page);
  await page.goto(`/shops?pin=${PIN}`);
  await page.getByRole("link", { name: "Directory Test Medicals", exact: true }).click();
  await expect(page).toHaveURL(/\/shops\/SHP-[A-Z2-9]{6}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Directory Test Medicals" }),
  ).toBeVisible();
  await expect(page.getByText(/7 Station Road, Near Clock Tower, Motihari, 845401/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Opening hours" })).toBeVisible();
  await expect(
    page.getByText("Medicine availability: please confirm with the shop."),
  ).toBeVisible();
  await expect(page.getByText(/Drug licence checked by HCQ/)).toHaveCount(0);
});

test("doctors: an online-only doctor appears under online consultation, Registered label, no booking", async ({
  page,
}) => {
  await page.goto(`/doctors?pin=${PIN}`);
  // L1.1 §16.2: nobody in person near the PIN; online doctors from anywhere follow.
  await expect(page.locator("main").getByText(/No doctors listed near/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Available for online consultation" }),
  ).toBeVisible();
  const card = page.getByRole("article", { name: "Dr Directory Test" });
  await expect(card).toBeVisible();
  await expect(card.getByText("Online consultation")).toBeVisible();
  await expect(card.getByText("Registered Doctor")).toBeVisible();
  await expect(page.getByRole("button", { name: /book/i })).toHaveCount(0);
  await expect(page.getByText(/verified doctor/i)).toHaveCount(0);
});

test("clinics by city, and an honest empty state elsewhere", async ({ page }) => {
  await blockMaps(page);
  await page.goto("/clinics?city=motihari");
  await expect(
    page.getByRole("link", { name: "Directory Test Clinic", exact: true }),
  ).toBeVisible();
  await page.goto("/clinics?pin=110001");
  // Scoped to <main>: while streaming, the not-yet-swapped chunk is briefly a second copy.
  await expect(page.locator("main").getByText(/No clinics listed near/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Motihari" })).toBeVisible();
});

test("clinic details: opening hours and the clinic's own profile (C2b-1)", async ({ page }) => {
  await blockMaps(page);
  await page.goto("/clinics?city=motihari");
  await page.getByRole("link", { name: "Directory Test Clinic", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Opening hours" })).toBeVisible();
  await expect(page.getByText("Open now").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "About this clinic" })).toBeVisible();
  await expect(page.getByText("A test family clinic.")).toBeVisible();
  await expect(page.getByText("Parking")).toBeVisible();
  await expect(page.getByText("Bring earlier reports.")).toBeVisible();
  await expect(page.getByText("Call the clinic to check timings.")).toHaveCount(0);
  await expect(page.getByText(/medicine availability/i)).toHaveCount(0);
});

test("a verified doctor shows the Verified badge with what was checked (C3b-1)", async ({
  page,
}) => {
  await blockMaps(page);
  localSql(`
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
      declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    select a.id, a.owner_user_id, t, a.owner_user_id::text || '/dir-' || t || '.pdf', 'application/pdf', 100, 100, 'uploaded',
      now() + interval '1 hour', now()
    from public.partner_applications a join auth.users u on u.id = a.owner_user_id
    cross join unnest(array['qualification_certificate', 'id_proof']) t
    where u.email = '${email("doctor")}';
    update public.partner_documents d set verified_at = now() from public.partner_applications a join auth.users u on u.id = a.owner_user_id
    where d.application_id = a.id and d.verified_at is null and u.email = '${email("doctor")}';
    alter table public.doctor_verifications disable trigger doctor_verifications_no_delete;
    insert into public.staff_members (user_id, login_email, display_name)
    select id, email, 'Dir E2E' from auth.users where email = '${email("doctor")}' on conflict (user_id) do nothing;
    insert into public.doctor_verifications (partner_id, agreement_version, agreement_signed_on, valid_until, checks, verified_by)
    select p.id, 'E2E-1', current_date - 1, current_date + 300,
      '["registration_certificate", "qualification_certificate", "identity"]', a.owner_user_id
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where u.email = '${email("doctor")}';
    alter table public.doctor_verifications enable trigger doctor_verifications_no_delete;`);
  const ref =
    localSql(`select l.reference from public.partner_listings l join public.partner_applications a on a.id = l.application_id
    join auth.users u on u.id = a.owner_user_id where u.email = '${email("doctor")}'`);
  await page.goto(`/doctors/${ref}`);
  const main = page.locator("main");
  await expect(main.getByText("A-CureXpress Verified").first()).toBeVisible();
  await expect(main.getByText(/not a guarantee of clinical outcomes/)).toBeVisible();
  await expect(main.getByText("Registered Doctor", { exact: true })).toHaveCount(0);
});

test("a clinic page lists its doctors; the doctor page shows where to consult (C6)", async ({
  page,
}) => {
  await blockMaps(page);
  await page.goto("/clinics?city=motihari");
  await page.getByRole("link", { name: "Directory Test Clinic", exact: true }).click();
  const doctors = page.getByRole("region", { name: "Doctors at this clinic" });
  await expect(doctors.getByRole("link", { name: "Dr Roster Test" })).toBeVisible();
  await expect(doctors.getByText("Fee ₹600")).toBeVisible();
  await expect(doctors.getByText("Registered Doctor", { exact: true })).toBeVisible();
  await expect(doctors.getByText("10:00-12:00").first()).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    ),
  ).toEqual([]);
  await doctors.getByRole("link", { name: "Dr Roster Test" }).click();
  const where = page.getByRole("region", { name: "Where to consult" });
  await expect(where.getByRole("link", { name: "Directory Test Clinic" })).toBeVisible();
  await expect(where.getByText("Fee ₹600")).toBeVisible();
});

test("an unknown reference says the listing isn't available", async ({ page }) => {
  await page.goto("/shops/SHP-ZZZZZZ");
  await expect(page.getByRole("heading", { name: "This listing isn't available" })).toBeVisible();
});

test("the shops list passes axe at 360 px", async ({ page }) => {
  await blockMaps(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/shops?pin=${PIN}`);
  await expect(
    page.getByRole("link", { name: "Directory Test Medicals", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => v.id),
  ).toEqual([]);
});
