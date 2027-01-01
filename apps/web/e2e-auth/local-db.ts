import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * SQL against the LOCAL Supabase database container, as the postgres superuser, for test-only
 * setup and teardown (docs/specs/signed-in-home.md item 63). No migration adds a purge function and
 * no grant is widened: this only works on the local Docker stack. It refuses to run unless the
 * container exists and the Supabase URL the suite uses is 127.0.0.1 or localhost.
 */

function projectId(): string {
  // Playwright runs from apps/web.
  const config = readFileSync(join(process.cwd(), "..", "..", "supabase", "config.toml"), "utf8");
  const id = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("project_id missing in supabase/config.toml");
  return id;
}

function assertLocal(container: string) {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid").hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("Refusing: the Supabase URL is not local.");
  const running = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" });
  if (!running.split("\n").includes(container))
    throw new Error(`Refusing: container ${container} is not running.`);
}

export function localSql(sql: string): string {
  const container = `supabase_db_${projectId()}`;
  assertLocal(container);
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      container,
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
  );
}

/** Synthetic users only: example.test emails and the fake +91 900 test numbers. */
const DOOMED = `select id from auth.users where email like '%@example.test' or phone in
  ('919000000001','919000000002','919000000003','919000000004','919000000005')`;

/**
 * Deletes the suite's users and their patient-profile rows. The new tables use ON DELETE RESTRICT
 * (no silent loss of family data), so child rows go first, in order.
 */
export function purgeTestUsers() {
  localSql(`
    begin;
    create temporary table doomed on commit drop as ${DOOMED};
    create temporary table doomed_profiles on commit drop as
      select patient_profile_id as id from public.profile_access where account_id in (select id from doomed);
    -- C7a: appointments reference patient profiles and the booking account (no-delete guard paused here).
    alter table public.patient_notifications disable trigger patient_notifications_no_delete;
    delete from public.patient_notifications where account_id in (select id from doomed)
      or appointment_id in (select id from public.appointments where patient_profile_id in (select id from doomed_profiles));
    alter table public.patient_notifications enable trigger patient_notifications_no_delete;
    alter table public.partner_notifications disable trigger partner_notifications_no_delete;
    delete from public.partner_notifications where params ->> 'reference' in (select reference from public.appointments
      where patient_profile_id in (select id from doomed_profiles) or booked_by in (select id from doomed));
    alter table public.partner_notifications enable trigger partner_notifications_no_delete;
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
      where patient_profile_id in (select id from doomed_profiles) or booked_by in (select id from doomed));
    alter table public.consultation_messages enable trigger user;
    delete from public.consultation_events where consultation_id in (select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
      where patient_profile_id in (select id from doomed_profiles) or booked_by in (select id from doomed));
    delete from public.consultations where appointment_id in (select id from public.appointments where patient_profile_id in (select id from doomed_profiles) or booked_by in (select id from doomed));
    alter table public.consultations enable trigger user;
    alter table public.consultation_events enable trigger user;
    alter table public.appointments disable trigger appointments_no_delete;
    delete from public.appointments where patient_profile_id in (select id from doomed_profiles) or booked_by in (select id from doomed);
    alter table public.appointments enable trigger appointments_no_delete;
    delete from public.patient_addresses where patient_profile_id in (select id from doomed_profiles);
    delete from public.profile_access where account_id in (select id from doomed) or patient_profile_id in (select id from doomed_profiles);
    delete from public.patient_profiles where id in (select id from doomed_profiles);
    delete from public.account_deletion_requests where account_id in (select id from doomed);
    -- Partner rows (docs/specs/partner-t3-applications.md): decisions and review items are
    -- append-only for every role, so their guards are switched off for this LOCAL purge only,
    -- inside this transaction, then switched back on.
    create temporary table doomed_apps on commit drop as
      select id from public.partner_applications where owner_user_id in (select id from doomed);
    alter table public.partner_decisions disable trigger partner_decisions_append_only;
    alter table public.partner_review_items disable trigger partner_review_items_append_only;
    delete from public.partner_decisions where application_id in (select id from doomed_apps);
    delete from public.partner_review_items where application_id in (select id from doomed_apps);
    alter table public.partner_decisions enable trigger partner_decisions_append_only;
    alter table public.partner_review_items enable trigger partner_review_items_append_only;
    delete from public.partner_documents where application_id in (select id from doomed_apps);
    -- L1: listing rows reference the application and the shop record (no-delete guard paused here).
    -- L2: location change requests reference the application (no-delete guard paused here).
    alter table public.partner_location_requests disable trigger partner_location_requests_no_delete;
    delete from public.partner_location_requests where application_id in (select id from doomed_apps);
    alter table public.partner_location_requests enable trigger partner_location_requests_no_delete;
    alter table public.partner_listings disable trigger partner_listings_no_delete;
    delete from public.partner_listings where application_id in (select id from doomed_apps);
    alter table public.partner_listings enable trigger partner_listings_no_delete;
    -- C2a: approved clinics have a record, a profile and team rows (guards paused here only).
    create temporary table doomed_shops on commit drop as select id from public.partners where application_id in (select id from doomed_apps);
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
    -- BP0a: clinic hours and record events (clinic close) reference the record (append-only guards paused here).
    alter table public.shop_hours_versions disable trigger shop_hours_versions_append_only;
    delete from public.shop_hours_versions where partner_id in (select id from doomed_shops);
    alter table public.shop_hours_versions enable trigger shop_hours_versions_append_only;
    alter table public.partner_record_events disable trigger partner_record_events_append_only;
    delete from public.partner_record_events where partner_id in (select id from doomed_shops);
    alter table public.partner_record_events enable trigger partner_record_events_append_only;
    alter table public.partners disable trigger partners_no_delete;
    delete from public.partners where id in (select id from doomed_shops);
    alter table public.partners enable trigger partners_no_delete;
    delete from public.partner_applications where id in (select id from doomed_apps);
    -- Staff rows (docs/specs/admin-foundation.md §13.2), assignment guard paused for this purge.
    delete from public.staff_sessions where user_id in (select id from doomed);
    alter table public.staff_role_assignments disable trigger staff_role_assignments_no_delete;
    delete from public.staff_role_assignments where user_id in (select id from doomed);
    alter table public.staff_role_assignments enable trigger staff_role_assignments_no_delete;
    delete from public.staff_members where user_id in (select id from doomed);
    delete from auth.users where id in (select id from doomed);
    commit;
  `);
}

/** Shortens the recent sign-in window (app_settings row), for the expiry test. */
export function setRecentAuthMinutes(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error("bad minutes");
  localSql(
    `update public.app_settings set int_value = ${minutes} where key = 'recent_auth_minutes';`,
  );
}

export function restoreRecentAuthMinutes() {
  setRecentAuthMinutes(15);
}
