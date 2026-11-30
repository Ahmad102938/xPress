import { expect, test } from "@playwright/test";
import {
  admin,
  deleteTestUsers,
  emailCode,
  isDesktop,
  menuName,
  openPanel,
  panel,
  resetLimits,
  TEST_CODE,
  TEST_PHONES,
  uniqueEmail,
  userIdByEmail,
} from "./helpers";
import { localSql } from "./local-db";

test.beforeEach(async () => {
  await deleteTestUsers();
  await resetLimits();
});
test.afterAll(async () => {
  await deleteTestUsers();
});

test("closing Finish sign-up keeps the user signed in but blocked (CUJ 5)", async ({ page }) => {
  await openPanel(page);
  const dialog = panel(page);
  await dialog.getByLabel("Mobile number").fill(TEST_PHONES[2]);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByLabel("6-digit code").fill(TEST_CODE);
  await expect(dialog.getByRole("heading", { name: "Finish sign-up" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.goto("/doctors");
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Finish sign-up" }),
  ).toBeVisible();

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount&step=finish/);
  await expect(page.getByRole("heading", { name: "Finish sign-up" })).toBeVisible();
});

/*
 * docs/specs/partner-t1-patient-gate.md §10.2: an account that signed up on the partner site first
 * (profile + current Terms, no patient role) is sent to Finish sign-up on the patient site. Finishing
 * grants the patient role and keeps the stored name; the next sign-in skips Finish sign-up.
 */
test("a partner-first account finishes sign-up and keeps its stored name (T1 J2)", async ({
  page,
}) => {
  const email = uniqueEmail("partner-first");
  const { error } = await admin().auth.admin.createUser({ email, email_confirm: true });
  expect(error).toBeNull();
  const id = await userIdByEmail(email);
  localSql(`
    insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
      select '${id}', 'email', '${id}', jsonb_build_object('sub', '${id}', 'email', '${email}'), now(), now()
      where not exists (select 1 from auth.identities where user_id = '${id}' and provider = 'email');
    insert into public.profiles (id, full_name, email) values ('${id}', 'Stored Partner', '${email}');
    insert into public.consents (user_id, consent_type, document_version, granted, source)
      select '${id}', 'terms_privacy', version, true, 'email' from public.legal_versions where consent_type = 'terms_privacy';
  `);

  await openPanel(page);
  const dialog = panel(page);
  await dialog.getByRole("button", { name: "Use email instead" }).click();
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByLabel("6-digit code").fill(await emailCode(email));
  await expect(dialog.getByRole("heading", { name: "Finish sign-up" })).toBeVisible();
  await dialog.getByLabel("Full name").fill("Typed Other");
  await dialog.getByRole("checkbox", { name: /I am 18 or older/ }).check();
  await dialog.getByRole("button", { name: "Finish sign-up" }).click();
  await expect(panel(page)).toBeHidden();
  await page.waitForLoadState("networkidle");
  if (isDesktop(page))
    await expect(page.getByRole("button", { name: menuName("Stored Partner") })).toBeVisible();

  expect(
    localSql(
      `select count(*) from public.user_roles where user_id = '${id}' and role = 'patient'`,
    ).trim(),
  ).toBe("1");
  expect(localSql(`select full_name from public.profiles where id = '${id}'`).trim()).toBe(
    "Stored Partner",
  );

  await page.goto("/account");
  await expect(page).not.toHaveURL(/step=finish/);
});
