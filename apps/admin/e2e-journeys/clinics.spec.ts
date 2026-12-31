import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  bootstrap,
  localSql,
  purgeReviewData,
  purgeStaff,
  resetLimits,
  seedApplicant,
  seedShopFile,
  staffSignIn,
  uniqueEmail,
} from "./helpers";

/**
 * C2b-2 admin Clinics area (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md §5) against the LOCAL
 * stack: the clinic list from the clinic queue tab, approve a name change, reject a phone change with a
 * reason, verify the licence. Synthetic data only.
 */
test.describe.configure({ mode: "serial" });

const superEmail = uniqueEmail("clinics.super");
let page: Page;
let clinicId = "";

test.beforeAll(async () => {
  await purgeReviewData();
  purgeStaff();
  resetLimits();
  const owner = seedApplicant("clinic.owner");
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${owner}', 'clinic', 'submitted', now() - interval '3 days', 1, 'E2E Lotus Clinic', '+919800000088', '12 Test Street',
      'Bhopal', 'MP', '462001', '{"clinic_registration_number":"E2E-CL-77","owner_admin_name":"Test Admin","applicant_is_owner":true}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${appId}'`,
  );
  clinicId = localSql(`select id from public.partners where application_id = '${appId}'`);
  // C2b-3c: a logo request with a real stored PNG.
  const PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const logo = await seedShopFile(clinicId, "logo", "image/png", PNG);
  localSql(`insert into public.clinic_change_requests (partner_id, kind, proposed, requested_by)
    values ('${clinicId}', 'logo', '{"file_id":"${logo.id}"}', '${owner}')`);
  // C2b-3b: the clinic has sent its profile for review.
  localSql(
    `update public.partners set profile_state = 'in_review', submitted_at = now(), state_changed_at = now() where id = '${clinicId}'`,
  );
  localSql(`insert into public.clinic_change_requests (partner_id, kind, proposed, requested_by) values
    ('${clinicId}', 'name', '{"name":"E2E Lotus Family Clinic"}', '${owner}'),
    ('${clinicId}', 'phone', '{"phone":"+919811112222"}', '${owner}'),
    ('${clinicId}', 'address', '{"line1":"5 New Market Road","line2":null,"landmark":null,"city":"Indore","state_code":"MP","pincode":"452001","lat":22.7196,"lng":75.8577}', '${owner}')`);
});
test.afterAll(async () => {
  await purgeReviewData();
  purgeStaff();
});

async function confirmWith(trigger: RegExp, confirm: string, reason?: string): Promise<void> {
  await page.getByRole("button", { name: trigger }).first().click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  if (reason !== undefined) await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function axe(): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.length}`);
}

