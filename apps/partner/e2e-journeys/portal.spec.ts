import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  asStaff,
  finishSignup,
  localSql,
  purgeJourneyUsers,
  resetLimits,
  signInWithEmail,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";

/**
 * Partner portal Seed 1 (docs/specs/partner-portal-seed1.md §11) against the LOCAL stack. Approved
 * applications are seeded with local SQL (test-only, synthetic names); the server runs with
 * VERCEL_ENV=preview so the design samples are available.
 */

test.beforeEach(() => {
  resetLimits();
});
test.afterAll(() => {
  purgeJourneyUsers();
});

async function signUp(page: Page, tag: string): Promise<string> {
  const email = uniqueEmail(tag);
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, "Portal Tester");
  await page.waitForURL(/\/onboarding/);
  return email;
}

/**
 * Local-only seed: an approved application of `type` plus the partner role (what approval grants).
 * Returns the workspace id: the application id for clinics and doctors; for a shop, the shop record
 * that approval creates (P1, docs/specs/shop-partner-p1.md §14.2), made here by the recovery backfill
 * because the row is inserted already approved.
 */
function approve(email: string, type: "shop" | "clinic" | "independent_doctor"): string {
  const uid = userIdByEmail(email);
  const appId = localSql(`
    with a as (
      insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at)
      values ('${uid}', '${type}', 'approved', 'E2E Portal ${type}', now(), now()) returning id
    ), r as (insert into public.user_roles (user_id, role) values ('${uid}', 'partner') on conflict do nothing)
    select id from a;
  `);
  if (type !== "shop") return appId;
  localSql("select public.partner_backfill_shop_records()");
  return localSql(`select id from public.partners where application_id = '${appId}'`);
}

/** C2a: what approval does for a clinic seeded as already approved: its listing, then its record. */
function clinicRecord(appId: string): void {
  localSql(`select public.partner_listing_ensure('${appId}');
    select public.partner_create_clinic_record('${appId}');`);
}

function applicationOf(shopId: string): string {
  return localSql(`select application_id from public.partners where id = '${shopId}'`);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.length}`);
}

for (const [type, segment] of [
  ["shop", "shop"],
  ["clinic", "clinic"],
  ["independent_doctor", "doctor"],
] as const) {
  test(`an approved ${type} lands on its own dashboard`, async ({ page }) => {
    const email = await signUp(page, `portal-${segment}`);
    const id = approve(email, type);
    await page.goto("/dashboard");
    await page.waitForURL(`**/w/${id}/${segment}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
    await expect(page.getByText(`E2E Portal ${type}`).first()).toBeVisible();
    await expect(page.getByText("Registered partner").first()).toBeVisible();
    // The real workspace's own identity never shows the Verified badge in Seed 1 (sample rows such as
    // a sample clinic roster may, in preview only).
    await expect(page.locator("h1 + p")).toContainText("Registered partner");
    await expect(page.locator("h1 + p")).not.toContainText("Verified");
  });
}

test("guard: wrong type redirects, foreign and malformed ids are not found", async ({ page }) => {
  const email = await signUp(page, "portal-guard");
  const id = approve(email, "shop");
  await page.goto(`/w/${id}/clinic`);
  await page.waitForURL(`**/w/${id}/shop`);
  // P1: the shop's own application id redirects to its shop record's home.
  await page.goto(`/w/${applicationOf(id)}/shop/hours`);
  await page.waitForURL(`**/w/${id}/shop`);
  for (const other of ["22222222-2222-4222-8222-222222222222", "not-a-uuid"]) {
    await page.goto(`/w/${other}/shop`);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
  await page.goto(`/w/${id}/shop/nope`);
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("portal pages are private, noindex and pass axe", async ({ page }) => {
  const email = await signUp(page, "portal-axe");
  const id = approve(email, "shop");
  const res = await page.request.get(`/w/${id}/shop`);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
  const paths = [
    "/w/sample-shop/shop",
    "/w/sample-shop/shop/profile",
    "/w/sample-shop/shop/hours",
    "/w/sample-shop/shop/requests",
    "/w/sample-clinic/clinic",
    "/w/sample-clinic/clinic/appointments",
    "/w/sample-doctor-linked/doctor",
    "/w/sample-doctor/doctor/consultations",
    "/w/sample-shop/earnings",
    "/w/sample-shop/settings",
  ];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await axe(page), `${path} at ${width}`).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `${path} overflows at ${width}`).toBe(false);
    }
  }
});

