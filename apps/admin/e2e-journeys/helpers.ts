import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * Test-only helpers for the admin journeys, LOCAL stack only (copied from the partner journeys;
 * apps can't import each other). SQL runs on the local database container as postgres; staff sign
 * in through the real UI; codes come from the local Mailpit.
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
  return `admin.e2e.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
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

const lastSent = new Map<string, number>();

/** Supabase Auth sends at most one email per address every 30 s (supabase/config.toml max_frequency). */
export async function waitForEmailWindow(email: string): Promise<void> {
  const last = lastSent.get(email);
  if (last) {
    const left = last + 31_000 - Date.now();
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
  }
  lastSent.set(email, Date.now());
}

/** Signs in on /login with an email code. */
export async function staffSignIn(page: Page, email: string): Promise<void> {
  await waitForEmailWindow(email);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("If this email is authorised, we have sent a code.")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await emailCode(email));
}

/** Runs docs/bootstrap-super-admin.sql with this email (the real script, local only). */
export function bootstrap(email: string): void {
  const script = readFileSync(
    join(process.cwd(), "..", "..", "docs", "bootstrap-super-admin.sql"),
    "utf8",
  );
  localSql(script.replace("'you@example.com'   -- <-- replace", `'${email}'   -- e2e`));
}

/** True when Mailpit has any message for this address. */
export async function hasMail(email: string): Promise<boolean> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  const list = (await (
    await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  ).json()) as { messages?: unknown[] };
  return (list.messages?.length ?? 0) > 0;
}

/** Makes this user's current staff sessions older than the recent sign-in window. */
export function ageStaffSessions(email: string, minutes = 11): void {
  localSql(`update public.staff_sessions set created_at = now() - interval '${minutes} minutes'
    where user_id = (select id from auth.users where email = '${email}')`);
}

/**
 * Removes every admin journey user and all staff data (LOCAL only; the assignment delete guard is
 * paused inside this transaction). Leaves the database with no Super Admin, so bootstrap can run.
 */
export function purgeStaff(): void {
  localSql(`
    begin;
    create temporary table doomed on commit drop as select id from auth.users where email like 'admin.e2e.%@example.test';
    delete from public.staff_alert_marks;  -- P2: alert seen marks reference staff members
    delete from public.staff_sessions;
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
    -- C2b-2: clinic licence verifications and change decisions reference staff (local purge only).
    update public.clinic_profiles set licence_verified_at = null, licence_verified_by = null where licence_verified_by is not null;
    update public.doctor_profiles set booking_set_by = null where booking_set_by is not null;  -- C3b-1
    alter table public.doctor_fees disable trigger doctor_fees_no_update;  -- C5b
    delete from public.doctor_fees where link_id in (select id from public.clinic_doctor_links where decided_by is not null or ended_side = 'hcq');
    alter table public.doctor_fees enable trigger doctor_fees_no_update;
    alter table public.clinic_link_switches disable trigger clinic_link_switches_no_delete;
    delete from public.clinic_link_switches where link_id in (select id from public.clinic_doctor_links where decided_by is not null or ended_side = 'hcq');
    alter table public.clinic_link_switches enable trigger clinic_link_switches_no_delete;
    alter table public.doctor_schedule_versions disable trigger doctor_schedule_versions_no_delete;  -- C5a
    delete from public.doctor_schedule_versions where link_id in (select id from public.clinic_doctor_links
      where decided_by is not null or ended_side = 'hcq');
    alter table public.doctor_schedule_versions enable trigger doctor_schedule_versions_no_delete;
    alter table public.clinic_doctor_links disable trigger clinic_doctor_links_no_delete;  -- C4
    delete from public.clinic_doctor_links where decided_by is not null or ended_side = 'hcq';
    alter table public.clinic_doctor_links enable trigger clinic_doctor_links_no_delete;
    alter table public.doctor_change_requests disable trigger doctor_change_requests_no_delete;  -- C3b-2
    delete from public.doctor_education where request_id in (select id from public.doctor_change_requests
      where decided_by in (select user_id from public.staff_members));  -- DP1
    delete from public.doctor_change_requests where decided_by in (select user_id from public.staff_members);
    alter table public.doctor_change_requests enable trigger doctor_change_requests_no_delete;
    alter table public.doctor_verifications disable trigger doctor_verifications_no_delete;
    delete from public.doctor_verifications;
    alter table public.doctor_verifications enable trigger doctor_verifications_no_delete;
    alter table public.staff_role_assignments disable trigger staff_role_assignments_no_delete;
    delete from public.staff_role_assignments;
    alter table public.staff_role_assignments enable trigger staff_role_assignments_no_delete;
    delete from public.staff_members;
    delete from public.staff_invitation_roles;
    delete from public.staff_invitations;
    delete from public.profile_access where account_id in (select id from doomed);
    delete from auth.users where id in (select id from doomed);
    commit;
  `);
}

// ---------------------------------------------------------------------------------------------
// A2 review fixtures (docs/specs/admin-a2-review-queues.md §11.4). LOCAL only.
// ---------------------------------------------------------------------------------------------

function storageBase(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const host = new URL(url || "http://invalid").hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("Refusing: the Supabase URL is not local.");
  if (!key) throw new Error("Run scripts/journeys-env.sh first (no local service key).");
  return { url, key };
}

/** A synthetic applicant (auth user only) named admin.e2e.applicant.<tag>. Returns its id. */
export function seedApplicant(tag: string): string {
  return localSql(`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), 'authenticated', 'authenticated', '${uniqueEmail(`applicant.${tag}`)}', now(), '{}', now(), now())
    returning id;`);
}

/** A submitted application for an existing user. Returns its id. */
export function seedSubmittedApplication(
  ownerId: string,
  type: "shop" | "clinic" | "independent_doctor",
  name: string,
  submittedHoursAgo: number,
  extra = "",
): string {
  return localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round, business_name, city${extra ? ", pan, gstin" : ""})
    values ('${ownerId}', '${type}', 'submitted', now() - interval '${submittedHoursAgo} hours', 1, '${name}', 'Bhopal'${extra})
    returning id;`);
}

