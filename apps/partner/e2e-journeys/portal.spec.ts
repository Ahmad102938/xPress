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
  // A toast still fading in reads as faint text: let entrance animations end first (endless ones are skipped).
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map(
      (v) =>
        `${v.id}: ${v.nodes.length}${process.env.AXE_DEBUG ? " " + v.nodes.map((n) => n.target.join(" ") + " " + (n.any[0]?.message ?? "")).join(" | ") : ""}`,
    );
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
    await expect(page.getByText(`E2E Portal ${type}`).first()).toBeVisible();
    await expect(page.getByText("Registered partner").first()).toBeVisible();
    if (type === "shop") {
      // Shops keep the identity header; the real workspace never shows the Verified badge.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
      await expect(page.locator("h1 + p")).toContainText("Registered partner");
      await expect(page.locator("h1 + p")).not.toContainText("Verified");
      return;
    }
    // D2 / UI-R2: doctor and clinic heroes greet by time of day; a real workspace never shows Verified.
    const hero = page.getByRole("region", { name: /^Good (morning|afternoon|evening)/ });
    await expect(hero).toContainText("Registered partner");
    await expect(hero).not.toContainText("Verified");
    // A clinic's greeting has no "Dr."; a doctor's does.
    if (type === "clinic") await expect(hero.getByRole("heading")).not.toContainText("Dr.");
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
  // UI-R2: directory status is an item in "Finish your setup", with the reasons under it; the hero says it too.
  const directory = page
    .getByRole("region", { name: "Finish your setup" })
    .getByRole("link", { name: /Not visible to patients/ });
  await expect(directory).toContainText(/You have not agreed to be listed/);
  // Setup is open, so the dashboard never says "All set" above it.
  await expect(page.getByText("All set. Nothing needs you right now.")).toHaveCount(0);
  await expect(page.getByText(/CLN-[A-Z2-9]{6}/).first()).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  await expect(page.getByText("Patients can find you")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);

  await page.goto(`/w/${id}/clinic/profile`);
  await expect(page.getByText("Your location on the map").first()).toBeVisible();
  // UI-R2 §7.1: a clinic not in the directory is never told it is listed.
  const strip = page.getByRole("region", { name: "Your clinic status" });
  await expect(strip).toContainText("Patients cannot find your clinic yet.");
  await expect(strip).not.toContainText("Your clinic is listed");
  await expect(strip).toContainText("Not visible to patients");
  await expect(page.getByText(/^Ref\. CLN-[A-Z2-9]{6}$/)).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  // C4: the Doctors page is real (links from the database); Appointments is still to come.
  await page.goto(`/w/${id}/clinic/doctors`);
  await expect(page.getByText(/No doctors linked yet/)).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  // C7a: the Appointments page is real too (no bookings yet).
  await page.goto(`/w/${id}/clinic/appointments`);
  await expect(page.getByText("No visits in these 7 days.")).toBeVisible();
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  await page.goto(`/w/${id}/help`);
  await expect(page.getByText(/TODO_HCQ/)).toHaveCount(0);
  // BP0a B3: example-only items are not in a real clinic's menu, and their URLs go elsewhere.
  const menu = page.getByRole("navigation", { name: "Workspace menu" });
  await expect(menu.getByRole("link", { name: /^Clinic profile/ }).first()).toBeAttached();
  await expect(menu.getByRole("link", { name: /^Services and booking rules/ })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: /^Documents/ })).toHaveCount(0);
  await page.goto(`/w/${id}/clinic/services`);
  await page.waitForURL(`**/w/${id}/clinic/profile`);
  await page.goto(`/w/${id}/documents`);
  await expect(page.getByText("Page not found").first()).toBeVisible();
  // OD-6 / D1: the real dashboard has no empty placeholder panel; its Today card leads to the appointments.
  await page.goto(`/w/${id}/clinic`);
  await expect(page.getByRole("link", { name: "See all appointments" })).toHaveAttribute(
    "href",
    new RegExp(`/w/${id}/clinic/appointments$`),
  );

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
  // D2: the real dashboard shows the reference in its header (the directory card moved into "Your setup").
  await expect(
    page
      .getByRole("region", { name: /^Good (morning|afternoon|evening)/ })
      .getByText(/^DOC-[A-Z2-9]{6}$/),
  ).toBeVisible();
  await expect(page.getByText("Online only")).toHaveCount(0);
  await expect(page.getByText(/on the map/)).toHaveCount(0);
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  // BP0a B3: fees are set on Availability; the example-only Fees page sends a real doctor there.
  await page.goto(`/w/${id}/doctor/fees`);
  await page.waitForURL(`**/w/${id}/doctor/availability`);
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
  await admin.getByRole("button", { name: "Save changes" }).first().click();
  // The exact words: /saved/i also matches the "unsaved changes" status shown before the save.
  await expect(admin.getByText("Changes saved.").filter({ visible: true }).first()).toBeVisible();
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
  // UI-R2: the request is a dialog; the table row then shows it under review.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Asked: E2E Renamed Clinic")).toBeVisible();
  expect(await axe(page)).toEqual([]);

  const requestId =
    localSql(`select r.id from public.clinic_change_requests r join public.partners p on p.id = r.partner_id
    where p.application_id = '${id}' and r.status = 'pending'`);
  asStaff(`select public.admin_decide_clinic_change('${requestId}', 'approve', null)`);
  await page.reload();
  await expect(page.getByText("E2E Renamed Clinic").first()).toBeVisible();
  await expect(page.getByText(/Under review/)).toHaveCount(0);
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
  await page.getByRole("button", { name: /Request a change\s*: Address/ }).click();
  await page.getByLabel(/^Address line 1/).fill("5 New Market Road");
  await page.getByLabel(/^City/).fill("Indore");
  await page.getByLabel(/^State/).selectOption("MP");
  await page.getByLabel(/^Pincode/).fill("452001");
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 22.7196, longitude: 75.8577 });
  await page.getByRole("button", { name: "Use my current location" }).click();
  await expect(page.getByText("Pin at 22.719600, 75.857700.")).toBeVisible();
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(page.getByText(/Asked: 5 New Market Road, Indore, 452001/)).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "HCQ review" })).toBeVisible();
  await expect(page.getByText(/· [0-4] of 4 ready/)).toBeVisible();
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
  // UI-R2 T3: the logo is chosen in a dialog (drop area), then sent to HCQ.
  await page.getByRole("button", { name: "Upload a new logo" }).click();
  const logoDialog = page.getByRole("dialog", { name: "Change Logo" });
  await logoDialog
    .locator(`input[type="file"][accept="image/jpeg,image/png"]`)
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(logoDialog.getByText("logo.png")).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await logoDialog.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(logoDialog).toHaveCount(0);
  await expect(page.getByText(/^Under review/)).toBeVisible();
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

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §5-§6): custom tags and clinic photos, shown at once. */
test("C11: a clinic adds custom tags and a photo; HCQ hides it; the clinic sees why", async ({
  page,
}) => {
  // A 4x3 PNG: the browser re-encodes it as a JPEG without metadata before upload.
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGM4UaEBRww4OQBQxhDhqjivfwAAAABJRU5ErkJggg==",
    "base64",
  );
  const email = await signUp(page, "c11-photos");
  const id = approve(email, "clinic");
  clinicRecord(id);
  await page.goto(`/w/${id}/clinic/profile`);

  // Tags: one saves and shows in the preview; a claim is refused by the database.
  const tags = page.getByLabel(/^Add your own facilities/);
  await tags.fill("Dental chair");
  await tags.press("Enter");
  await expect(page.getByText("1 of 10")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("region", { name: "How patients see your clinic" }).getByText("Dental chair"),
  ).toBeAttached();
  await tags.fill("Best clinic in Bhopal");
  await tags.press("Enter");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(page.getByText(/One of these tags can't be shown/).first()).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).first().click();

  // Photos: the confirmation is required, then the photo is live.
  const photos = page.getByRole("region", { name: "Clinic photos" });
  await expect(photos.getByText("No photos yet.", { exact: false })).toBeVisible();
  await photos.getByRole("button", { name: "Add a photo" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a clinic photo" });
  await dialog
    .locator(`input[type="file"][accept="image/jpeg,image/png"]`)
    .setInputFiles({ name: "waiting-area.png", mimeType: "image/png", buffer: PNG });
  await dialog.getByRole("button", { name: "Upload photo" }).click();
  await expect(dialog.getByText("Please confirm before uploading.")).toBeVisible();
  await dialog.getByLabel(/No patients, other people's faces or documents/).check();
  expect(await axe(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Upload photo" }).click();
  await expect(dialog).toHaveCount(0);
  const img = photos.getByRole("img", { name: /^Photo 1 of / });
  await expect(img).toBeVisible();
  // The frame shows before its bytes arrive, so wait for the picture itself.
  await expect
    .poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(photos.getByText("1 of 8")).toBeVisible();
  // What reached storage is a JPEG (re-encoded in the browser).
  expect(
    localSql(`select f.declared_mime from public.clinic_photos c join public.shop_files f on f.id = c.file_id
      join public.partners p on p.id = c.partner_id where p.application_id = '${id}'`),
  ).toBe("image/jpeg");
  expect(await axe(page)).toEqual([]);

  // HCQ hides it: the clinic sees the reason, not the image.
  const photoId =
    localSql(`select c.id from public.clinic_photos c join public.partners p on p.id = c.partner_id
    where p.application_id = '${id}'`);
  asStaff(
    `select public.admin_hide_clinic_photo('${photoId}', 'A patient face is visible', false)`,
  );
  await page.reload();
  await expect(photos.getByText("Hidden by HCQ")).toBeVisible();
  await expect(photos.getByText("Reason: A patient face is visible")).toBeVisible();
  await expect(photos.getByRole("img", { name: /^Photo 1 of / })).toHaveCount(0);
  expect((await page.request.get(`/api/photo/clinic/${id}/${photoId}`)).status()).toBe(404);

  // The clinic removes it, which frees the slot.
  await photos.getByRole("button", { name: "Remove photo 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove photo" }).click();
  await expect(photos.getByText("No photos yet.", { exact: false })).toBeVisible();
});

/** C3a (docs/specs/doctor-c3a-record-and-profile.md §4): a doctor edits their own profile. */
test("C3a: a doctor writes a biography; verification wording is refused", async ({ page }) => {
  const email = await signUp(page, "c3a-doctor");
  const id = approve(email, "independent_doctor");
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Profile","consult_mode":"online","medical_registration_number":"E2E-REG-9"}' where id = '${id}';
    select public.partner_listing_ensure('${id}');
    select public.partner_create_doctor_record('${id}');`);
  await page.goto(`/w/${id}/doctor/profile`);
  await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(page.getByText("E2E-REG-9")).toBeVisible();
  await page.getByLabel(/^Biography/).fill("A-CureXpress verified physician.");
  // UI-R1 T3: unsaved changes ask before an in-app link leaves the page; Stay keeps them.
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  const leave = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on this page" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${id}/doctor/profile$`));
  await expect(page.getByLabel(/^Biography/)).toHaveValue("A-CureXpress verified physician.");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(page.getByText(/Remove the words/).first()).toBeVisible();
  await page.getByLabel(/^Biography/).fill("Physician focused on diabetes and thyroid care.");
  await page.getByLabel(/^Languages you consult in/).fill("Hindi, English");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/^Biography/)).toHaveValue(
    "Physician focused on diabetes and thyroid care.",
  );
  // UI-R1: languages are chips, years use the stepper, and the preview follows the form.
  await expect(page.getByRole("button", { name: "Remove Hindi" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove English" })).toBeVisible();
  await page.getByRole("button", { name: "One year more" }).click();
  const preview = page.getByRole("region", { name: "How patients see you" });
  await expect(preview).toContainText("0 years of experience");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/^Years of experience/)).toHaveValue("0");
  await expect(page.getByRole("region", { name: "Your status" })).toContainText(
    "Registered Doctor",
  );
  expect(await axe(page)).toEqual([]);
  for (const width of [375, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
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
  await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();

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
  // UI-R1 T3: the request is a dialog; the chosen proof shows by name, and the D3 note says what approval changes.
  const request = page.getByRole("dialog", { name: /Request a change: Qualifications/ });
  await expect(request.getByText("md.pdf")).toBeVisible();
  await expect(request.getByText(/badge is paused and bookings are switched off/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(
    // UI-R1: the credentials table shows the request as "Under review" with what was asked for.
    page.getByText("Asked for: MBBS, MD (Medicine) · Internal medicine"),
  ).toBeVisible();

  await page
    .locator(`input[type="file"][accept="application/pdf"]`)
    .setInputFiles({ name: "agreement.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(
    page.getByRole("region", { name: "Your status" }).getByText(/^Uploaded /),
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
  await expect(page.getByText(/^Asked for:/)).toHaveCount(0);
});

/**
 * DP1 (docs/specs/doctor-dp1-profile-details.md): conditions and work history save at once; education and a photo
 * go to HCQ; the first education list keeps bookings; the doctor sees and removes their own photo.
 */
test("DP1: a doctor adds conditions, work history, education and a photo", async ({ page }) => {
  const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEElEQVR4nGM4UaEBRww4OQBQxhDhqjivfwAAAABJRU5ErkJggg==",
    "base64",
  );
  const email = await signUp(page, "dp1-doctor");
  const id = approve(email, "independent_doctor");
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Details","qualifications":"MBBS","speciality":"General physician","consult_mode":"both","medical_registration_number":"E2E-REG-7","state_medical_council":"Test Medical Council"}' where id = '${id}';
    select public.partner_listing_ensure('${id}');
    select public.partner_create_doctor_record('${id}');`);
  const partner = `(select id from public.partners where application_id = '${id}')`;
  localSql(
    `update public.doctor_profiles set booking_enabled = true, booking_set_at = now() where partner_id = ${partner}`,
  );
  await page.goto(`/w/${id}/doctor/profile`);

  await page.getByLabel(/^Conditions you treat/).selectOption({ label: "Diabetes" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Add experience" }).click();
  await expect(page.getByLabel(/^Role/)).toBeFocused();
  await page.getByLabel(/^Role/).fill("Consultant");
  await page.getByLabel(/^Hospital or clinic/).fill("Test Hospital");
  await page.getByLabel(/^Start year/).fill("2015");
  await page.getByLabel("I work here now").check();
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(
    page.getByRole("status").filter({ hasText: "Changes saved." }).first(),
  ).toBeVisible();
  await page.reload();
  const preview = page.getByRole("region", { name: "How patients see you" });
  await expect(preview).toContainText("Diabetes");
  await expect(preview).toContainText("Consultant, Test Hospital, 2015 to present");

  // Education: a first list says the badge and bookings stay.
  await page.getByRole("button", { name: /Request a change\s*: Education/ }).click();
  const education = page.getByRole("dialog", { name: /Request a change: Education/ });
  await expect(education.getByText(/Your badge and bookings stay as they are/)).toBeVisible();
  await education.getByLabel(/^Degree/).fill("MBBS");
  await education.getByLabel(/^College or university/).fill("Test Medical College");
  await education.getByLabel(/^Year completed/).fill("2009");
  await education
    .getByLabel(/^Certificates for every entry/)
    .setInputFiles({ name: "mbbs.pdf", mimeType: "application/pdf", buffer: PDF });
  expect(await axe(page)).toEqual([]);
  await education.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(education).toBeHidden();
  await expect(page.getByText(/MBBS, Test Medical College, 2009/).first()).toBeVisible();

  // Photo: the browser turns the PNG into a JPEG; the confirmation is required.
  await page.getByRole("button", { name: /Request a change\s*: Photo/ }).click();
  const photo = page.getByRole("dialog", { name: /Request a change: Photo/ });
  await photo
    .locator('input[type="file"]')
    .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await photo.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(photo.getByText("Confirm this before sending.")).toBeVisible();
  await photo.getByLabel(/^I am the only person/).check();
  await photo.getByRole("button", { name: "Send to HCQ" }).click();
  await expect(photo).toBeHidden();
  const pendingPhoto = page.getByRole("img", { name: "The photo you sent" });
  await expect(pendingPhoto).toBeVisible();
  expect(await pendingPhoto.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

  for (const kind of ["education", "photo"]) {
    const [request, file] = localSql(
      `select id || ' ' || file_id from public.doctor_change_requests where partner_id = ${partner} and kind = '${kind}' and status = 'pending'`,
    ).split(" ");
    asStaff(`select public.admin_open_doctor_file('${file}');
      select public.admin_decide_doctor_change('${request}', 'approve', null)`);
  }
  expect(
    localSql(`select booking_enabled from public.doctor_profiles where partner_id = ${partner}`),
  ).toBe("t");
  await page.reload();
  await expect(page.getByRole("img", { name: "Your current photo" })).toBeVisible();
  await expect(page.getByText(/^Asked for:/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  const shots = process.env.DP1_SNAPSHOT_DIR;
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    if (shots) await page.screenshot({ path: `${shots}/dp1-profile.${width}.png`, fullPage: true });
  }

  // Changing approved education warns; the photo comes down at once.
  await page.getByRole("button", { name: /Request a change\s*: Education/ }).click();
  await expect(education.getByText(/badge is paused and bookings are switched off/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/dp1-education-dialog.png` });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Remove photo" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("No photo", { exact: true })).toBeVisible();
  expect((await page.request.get(`/api/photo/doctor/${id}`)).status()).toBe(404);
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

/** C7a (docs/specs/clinic-c7a-at-clinic-booking.md §6): the clinic marks a booked patient arrived, then completed. */
test("C7a: a clinic marks a patient arrived and the visit completed", async ({ page, browser }) => {
  const clinicEmail = await signUp(page, "c7a-clinic");
  // BP0a B7: the doctor signs in on their own device to see the visit too.
  const doctorCtx = await browser.newContext();
  const doctorPage = await doctorCtx.newPage();
  const doctorEmail = await signUp(doctorPage, "c7a-doctor");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const clinicUid = userIdByEmail(clinicEmail);
  const patientEmail = uniqueEmail("c7a-patient");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${patientEmail}', now(), '{}', now(), now());`);
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  const patientUid = userIdByEmail(patientEmail);
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Visits","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 2211"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${clinicUid}', '${doctorUid}', now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${doctorApp}');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 50000, '${doctorUid}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';
    with p as (insert into public.patient_profiles (full_name) values ('E2E Visit Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patientUid}', id, 'self' from p;
    -- Started 5 minutes ago, but never yesterday (just after midnight it would leave today's list).
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-E2EVISIT', pa.patient_profile_id, '${patientUid}', 'E2E Visit Patient', '+919000000088', l.doctor_id, l.clinic_id, l.id,
      greatest(now() - interval '5 minutes', public.ist_today()::timestamp at time zone 'Asia/Kolkata'), now() + interval '25 minutes', 50000, f.id
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id
    join public.profile_access pa on pa.account_id = '${patientUid}'
    where d.application_id = '${doctorApp}';`);

  // OF1: the visit was booked with an HCQ offer of ₹100.
  localSql(`with o as (insert into public.offers (reference, state, name, title_en, title_hi, kind, amount_paise, starts_at, ends_at,
        max_uses, max_uses_per_account, budget_paise, clinic_budget_paise, created_by, activated_at)
      values ('OFR-E2EVST', 'active', 'E2E offer', 'E2E 100 off', 'E2E 100 off', 'automatic', 10000, now() - interval '1 day',
        now() + interval '9 days', 100, 5, 1000000, 500000, gen_random_uuid(), now()) returning id)
    insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise)
    select a.id, o.id, a.booked_by, 10000 from public.appointments a, o where a.reference = 'APT-E2EVISIT'`);

  // Booking notices (C7b-2): what the booking function sends, so the bell and the Appointments badge count it.
  localSql(
    `select public.appointment_notify(id, 'booked') from public.appointments where reference = 'APT-E2EVISIT'`,
  );
  await page.goto(`/w/${clinicApp}/clinic/appointments`);
  await expect(page.getByRole("heading", { level: 1, name: "Appointments" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Notifications, 1 unread" }).first()).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Workspace menu" });
  await expect(menu.getByRole("link", { name: /^Appointments\s*1 new/ })).toBeVisible();

  // C7c: the visit is one row (a link, no buttons); the phone is only on the visit's page.
  const row = page.getByRole("link", { name: /E2E Visit Patient/ });
  await expect(row).toHaveAttribute(
    "href",
    new RegExp(`/w/${clinicApp}/clinic/appointments/APT-E2EVISIT$`),
  );
  await expect(page.getByRole("button", { name: /^Arrived/ })).toHaveCount(0);
  await expect(page.getByText(/\+919000000088/)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await row.click();
  await page.waitForURL(`**/w/${clinicApp}/clinic/appointments/APT-E2EVISIT`);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Visit Patient" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: /breadcrumb/i }).getByText("APT-E2EVISIT"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /\+919000000088/ })).toBeVisible();
  await expect(page.getByText("Pay at the clinic", { exact: true })).toBeVisible();
  // OF1: the front desk sees the amount to collect and who pays the rest.
  const payment = page.locator("section").filter({ hasText: "Fee and payment" }).last();
  await expect(payment.getByText("₹500", { exact: true })).toBeVisible();
  await expect(payment.getByText("Collect from the patient")).toBeVisible();
  await expect(payment.getByText("₹400", { exact: true })).toBeVisible();
  await expect(payment.getByText(/HCQ repays this to your clinic/)).toBeVisible();
  await page.screenshot({ path: "test-results/of1-partner-visit-1280.png", fullPage: true });
  // The journey inserts the visit directly (no booking audit row), so the history starts empty.
  await expect(page.getByText("Nothing recorded yet.")).toBeVisible();
  // Opening the visit marks its notice read: the bell and the badge clear without "Mark all as read".
  await expect(
    page.getByRole("link", { name: "Notifications", exact: true }).first(),
  ).toBeVisible();
  await expect(menu.getByRole("link", { name: /1 new/ })).toHaveCount(0);
  expect(await axe(page)).toEqual([]);

  await page.getByRole("button", { name: /^Arrived/ }).click();
  await expect(page.getByText("by your clinic")).toBeVisible();
  await page.getByRole("button", { name: /^Completed/ }).click();
  await expect(page.getByRole("button", { name: /^Completed/ })).toHaveCount(0);
  // OF1: a wrong outcome can be corrected, and corrected back.
  const outcome = async (name: string) => {
    await page.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  await outcome("Change to no-show");
  await expect(page.getByRole("button", { name: "Change to completed" })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await outcome("Change to completed");
  await expect(page.getByRole("button", { name: "Change to no-show" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Visit Patient" })).toBeVisible();

  // Back returns to the list; the row now says Completed. Past keeps its view through the detail and back.
  await page.getByRole("link", { name: /Back to appointments/ }).click();
  await page.waitForURL(`**/w/${clinicApp}/clinic/appointments`);
  await expect(page.getByRole("link", { name: /E2E Visit Patient/ })).toContainText("Completed");
  await page.getByRole("link", { name: "Cancelled", exact: true }).click();
  await page.waitForURL(`**/clinic/appointments?view=cancelled`);
  await expect(page.getByText("No cancelled visits.")).toBeVisible();
  await page.goto(`/w/${clinicApp}/clinic/appointments/APT-E2EVISIT?view=cancelled`);
  await expect(page.getByRole("link", { name: /Back to appointments/ })).toHaveAttribute(
    "href",
    new RegExp(`/clinic/appointments\\?view=cancelled$`),
  );

  // Unknown and malformed references stay in the shell with a way back.
  for (const ref of ["APT-ZZZZZZZZ", "not-a-visit"]) {
    await page.goto(`/w/${clinicApp}/clinic/appointments/${ref}`);
    await expect(page.getByRole("heading", { name: "This visit is not available" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Workspace menu" })).toBeVisible();
  }
  expect(await axe(page)).toEqual([]);

  // The doctor's Appointments (UI-R1: was "Consultations"): same visit, their own words for who did what.
  await doctorPage.goto(`/w/${doctorApp}/doctor/consultations`);
  await expect(doctorPage.getByRole("heading", { level: 1, name: "Appointments" })).toBeVisible();
  await expect(doctorPage.getByRole("link", { name: /E2E Visit Patient/ })).toContainText(
    "Completed",
  );
  await doctorPage.getByRole("link", { name: /E2E Visit Patient/ }).click();
  await doctorPage.waitForURL(`**/w/${doctorApp}/doctor/consultations/APT-E2EVISIT`);
  await expect(doctorPage.getByText("by the clinic").first()).toBeVisible();
  // OF1: the doctor's fee is unchanged, and only the clinic corrects an outcome.
  await expect(doctorPage.getByText(/Your fee does not change/)).toBeVisible();
  await expect(doctorPage.getByRole("button", { name: /^Change to/ })).toHaveCount(0);
  await expect(doctorPage.getByRole("link", { name: /Back to appointments/ })).toBeVisible();
  expect(await axe(doctorPage)).toEqual([]);

  // DP4: the doctor reads the published review of that visit and reports it; it stays, and nothing names the patient.
  await doctorPage.goto(`/w/${doctorApp}/doctor/reviews`);
  await expect(doctorPage.getByText("You have no published reviews yet.")).toBeVisible();
  localSql(`insert into public.doctor_reviews (appointment_id, account_id, doctor_id, body)
      select id, booked_by, doctor_id, 'The doctor explained every step clearly.' from public.appointments where reference = 'APT-E2EVISIT';
    update public.doctor_reviews set status = 'approved', decided_at = now(), decided_by = gen_random_uuid(), version = version + 1
      where appointment_id = (select id from public.appointments where reference = 'APT-E2EVISIT');`);
  await doctorPage.goto(`/w/${doctorApp}/doctor/reviews`);
  await expect(doctorPage.getByText("The doctor explained every step clearly.")).toBeVisible();
  await expect(doctorPage.getByText(/Visit Patient|APT-E2EVISIT/)).toHaveCount(0);
  await doctorPage.getByRole("button", { name: /^Report/ }).click();
  expect(await axe(doctorPage)).toEqual([]);
  await doctorPage.getByRole("radio", { name: "It is untrue" }).check();
  await doctorPage.getByRole("button", { name: "Send report" }).click();
  await expect(doctorPage.getByText("Reported. HCQ is looking at it.")).toBeVisible();
  await doctorPage.screenshot({
    path: "test-results/dp4-partner-reviews-1280.png",
    fullPage: true,
  });
  await doctorPage.setViewportSize({ width: 360, height: 780 });
  await doctorPage.goto(`/hi/w/${doctorApp}/doctor/reviews`);
  await expect(doctorPage.getByText("The doctor explained every step clearly.")).toBeVisible();
  expect(
    await doctorPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  expect(await axe(doctorPage)).toEqual([]);

  // Hindi and a 360 px phone: the visit page has no sideways scroll.
  await doctorPage.setViewportSize({ width: 360, height: 780 });
  await doctorPage.goto(`/hi/w/${doctorApp}/doctor/consultations/APT-E2EVISIT`);
  await expect(
    doctorPage.getByRole("heading", { level: 1, name: "E2E Visit Patient" }),
  ).toBeVisible();
  await expect(doctorPage.getByText("क्या हुआ")).toBeVisible();
  expect(
    await doctorPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  expect(await axe(doctorPage)).toEqual([]);
  await doctorCtx.close();
});

/** C7b-1 (docs/specs/clinic-c7b1-front-desk-and-reschedule.md §6): front-desk staff reach appointments only. */
test("C7b-1: a clinic owner invites front-desk staff who see only appointments", async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext();
  const staffCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const staff = await staffCtx.newPage();
  const ownerEmail = await signUp(owner, "c7b1-owner");
  const id = approve(ownerEmail, "clinic");
  clinicRecord(id);
  const staffEmail = await signUp(staff, "c7b1-staff");

  await owner.goto(`/w/${id}/clinic/team`);
  await owner.getByLabel("Email address").fill(staffEmail);
  await owner.getByLabel(/^Clinic staff \(front desk\)/).check();
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByText(staffEmail)).toBeVisible();
  await expect(owner.getByText("Clinic staff (front desk)").first()).toBeVisible();

  await staff.goto("/dashboard");
  await staff.waitForURL("**/workspaces");
  await staff.getByRole("button", { name: "Accept" }).click();
  await staff.waitForURL(`**/w/${id}/clinic/appointments`);
  await expect(staff.getByRole("heading", { level: 1, name: "Appointments" })).toBeVisible();
  await expect(staff.getByText("No visits in these 7 days.")).toBeVisible();
  // C7c: front-desk staff see Upcoming only; Past in the URL falls back to Upcoming.
  await expect(staff.getByRole("navigation", { name: "Which visits" })).toHaveCount(0);
  await staff.goto(`/w/${id}/clinic/appointments?view=past`);
  await expect(staff.getByText("No visits in these 7 days.")).toBeVisible();
  // Every other clinic page sends front-desk staff back to Appointments.
  for (const path of ["clinic/profile", "clinic/team", "clinic/doctors", "clinic/schedule"]) {
    await staff.goto(`/w/${id}/${path}`);
    await staff.waitForURL(`**/w/${id}/clinic/appointments`);
  }
  await expect(staff.getByRole("navigation").getByRole("link", { name: "Team" })).toHaveCount(0);
  expect(await axe(staff)).toEqual([]);
  await ownerCtx.close();
  await staffCtx.close();
});

/** C8a (docs/specs/clinic-c8a-weekly-statements.md §6): a clinic sees its settled weekly statement. */
test("C8a: a clinic sees its weekly statement settled by HCQ", async ({ page }) => {
  const clinicEmail = await signUp(page, "c8a-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const clinicUid = userIdByEmail(clinicEmail);
  const doctorEmail = uniqueEmail("c8a-doctor");
  const patientEmail = uniqueEmail("c8a-patient");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', e, now(), '{}', now(), now()
    from unnest(array['${doctorEmail}', '${patientEmail}']) e;`);
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  const patientUid = userIdByEmail(patientEmail);
  asStaff("select 1");
  const staffUid = localSql(`select id from auth.users where email = 'e2e-reviewer@example.test'`);
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Weekly","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 4411"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at, decided_at)
    select c.id, d.id, 'active', 'clinic', '${clinicUid}', '${doctorUid}', now(), now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 60000, '${doctorUid}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';
    with p as (insert into public.patient_profiles (full_name) values ('E2E Weekly Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patientUid}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id, status)
    select 'APT-E2EWEEKL', pa.patient_profile_id, '${patientUid}', 'E2E Weekly Patient', l.doctor_id, l.clinic_id, l.id,
      now() - interval '20 days', now() - interval '20 days' + interval '30 minutes', 60000, f.id, 'completed'
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id join public.profile_access pa on pa.account_id = '${patientUid}'
    where d.application_id = '${doctorApp}';
    with s as (
      insert into public.settlement_statements (partner_id, week_start, visits, unmarked, no_shows, fees_paise, fee_bps,
        platform_fee_paise, amount_due_paise, due_to, issued_by)
      select clinic_id, (date_trunc('week', starts_at at time zone 'Asia/Kolkata'))::date, 1, 0, 0, 60000, 1000, 6000, 6000, 'hcq', '${staffUid}'
      from public.appointments where reference = 'APT-E2EWEEKL' returning id)
    insert into public.settlement_items (statement_id, appointment_id, fee_paise)
    select s.id, a.id, 60000 from s, public.appointments a where a.reference = 'APT-E2EWEEKL';
    update public.settlement_statements set status = 'settled', settled_by = '${staffUid}', settled_at = now(),
      settled_on = public.ist_today(), bank_reference = 'UTR E2E 7788'
    where partner_id = (select id from public.partners where application_id = '${clinicApp}');`);

  await page.goto(`/w/${clinicApp}/earnings`);
  await expect(page.getByRole("heading", { level: 1, name: "Earnings" })).toBeVisible();
  await expect(page.getByText("Weekly statements")).toBeVisible();
  await expect(page.getByText(/Due to HCQ: ₹60(\.00)?/)).toBeVisible();
  await expect(page.getByText(/Settled on/)).toBeVisible();
  await expect(page.getByText("E2E Weekly Patient")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  // OF1: the statement visit by visit, without the patient; another clinic's id is not found.
  await page.getByRole("link", { name: /^See visits/ }).click();
  await page.waitForURL(`**/w/${clinicApp}/earnings/*`);
  await expect(page.getByText(/APT-E2EWEEKL/)).toBeVisible();
  await expect(page.getByText("E2E Weekly Patient")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await page.goto(`/w/${clinicApp}/earnings/11111111-1111-4111-8111-111111111111`);
  await expect(page.getByText(/APT-E2EWEEKL/)).toHaveCount(0);
});

/** C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6): a clinic pauses and resumes its bookings. */
test("C10a: a clinic pauses and resumes bookings", async ({ page }) => {
  const clinicEmail = await signUp(page, "c10a-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  await page.goto(`/w/${clinicApp}/clinic/profile`);
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { level: 2, name: "Bookings", exact: true }) });
  await expect(card.getByText("Open", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Pause bookings" }).click();
  await expect(card.getByText("Paused", { exact: true })).toBeVisible();
  await expect(card.getByText(/Bookings are paused/)).toBeVisible();
  expect(
    localSql(`select paused_side from public.partners where application_id = '${clinicApp}'`),
  ).toBe("clinic");
  expect(await axe(page)).toEqual([]);
  await card.getByRole("button", { name: "Resume bookings" }).click();
  await expect(card.getByText("Open", { exact: true })).toBeVisible();
});

/** OF1 (docs/specs/offers-of1-discounts.md §3): the owner accepts HCQ offers, off by default. */
test("OF1: a clinic owner accepts HCQ offers and stops again", async ({ page }) => {
  const clinicEmail = await signUp(page, "of1-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const stored = () =>
    localSql(`select coalesce(bool_or(c.accepts_offers), false) from public.clinic_profiles c
      join public.partners p on p.id = c.partner_id where p.application_id = '${clinicApp}'`);
  await page.goto(`/w/${clinicApp}/clinic/profile`);
  await expect(page.getByText("Your clinic does not accept HCQ offers")).toBeVisible();
  for (const [button, text, value] of [
    ["Accept offers", "Your clinic accepts HCQ offers", "t"],
    ["Stop accepting offers", "Your clinic does not accept HCQ offers", "f"],
  ] as const) {
    await page.getByRole("button", { name: button, exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: button, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    expect(stored()).toBe(value);
    expect(await axe(page)).toEqual([]);
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(`/hi/w/${clinicApp}/clinic/profile`);
  await expect(page.getByText("आपका क्लिनिक HCQ ऑफ़र स्वीकार नहीं करता")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

/** C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): a clinic admin accepts HCQ's ownership proposal. */
test("C10b: a clinic admin accepts an ownership transfer and becomes owner", async ({ page }) => {
  const adminEmail = await signUp(page, "c10b-admin");
  const adminUid = userIdByEmail(adminEmail);
  const ownerEmail = uniqueEmail("c10b-owner");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${ownerEmail}', now(), '{}', now(), now());`);
  const clinicApp = approve(ownerEmail, "clinic");
  clinicRecord(clinicApp);
  const ownerUid = userIdByEmail(ownerEmail);
  asStaff("select 1");
  const staffUid = localSql(`select id from auth.users where email = 'e2e-reviewer@example.test'`);
  localSql(`insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
    select id, '${adminUid}', '${adminEmail}', 'clinic_admin', 'active', '${ownerUid}', now(), now()
    from public.partners where application_id = '${clinicApp}';
    insert into public.clinic_owner_transfers (partner_id, from_user_id, to_user_id, old_owner_stays, reason, proposed_by, expires_at)
    select id, '${ownerUid}', '${adminUid}', true, 'The clinic was sold', '${staffUid}', now() + interval '7 days'
    from public.partners where application_id = '${clinicApp}';`);

  await page.goto(`/w/${clinicApp}/clinic/team`);
  await expect(page.getByRole("heading", { level: 2, name: "Ownership transfer" })).toBeVisible();
  const accept = page.getByRole("button", { name: "Accept and become owner" });
  await expect(accept).toBeDisabled();
  await page.getByLabel(/I have read and accept the partner agreement/).check();
  await page.getByLabel(/List my business on A-CureXpress/).check();
  expect(await axe(page)).toEqual([]);
  await accept.click();
  await expect(page.getByRole("heading", { level: 2, name: "Ownership transfer" })).toHaveCount(0);
  expect(
    localSql(`select owner_user_id from public.partners where application_id = '${clinicApp}'`),
  ).toBe(adminUid);
  expect(
    localSql(`select string_agg(role || ':' || status, ',' order by created_at) from public.partner_members
      where user_id = '${ownerUid}'`),
  ).toBe("owner:transferred,clinic_admin:active");
});

/** D1 (docs/specs/clinic-d1-dashboard.md): the real clinic dashboard, every card links on; no sideways scroll at any width. */
test("D1: a clinic's dashboard shows today, doctors, setup and updates, and links to each", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const clinicEmail = await signUp(page, "d1-clinic");
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  const clinicUid = userIdByEmail(clinicEmail);
  const doctorEmail = uniqueEmail("d1-doctor");
  const patientEmail = uniqueEmail("d1-patient");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${doctorEmail}', now(), '{}', now(), now()),
           (gen_random_uuid(), 'authenticated', 'authenticated', '${patientEmail}', now(), '{}', now(), now());`);
  const doctorUid = userIdByEmail(doctorEmail);
  const patientUid = userIdByEmail(patientEmail);
  const doctorApp = approve(doctorEmail, "independent_doctor");
  // An active doctor with a fee but no timings yet, and one booked visit later today.
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Dash","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 3311"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${clinicUid}', '${doctorUid}', now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${doctorApp}');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 50000, '${doctorUid}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';
    with p as (insert into public.patient_profiles (full_name) values ('E2E Dash Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patientUid}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-DASHVST2', pa.patient_profile_id, '${patientUid}', 'E2E Dash Patient', '+919000000077', l.doctor_id, l.clinic_id, l.id,
      now() + interval '10 minutes', now() + interval '40 minutes', 50000, f.id
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id
    join public.profile_access pa on pa.account_id = '${patientUid}'
    where d.application_id = '${doctorApp}';
    select public.appointment_notify(id, 'booked') from public.appointments where reference = 'APT-DASHVST2';`);

  await page.goto(`/w/${clinicApp}/clinic`);
  // UI-R2: the doctor dashboard's parts with the clinic's facts.
  const hero = page.getByRole("region", { name: /^Good (morning|afternoon|evening)/ });
  await expect(hero).toContainText("1 doctor");
  await expect(hero).toContainText("E2E Dash Patient");
  await expect(hero).toContainText("Dr E2E Dash");
  await expect(hero.getByRole("link", { name: /View appointment/ })).toHaveAttribute(
    "href",
    new RegExp(`/clinic/appointments/APT-DASHVST2$`),
  );
  // Needs attention: the doctor without timings, linked to Schedule.
  const needs = page.getByRole("region", { name: /Needs attention/ });
  const fix = needs.getByRole("link", { name: /Dr E2E Dash: No timings yet/ });
  await expect(fix).toHaveAttribute("href", new RegExp(`/w/${clinicApp}/clinic/schedule$`));
  // Counts and the schedule: the visit counts, and its row names the doctor (never the clinic).
  await expect(page.getByRole("link", { name: /^Visits today\s*1\b/ })).toBeVisible();
  const schedule = page.getByRole("region", { name: "Today's schedule" });
  const row = schedule.getByRole("link", { name: /E2E Dash Patient/ });
  await expect(row).toHaveAttribute("href", new RegExp(`/clinic/appointments/APT-DASHVST2$`));
  await expect(row).toContainText("Dr E2E Dash");
  await expect(
    page.getByRole("region", { name: "Next 7 days" }).getByRole("link").first(),
  ).toHaveAccessibleName(/: [1-9]\d* visits?$/);
  // Doctors, setup, fees and updates.
  const doctors = page.getByRole("region", { name: "Your doctors" });
  await expect(doctors.getByRole("link", { name: /Dr E2E Dash/ })).toContainText("No timings yet");
  await expect(doctors.getByRole("link", { name: "Manage" })).toHaveAttribute(
    "href",
    new RegExp(`/w/${clinicApp}/clinic/doctors$`),
  );
  const setup = page.getByRole("region", { name: "Finish your setup" });
  await expect(setup.getByRole("link", { name: "Invite your team" })).toHaveAttribute(
    "href",
    new RegExp(`/w/${clinicApp}/clinic/team$`),
  );
  await expect(page.getByRole("region", { name: "Visit fees this week" })).toContainText(
    "Fees patients paid at your clinic",
  );
  const updates = page.getByRole("region", { name: /^Updates/ });
  await expect(updates.getByRole("link", { name: /New booking/ })).toHaveAttribute(
    "href",
    new RegExp(`/clinic/appointments/APT-DASHVST2$`),
  );
  expect(await axe(page)).toEqual([]);

  // Every width: no sideways scroll; screenshots for review.
  for (const width of [320, 360, 375, 768, 1024, 1280, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/w/${clinicApp}/clinic`);
    await expect(page.getByRole("region", { name: "Next 7 days" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px`,
    ).toBe(true);
    await page.screenshot({ path: `test-results/d1-dashboard-${width}.png`, fullPage: true });
  }
  expect(await axe(page)).toEqual([]);

  // A row opens its visit.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/w/${clinicApp}/clinic`);
  await page
    .getByRole("region", { name: "Today's schedule" })
    .getByRole("link", { name: /E2E Dash Patient/ })
    .first()
    .click();
  await page.waitForURL(`**/w/${clinicApp}/clinic/appointments/APT-DASHVST2`);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Dash Patient" })).toBeVisible();
  // Hindi on a phone (last: it sets the language cookie).
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/hi/w/${clinicApp}/clinic`);
  await expect(page.getByRole("heading", { name: "आपके डॉक्टर" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(await axe(page)).toEqual([]);
});

/** D2 (docs/specs/doctor-d2-dashboard.md): the real doctor dashboard, the D1 layout with the doctor's own cards. */
test("D2: a doctor's dashboard shows today, clinics, setup and updates, and links to each", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const doctorEmail = await signUp(page, "d2-doctor");
  const doctorApp = approve(doctorEmail, "independent_doctor");
  const doctorUid = userIdByEmail(doctorEmail);
  const clinicEmail = uniqueEmail("d2-clinic");
  const patientEmail = uniqueEmail("d2-patient");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${clinicEmail}', now(), '{}', now(), now()),
           (gen_random_uuid(), 'authenticated', 'authenticated', '${patientEmail}', now(), '{}', now(), now());`);
  const clinicUid = userIdByEmail(clinicEmail);
  const patientUid = userIdByEmail(patientEmail);
  const clinicApp = approve(clinicEmail, "clinic");
  clinicRecord(clinicApp);
  // Linked to one clinic with a fee but no timings yet, and one booked visit later today.
  localSql(`update public.partner_applications set type_details = '{"full_name":"Dr E2E Dtwo","speciality":"General physician","consult_mode":"both","medical_registration_number":"MP 4411"}' where id = '${doctorApp}';
    select public.partner_listing_ensure('${doctorApp}');
    select public.partner_create_doctor_record('${doctorApp}');
    insert into public.clinic_doctor_links (clinic_id, doctor_id, state, requested_side, requested_by, responded_by, responded_at)
    select c.id, d.id, 'pending_hcq', 'clinic', '${clinicUid}', '${doctorUid}', now()
    from public.partners c, public.partners d where c.application_id = '${clinicApp}' and d.application_id = '${doctorApp}';
    update public.clinic_doctor_links set state = 'active', decided_at = now()
    where doctor_id = (select id from public.partners where application_id = '${doctorApp}');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select l.doctor_id, l.id, 50000, '${doctorUid}' from public.clinic_doctor_links l
    join public.partners d on d.id = l.doctor_id where d.application_id = '${doctorApp}';
    with p as (insert into public.patient_profiles (full_name) values ('E2E Dtwo Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patientUid}', id, 'self' from p;
    insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id, link_id,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-DTWOVST3', pa.patient_profile_id, '${patientUid}', 'E2E Dtwo Patient', '+919000000066', l.doctor_id, l.clinic_id, l.id,
      now() + interval '10 minutes', now() + interval '40 minutes', 50000, f.id
    from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
    join public.doctor_fees f on f.link_id = l.id
    join public.profile_access pa on pa.account_id = '${patientUid}'
    where d.application_id = '${doctorApp}';
    select public.appointment_notify(id, 'booked') from public.appointments where reference = 'APT-DTWOVST3';`);

  await page.goto(`/w/${doctorApp}/doctor`);
  // Hero: the greeting, the DOC reference, online stays truthful, and the next visit opens in Consultations.
  const hero = page.getByRole("region", { name: /^Good (morning|afternoon|evening)/ });
  await expect(hero.getByText(/^DOC-[A-Z2-9]{6}$/)).toBeVisible();
  await expect(hero).toContainText("Online booking not open yet");
  await expect(hero).toContainText("E2E Dtwo Patient");
  await expect(hero.getByRole("link", { name: "View appointment" })).toHaveAttribute(
    "href",
    new RegExp(`/doctor/consultations/APT-DTWOVST3$`),
  );
  // Needs attention: the clinic without timings (to Availability) and the missing agreement (to Profile).
  const needs = page.getByRole("region", { name: /^Needs attention/ });
  await expect(
    needs.getByRole("link", { name: /E2E Portal clinic: No timings yet/ }),
  ).toHaveAttribute("href", new RegExp(`/w/${doctorApp}/doctor/availability$`));
  await expect(
    needs.getByRole("link", { name: /Upload your signed partner agreement/ }),
  ).toHaveAttribute("href", new RegExp(`/w/${doctorApp}/doctor/profile$`));
  // Today's schedule: the visit with its clinic, fee and status; Tomorrow is empty.
  const schedule = page.getByRole("region", { name: "Today's schedule" });
  const row = schedule.getByRole("link", { name: /E2E Dtwo Patient/ });
  await expect(row).toContainText("E2E Portal clinic");
  await expect(row).toContainText("₹500");
  await expect(row).toContainText("Booked");
  await expect(row).toHaveAttribute("href", new RegExp(`/doctor/consultations/APT-DTWOVST3$`));
  await schedule.getByRole("tab", { name: "Tomorrow" }).click();
  await expect(schedule.getByText("No visits tomorrow.")).toBeVisible();
  await schedule.getByRole("tab", { name: "Tomorrow" }).press("ArrowLeft");
  await expect(schedule.getByRole("tab", { name: "Today" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Next 7 days, clinics, fees, updates and setup.
  await expect(
    page
      .getByRole("region", { name: "Next 7 days" })
      .getByRole("link", { name: /1 visit$/ })
      .first(),
  ).toBeVisible();
  const clinics = page.getByRole("region", { name: "Your clinics" });
  await expect(clinics.getByRole("link", { name: /E2E Portal clinic/ })).toContainText(
    "No timings yet",
  );
  await expect(clinics.getByRole("link", { name: /E2E Portal clinic/ })).toContainText(
    "₹500 per visit · 1 visit in 7 days",
  );
  await expect(page.getByRole("region", { name: "Visit fees this week" })).toContainText("₹0");
  const updates = page.getByRole("region", { name: /^Updates/ });
  await expect(updates.getByRole("link", { name: /New booking/ })).toHaveAttribute(
    "href",
    new RegExp(`/doctor/consultations/APT-DTWOVST3$`),
  );
  const setup = page.getByRole("region", { name: "Finish your setup" });
  await expect(
    setup.getByRole("link", { name: /Upload your signed partner agreement/ }),
  ).toBeVisible();
  await expect(
    setup.getByRole("link", { name: /Set your online consultation timings/ }),
  ).toBeVisible();
  expect(await axe(page)).toEqual([]);
  // Mark all read clears the unread count.
  await updates.getByRole("button", { name: "Mark all read" }).click();
  await expect(updates.getByRole("button", { name: "Mark all read" })).toHaveCount(0);

  // Wide screens: the schedule and Updates end on the same line.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/w/${doctorApp}/doctor`);
  const bottomOf = async (name: string | RegExp) => {
    const box = await page.getByRole("region", { name }).boundingBox();
    return (box?.y ?? 0) + (box?.height ?? 0);
  };
  expect(
    Math.abs((await bottomOf("Today's schedule")) - (await bottomOf(/^Updates/))),
  ).toBeLessThanOrEqual(1);

  for (const width of [320, 360, 375, 768, 1024, 1280, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/w/${doctorApp}/doctor`);
    await expect(page.getByRole("region", { name: "Today's schedule" })).toBeVisible();
    await page.screenshot({ path: `test-results/d2-dashboard-${width}.png`, fullPage: true });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${width}px`,
    ).toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/w/${doctorApp}/doctor`);
  await page
    .getByRole("region", { name: "Today's schedule" })
    .getByRole("link", { name: /E2E Dtwo Patient/ })
    .click();
  await page.waitForURL(`**/w/${doctorApp}/doctor/consultations/APT-DTWOVST3`);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Dtwo Patient" })).toBeVisible();

  // Hindi on a phone (last: it sets the language cookie).
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/hi/w/${doctorApp}/doctor`);
  await expect(page.getByRole("heading", { name: "आज का शेड्यूल" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(await axe(page)).toEqual([]);
});