test("mobile More sheet works with the keyboard and saving is not switched on", async ({
  page,
}) => {
  await signUp(page, "portal-mobile");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/w/sample-shop/shop");
  const more = page.getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Opening hours and holidays" })).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();

  // A save makes no request and shows the toast.
  await page.goto("/w/sample-shop/shop/profile");
  const name = page.getByLabel("Shop name");
  await name.fill("Sample Medical Shop 2");
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") requests.push(`${r.method()} ${r.url()}`);
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saving is not switched on yet" }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test("an applicant without approval can preview samples but has no workspace", async ({ page }) => {
  await signUp(page, "portal-applicant");
  await page.goto("/workspaces");
  await expect(page.getByText("You have no approved business yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Sample Clinic/ })).toBeVisible();
  await page.goto("/dashboard");
  await page.waitForURL(/\/onboarding/);
});

/**
 * C1 (docs/specs/clinic-c1-truthful-workspace.md §5): real clinic and doctor workspaces never show sample
 * data (this server runs as a preview, where samples exist), show their public reference and a
 * database-backed "Patient directory" card; a real clinic's profile shows its map card.
 */
test("C1: a real clinic sees its own directory status and map card, never samples", async ({
  page,
}) => {
  const email = await signUp(page, "c1-clinic");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto("/dashboard");
  await page.waitForURL(`**/w/${id}/clinic`);
  await expect(page.getByRole("heading", { name: "Patient directory" })).toBeVisible();
  await expect(page.getByText(/Your public reference: CLN-[A-Z2-9]{6}/)).toBeVisible();
  await expect(page.getByText("Patients cannot find you yet:")).toBeVisible();
  await expect(page.getByText(/You have not agreed to be listed/)).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  await expect(page.getByText("Patients can find you")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);

  await page.goto(`/w/${id}/clinic/profile`);
  await expect(page.getByText("Your location on the map").first()).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  // C4: the Doctors page is real (links from the database); Appointments is still to come.
  await page.goto(`/w/${id}/clinic/doctors`);
  await expect(page.getByText(/No doctors linked yet/)).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  await page.goto(`/w/${id}/clinic/appointments`);
  await expect(page.getByText("This section will be available soon.")).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  await page.goto(`/w/${id}/help`);
  await expect(page.getByText(/TODO_HCQ/)).toHaveCount(0);

  // Sample workspaces still show samples, with the strip.
  await page.goto("/w/sample-clinic/clinic");
  await expect(page.getByText(/Sample data\. This is a layout preview/)).toBeVisible();
});

test("C1: a real at-clinic doctor shows its DOC- reference and no 'Online only' label", async ({
  page,
}) => {
  const email = await signUp(page, "c1-doctor");
  const id = approve(email, "independent_doctor");
  localSql(`
    update public.partner_applications set type_details = '{"consult_mode":"at_clinic"}' where id = '${id}';
    select public.partner_listing_ensure('${id}');
  `);
  await page.goto("/dashboard");
  await page.waitForURL(`**/w/${id}/doctor`);
  await expect(page.getByText(/Your public reference: DOC-[A-Z2-9]{6}/)).toBeVisible();
  await expect(page.getByText("Online only")).toHaveCount(0);
  await expect(page.getByText(/on the map/)).toHaveCount(0);
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
});

/**
 * C2a (docs/specs/clinic-c2a-record-and-team.md §5): the owner invites a clinic admin; the admin signs in
 * with that email on their own device, accepts, opens the clinic and saves the profile; the owner removes
 * them and their access ends at once.
 */
test("C2a: a clinic team with two people signed in at the same time", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const admin = await adminCtx.newPage();
  const ownerEmail = await signUp(owner, "c2a-owner");
  const id = approve(ownerEmail, "clinic");
  clinicRecord(id);
  const adminEmail = await signUp(admin, "c2a-admin");

  await owner.goto(`/w/${id}/clinic/team`);
  await expect(owner.getByRole("heading", { name: "Team members" })).toBeVisible();
  await owner.getByLabel("Email address").fill(adminEmail);
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByText(adminEmail)).toBeVisible();
  expect(await axe(owner)).toEqual([]);

  await admin.goto("/dashboard");
  await admin.waitForURL("**/workspaces");
  await expect(admin.getByRole("heading", { name: "Invitations" })).toBeVisible();
  expect(await axe(admin)).toEqual([]);
  await admin.getByRole("button", { name: "Accept" }).click();
  await admin.waitForURL(`**/w/${id}/clinic`);
  await expect(admin.getByText("Clinic admin").first()).toBeVisible();

  await admin.goto(`/w/${id}/clinic/profile`);
  await admin.getByLabel(/Short description/).fill("Family clinic with a small laboratory.");
  await admin.getByLabel("Laboratory").check();
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin.getByRole("status").filter({ hasText: /saved/i }).first()).toBeVisible();
  expect(await axe(admin)).toEqual([]);

  // Both are signed in at once: the owner sees the admin's change.
  await owner.goto(`/w/${id}/clinic/profile`);
  await expect(owner.getByLabel(/Short description/)).toHaveValue(
    "Family clinic with a small laboratory.",
  );

  await owner.goto(`/w/${id}/clinic/team`);
  await owner.getByRole("button", { name: /^Remove/ }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(owner.getByText("Removed from the team.").first()).toBeVisible();

  // Access ends at once: with no business of their own, the person is sent to registration.
  await admin.goto(`/w/${id}/clinic/profile`);
  await admin.waitForURL("**/onboarding/start");
  await expect(admin.getByText("Family clinic with a small laboratory.")).toHaveCount(0);
  await ownerCtx.close();
  await adminCtx.close();
});