test("C2b-2: clinics list, approve a name, reject a phone, verify the licence", async ({
  browser,
}) => {
  bootstrap(superEmail);
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await staffSignIn(page, superEmail);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel("Your name").fill("Clinics Lead");
  await page.getByRole("button", { name: "Continue to the dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Clinics Lead" })).toBeVisible();

  await page.goto("/queues/clinic");
  await page
    .getByRole("navigation", { name: "Clinic sections" })
    .getByRole("link", { name: "Clinics" })
    .click();
  await expect(page).toHaveURL(/\/clinics$/);
  await expect(page.getByRole("link", { name: "E2E Lotus Clinic" })).toBeVisible();
  expect(await axe()).toEqual([]);

  await page.getByRole("link", { name: "E2E Lotus Clinic" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Lotus Clinic" })).toBeVisible();
  await expect(page.getByText("E2E-CL-77")).toBeVisible();
  expect(await axe()).toEqual([]);

  await confirmWith(/^Approve: Clinic name/, "Approve");
  await expect(
    page.getByRole("heading", { level: 1, name: "E2E Lotus Family Clinic" }),
  ).toBeVisible();
  await confirmWith(/^Reject: Main phone/, "Reject", "This number did not answer our call");
  await expect(page.getByText(/This number did not answer our call/).first()).toBeVisible();

  // C2b-3a: address and pin together.
  await expect(
    page.getByRole("link", { name: /Open the requested pin in Google Maps/ }),
  ).toBeVisible();
  await confirmWith(/^Approve: Address and map pin/, "Approve");
  expect(
    localSql(`select a.city || '|' || public.partner_listing_pin_current(a.id)::text from public.partner_applications a
      join public.partners p on p.application_id = a.id where p.id = '${clinicId}'`),
  ).toBe("Indore|true");

  await confirmWith(/Verify licence/, "Verify licence");
  // C2b-3c: open the requested logo (audited), then approve it.
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open logo" }).click();
  expect((await popup).url()).toContain("/storage/v1/object/sign/partner-documents/");
  await confirmWith(/^Approve: Logo/, "Approve");
  // C2b-3b: approve the clinic profile.
  await confirmWith(/^Approve profile/, "Approve profile");
  await expect(page.getByText("Approved").first()).toBeVisible();
  await expect(page.getByText(/verified by HCQ on/)).toBeVisible();
  expect(
    localSql(`select count(*) from public.audit_log where subject_id = '${clinicId}'
      and action in ('clinic_profile.change_approved', 'clinic_profile.change_rejected', 'clinic_profile.licence_verified',
        'clinic_profile.profile_approved')`),
  ).toBe("6");
});

test("C3a: the Doctors tab lists an approved doctor and opens their profile", async () => {
  const doctorOwner = seedApplicant("doctor.owner");
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, type_details)
    values ('${doctorOwner}', 'independent_doctor', 'submitted', now() - interval '2 days', 1, 'E2E Doctor', '+919800000099',
      '{"full_name":"Dr E2E Listed","qualifications":"MBBS","speciality":"Dermatology","medical_registration_number":"E2E-REG-7","state_medical_council":"MP","consult_mode":"online"}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${appId}'`,
  );
  await page.goto("/queues/doctor");
  await page
    .getByRole("navigation", { name: "Doctor sections" })
    .getByRole("link", { name: "Doctors" })
    .click();
  await expect(page).toHaveURL(/\/doctors$/);
  await page.getByRole("link", { name: "Dr E2E Listed" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dr E2E Listed" })).toBeVisible();
  await expect(page.getByText("E2E-REG-7 · MP")).toBeVisible();
  expect(await axe()).toEqual([]);

  // C3b-1: with the three documents verified, the reviewer marks the doctor Verified.
  localSql(`insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
      declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    select '${appId}', '${doctorOwner}', t, '${doctorOwner}/e2e-' || t || '.pdf', 'application/pdf', 100, 100, 'uploaded',
      now() + interval '1 hour', now()
    from unnest(array['medical_registration_certificate', 'qualification_certificate', 'id_proof']) t;
    update public.partner_documents set verified_at = now() where application_id = '${appId}';`);

  // C3b-2: a pending qualifications change with proof is decided first (after opening the proof).
  const doctorId = localSql(`select id from public.partners where application_id = '${appId}'`);
  const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const proof = await seedShopFile(doctorId, "credential_proof", "application/pdf", PDF);
  localSql(`insert into public.doctor_change_requests (partner_id, kind, proposed, previous, file_id, requested_by)
    values ('${doctorId}', 'qualifications', '{"qualifications":"MBBS, MD","speciality":"Dermatology"}',
      '{"qualifications":"MBBS","speciality":"Dermatology"}', '${proof.id}', '${doctorOwner}');`);
  await page.reload();
  const changes = page.getByRole("region", { name: "Change requests" });
  await expect(changes.getByText("MBBS, MD · Dermatology")).toBeVisible();
  await page.getByRole("button", { name: /^Approve: Qualifications/ }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(dialog.getByText("Open the proof before approving.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const proofTab = page.context().waitForEvent("page");
  await changes.getByRole("button", { name: "Open proof" }).click();
  await (await proofTab).close();
  await confirmWith(/^Approve: Qualifications/, "Approve");
  await expect(changes.getByText("Approved", { exact: true })).toBeVisible();
  await expect(page.getByText("MBBS, MD", { exact: true })).toBeVisible();

  // C3b-1/C3b-2: with the checks done and the doctor's agreement opened, the reviewer marks Verified.
  const agreement = await seedShopFile(doctorId, "agreement", "application/pdf", PDF);
  localSql(`update public.doctor_profiles set agreement_file_id = '${agreement.id}', agreement_uploaded_at = now()
    where partner_id = '${doctorId}';`);
  await page.reload();
  const agreementTab = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Open agreement" }).click();
  await (await agreementTab).close();
  await page.getByLabel("Agreement version").fill("HCQ-AGR-1");
  await page.getByLabel("Agreement signed on").fill(new Date().toISOString().slice(0, 10));
  await confirmWith(/^Mark as A-CureXpress Verified/, "Mark as A-CureXpress Verified");
  await expect(page.getByText("A-CureXpress Verified", { exact: true }).first()).toBeVisible();
  expect(await axe()).toEqual([]);
});

test("C4: Doctor links tab, approve a link both sides accepted, then end it", async () => {
  const doctorOwner = seedApplicant("link.doctor");
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, type_details)
    values ('${doctorOwner}', 'independent_doctor', 'submitted', now() - interval '2 days', 1, 'E2E Link Doctor', '+919800000098',
      '{"full_name":"Dr E2E Roster","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"E2E-REG-6","state_medical_council":"MP","consult_mode":"both"}')
    returning id;`);
  localSql(`update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${appId}';
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime,
      declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    values ('${appId}', '${doctorOwner}', 'medical_registration_certificate', '${doctorOwner}/e2e-c4.pdf', 'application/pdf',
      100, 100, 'uploaded', now() + interval '1 hour', now());
    update public.partner_documents set verified_at = now() where application_id = '${appId}';
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select '${clinicId}', p.id, 'pending_hcq', 'doctor', '${doctorOwner}', '${doctorOwner}', now()
    from public.partners p where p.application_id = '${appId}';`);
  await page.goto("/clinics");
  await page
    .getByRole("navigation", { name: "Clinic sections" })
    .getByRole("link", { name: "Doctor links" })
    .click();
  await expect(page).toHaveURL(/\/clinics\/links$/);
  await expect(page.getByText("Dr E2E Roster")).toBeVisible();
  expect(await axe()).toEqual([]);
  await confirmWith(/^Approve link: Dr E2E Roster/, "Approve link");
  const list = page.getByRole("region", { name: "Doctor links" });
  await expect(list.getByText("Active", { exact: true })).toBeVisible();
  await expect(list.getByText("Bookable", { exact: true })).toBeVisible();
  await confirmWith(
    /^End link: Dr E2E Roster/,
    "End link",
    "The clinic asked HCQ to end this link.",
  );
  await expect(list.getByText("Ended", { exact: true })).toBeVisible();
  // The clinic page lists the same link.
  await page.goto(`/clinics/${clinicId}`);
  await expect(
    page.getByRole("region", { name: "Doctor links" }).getByText("Dr E2E Roster"),
  ).toBeVisible();
});