/**
 * Uploads bytes with the local service key, then records the document as uploaded. `declaredMime`
 * may differ from the bytes on purpose (J4).
 */
export async function uploadDocumentBytes(
  applicationId: string,
  docType: string,
  declaredMime: string,
  bytes: Uint8Array,
): Promise<string> {
  const { url, key } = storageBase();
  const owner = localSql(
    `select owner_user_id from public.partner_applications where id = '${applicationId}'`,
  );
  const id = localSql("select gen_random_uuid()");
  const path = `${owner}/${id}.${declaredMime === "application/pdf" ? "pdf" : "png"}`;
  const response = await fetch(`${url}/storage/v1/object/partner-documents/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      apikey: key,
      "content-type": declaredMime,
      "x-upsert": "true",
    },
    body: Buffer.from(bytes),
  });
  if (!response.ok) throw new Error(`upload failed: ${response.status}`);
  localSql(`insert into public.partner_documents (id, application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, size_bytes, review_state, pending_expires_at, uploaded_at)
    values ('${id}', '${applicationId}', '${owner}', '${docType}', '${path}', '${declaredMime}', ${bytes.length}, ${bytes.length}, 'uploaded', now() + interval '1 hour', now());`);
  return id;
}

/** A test-only staff role with partner.shop.read only (J9). */
export function ensureShopViewerRole(): void {
  localSql(`insert into public.staff_roles (key, label, description, sort_order)
      values ('e2e_shop_viewer', 'E2E shop viewer', 'Test only: partner.shop.read.', 97) on conflict do nothing;
    insert into public.staff_role_permissions values ('e2e_shop_viewer', 'partner.shop.read') on conflict do nothing;`);
}

/** An open invitation created directly (the invite UI is covered by journeys.spec.ts). */
export function seedInvitation(email: string, roleKey: string): void {
  localSql(`with i as (insert into public.staff_invitations (email, invited_by, expires_at)
      values ('${email}', null, now() + interval '1 day') returning id)
    insert into public.staff_invitation_roles (invitation_id, role_key) select id, '${roleKey}' from i;`);
}

export function userId(email: string): string {
  return localSql(`select id from auth.users where email = '${email}'`);
}

/**
 * Removes every A2 row of admin.e2e.* users (append-only guards paused inside this LOCAL
 * transaction), their stored files and the test role. Run before purgeStaff().
 */
export async function purgeReviewData(): Promise<void> {
  const paths =
    localSql(`select coalesce(string_agg(d.storage_path, ','), '') from public.partner_documents d
    join public.partner_applications a on a.id = d.application_id
    join auth.users u on u.id = a.owner_user_id where u.email like 'admin.e2e.%@example.test'`);
  const shopPaths =
    localSql(`select coalesce(string_agg(f.storage_path, ','), '') from public.shop_files f
    join auth.users u on u.id = f.owner_user_id
    where f.source_document_id is null and u.email like 'admin.e2e.%@example.test'`);
  const allPaths = [paths, shopPaths].filter(Boolean).join(",");
  if (allPaths) {
    const { url, key } = storageBase();
    await fetch(`${url}/storage/v1/object/partner-documents`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${key}`, apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ prefixes: allPaths.split(",") }),
    });
  }
  localSql(`
    begin;
    create temporary table doomed on commit drop as select id from auth.users where email like 'admin.e2e.%@example.test';
    create temporary table doomed_apps on commit drop as select id from public.partner_applications where owner_user_id in (select id from doomed);
    alter table public.partner_review_notes disable trigger partner_review_notes_append_only;
    alter table public.partner_decisions disable trigger partner_decisions_append_only;
    alter table public.partner_review_items disable trigger partner_review_items_append_only;
    delete from public.partner_review_notes where application_id in (select id from doomed_apps) or author_id in (select id from doomed);
    delete from public.partner_review_items where application_id in (select id from doomed_apps);
    delete from public.partner_decisions where application_id in (select id from doomed_apps);
    alter table public.partner_review_notes enable trigger partner_review_notes_append_only;
    alter table public.partner_decisions enable trigger partner_decisions_append_only;
    alter table public.partner_review_items enable trigger partner_review_items_append_only;
    -- P1 shop records created by approvals (docs/specs/shop-partner-p1.md): guards paused here only.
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
    delete from public.clinic_photos where partner_id in (select id from doomed_shops);
    alter table public.clinic_photos enable trigger clinic_photos_no_delete;
    alter table public.clinic_tag_removals disable trigger clinic_tag_removals_append_only;
    delete from public.clinic_tag_removals where partner_id in (select id from doomed_shops);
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
    delete from public.user_roles where user_id in (select id from doomed);
    delete from public.partner_applications where id in (select id from doomed_apps);
    alter table public.staff_role_assignments disable trigger staff_role_assignments_no_delete;
    delete from public.staff_role_assignments where role_key = 'e2e_shop_viewer';
    alter table public.staff_role_assignments enable trigger staff_role_assignments_no_delete;
    delete from public.staff_invitation_roles where role_key = 'e2e_shop_viewer';
    delete from public.staff_role_permissions where role_key = 'e2e_shop_viewer';
    delete from public.staff_roles where key = 'e2e_shop_viewer';
    -- C8a journey: a synthetic patient's own profile (local purge only).
    create temporary table doomed_profiles on commit drop as
      select patient_profile_id as id from public.profile_access where account_id in (select id from doomed);
    delete from public.profile_access where account_id in (select id from doomed) or patient_profile_id in (select id from doomed_profiles);
    delete from public.patient_profiles where id in (select id from doomed_profiles);
    delete from auth.users where id in (select id from doomed) and email like 'admin.e2e.applicant.%';
    commit;
  `);
}