/** C2b-1 (docs/specs/clinic-c2b1-hours-and-public-profile.md §4): a clinic sets its opening hours. */
test("C2b-1: a clinic owner sets weekly hours and a special day", async ({ page }) => {
  const email = await signUp(page, "c2b1-hours");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/schedule`);
  await expect(page.getByRole("heading", { level: 1, name: "Opening hours" })).toBeVisible();
  await page.getByRole("switch", { name: "Monday" }).click();
  await page.getByLabel("Monday: To").selectOption("20:00");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monday: To")).toHaveValue("20:00");

  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole("button", { name: "Add holiday or special day" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^Date/).fill(soon);
  await dialog.getByLabel(/^Occasion or note/).fill("Clinic holiday");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("Clinic holiday")).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  expect(
    localSql(`select count(*) from public.shop_hours_versions h join public.partners p on p.id = h.partner_id
      where p.application_id = '${id}'`),
  ).toBe("1");
});

/** C2b-2 (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md §5): a reviewed name change. */
test("C2b-2: a clinic asks for a new name; HCQ approves; the new name shows", async ({ page }) => {
  const email = await signUp(page, "c2b2-name");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/profile`);
  await expect(page.getByRole("heading", { name: "Licence" })).toBeVisible();
  await page.getByRole("button", { name: /Request a change\s*: Clinic name/ }).click();
  await page.getByLabel(/New Clinic name/).fill("E2E Renamed Clinic");
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(page.getByText("Waiting for HCQ: E2E Renamed Clinic")).toBeVisible();
  expect(await axe(page)).toEqual([]);

  const requestId =
    localSql(`select r.id from public.clinic_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.status = 'pending'`);
  asStaff(`select public.admin_decide_clinic_change('${requestId}', 'approve', null)`);
  await page.reload();
  await expect(page.getByText("E2E Renamed Clinic").first()).toBeVisible();
  await expect(page.getByText(/Waiting for HCQ/)).toHaveCount(0);
});

