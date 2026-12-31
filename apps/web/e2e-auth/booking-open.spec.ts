import { expect, test } from "@playwright/test";
import { asUser, mail, seed, selfProfile, TOMORROW } from "./booking-fixture";
import { deleteTestUsers, resetLimits, signUpWithEmail, uniqueEmail } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * BP0a B1 (docs/specs/booking-bp0a.md §8.1): a Book button shows only when booking is open everywhere: the
 * clinicBooking flag (on in this build), HCQ's database switch `clinic_booking_open` (read per request), and the
 * doctor's own booking switch (read with the places, cached 60 s, so each case seeds its doctor before any visit).
 * LOCAL database only (localSql guards it).
 */

const listingRef = (application: string) =>
  localSql(
    `select reference from public.partner_listings where application_id = '${application}'`,
  ).trim();
const doctorApp = (doctor: string) =>
  localSql(`select application_id from public.partners where id = '${doctor}'`).trim();
const setOpen = (on: boolean) =>
  localSql(
    `update public.app_settings set int_value = ${on ? 1 : 0} where key = 'clinic_booking_open';`,
  );

test.describe.configure({ mode: "serial" });

let open: { clinic: string; doctor: string };
let off: { clinic: string; doctor: string };

test.beforeAll(() => {
  purgeTestUsers();
  setOpen(false);
  const a = seed("open");
  const b = seed("doff");
  // The second doctor's own switch is off before any page reads the places.
  localSql(
    `update public.doctor_profiles set booking_enabled = false where partner_id = '${b.doctor}';`,
  );
  open = { clinic: listingRef(a.clinicApp), doctor: listingRef(doctorApp(a.doctor)) };
  off = { clinic: listingRef(b.clinicApp), doctor: listingRef(doctorApp(b.doctor)) };
});

test.afterAll(async () => {
  setOpen(false);
  await deleteTestUsers();
  purgeTestUsers();
});

test("switch closed: no Book button, no booking claim, and /book says booking is not open", async ({
  page,
}) => {
  setOpen(false);
  await page.goto(`/doctors/${open.doctor}`);
  const panel = page.getByRole("region", { name: "Book a visit" });
  await expect(
    panel.getByText("Online booking is not open yet. Contact the clinic to book."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^Book/ })).toHaveCount(0);
  await expect(
    page.locator("main").getByRole("button", { name: /^Book|^Choose a time/ }),
  ).toHaveCount(0);

  await resetLimits();
  await signUpWithEmail(page, uniqueEmail("bp0a-closed"), "Closed Patient");
  await page.goto(`/book/${open.clinic}/${open.doctor}`);
  await expect(page.locator("main").getByText("Booking is not open yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm booking" })).toHaveCount(0);
});

test("switch open: the doctor shows a Book button with the pay-at-the-clinic line", async ({
  page,
}) => {
  setOpen(true);
  await page.goto(`/doctors/${open.doctor}`);
  const panel = page.getByRole("region", { name: "Book a visit" });
  // DP3: the days and times are on the page; Book names the chosen one.
  await expect(panel.getByRole("button", { name: "Choose a time" })).toBeVisible();
  await expect(panel.getByRole("group", { name: "Days", exact: true })).toBeVisible();
  await expect(panel.getByText("Pay ₹500 at the clinic")).toBeVisible();
  await expect(panel.getByRole("radio", { name: /free times?$/ }).first()).toBeAttached();
  await expect(panel.getByText(/Cancel up to 2 hours before/)).toBeVisible();
  await expect(page.getByText(/free cancel|pay securely online/i)).toHaveCount(0);
});

test("switch open, doctor's own booking off: no Book button and /book explains why", async ({
  page,
}) => {
  setOpen(true);
  await page.goto(`/doctors/${off.doctor}`);
  await expect(
    page
      .getByRole("region", { name: "Book a visit" })
      .getByText("This doctor is not taking bookings here right now. Contact the clinic."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^Book/ })).toHaveCount(0);
  await expect(
    page.locator("main").getByRole("button", { name: /^Book|^Choose a time/ }),
  ).toHaveCount(0);

  await resetLimits();
  await signUpWithEmail(page, uniqueEmail("bp0a-doff"), "Off Patient");
  await page.goto(`/book/${off.clinic}/${off.doctor}`);
  await expect(
    page
      .locator("main")
      .getByText(
        "This doctor is not taking bookings at this clinic right now. Call the clinic to book.",
      ),
  ).toBeVisible();
});

test("signed out: /book names the visit, keeps the chosen time through sign-in, and is private (UI-P1)", async ({
  page,
}) => {
  setOpen(true);
  const date = /'(\d{4}-\d{2}-\d{2})/.exec(TOMORROW("10:00"))![1]!;
  const path = `/book/${open.clinic}/${open.doctor}?date=${date}&time=10%3A00`;
  const response = await page.goto(path);
  expect(response?.headers()["cache-control"]).toBe("private, no-store, max-age=0");
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Sign in to book" })).toBeVisible();
  await expect(page.locator('input[name="time"]')).toHaveCount(0);
  const login = new URL(
    (await main.getByRole("link", { name: "Sign in" }).getAttribute("href"))!,
    "http://localhost",
  );
  expect(login.pathname).toBe("/login");
  expect(login.searchParams.get("next")).toBe(path);

  await resetLimits();
  await signUpWithEmail(page, uniqueEmail("p1-kept"), "Kept Patient");
  await page.goto(login.searchParams.get("next")!);
  // DP3: the kept time counts as step 1 done, so the next question is who.
  await expect(page.getByRole("radio", { name: "Kept Patient (you)" })).toBeChecked();
  await expect(main.getByText(/10:00\sAM/).first()).toBeVisible();
  await page.getByRole("button", { name: /^Edit\s*: Choose a day/ }).click();
  await expect(page.locator('input[name="time"]:checked')).toHaveCount(1);
});

test("a confirmation address never shows a visit that is not the account's own (UI-P1 D5)", async ({
  page,
}) => {
  setOpen(true);
  await resetLimits();
  await signUpWithEmail(page, uniqueEmail("p1-other"), "Other Patient");
  localSql(`begin; ${asUser(mail("open", "p1"))}
    select public.book_clinic_appointment('${selfProfile(mail("open", "p1"))}', '${open.clinic}', '${open.doctor}', ${TOMORROW("11:00")}, 50000);
    commit;`);
  const id =
    localSql(`select a.id from public.appointments a join auth.users u on u.id = a.booked_by
    where u.email = '${mail("open", "p1")}'`).trim();
  for (const booked of [id, "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f", "not-an-id"]) {
    await page.goto(`/book/${open.clinic}/${open.doctor}?booked=${booked}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Appointment not found" }),
      booked,
    ).toBeVisible();
    await expect(page.getByText("Your visit is booked")).toHaveCount(0);
  }
  // Signed out: to sign-in, and the id stays out of its address.
  await page.context().clearCookies();
  await page.goto(`/book/${open.clinic}/${open.doctor}?booked=${id}`);
  await expect(page).toHaveURL(/\/login\?next=%2Fappointments$/);
});
