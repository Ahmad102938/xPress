import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * Test-only helpers for the partner journeys, LOCAL stack only (copied pattern from apps/web/e2e-auth;
 * apps can't import each other, T5-6). SQL runs on the local database container as postgres; users
 * sign up through the real UI; codes come from the local Mailpit.
 */
function projectId(): string {
  const config = readFileSync(join(process.cwd(), "..", "..", "supabase", "config.toml"), "utf8");
  const id = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("project_id missing in supabase/config.toml");
  return id;
}

export function localSql(sql: string): string {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid").hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("Refusing: the Supabase URL is not local.");
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${projectId()}`,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-qAt",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
}

export function uniqueEmail(tag: string): string {
  return `partner.e2e.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
}

export async function emailCode(email: string): Promise<string> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = (await (
      await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as { messages?: Array<{ ID: string }> };
    const id = list.messages?.[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${base}/api/v1/message/${id}`)).json()) as {
        Text?: string;
      };
      const code = message.Text?.match(/\b(\d{6})\b/)?.[1];
      if (code) {
        await fetch(`${base}/api/v1/messages`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ IDs: [id] }),
        });
        return code;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("No code arrived in Mailpit");
}

/** Clears the shared limiter so serial journeys from one local IP never hit each other's limits. */
export function resetLimits(): void {
  localSql("delete from public.rate_limits");
}

/** Signs up (or in) with an email code from the page that shows the sign-in panel. */
export async function signInWithEmail(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("6-digit code").fill(await emailCode(email));
}

/** Finish sign-up on the partner site: name and Terms. */
export async function finishSignup(page: Page, name = "Partner Tester"): Promise<void> {
  await expect(page.getByRole("heading", { name: "Finish sign-up" })).toBeVisible();
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox", { name: /I am 18 or older/ }).check();
  await page.getByRole("button", { name: "Finish sign-up" }).click();
}

export function userIdByEmail(email: string): string {
  return localSql(`select id from auth.users where email = '${email.replace(/'/g, "''")}'`);
}

export function applicationIdFor(userId: string): string {
  return localSql(
    `select id from public.partner_applications where owner_user_id = '${userId}' and status <> 'rejected'`,
  );
}

/**
 * A reviewer decision through the REAL review function, as a local test staff member (Admin role)
 * on a registered staff session (fixture recipe in docs/specs/admin-foundation.md §13.1; local
 * stack only).
 */
export function review(
  applicationId: string,
  decision: string,
  reason: string | null,
  items = "[]",
): void {
  const reviewer = "e2e-reviewer@example.test";
  localSql(`
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', '${reviewer}', now(), '{}', now(), now()
    where not exists (select 1 from auth.users where email = '${reviewer}');
    insert into public.staff_members (user_id, login_email, display_name)
    select id, '${reviewer}', 'E2E reviewer' from auth.users where email = '${reviewer}' on conflict (user_id) do nothing;
    insert into public.staff_role_assignments (user_id, role_key)
    select id, 'ops_admin' from auth.users u where email = '${reviewer}'
      and not exists (select 1 from public.staff_role_assignments a where a.user_id = u.id and a.role_key = 'ops_admin' and a.revoked_at is null);
  `);
  const id = localSql(`select id from auth.users where email = '${reviewer}'`);
  const session = localSql(`
    with s as (insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), '${id}', now(), now()) returning id)
    insert into public.staff_sessions (session_id, user_id, chain_started_at) select id, '${id}', now() from s returning session_id
  `);
  // P3 (docs/specs/partner-p3-document-verification.md §9): staff verify every live document before an
  // approval, as the approval gate requires once it is switched on.
  const verify =
    decision === "approved" ? verifyDocuments(applicationId) + confirmLocation(applicationId) : "";
  localSql(`
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', '${id}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', '${session}')::text, true);
    set local role authenticated;
    ${verify}
    select public.review_partner_application('${applicationId}', '${decision}', ${reason === null ? "null" : `'${reason.replace(/'/g, "''")}'`}, '${items.replace(/'/g, "''")}'::jsonb);
    commit;
  `);
}

/**
 * P3: statements that verify each live, unverified document of an application through the real
 * function (only while HCQ has it: submitted or under review). Read as postgres, run as the caller.
 */
export function verifyDocuments(applicationId: string): string {
  const ids =
    localSql(`select coalesce(string_agg(d.id::text, ','), '') from public.partner_documents d
    join public.partner_applications a on a.id = d.application_id
    where d.application_id = '${applicationId}' and d.deleted_at is null and d.review_state = 'uploaded'
      and d.verified_at is null and a.status in ('submitted', 'under_review')`);
  return ids
    .split(",")
    .filter(Boolean)
    .map((docId) => `select public.admin_verify_partner_document('${docId}');`)
    .join("\n");
}

/**
 * L2: staff confirm the partner's map pin before approving (the database refuses otherwise). Read as
 * postgres, run as the caller.
 */
export function confirmLocation(applicationId: string): string {
  const pin =
    localSql(`select coalesce(location_lat::text || ',' || location_lng::text, '') from public.partner_applications
    where id = '${applicationId}' and location_lat is not null and location_confirmed_at is null
      and status in ('submitted', 'under_review')`);
  if (!pin) return "";
  const [lat, lng] = pin.split(",");
  return `\nselect public.admin_confirm_application_location('${applicationId}', ${Number(lat)}, ${Number(lng)});`;
}

/** Removes the journey users and their partner rows (local only; append-only guards paused here). */
export function purgeJourneyUsers(): void {
  localSql(`
    begin;
    create temporary table doomed on commit drop as select id from auth.users where email like 'partner.e2e.%@example.test' or email = 'e2e-reviewer@example.test';
    create temporary table doomed_apps on commit drop as select id from public.partner_applications where owner_user_id in (select id from doomed);
    alter table public.partner_decisions disable trigger partner_decisions_append_only;
    alter table public.partner_review_items disable trigger partner_review_items_append_only;
    -- Admin internal notes reference decisions (docs/specs/admin-a2-review-queues.md §11.4).
    alter table public.partner_review_notes disable trigger partner_review_notes_append_only;
    delete from public.partner_review_notes where application_id in (select id from doomed_apps) or author_id in (select id from doomed);
    alter table public.partner_review_notes enable trigger partner_review_notes_append_only;
    delete from public.partner_decisions where application_id in (select id from doomed_apps);
    delete from public.partner_review_items where application_id in (select id from doomed_apps);
    alter table public.partner_decisions enable trigger partner_decisions_append_only;
    alter table public.partner_review_items enable trigger partner_review_items_append_only;
    -- P1 shop records (docs/specs/shop-partner-p1.md): approvals create them; guards paused here only.
    create temporary table doomed_shops on commit drop as select id from public.partners where application_id in (select id from doomed_apps);
    alter table public.partner_notifications disable trigger partner_notifications_no_delete;
    alter table public.shop_change_requests disable trigger shop_change_requests_no_delete;
    alter table public.shop_special_days disable trigger shop_special_days_no_delete;
    alter table public.shop_temporary_closures disable trigger shop_temporary_closures_no_delete;
    alter table public.shop_hours_versions disable trigger shop_hours_versions_append_only;
    alter table public.partner_record_events disable trigger partner_record_events_append_only;
    alter table public.shop_licences disable trigger shop_licences_no_delete;
    alter table public.shop_profiles disable trigger shop_profiles_no_delete;
    alter table public.shop_files disable trigger shop_files_no_delete;
    alter table public.partners disable trigger partners_no_delete;
    delete from public.partner_notifications where partner_id in (select id from doomed_shops);
    delete from public.shop_change_requests where partner_id in (select id from doomed_shops);
    delete from public.shop_special_days where partner_id in (select id from doomed_shops);
    delete from public.shop_temporary_closures where partner_id in (select id from doomed_shops);
    delete from public.shop_hours_versions where partner_id in (select id from doomed_shops);
    delete from public.partner_record_events where partner_id in (select id from doomed_shops);
    delete from public.shop_licences where partner_id in (select id from doomed_shops);
    delete from public.shop_profiles where partner_id in (select id from doomed_shops);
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
    -- OF1: offers, their uses, exclusions and corrections (local test data only; guards paused here).
    alter table public.offer_uses disable trigger user;
    alter table public.settlement_adjustments disable trigger user;
    alter table public.settlement_exclusions disable trigger user;
    alter table public.offers disable trigger user;
    delete from public.settlement_adjustments;
    delete from public.settlement_exclusions;
    delete from public.offer_uses;
    delete from public.offers;
    alter table public.offer_uses enable trigger user;
    alter table public.settlement_adjustments enable trigger user;
    alter table public.settlement_exclusions enable trigger user;
    alter table public.offers enable trigger user;
    update public.app_settings set int_value = 0 where key = 'offers_open';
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
    update public.clinic_profiles set logo_file_id = null where partner_id in (select id from doomed_shops);  -- C2b-3c
    -- C11: clinic photos reference their files; tag removals reference the clinic (guards paused here).
    alter table public.clinic_photos disable trigger clinic_photos_no_delete;
    delete from public.clinic_photos where partner_id in (select id from doomed_shops) or created_by in (select id from doomed);
    alter table public.clinic_photos enable trigger clinic_photos_no_delete;
    alter table public.clinic_tag_removals disable trigger clinic_tag_removals_append_only;
    delete from public.clinic_tag_removals where partner_id in (select id from doomed_shops) or removed_by in (select id from doomed);
    alter table public.clinic_tag_removals enable trigger clinic_tag_removals_append_only;
    delete from public.shop_files where partner_id in (select id from doomed_shops);
    -- L1: listing rows reference the application and the shop record (no-delete guard paused here).
    -- L2: location change requests reference the application (no-delete guard paused here).
    alter table public.partner_location_requests disable trigger partner_location_requests_no_delete;
    delete from public.partner_location_requests where application_id in (select id from doomed_apps);
    alter table public.partner_location_requests enable trigger partner_location_requests_no_delete;
    alter table public.partner_listings disable trigger partner_listings_no_delete;
    delete from public.partner_listings where application_id in (select id from doomed_apps);
    alter table public.partner_listings enable trigger partner_listings_no_delete;
    -- C2a: clinic profiles and clinic team rows (no-delete guard paused here).
    delete from public.clinic_profiles where partner_id in (select id from doomed_shops);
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
    alter table public.partner_notifications enable trigger partner_notifications_no_delete;
    alter table public.shop_change_requests enable trigger shop_change_requests_no_delete;
    alter table public.shop_special_days enable trigger shop_special_days_no_delete;
    alter table public.shop_temporary_closures enable trigger shop_temporary_closures_no_delete;
    alter table public.shop_hours_versions enable trigger shop_hours_versions_append_only;
    alter table public.partner_record_events enable trigger partner_record_events_append_only;
    alter table public.shop_licences enable trigger shop_licences_no_delete;
    alter table public.shop_profiles enable trigger shop_profiles_no_delete;
    alter table public.shop_files enable trigger shop_files_no_delete;
    alter table public.partners enable trigger partners_no_delete;
    delete from public.partner_documents where application_id in (select id from doomed_apps);
    delete from public.partner_applications where id in (select id from doomed_apps);
    delete from public.profile_access where account_id in (select id from doomed);
    -- Staff rows (docs/specs/admin-foundation.md §13.2): assignments are never deleted, so their
    -- guard is switched off for this LOCAL purge only, inside this transaction.
    delete from public.staff_alert_marks where staff_user_id in (select id from doomed);  -- P2
    delete from public.staff_sessions where user_id in (select id from doomed);
    alter table public.staff_role_assignments disable trigger staff_role_assignments_no_delete;
    delete from public.staff_role_assignments where user_id in (select id from doomed);
    alter table public.staff_role_assignments enable trigger staff_role_assignments_no_delete;
    delete from public.staff_members where user_id in (select id from doomed);
    delete from auth.users where id in (select id from doomed);
    commit;
  `);
}

// ---------------------------------------------------------------------------------------------
// P1 shop journeys (docs/specs/shop-partner-p1.md §15, §17.4). LOCAL only, synthetic data.
// ---------------------------------------------------------------------------------------------

/**
 * Runs one statement as the local test staff member (ops_admin, registered staff session), through the
 * real database functions, exactly as review() does for applications.
 */
export function asStaff(
  statement: string,
  role: "ops_admin" | "shop_reviewer" = "ops_admin",
): string {
  // P2: an ordinary shop reviewer (partner.e2e.* so the journey purge removes it) can escalate.
  const reviewer =
    role === "ops_admin" ? "e2e-reviewer@example.test" : "partner.e2e.junior-reviewer@example.test";
  localSql(`
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', '${reviewer}', now(), '{}', now(), now()
    where not exists (select 1 from auth.users where email = '${reviewer}');
    insert into public.staff_members (user_id, login_email, display_name)
    select id, '${reviewer}', 'E2E reviewer' from auth.users where email = '${reviewer}' on conflict (user_id) do nothing;
    insert into public.staff_role_assignments (user_id, role_key)
    select id, '${role}' from auth.users u where email = '${reviewer}'
      and not exists (select 1 from public.staff_role_assignments a where a.user_id = u.id and a.role_key = '${role}' and a.revoked_at is null);
  `);
  const id = localSql(`select id from auth.users where email = '${reviewer}'`);
  const session = localSql(`
    with s as (insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), '${id}', now(), now()) returning id)
    insert into public.staff_sessions (session_id, user_id, chain_started_at) select id, '${id}', now() from s returning session_id
  `);
  return localSql(`
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', '${id}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', '${session}')::text, true);
    set local role authenticated;
    ${statement};
    commit;
  `);
}

/** A submitted shop application with complete details for a user. Returns its id. */
export function seedShopApplication(userId: string, name: string): string {
  const expiry = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  return localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${userId}', 'shop', 'submitted', now() - interval '1 day', 1, '${name}', '+919800000066', '12 Test Street',
      'Bhopal', 'MP', '462001', '{"drug_licence_number":"E2E-DL-1","drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"${expiry}"}')
    returning id;`);
}

export function shopIdFor(applicationId: string): string {
  return localSql(`select id from public.partners where application_id = '${applicationId}'`);
}

/** Gives both licences a recorded file so the documents checklist step is done (no bytes needed). */
export function attachLicenceFiles(shopId: string): void {
  localSql(`
    with owner as (select owner_user_id as uid from public.partners where id = '${shopId}'),
    f as (
      insert into public.shop_files (partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, size_bytes, state, pending_expires_at, uploaded_at)
      select '${shopId}', uid, 'licence', uid::text || '/' || gen_random_uuid()::text || '.pdf', 'application/pdf', 100, 100, 'uploaded', now(), now() from owner
      returning id
    )
    update public.shop_licences set current_file_id = (select id from f) where partner_id = '${shopId}';
  `);
}

export function pendingRequest(shopId: string, kind: string): string {
  return localSql(
    `select id from public.shop_change_requests where partner_id = '${shopId}' and kind = '${kind}' and status = 'pending'`,
  );
}
