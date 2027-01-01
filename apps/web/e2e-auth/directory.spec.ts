import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { deleteTestUsers, resetLimits, signUpWithEmail, uniqueEmail } from "./helpers";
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
    alter table public.shop_files disable trigger shop_files_no_delete;
    alter table public.partners disable trigger partners_no_delete;
    alter table public.partner_listings disable trigger partner_listings_no_delete;
    delete from public.shop_hours_versions where partner_id in (select id from doomed_shops);
    delete from public.shop_licences where partner_id in (select id from doomed_shops);
    delete from public.shop_profiles where partner_id in (select id from doomed_shops);
    -- C11: clinic photos reference their files; tag removals reference the clinic.
    alter table public.clinic_photos disable trigger clinic_photos_no_delete;
    delete from public.clinic_photos where partner_id in (select id from doomed_shops);
    alter table public.clinic_photos enable trigger clinic_photos_no_delete;
    alter table public.clinic_tag_removals disable trigger clinic_tag_removals_append_only;
    delete from public.clinic_tag_removals where partner_id in (select id from doomed_shops);
    alter table public.clinic_tag_removals enable trigger clinic_tag_removals_append_only;
    delete from public.shop_files where partner_id in (select id from doomed_shops);  -- S-UI1c logo test
    delete from public.partner_listings where application_id in (select id from doomed_apps);
    -- C2a: clinic profiles and clinic team rows (no-delete guard paused here).
    delete from public.clinic_profiles where partner_id in (select id from doomed_shops);
    -- C7b-2: notices reference appointments, records and users (no-delete guards paused here).
    alter table public.patient_notifications disable trigger patient_notifications_no_delete;
    delete from public.patient_notifications where account_id in (select id from doomed)
      or appointment_id in (select id from public.appointments where clinic_id in (select id from doomed_shops)
                            or doctor_id in (select id from doomed_shops) or booked_by in (select id from doomed));
    alter table public.patient_notifications enable trigger patient_notifications_no_delete;
    alter table public.partner_notifications disable trigger partner_notifications_no_delete;
    delete from public.partner_notifications where partner_id in (select id from doomed_shops) or user_id in (select id from doomed);
    alter table public.partner_notifications enable trigger partner_notifications_no_delete;
    -- C7a: appointments reference links, records, fees and users.
    -- C8a: statements reference visits, clinics and staff (local test data only; guards paused here).
    -- C10b: ownership proposals reference clinics, people and staff (local test data only).
    alter table public.clinic_owner_transfers disable trigger clinic_owner_transfers_no_delete;
    delete from public.clinic_owner_transfers;
    alter table public.clinic_owner_transfers enable trigger clinic_owner_transfers_no_delete;
    alter table public.settlement_items disable trigger settlement_items_no_change;
    alter table public.settlement_statements disable trigger settlement_statements_no_delete;
    delete from public.settlement_items;
    delete from public.settlement_statements;
    alter table public.settlement_items enable trigger settlement_items_no_change;
    alter table public.settlement_statements enable trigger settlement_statements_no_delete;
    -- VID1: consultations and their events hang on online bookings (guards paused here only).
    alter table public.consultation_events disable trigger user;
    alter table public.consultations disable trigger user;
    alter table public.consultation_messages disable trigger user;
    delete from public.consultation_messages where consultation_id in (select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
      where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops)
      or booked_by in (select id from doomed));
    alter table public.consultation_messages enable trigger user;
    delete from public.consultation_events where consultation_id in (select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
      where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops)
      or booked_by in (select id from doomed));
    delete from public.consultations where appointment_id in (select id from public.appointments where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops)
      or booked_by in (select id from doomed));
    alter table public.consultations enable trigger user;
    alter table public.consultation_events enable trigger user;
    alter table public.appointments disable trigger appointments_no_delete;
    delete from public.appointments where clinic_id in (select id from doomed_shops) or doctor_id in (select id from doomed_shops)
      or booked_by in (select id from doomed);
    alter table public.appointments enable trigger appointments_no_delete;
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
    update public.doctor_profiles set agreement_file_id = null, photo_file_id = null where partner_id in (select id from doomed_shops);
    delete from public.doctor_education where partner_id in (select id from doomed_shops);  -- DP1: before its requests
    delete from public.doctor_conditions where partner_id in (select id from doomed_shops);
    delete from public.doctor_experience where partner_id in (select id from doomed_shops);
    delete from public.doctor_photo_purges where file_id in (select id from public.shop_files where partner_id in (select id from doomed_shops));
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
    alter table public.shop_files enable trigger shop_files_no_delete;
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
      appointment_instructions = 'Bring earlier reports.',
      custom_facilities = '{"Dental chair"}', custom_accessibility = '{"व्हीलचेयर रैंप"}'  -- C11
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
    -- BP0a: HCQ's booking switch is on for the roster doctor from the start (the places read is cached for 60 s;
    -- only the per-request database switch changes during the suite).
    update public.doctor_profiles d set booking_enabled = true, booking_set_at = now()
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where d.partner_id = p.id and u.email = '${email("rosterdoc")}';
    commit;
  `);
}

async function blockMaps(page: Page): Promise<void> {
  await page.route("https://maps.googleapis.com/**", (route) => route.abort());
}

// A real 1x1 JPEG (C11 photos are always JPEG).
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
const clinicPhotos: string[] = [];

/** C11: two visible photos of the listed clinic, stored as the partner upload would leave them. */
async function seedClinicPhotos(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) || !key)
    throw new Error("Run scripts/auth-e2e-env.sh first (local stack only).");
  const [clinicId, owner] = localSql(`select p.id || '|' || p.owner_user_id from public.partners p
    join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where u.email = '${email("clinic")}'`)
    .trim()
    .split("|") as [string, string];
  for (const position of [1, 2]) {
    const fileId = localSql("select gen_random_uuid()").trim();
    const path = `${owner}/${fileId}.jpg`;
    const upload = await fetch(`${url}/storage/v1/object/partner-documents/${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        apikey: key,
        "content-type": "image/jpeg",
        "x-upsert": "true",
      },
      body: JPEG,
    });
    if (!upload.ok) throw new Error(`upload failed: ${upload.status}`);
    clinicPhotos.push(
      localSql(`insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime,
          declared_size, size_bytes, object_version, state, pending_expires_at, uploaded_at)
        select '${fileId}', '${clinicId}', '${owner}', 'clinic_photo', '${path}', 'image/jpeg', ${JPEG.length}, ${JPEG.length},
          o.version, 'uploaded', now(), now()
        from storage.objects o where o.bucket_id = 'partner-documents' and o.name = '${path}';
        insert into public.clinic_photos (partner_id, file_id, position, confirmed_at, created_by)
        values ('${clinicId}', '${fileId}', ${position}, now(), '${owner}') returning id;`)
        .trim()
        .split("\n")
        .pop()!
        .trim(),
    );
  }
}