/** C2b-3a (docs/specs/clinic-c2b3a-address-change.md §3): a new address with its pin, approved together. */
test("C2b-3a: a clinic asks for a new address with its pin; HCQ approves; the clinic shows it", async ({
  page,
}) => {
  const email = await signUp(page, "c2b3a-address");
  const id = approve(email, "clinic");
  localSql(`update public.partner_applications set address_line1 = '12 Old Road', city = 'Bhopal', state_code = 'MP',
    pincode = '462001' where id = '${id}'`);
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/profile`);
  await page.getByRole("button", { name: "Request an address change" }).click();
  await page.getByLabel(/^Address line 1/).fill("5 New Market Road");
  await page.getByLabel(/^City/).fill("Indore");
  await page.getByLabel(/^State/).selectOption("MP");
  await page.getByLabel(/^Pincode/).fill("452001");
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 22.7196, longitude: 75.8577 });
  await page.getByRole("button", { name: "Use my current location" }).click();
  await expect(page.getByText("Pin at 22.719600, 75.857700.")).toBeVisible();
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(page.getByText(/Waiting for HCQ: 5 New Market Road, Indore, 452001/)).toBeVisible();
  expect(await axe(page)).toEqual([]);

  const requestId =
    localSql(`select r.id from public.clinic_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.kind = 'address' and r.status = 'pending'`);
  asStaff(`select public.admin_decide_clinic_change('${requestId}', 'approve', null)`);
  await page.reload();
  await expect(page.getByText(/5 New Market Road, Indore, 452001/).first()).toBeVisible();
  expect(localSql(`select public.partner_listing_pin_current('${id}')`)).toBe("t");
});

/** C2b-3b (docs/specs/clinic-c2b3b-profile-review.md §3): submit the clinic profile for HCQ review. */
test("C2b-3b: a clinic completes its checklist and submits; HCQ approves", async ({ page }) => {
  const email = await signUp(page, "c2b3b-review");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/profile`);
  await expect(page.getByRole("heading", { name: "Profile review" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit for HCQ review" })).toBeDisabled();
  // The steps done through SQL here are each covered by their own journeys.
  localSql(`
    update public.clinic_profiles c set description = 'A family clinic.', licence_number = 'E2E-LIC-1'
    from public.partners p where p.id = c.partner_id and p.application_id = '${id}';
    insert into public.shop_hours_versions (partner_id, week)
    select id, '{"1":[["09:00","17:00"]],"2":[],"3":[],"4":[],"5":[],"6":[],"7":[]}' from public.partners where application_id = '${id}';
    update public.partner_applications set address_line1 = '12 Test Street', city = 'Bhopal', state_code = 'MP', pincode = '462001' where id = '${id}';
    update public.partner_listings l set lat = 23.25, lng = 77.41, pin_state = 'confirmed',
      pin_address_key = (select k.key from public.partner_listing_address(l.application_id) k), pin_set_at = now()
    where l.application_id = '${id}';`);
  await page.reload();
  await page.getByRole("button", { name: "Submit for HCQ review" }).click();
  await expect(page.getByText(/HCQ is reviewing your profile/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  const partner = localSql(`select id from public.partners where application_id = '${id}'`);
  asStaff(`select public.admin_decide_clinic_profile('${partner}', 'approve', null)`);
  await page.reload();
  await expect(page.getByText("HCQ approved your clinic profile.")).toBeVisible();
});

/** C2b-3c (docs/specs/clinic-c2b3c-logo.md §4): upload a logo; HCQ approves; it is the current logo. */
test("C2b-3c: a clinic uploads a logo; HCQ approves it", async ({ page }) => {
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const email = await signUp(page, "c2b3c-logo");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/profile`);
  await expect(page.getByText("No logo yet.")).toBeVisible();
  await page
    .locator(`input[type="file"][accept="image/jpeg,image/png"]`)
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("A new logo is waiting for HCQ.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Logo waiting for HCQ" })).toBeVisible();
  expect(await axe(page)).toEqual([]);

  const requestId =
    localSql(`select r.id from public.clinic_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.kind = 'logo' and r.status = 'pending'`);
  asStaff(`select public.admin_decide_clinic_change('${requestId}', 'approve', null)`);
  await page.reload();
  await expect(page.getByRole("img", { name: "Current logo" })).toBeVisible();
  // The image really loads (the page's image policy allows the signed storage link).
  expect(
    await page
      .getByRole("img", { name: "Current logo" })
      .evaluate((img) => (img as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
});

/** C3a (docs/specs/doctor-c3a-record-and-profile.md §4): a doctor edits their own profile. */
test("C3a: a doctor writes a biography; verification wording is refused", async ({ page }) => {
  const email = await signUp(page, "c3a-doctor");
  const id = approve(email, "independent_doctor");
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Profile","consult_mode":"online","medical_registration_number":"E2E-REG-9"}' where id = '${id}';
    select public.partner_listing_ensure('${id}');
    select public.partner_create_doctor_record('${id}');`);
  await page.goto(`/w/${id}/doctor/profile`);
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
  await expect(page.getByText("E2E-REG-9")).toBeVisible();
  await page.getByLabel(/^Biography/).fill("A-CureXpress verified physician.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/Remove the words/).first()).toBeVisible();
  await page.getByLabel(/^Biography/).fill("Physician focused on diabetes and thyroid care.");
  await page.getByLabel(/^Languages you consult in/).fill("Hindi, English");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/^Biography/)).toHaveValue(
    "Physician focused on diabetes and thyroid care.",
  );
  expect(await axe(page)).toEqual([]);
});

/**
 * C3b-2 (docs/specs/doctor-c3b2-credential-changes-and-agreement.md §10): a doctor asks for a reviewed
 * qualifications change with a PDF proof and uploads the signed agreement; HCQ opens and approves.
 */
test("C3b-2: a doctor requests a credential change with proof and uploads the agreement", async ({
  page,
}) => {
  const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const email = await signUp(page, "c3b2-doctor");
  const id = approve(email, "independent_doctor");
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Changes","qualifications":"MBBS","speciality":"General physician","consult_mode":"online","medical_registration_number":"E2E-REG-8"}' where id = '${id}';
    select public.partner_listing_ensure('${id}');
    select public.partner_create_doctor_record('${id}');`);
  await page.goto(`/w/${id}/doctor/profile`);
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();

  await page
    .getByRole("button", { name: /Request a change\s*: Qualifications and speciality/ })
    .click();
  await page.getByLabel(/^Qualifications/).fill("MBBS, MD (Medicine)");
  await page.getByLabel(/^Speciality/).fill("Internal medicine");
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(page.getByText("Attach a proof document.")).toBeVisible();
  await page
    .getByLabel(/^Qualification certificate/)
    .setInputFiles({ name: "md.pdf", mimeType: "application/pdf", buffer: PDF });
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(
    page.getByText("Waiting for HCQ: MBBS, MD (Medicine) · Internal medicine"),
  ).toBeVisible();

  await page
    .locator(`input[type="file"][accept="application/pdf"]`)
    .setInputFiles({ name: "agreement.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(
    page.getByText(/^Uploaded on .*HCQ confirms it when verifying you\.$/),
  ).toBeVisible();
  expect(await axe(page)).toEqual([]);

  const fileId =
    localSql(`select r.file_id from public.doctor_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.status = 'pending'`);
  const requestId =
    localSql(`select r.id from public.doctor_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.status = 'pending'`);
  asStaff(`select public.admin_open_doctor_file('${fileId}');
    select public.admin_decide_doctor_change('${requestId}', 'approve', null)`);
  await page.reload();
  await expect(page.getByText("MBBS, MD (Medicine) · Internal medicine")).toBeVisible();
  await expect(page.getByText(/^Waiting for HCQ/)).toHaveCount(0);
});

/**
 * C4 (docs/specs/clinic-c4-doctor-links.md §8): a clinic asks to link a Registered Doctor (reference and
 * registration number), the doctor accepts, HCQ approves; both see the link; the doctor ends it.
 */
test("C4: a clinic and a doctor link up after HCQ approval, then the doctor ends it", async ({
  browser,
}) => {
  const clinicCtx = await browser.newContext();
  const doctorCtx = await browser.newContext();
  const clinic = await clinicCtx.newPage();
  const doctor = await doctorCtx.newPage();
  const clinicEmail = await signUp(clinic, "c4-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const doctorEmail = await signUp(doctor, "c4-doctor");
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Linked","speciality":"Paediatrics","consult_mode":"both","medical_registration_number":"MP 7788"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
      size_bytes, review_state, pending_expires_at, uploaded_at)
    values ('${doctorApp}', '${doctorUid}', 'medical_registration_certificate', '${doctorUid}/e2e-c4-reg.pdf', 'application/pdf',
      100, 100, 'uploaded', now() + interval '1 hour', now());
    update public.partner_documents set verified_at = now() where application_id = '${doctorApp}';`);
  const doctorRef = localSql(
    `select reference from public.partners where application_id = '${doctorApp}'`,
  );

  await clinic.goto(`/w/${clinicApp}/clinic/doctors`);
  await expect(clinic.getByRole("heading", { level: 1, name: "Doctors" })).toBeVisible();
  await clinic.getByLabel(/^Doctor reference/).fill(doctorRef);
  await clinic.getByLabel(/^Doctor's medical registration number/).fill("MP 0000");
  await clinic.getByRole("button", { name: "Send request" }).click();
  await expect(
    clinic
      .getByText("No registered doctor matches that reference and registration number.")
      .first(),
  ).toBeVisible();
  await clinic.getByLabel(/^Doctor's medical registration number/).fill("mp7788");
  await clinic.getByRole("button", { name: "Send request" }).click();
  await expect(clinic.getByText("Dr E2E Linked", { exact: true })).toBeVisible();
  await expect(clinic.getByText("Waiting for an answer")).toBeVisible();
  expect(await axe(clinic)).toEqual([]);

  await doctor.goto(`/w/${doctorApp}/doctor/clinics`);
  await expect(doctor.getByRole("heading", { name: "Requests waiting for you" })).toBeVisible();
  await doctor.getByRole("button", { name: /^Accept/ }).click();
  await expect(doctor.getByText("Waiting for HCQ")).toBeVisible();
  expect(await axe(doctor)).toEqual([]);

  const linkId =
    localSql(`select l.id from public.clinic_doctor_links l join public.partners p on p.id = l.doctor_id
    where p.application_id = '${doctorApp}' and l.state = 'pending_hcq'`);
  asStaff(`select public.admin_decide_clinic_doctor_link('${linkId}', 'approve', null)`);
  await clinic.reload();
  await expect(clinic.getByRole("heading", { name: "Linked doctors" })).toBeVisible();
  await expect(clinic.getByText("Patients can book this link when bookings open.")).toBeVisible();

  await doctor.reload();
  await doctor.getByRole("button", { name: /^End link/ }).click();
  const dialog = doctor.getByRole("alertdialog");
  await dialog.getByLabel("Reason").fill("Moving to another city.");
  await dialog.getByRole("button", { name: "End link", exact: true }).click();
  await expect(doctor.getByRole("heading", { name: "Past links" })).toBeVisible();
  await expect(doctor.getByText(/Ended by the doctor on/)).toBeVisible();
  await clinicCtx.close();
  await doctorCtx.close();
});

/**
 * C5a (docs/specs/clinic-c5a-doctor-timings.md §7): a doctor sets online timings; a linked clinic proposes
 * clinic timings (an overlap is refused); the doctor accepts.
 */
test("C5a: doctor online timings, a clinic proposal refused for overlap, then accepted", async ({
  browser,
}) => {
  const clinicCtx = await browser.newContext();
  const doctorCtx = await browser.newContext();
  const clinic = await clinicCtx.newPage();
  const doctor = await doctorCtx.newPage();
  const clinicEmail = await signUp(clinic, "c5a-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const doctorEmail = await signUp(doctor, "c5a-doctor");
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  const clinicUid = userIdByEmail(clinicEmail);
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Timings","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 5566"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.shop_hours_versions (partner_id, week)
    select id, '{"1":[["09:00","18:00"]],"2":[["09:00","18:00"]],"3":[],"4":[],"5":[],"6":[],"7":[]}' from public.partners where application_id = '${clinicApp}';
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${clinicUid}', '${doctorUid}', now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${doctorApp}');`);

  await doctor.goto(`/w/${doctorApp}/doctor/availability`);
  await expect(
    doctor.getByRole("heading", { level: 1, name: "Availability and leave" }),
  ).toBeVisible();
  await doctor.getByRole("button", { name: "Change online timings" }).click();
  await doctor.getByRole("switch", { name: "Monday" }).click();
  await doctor.getByLabel("Monday: From").selectOption("09:00");
  await doctor.getByLabel("Monday: To").selectOption("12:00");
  await doctor.getByRole("button", { name: "Save online timings" }).click();
  await expect(doctor.getByText("In effect").first()).toBeVisible();
  expect(await axe(doctor)).toEqual([]);

  await clinic.goto(`/w/${clinicApp}/clinic/schedule`);
  const timings = clinic.getByRole("region", { name: "Doctors' timings" });
  await expect(timings.getByText("Dr E2E Timings", { exact: true })).toBeVisible();
  await timings.getByRole("button", { name: /^Propose timings/ }).click();
  await timings.getByRole("switch", { name: "Monday" }).click();
  await timings.getByLabel("Monday: From").selectOption("11:00");
  await timings.getByLabel("Monday: To").selectOption("13:00");
  await timings.getByRole("button", { name: "Send to the doctor" }).click();
  await expect(
    clinic
      .getByText("These timings overlap the doctor's timings elsewhere. Choose other times.")
      .first(),
  ).toBeVisible();
  await timings.getByLabel("Monday: From").selectOption("13:00");
  await timings.getByLabel("Monday: To").selectOption("15:00");
  await timings.getByRole("button", { name: "Send to the doctor" }).click();
  await expect(timings.getByText("Waiting for the doctor")).toBeVisible();
  expect(await axe(clinic)).toEqual([]);

  await doctor.reload();
  await expect(doctor.getByText("Proposed by the clinic")).toBeVisible();
  await doctor.getByRole("button", { name: /^Accept timings/ }).click();
  await expect(doctor.getByText("Proposed by the clinic")).toHaveCount(0);
  await clinic.reload();
  await expect(timings.getByText("Waiting for the doctor")).toHaveCount(0);
  await expect(timings.getByText("1:00 PM – 3:00 PM")).toBeVisible();
  await clinicCtx.close();
  await doctorCtx.close();
});

/**
 * C5b (docs/specs/clinic-c5b-fees-modes-slots.md §6): the doctor sets fees and previews free slots; the clinic
 * sees the fee at its clinic and switches visits off.
 */
test("C5b: doctor fees and slot preview; the clinic switches visits off", async ({ browser }) => {
  const clinicCtx = await browser.newContext();
  const doctorCtx = await browser.newContext();
  const clinic = await clinicCtx.newPage();
  const doctor = await doctorCtx.newPage();
  const clinicEmail = await signUp(clinic, "c5b-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const doctorEmail = await signUp(doctor, "c5b-doctor");
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  const clinicUid = userIdByEmail(clinicEmail);
  const every = (iv: string) =>
    `{"1":${iv},"2":${iv},"3":${iv},"4":${iv},"5":${iv},"6":${iv},"7":${iv}}`;
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Fees","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 3344"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.partner_documents (application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size,
      size_bytes, review_state, pending_expires_at, uploaded_at)
    values ('${doctorApp}', '${doctorUid}', 'medical_registration_certificate', '${doctorUid}/e2e-c5b-reg.pdf', 'application/pdf',
      100, 100, 'uploaded', now() + interval '1 hour', now());
    update public.partner_documents set verified_at = now() where application_id = '${doctorApp}';
    insert into public.shop_hours_versions (partner_id, week)
    select id, '${every('[["09:00","18:00"]]')}' from public.partners where application_id = '${clinicApp}';
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${clinicUid}', '${doctorUid}', now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${doctorApp}');
    insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
    select d.id, null, '${every('[["09:00","12:00"]]')}', 15, public.ist_today(), 'active', 'doctor', '${doctorUid}'
    from public.partners d where d.application_id = '${doctorApp}';
    insert into public.doctor_schedule_versions (doctor_id, link_id, week, slot_minutes, effective_from, state, proposed_side, proposed_by)
    select l.doctor_id, l.id, '${every('[["13:00","17:00"]]')}', 30, public.ist_today(), 'active', 'clinic', '${clinicUid}'
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';`);

  await doctor.goto(`/w/${doctorApp}/doctor/availability`);
  await doctor
    .getByLabel(/^Fee \(₹\)/)
    .first()
    .fill("50");
  await doctor.getByRole("button", { name: "Save fee" }).first().click();
  await expect(doctor.getByText(/Enter whole rupees from/).first()).toBeVisible();
  await doctor
    .getByLabel(/^Fee \(₹\)/)
    .first()
    .fill("500");
  await doctor.getByRole("button", { name: "Save fee" }).first().click();
  await expect(doctor.getByRole("status").filter({ hasText: "Fee saved" }).first()).toBeVisible();
  await doctor
    .getByLabel(/^Fee \(₹\)/)
    .nth(1)
    .fill("700");
  await doctor.getByRole("button", { name: "Save fee" }).nth(1).click();
  await expect(doctor.getByRole("status").filter({ hasText: "Fee saved" }).first()).toBeVisible();
  await doctor.getByRole("button", { name: "Preview the next 7 days" }).first().click();
  await expect(
    doctor.getByText("Free appointment times (IST). Bookings open later.").first(),
  ).toBeVisible();
  expect(await axe(doctor)).toEqual([]);

  await clinic.goto(`/w/${clinicApp}/clinic/schedule`);
  const timings = clinic.getByRole("region", { name: "Doctors' timings" });
  await expect(timings.getByText(/Fee at your clinic: ₹700/)).toBeVisible();
  await timings.getByRole("switch", { name: "Visits at this clinic for Dr E2E Fees" }).click();
  await expect(timings.getByText("Visits at the clinic are off.")).toBeVisible();
  await timings.getByRole("button", { name: "Preview the next 7 days" }).click();
  await expect(timings.getByText("Visits at the clinic are switched off.")).toBeVisible();
  expect(await axe(clinic)).toEqual([]);
  await clinicCtx.close();
  await doctorCtx.close();
});