/** DP1 (docs/specs/doctor-dp1-profile-details.md §13): review education and a photo; refuse one with location data. */
test("DP1: staff approve education and a photo, and remove the photo with a reason", async () => {
  const owner = seedApplicant("dp1.doctor");
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, type_details)
    values ('${owner}', 'independent_doctor', 'submitted', now() - interval '2 days', 1, 'E2E Details Doctor', '+919800000097',
      '{"full_name":"Dr E2E Details","qualifications":"MBBS","speciality":"Paediatrics","medical_registration_number":"E2E-REG-5","state_medical_council":"MP","consult_mode":"both"}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${appId}'`,
  );
  const doctorId = localSql(`select id from public.partners where application_id = '${appId}'`);
  // JPEG headers only (JFIF, 4x3 frame); the second carries an Exif segment, as a direct upload could.
  const frame = [0xff, 0xc0, 0, 0x0b, 8, 0, 3, 0, 4, 1, 1, 0x11, 0, 0xff, 0xd9];
  const jpeg = new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    ...frame,
  ]);
  const exif = new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    0,
    8,
    0x45,
    0x78,
    0x69,
    0x66,
    0,
    0,
    ...frame,
  ]);
  const ask = (kind: string, proposed: string, previous: string, file: string) =>
    localSql(`insert into public.doctor_change_requests (partner_id, kind, proposed, previous, file_id, requested_by)
      values ('${doctorId}', '${kind}', '${proposed}', '${previous}', '${file}', '${owner}')`);
  const proof = await seedShopFile(
    doctorId,
    "credential_proof",
    "application/pdf",
    new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  );
  ask(
    "education",
    '{"entries":[{"degree":"MBBS","institution":"Test Medical College","start_year":2004,"end_year":2009}]}',
    '{"entries":[]}',
    proof.id,
  );
  const unsafe = await seedShopFile(doctorId, "doctor_photo", "image/jpeg", exif);
  ask("photo", `{"photo_file_id":"${unsafe.id}"}`, '{"photo_file_id":null}', unsafe.id);

  await page.goto(`/doctors/${doctorId}`);
  const changes = page.getByRole("region", { name: "Change requests" });
  await expect(changes.getByText("MBBS, Test Medical College, 2004 to 2009")).toBeVisible();
  await expect(changes.getByText(/^Approved qualifications: MBBS\./)).toBeVisible();
  const open = async (name: string) => {
    const tab = page.context().waitForEvent("page");
    await changes.getByRole("button", { name }).click();
    await (await tab).close();
  };
  await open("Open proof");
  await page.getByRole("button", { name: /^Approve: Education/ }).click();
  await expect(
    page.getByRole("alertdialog").getByText(/badge and bookings stay as they are/),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await confirmWith(/^Approve: Education/, "Approve");
  await expect(changes.getByText("Approved", { exact: true })).toBeVisible();

  await changes.getByRole("button", { name: "Open photo" }).click();
  await expect(changes.getByText(/still contains location data/)).toBeVisible();
  expect(await axe()).toEqual([]);
  await confirmWith(/^Reject: Photo/, "Reject", "Please upload the photo again.");
  await expect(changes.getByText("Rejected", { exact: true })).toBeVisible();

  const safe = await seedShopFile(doctorId, "doctor_photo", "image/jpeg", jpeg);
  ask("photo", `{"photo_file_id":"${safe.id}"}`, '{"photo_file_id":null}', safe.id);
  await page.reload();
  await open("Open photo");
  await confirmWith(/^Approve: Photo/, "Approve");
  const credentials = page.getByRole("region", { name: "Credentials" });
  await expect(credentials.getByText("MBBS, Test Medical College, 2004 to 2009")).toBeVisible();
  await credentials.getByRole("button", { name: "Remove photo" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("textbox").fill("Another person is visible.");
  await dialog.getByRole("button", { name: "Remove photo" }).click();
  await expect(credentials.getByText(/Another person is visible\./)).toBeVisible();
  expect(await axe()).toEqual([]);
});

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §5.5, §6.6): new photos alert, audited open, hide, tag removal. */
test("C11: new clinic photos reach the alerts; staff open one, hide one and remove a tag", async () => {
  const owner = localSql(`select owner_user_id from public.partners where id = '${clinicId}'`);
  localSql(`update public.clinic_profiles set custom_facilities = array['Dental chair', 'Best clinic in town']
    where partner_id = '${clinicId}'`);
  // A minimal JPEG prefix is enough: staff open the stored object, they never see a thumbnail.
  const JPEG = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff,
    0xd9,
  ]);
  for (const position of [1, 2]) {
    const file = await seedShopFile(clinicId, "clinic_photo", "image/jpeg", JPEG);
    localSql(`insert into public.clinic_photos (partner_id, file_id, position, confirmed_at, created_by)
      values ('${clinicId}', '${file.id}', ${position}, now(), '${owner}')`);
  }

  await page.goto("/alerts");
  const alert = page.getByRole("link", { name: /New clinic photos to look at/ });
  await expect(alert).toBeVisible();
  await alert.click();
  await expect(page).toHaveURL(new RegExp(`/clinics/${clinicId}#clinic-photos$`));
  const photos = page.getByRole("region", { name: "Clinic photos" });
  await expect(photos.getByText("New, not looked at")).toHaveCount(2);
  expect(await axe()).toEqual([]);

  // Open is audited and gives a short signed link.
  const popup = page.waitForEvent("popup");
  await photos.getByRole("button", { name: "Open photo 1" }).click();
  expect((await popup).url()).toContain("/storage/v1/object/sign/partner-documents/");

  await confirmWith(/^Hide photo 2/, "Hide", "A patient's face is visible");
  await expect(
    photos.getByText("Reason shown to the clinic: A patient's face is visible"),
  ).toBeVisible();
  await photos.getByRole("button", { name: "Mark 1 photo reviewed" }).click();
  await expect(photos.getByText("New, not looked at")).toHaveCount(0);

  const facilities = page.getByRole("region", { name: "Facilities and accessibility" });
  await confirmWith(
    /^Remove tag Best clinic in town/,
    "Remove tag",
    "Claims about the clinic are not allowed",
  );
  await expect(facilities.getByText(/Claims about the clinic are not allowed/)).toBeVisible();
  await expect(facilities.getByText("Dental chair")).toBeVisible();
  expect(await axe()).toEqual([]);

  expect(
    localSql(`select string_agg(kind::text, ',' order by kind::text) from public.partner_notifications
      where partner_id = '${clinicId}' and kind in ('clinic_photo_hidden', 'clinic_custom_tag_removed')`),
  ).toBe("clinic_custom_tag_removed,clinic_photo_hidden");
  // Reasons stay in the rows, never in the audit.
  expect(
    localSql(`select count(*) from public.audit_log where subject_id = '${clinicId}'
      and action in ('clinic_profile.photo_hidden', 'clinic_profile.photos_reviewed', 'clinic_profile.tag_removed')
      and metadata::text not ilike '%face%' and metadata::text not ilike '%claims%'`),
  ).toBe("3");
  await page.goto("/alerts");
  await expect(page.getByRole("link", { name: /New clinic photos to look at/ })).toHaveCount(0);
});
