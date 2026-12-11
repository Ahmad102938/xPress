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
const OWNERS = ["shop", "quiet", "clinic", "doctor"] as const;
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
       '{"full_name":"Dr Directory Test","qualifications":"MBBS","speciality":"General physician","medical_registration_number":"DIR-REG-1","state_medical_council":"BR","consult_mode":"online"}')
    ) as x(mail, ptype, name, details)
    join auth.users u on u.email = x.mail;
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
      declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    select a.id, a.owner_user_id, case a.partner_type when 'clinic' then 'clinic_registration_certificate' else 'medical_registration_certificate' end,
      a.owner_user_id::text || '/dir-reg.pdf', 'application/pdf', 100, 100, 'uploaded', now() + interval '1 hour', now()
    from public.partner_applications a join auth.users u on u.id = a.owner_user_id
    where u.email in ('${email("clinic")}', '${email("doctor")}');
    update public.partner_documents set verified_at = now()
    where owner_user_id in (select id from auth.users where email in ('${email("clinic")}', '${email("doctor")}'));
    update public.partner_applications set status = 'approved', reviewed_at = now()
    where owner_user_id in (select id from auth.users where email like 'dir.e2e.%@directory.test');
    update public.partners set profile_state = 'approved', state_changed_at = now()
    where application_id in (select a.id from public.partner_applications a join auth.users u on u.id = a.owner_user_id
                             where u.email in ('${email("shop")}', '${email("quiet")}'));
    insert into public.shop_hours_versions (partner_id, week)
    select p.id, '{"1":[["00:00","24:00"]],"2":[["00:00","24:00"]],"3":[["00:00","24:00"]],"4":[["00:00","24:00"]],"5":[["00:00","24:00"]],"6":[["00:00","24:00"]],"7":[["00:00","24:00"]]}'
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where u.email = '${email("shop")}';
    -- Listing consent for everyone except the "quiet" shop.
    insert into public.consents (user_id, consent_type, document_version, granted, source)
    select id, 'partner_listing', 'draft-2026-11', true, 'email' from auth.users
    where email in ('${email("shop")}', '${email("clinic")}', '${email("doctor")}');
    -- A staff-confirmed pin for the listed shop.
    update public.partner_listings l set lat = 26.6470, lng = 84.9089, pin_state = 'confirmed',
      pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
    where l.application_id = (select a.id from public.partner_applications a join auth.users u on u.id = a.owner_user_id
                              where u.email = '${email("shop")}');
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
