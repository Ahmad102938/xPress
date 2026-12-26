import { expect, test } from "@playwright/test";
import { seed } from "./booking-fixture";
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
  const where = page.getByRole("region", { name: "Where to consult" });
  await expect(where.getByText("Weekly timings in IST. Call the clinic to book.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Book a visit/ })).toHaveCount(0);
  await expect(
    page
      .locator("main")
      .getByText("Find this doctor's clinics and timings here. Call the clinic to book."),
  ).toBeVisible();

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
  const where = page.getByRole("region", { name: "Where to consult" });
  await expect(where.getByRole("link", { name: /^Book a visit/ })).toHaveAttribute(
    "href",
    new RegExp(`/book/${open.clinic}/${open.doctor}$`),
  );
  await expect(where.getByText("Pay at the clinic for this visit.")).toBeVisible();
  await expect(where.getByText("Weekly timings in IST. Book a visit where shown.")).toBeVisible();
});

test("switch open, doctor's own booking off: no Book button and /book explains why", async ({
  page,
}) => {
  setOpen(true);
  await page.goto(`/doctors/${off.doctor}`);
  await expect(page.getByRole("region", { name: "Where to consult" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Book a visit/ })).toHaveCount(0);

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