// ---------------------------------------------------------------------------------------------
// P1 shop record fixtures (docs/specs/shop-partner-p1.md §17.4). LOCAL only, synthetic data.
// ---------------------------------------------------------------------------------------------

export const WEEK = `{"1":[["09:00","21:00"]],"2":[["09:00","21:00"]],"3":[["09:00","21:00"]],"4":[["09:00","21:00"]],"5":[["09:00","21:00"]],"6":[["10:00","18:00"]],"7":[]}`;

/**
 * An approved shop application with a complete profile (the approval trigger creates the record), then
 * the record moved to `state`. Returns the shop record id and its owner.
 */
export function seedShopRecord(
  ownerId: string,
  name: string,
  state: "draft" | "in_review" | "approved" = "in_review",
): { shopId: string; appId: string } {
  const expiry = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  const appId =
    localSql(`insert into public.partner_applications (owner_user_id, partner_type, status, submitted_at, review_round,
      business_name, business_mobile, address_line1, city, state_code, pincode, type_details)
    values ('${ownerId}', 'shop', 'submitted', now() - interval '3 days', 1, '${name}', '+919800000077', '12 Test Street',
      'Bhopal', 'MP', '462001', '{"drug_licence_number":"E2E-DL-1","drug_licence_issuing_authority":"Test Drug Authority","drug_licence_expiry":"${expiry}"}')
    returning id;`);
  localSql(
    `update public.partner_applications set status = 'approved', reviewed_at = now() where id = '${appId}'`,
  );
  const shopId = localSql(`select id from public.partners where application_id = '${appId}'`);
  localSql(
    `insert into public.shop_hours_versions (partner_id, week, created_by) values ('${shopId}', '${WEEK}', '${ownerId}')`,
  );
  if (state !== "draft") {
    localSql(`update public.partners set profile_state = '${state}', state_changed_at = now() - interval '2 hours',
      submitted_at = now() - interval '2 hours', last_verified_at = ${state === "approved" ? "now()" : "null"} where id = '${shopId}'`);
  }
  return { shopId, appId };
}