test.beforeAll(async () => {
  cleanup();
  seed();
  await seedClinicPhotos();
  // The suite counts against the per-visitor directory limit; earlier spec files may have used it up.
  await resetLimits();
});
test.afterAll(() => cleanup());

// First in the file: directory data is cached 60 s, so this runs before any page caches the shop without a logo.
test("a listed shop shows its HCQ-approved logo on its card and page (S-UI1c)", async ({
  page,
}) => {
  // Stands in for an approved logo change: a real 1x1 PNG stored for the shop and set as its logo.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) || !key)
    throw new Error("Run scripts/auth-e2e-env.sh first (local stack only).");
  const shopId =
    localSql(`select p.id from public.partners p join public.partner_applications a on a.id = p.application_id
    where a.business_name = 'Directory Test Medicals' and p.partner_type = 'shop' limit 1`)
      .split("\n")[0]!
      .trim();
  const owner = localSql(`select owner_user_id from public.partners where id = '${shopId}'`).trim();
  const fileId = localSql("select gen_random_uuid()").trim();
  const path = `${owner}/${fileId}.png`;
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const upload = await fetch(`${url}/storage/v1/object/partner-documents/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      apikey: key,
      "content-type": "image/png",
      "x-upsert": "true",
    },
    body: pixel,
  });
  expect(upload.ok).toBe(true);
  localSql(`insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size,
      size_bytes, object_version, state, pending_expires_at, uploaded_at)
    select '${fileId}', '${shopId}', '${owner}', 'logo', '${path}', 'image/png', ${pixel.length}, ${pixel.length}, o.version,
      'uploaded', now(), now()
    from storage.objects o where o.bucket_id = 'partner-documents' and o.name = '${path}';
    update public.shop_profiles set logo_file_id = '${fileId}' where partner_id = '${shopId}';`);
  const loaded = async (selector: string) => {
    const img = page.locator(selector).first();
    await expect(img).toBeVisible();
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  };
  await blockMaps(page);
  await page.goto(`/shops?pin=${PIN}`);
  await loaded(`img[src^="/api/directory/logo/SHP-"][src*="v=${fileId.slice(0, 8)}"]`);
  await page.getByRole("link", { name: "Directory Test Medicals", exact: true }).click();
  await loaded('img[alt="Directory Test Medicals logo"]');
  localSql(`update public.shop_profiles set logo_file_id = null where partner_id = '${shopId}';
    update public.shop_files set deleted_at = now() where id = '${fileId}';`);
});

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
    page.getByRole("link", { name: "Get directions: Directory Test Medicals" }),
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
  // The online list is cached for 60 s; an earlier spec file may have cached it before this suite's seed.
  await expect(async () => {
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Available for online consultation" }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 75_000, intervals: [5_000] });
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
  await expect(page.getByText(/^(Open now|Closes soon)/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "About this clinic" })).toBeVisible();
  await expect(page.getByText("A test family clinic.")).toBeVisible();
  await expect(page.getByText("Parking")).toBeVisible();
  await expect(page.getByText("Bring earlier reports.")).toBeVisible();
  await expect(page.getByText("Call the clinic to check timings.")).toHaveCount(0);
  await expect(page.getByText(/medicine availability/i)).toHaveCount(0);

  // C11: the clinic's own tags follow the fixed ones; a Hindi tag is marked as Hindi.
  await expect(page.getByText("Dental chair")).toBeVisible();
  await expect(page.locator('li[lang="hi"]', { hasText: "व्हीलचेयर रैंप" })).toBeVisible();
  // C11: the photos, from the photo route; one opens large and steps to the next.
  const gallery = page.getByRole("region", { name: "Photos of the clinic" });
  const first = gallery.getByRole("img", { name: "Photo 1 of Directory Test Clinic" });
  await expect(first).toBeVisible();
  await expect
    .poll(() => first.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  expect(
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze()
      .then((r) =>
        r.violations
          .filter((v) => v.impact === "critical" || v.impact === "serious")
          .map((v) => v.id),
      ),
  ).toEqual([]);
  await gallery.getByRole("button", { name: "Open photo 1 of 2" }).click();
  const dialog = page.getByRole("dialog", { name: "Photo 1 of Directory Test Clinic" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Next/ }).click();
  await expect(
    page.getByRole("dialog", { name: "Photo 2 of Directory Test Clinic" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(gallery.getByRole("button", { name: "Open photo 1 of 2" })).toBeFocused();

  // C11: HCQ hides photo 2. Its route answers 404 at once; the cached page drops the tile that no longer loads.
  const [, second] = clinicPhotos as [string, string];
  const reference = page.url().split("/").pop()!;
  expect((await page.request.get(`/api/directory/photo/${reference}/${second}`)).status()).toBe(
    200,
  );
  localSql(`update public.clinic_photos set hidden_at = now(), hidden_by = created_by, hidden_reason = 'E2E hide'
    where id = '${second}'`);
  expect((await page.request.get(`/api/directory/photo/${reference}/${second}`)).status()).toBe(
    404,
  );
  await page.reload();
  await expect(
    gallery.getByRole("img", { name: "Photo 1 of Directory Test Clinic" }),
  ).toBeVisible();
  await expect(gallery.getByRole("img", { name: "Photo 2 of Directory Test Clinic" })).toHaveCount(
    0,
  );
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
  await expect(main.getByText("Registered Doctor", { exact: true })).toHaveCount(0);
  // DP2: what was checked, and that it is no guarantee, open from the page.
  await main.getByRole("button", { name: "What we check" }).click();
  const check = page.getByRole("dialog", { name: "What we check" });
  await expect(check.getByText("qualification certificates")).toBeVisible();
  await expect(check.getByText(/guarantee of clinical outcomes/)).toBeVisible();
});

test("a clinic page lists its doctors; the doctor page shows where to consult (C6)", async ({
  page,
}) => {
  await blockMaps(page);
  await page.goto("/clinics?city=motihari");
  await page.getByRole("link", { name: "Directory Test Clinic", exact: true }).click();
  const doctors = page.getByRole("region", { name: "Doctors at this clinic" });
  await expect(doctors.getByRole("link", { name: "Dr Roster Test", exact: true })).toBeVisible();
  await expect(doctors.getByText("₹600", { exact: true })).toBeVisible();
  await expect(doctors.getByText("Registered Doctor", { exact: true })).toBeVisible();
  // UI-P1: usual timings in 12-hour time; the switch is closed, so the card offers a call, never Book.
  await expect(doctors.getByText(/10:00\sAM – 12:00\sPM/).first()).toBeVisible();
  await expect(doctors.getByText("Booking is not open yet.")).toBeVisible();
  await expect(doctors.getByRole("link", { name: /^Book a visit/ })).toHaveCount(0);
  expect(
    (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    ),
  ).toEqual([]);
  await doctors.getByRole("link", { name: "Dr Roster Test", exact: true }).click();
  const where = page.getByRole("region", { name: "Clinic", exact: true });
  await expect(
    where.getByRole("link", { name: "Directory Test Clinic", exact: true }),
  ).toBeVisible();
  await expect(where.getByText("₹600")).toBeVisible();
  // BP0a B1: the database switch is closed, so no Book button and no booking claim, only timings.
  await expect(page.locator("main").getByRole("link", { name: /^Book/ })).toHaveCount(0);
  await expect(
    page.getByText("Online booking is not open yet. Contact the clinic to book."),
  ).toBeVisible();
});

test("a patient books a visit, moves it, and sees the clinic cancel it (C7a, C7b-1, C7b-2)", async ({
  page,
}) => {
  await blockMaps(page);
  await resetLimits();
  localSql(`update public.app_settings set int_value = 1 where key = 'clinic_booking_open';
    update public.doctor_profiles d set booking_enabled = true, booking_set_at = now()
    from public.partners p join public.partner_applications a on a.id = p.application_id join auth.users u on u.id = a.owner_user_id
    where d.partner_id = p.id and u.email = '${email("rosterdoc")}';`);
  try {
    await signUpWithEmail(page, uniqueEmail("c7a-book"), "Booking Patient");
    await page.goto("/clinics?city=motihari");
    await page.getByRole("link", { name: "Directory Test Clinic", exact: true }).click();
    // BP0a B1: open and bookable: the button comes with the pay-at-the-clinic line.
    const doctorsHere = page.getByRole("region", { name: "Doctors at this clinic" });
    await expect(doctorsHere.getByText("Pay at the clinic", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /^Book a visit\s*: Dr Roster Test/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Book a clinic visit" }),
    ).toBeVisible();
    // Pick a slot on a later day: "Change time" needs the visit to be 2+ hours away, so the first slot of the
    // first day (later today, in the morning) would make this test depend on the clock (TESTING.md §1.6).
    const slotOnDay = async (dayIndex: number) => {
      await expect(page.getByRole("group", { name: "Days", exact: true })).toBeVisible();
      await page
        .locator('input[name="day"][aria-label*="free time"]')
        .nth(dayIndex)
        .check({ force: true });
      const slot = page.locator('input[name="time"]').first();
      expect(Date.parse(await slot.inputValue())).toBeGreaterThan(Date.now() + 3 * 3_600_000);
      await slot.check({ force: true });
    };
    await slotOnDay(1);
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      ),
    ).toEqual([]);
    // UI-P1: when, who (the account holder is chosen already), then check and confirm.
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("radio", { name: "Booking Patient (you)" })).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Pay at the clinic. Nothing is charged now.")).toBeVisible();
    await page.getByRole("button", { name: "Confirm booking" }).click();
    // UI-P1 D5: the confirmation is its own address, read back from the database, so a refresh keeps it.
    const booked = page.getByRole("heading", { level: 1, name: "Your visit is booked" });
    await expect(booked).toBeVisible();
    await page.waitForURL(/\?booked=[0-9a-f-]{36}$/);
    const confirmation = page.url();
    await page.reload();
    await expect(booked).toBeVisible();
    // Inside main only: while a page streams in, a hidden copy sits outside it for a moment.
    await expect(page.locator("main").getByText(/^APT-[A-Z2-9]{8}$/)).toBeVisible();
    await expect(page.locator("main").getByText("Pay ₹600 at the clinic")).toBeVisible();
    await expect(page.locator("main").getByText("Bring earlier reports.")).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      ),
    ).toEqual([]);
    await page.getByRole("link", { name: "See my appointments" }).click();
    await expect(page.getByText("Dr Roster Test").first()).toBeVisible();
    await expect(page.locator("main").getByText("Booked", { exact: true })).toBeVisible();
    // C7b-1: move the visit to another time, then cancel it. Both start on the visit's own page, never on the list.
    await expect(page.locator("main").getByRole("link", { name: /^Get directions/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Change time/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Cancel visit/ })).toHaveCount(0);
    // The names open the doctor's and the clinic's own pages, on the list and on the visit.
    const names = { doctor: /\/doctors\/DOC-[A-Z2-9]{6}$/, clinic: /\/clinics\/CLN-[A-Z2-9]{6}$/ };
    const nameLinks = async () => {
      const main = page.locator("main");
      await expect(main.getByRole("link", { name: "Dr Roster Test", exact: true })).toHaveAttribute(
        "href",
        names.doctor,
      );
      await expect(
        main.getByRole("link", { name: "Directory Test Clinic", exact: true }),
      ).toHaveAttribute("href", names.clinic);
    };
    await nameLinks();
    await page
      .locator("main")
      .getByRole("link", { name: /^View details/ })
      .click();
    await expect(page.getByRole("link", { name: /^Change time/ })).toBeVisible();
    await nameLinks();
    await page
      .locator("main")
      .getByRole("link", { name: "Directory Test Clinic", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Directory Test Clinic" }),
    ).toBeVisible();
    await page.goBack();
    await page.getByRole("link", { name: /^Change time/ }).click();
    await expect(page.getByText(/^Changing the time of the visit for/)).toBeVisible();
    await slotOnDay(2);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Move my visit" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Your visit has been moved" }),
    ).toBeVisible();
    // The first confirmation is now about a visit that was moved away: it never says "booked" again.
    await page.goto(confirmation);
    await page.waitForURL(/\/appointments\/[0-9a-f-]{36}$/);
    await page.goto("/appointments");
    await expect(page.locator("main").getByText("Booked", { exact: true })).toBeVisible();
    // BP0a B7: outcomes need visits whose start has passed, and booking refuses past times, so two past visits
    // are seeded for this patient. The clinic owner and the doctor then move them through the real status
    // functions (as their sessions would call them); the patient sees each state under Past.
    const doctorWhere = `d.partner_id = p.id and u.email = '${email("rosterdoc")}'`;
    localSql(`insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id,
        link_id, starts_at, ends_at, fee_paise, fee_id, status)
      select v.ref, a.patient_profile_id, a.booked_by, a.patient_name, a.doctor_id, a.clinic_id, a.link_id,
        v.start, v.start + interval '15 minutes', a.fee_paise, a.fee_id, 'confirmed'
      from (select * from public.appointments where status = 'confirmed' and doctor_id in (
              select p.id from public.partners p join public.doctor_profiles d on d.partner_id = p.id
              join public.partner_applications pa on pa.id = p.application_id join auth.users u on u.id = pa.owner_user_id
              where ${doctorWhere}) limit 1) a,
        -- "Arrived" is for today's visits only, so just after midnight the first one starts at midnight, not yesterday.
        (values ('APT-E2EPAST2', greatest(now() - interval '30 minutes', public.ist_today()::timestamp at time zone 'Asia/Kolkata')),
                ('APT-E2EPAST3', now() - interval '2 hours')) v(ref, start);`);
    // Ids are read as postgres first; only the status call runs as the partner.
    const one = (sql: string) => localSql(sql).trim();
    const asPartner = (ownerEmail: string, call: string) => {
      const uid = one(`select id from auth.users where email = '${ownerEmail}'`);
      localSql(`begin;
        select set_config('request.jwt.claims', json_build_object('sub', '${uid}', 'role', 'authenticated', 'aal', 'aal1')::text, true);
        set local role authenticated;
        ${call};
        commit;`);
    };
    const ws = (owner: string) =>
      `'${one(`select a.id from public.partner_applications a join auth.users u on u.id = a.owner_user_id where u.email = '${owner}'`)}'`;
    const apt = (ref: string) =>
      `'${one(`select id from public.appointments where reference = '${ref}'`)}'`;
    asPartner(
      email("clinic"),
      `select public.set_clinic_appointment_status(${ws(email("clinic"))}, ${apt("APT-E2EPAST2")}, 'checked_in')`,
    );
    await page.goto("/appointments?tab=past");
    await expect(page.locator("main").getByText("Arrived", { exact: true })).toBeVisible();
    asPartner(
      email("clinic"),
      `select public.set_clinic_appointment_status(${ws(email("clinic"))}, ${apt("APT-E2EPAST2")}, 'completed')`,
    );
    asPartner(
      email("rosterdoc"),
      `select public.set_doctor_appointment_status(${ws(email("rosterdoc"))}, ${apt("APT-E2EPAST3")}, 'no_show')`,
    );
    await page.reload();
    await expect(page.locator("main").getByText("Completed", { exact: true })).toBeVisible();
    await page
      .locator("main ul")
      .last()
      .screenshot({ path: "test-results/pa1-completed-1280.png" });
    await page.setViewportSize({ width: 360, height: 800 });
    await page
      .locator("main li[aria-labelledby]")
      .first()
      .screenshot({ path: "test-results/pa1-completed-360.png" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator("main").getByText("Missed", { exact: true })).toBeVisible();
    await page.goto("/appointments");
    // C7b-2: the clinic cancels (written as the clinic would, with its notice); the patient sees an update.
    localSql(`update public.appointments a set status = 'cancelled', cancelled_side = 'clinic', cancel_code = 'clinic_closed',
        status_changed_at = now()
      where a.status = 'confirmed' and a.doctor_id in (select p.id from public.partners p join public.partner_applications pa
        on pa.id = p.application_id join auth.users u on u.id = pa.owner_user_id where u.email = '${email("rosterdoc")}');
      select public.appointment_notify(a.id, 'cancelled') from public.appointments a
      where a.cancel_code = 'clinic_closed' and a.doctor_id in (select p.id from public.partners p join public.partner_applications pa
        on pa.id = p.application_id join auth.users u on u.id = pa.owner_user_id where u.email = '${email("rosterdoc")}');`);
    await page.reload();
    const updates = page.getByRole("region", { name: "Updates" });
    await expect(
      updates.getByText(/Directory Test Clinic cancelled your visit with Dr Roster Test/),
    ).toBeVisible();
    await updates.getByRole("button", { name: "Mark as read" }).click();
    await expect(updates.getByRole("button", { name: "Mark as read" })).toHaveCount(0);
    await expect(
      page.locator("main").getByText("You have no upcoming appointments."),
    ).toBeVisible();
  } finally {
    localSql("update public.app_settings set int_value = 0 where key = 'clinic_booking_open';");
    await deleteTestUsers();
  }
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
