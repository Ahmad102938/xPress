import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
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
 * VID1 (docs/specs/consult-video-livekit.md): the doctor's side with the LOCAL database and a fake camera. LiveKit itself is
 * replaced (VIDEO_PROVIDER=fake), so the call never connects; who may do what is real. Synthetic data only.
 */
test.use({
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});
test.beforeAll(() => {
  purgeJourneyUsers();
  resetLimits();
});
test.afterAll(() => purgeJourneyUsers());

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );

/** A signed-in approved doctor with an online fee; returns the workspace id. */
async function doctor(page: Page, tag: string): Promise<{ app: string; uid: string }> {
  const email = uniqueEmail(tag);
  await page.goto("/login");
  await signInWithEmail(page, email);
  await finishSignup(page, "Video Doctor");
  await page.waitForURL(/\/onboarding/);
  const uid = userIdByEmail(email);
  const app = localSql(`
    with a as (insert into public.partner_applications (owner_user_id, partner_type, status, business_name, submitted_at, reviewed_at,
        address_line1, city, state_code, pincode, type_details)
      values ('${uid}', 'independent_doctor', 'approved', 'Dr E2E Video', now(), now(), '12 Test Road', 'Bhopal', 'MP', '462001',
        '{"full_name":"Dr E2E Video","qualifications":"MBBS","speciality":"General physician","consult_mode":"online","medical_registration_number":"${tag}","state_medical_council":"Test"}') returning id),
    r as (insert into public.user_roles (user_id, role) values ('${uid}', 'partner') on conflict do nothing)
    select id from a`).trim();
  localSql(`select public.partner_listing_ensure('${app}'); select public.partner_create_doctor_record('${app}');
    insert into public.consents (user_id, consent_type, document_version, granted, source)
    values ('${uid}', 'partner_listing', 'draft-2026-11', true, 'email');
    insert into public.doctor_fees (doctor_id, link_id, amount_paise, set_by)
    select id, null, 40000, '${uid}' from public.partners where application_id = '${app}'`);
  return { app, uid };
}

test("a doctor starts, admits the waiting patient and ends for both", async ({ page, browser }) => {
  const { app } = await doctor(page, "video-doctor");
  const patientEmail = uniqueEmail("video-patient");
  localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${patientEmail}', now(), '{}', now(), now())`);
  const patient = userIdByEmail(patientEmail);
  localSql(`with p as (insert into public.patient_profiles (full_name) values ('E2E Video Patient') returning id)
    insert into public.profile_access (account_id, patient_profile_id, relationship) select '${patient}', id, 'self' from p`);
  localSql(`insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, doctor_id, mode, payment_mode,
      starts_at, ends_at, fee_paise, fee_id)
    select 'APT-EVVDEQ22', pa.patient_profile_id, '${patient}', 'E2E Video Patient', f.doctor_id, 'online', 'prepaid',
      now() - interval '1 minute', now() + interval '29 minutes', 40000, f.id
    from public.doctor_fees f join public.partners d on d.id = f.doctor_id, public.profile_access pa
    where d.application_id = '${app}' and pa.account_id = '${patient}'`);
  const id =
    localSql(`select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
    where a.reference = 'APT-EVVDEQ22'`).trim();
  const row = (columns: string) =>
    localSql(`select ${columns} from public.consultations where id = '${id}'`).trim();

  await page.goto(`/w/${app}/doctor/consultations`);
  await page.getByRole("link", { name: /^Start/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Video Patient");
  const response = await page.reload();
  expect(response?.headers()["permissions-policy"]).toContain("camera=(self), microphone=(self)");
  expect(response?.headers()["content-security-policy"]).toContain("ws://127.0.0.1:9");
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await serious(page)).toEqual([]);
  }

  // The patient enters the waiting room (their own session; the patient site's suite covers the screen).
  localSql(
    `update public.consultations set patient_seen_at = clock_timestamp(), status = 'waiting' where id = '${id}'`,
  );
  await expect(page.getByText("E2E Video Patient is in the waiting room")).toBeVisible();
  await page.getByRole("button", { name: "Start consultation" }).click();
  await page.getByRole("button", { name: "Admit" }).click();
  await expect(page.getByText("E2E Video Patient is in the waiting room")).toBeHidden();
  expect(row("status, admitted_at is not null")).toBe("live|t");
  await expect(page.getByText(/The call could not connect/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Leave" }).click();
  await page.getByRole("button", { name: "End for both" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End for both" }).click();
  await expect(page.getByText("The consultation has ended")).toBeVisible();
  expect(await serious(page)).toEqual([]);
  expect(row("status")).toBe("ended");

  // Another doctor cannot open it, and is never told it exists.
  const other = await (await browser.newContext()).newPage();
  const second = await doctor(other, "video-other");
  await other.goto(`/w/${second.app}/doctor/consultations/online/${id}`);
  await expect(other.getByText("E2E Video Patient")).toHaveCount(0);
  const answer = await other.evaluate(async (path) => {
    const r = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    return [r.status, await r.json()];
  }, `/api/v1/consultations/${id}/join`);
  expect(answer).toEqual([404, { error: "not_found" }]);
});