/** Uploads bytes and records an uploaded shop file with the stored object's version and size. */
export async function seedShopFile(
  shopId: string,
  purpose:
    | "logo"
    | "licence"
    | "address_proof"
    | "credential_proof"
    | "agreement"
    | "clinic_photo"
    | "doctor_photo",
  mime: "application/pdf" | "image/png" | "image/jpeg",
  bytes: Uint8Array,
): Promise<{ id: string; path: string }> {
  const { url, key } = storageBase();
  const owner = localSql(`select owner_user_id from public.partners where id = '${shopId}'`);
  const id = localSql("select gen_random_uuid()");
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/jpeg" ? "jpg" : "png";
  const path = `${owner}/${id}.${ext}`;
  const response = await fetch(`${url}/storage/v1/object/partner-documents/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      apikey: key,
      "content-type": mime,
      "x-upsert": "true",
    },
    body: Buffer.from(bytes),
  });
  if (!response.ok) throw new Error(`upload failed: ${response.status}`);
  localSql(`insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size,
      size_bytes, object_version, state, pending_expires_at, uploaded_at)
    select '${id}', '${shopId}', '${owner}', '${purpose}', '${path}', '${mime}', ${bytes.length}, ${bytes.length}, o.version,
      'uploaded', now(), now()
    from storage.objects o where o.bucket_id = 'partner-documents' and o.name = '${path}';`);
  return { id, path };
}

/** Gives both licences a file so the documents checklist step is done. */
export function attachLicenceFile(shopId: string, fileId: string): void {
  localSql(
    `update public.shop_licences set current_file_id = '${fileId}' where partner_id = '${shopId}'`,
  );
}

/** A pending change request, as the shop partner would send it (inserted directly, LOCAL only). */
export function seedChangeRequest(
  shopId: string,
  kind: string,
  proposed: Record<string, unknown>,
  reason: string,
  fileId?: string,
): string {
  const json = JSON.stringify(proposed).replaceAll("'", "''");
  return localSql(`insert into public.shop_change_requests (partner_id, kind, proposed, file_id, owner_reason, created_by)
    select id, '${kind}', '${json}'::jsonb, ${fileId ? `'${fileId}'` : "null"}, '${reason}', owner_user_id
    from public.partners where id = '${shopId}' returning id;`);
}
