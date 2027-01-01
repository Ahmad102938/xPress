# RLS and grants matrix

Who can do what, per role. Source of truth: the migrations in `supabase/migrations/` and their pgTAP
tests in `supabase/tests/`. Update this file in the same PR as any policy or grant change
(`docs/SUPABASE.md` §8, §15). `anon` has no access to any object below.

Legend: S select, I insert, U update, D delete, X execute. "own" = rows where the user id is
`auth.uid()` (RLS policy). "—" = no grant (denied).

## Tables

| Table | anon | authenticated | service_role | Notes |
|---|---|---|---|---|
| `audit_log` | — | — | S | Append-only: UPDATE/DELETE/TRUNCATE rejected by trigger for every role. Written only by definer functions. No foreign key on `actor_id`. |
| `rate_limits` | — | — | S, D | Keys are HMAC hashes. Written only through `rate_limit_hit()`. |
| `legal_versions` | — | S (all rows) | S | Changed by migrations only. |
| `profiles` | — | S own; U own (`full_name`, `preferred_language` only) | S | Created by `finish_signup()`. Email, phone and step-up columns are server-managed. |
| `user_roles` | — | S own | S | Written only by definer functions. |
| `consents` | — | S own | S | Append-only; only `user_id -> null` on user deletion is allowed. Written only by `finish_signup()` / `record_consent()`. |
| `app_settings` | — | S (rows where `is_public`) | S | Configuration, written by migrations only (`max_dependents_per_account`, `profile_retention_days`, `recent_auth_minutes`). |
| `patient_profiles` | — | S where `id in actable_profile_ids('read')` | S | The person care is for (self or a dependent). Written only by the definer functions below. |
| `profile_access` | — | S own (`account_id = auth.uid()`) | S | Who may act for which profile. One active owner per profile; one self profile per account. Its policy uses no helper, so other policies can call the helpers without recursion. |
| `patient_addresses` | — | S where `patient_profile_id in actable_profile_ids('read')` | S | Saved addresses per patient profile. Written only by the definer functions below. |
| `account_deletion_requests` | — | S own | S | Records intent only; one open request per account. Transitions: requested -> cancelled. |
| `partner_applications` | — | S own (column list without `pan`, `gstin`); U own while `draft`/`needs_changes` (17 applicant columns only) | S (same column list) | No insert/delete grant: created by `create_partner_application()`. `pan`/`gstin` are write-only for every API role (UI shows `pan_last4`/`gstin_last4`). One BEFORE trigger validates changed columns (`22023 invalid_field:<column>`, no values); no CHECK constraints. One active application per user (unique index where status <> rejected). docs/specs/partner-t3-applications.md. |
| `partner_decisions` | — | S own application (no `actor_id`) | S | Append-only for every role: one row per status change with its reason. |
| `partner_review_items` | — | S own application | S | Append-only for every role; written only by `review_partner_application()`. |
| `partner_review_notes` | — | — | — | Staff-only internal notes (docs/specs/admin-a2-review-queues.md §7.1). RLS on, no policies, no grants: written by `admin_add_partner_note()` and `review_partner_application(p_internal_note)`, read by `admin_partner_application()`. Append-only for every role (update, delete, truncate rejected by trigger). `author_id` restricts auth user deletion. |
| `partner_documents` | — | S own (`owner_user_id`) | S | No write grants: `start_/finalize_/discard_partner_document()` only. Soft delete only (retention). Path `<owner>/<id>.<ext>`; the client file name is never stored. docs/specs/partner-t4-documents.md. |
| `storage.objects` (bucket `partner-documents`) | — | I when `partner_document_upload_allowed(name)`; S when `partner_document_readable(name)` (applicant) or `partner_document_staff_readable(name)` (staff) | (bypasses RLS) | Private bucket, 5 MB, pdf/jpeg/png (declared type only). No update or delete policy. Staff read (A2 TD2, D25): `partner.<type>.read` and the caller's own `partner_document.opened` audit row for that document within 2 minutes; openable documents of staff-visible applications only. Files are not virus-scanned (D25 waiver). |
| `partners`, `partner_record_events`, `shop_profiles`, `shop_licences`, `shop_hours_versions`, `shop_special_days`, `shop_temporary_closures`, `shop_change_requests`, `shop_files`, `partner_notifications` | — | — | — | P1 shop records (docs/specs/shop-partner-p1.md, D16). RLS on, no policies, no grants for any API role: all reads and writes go through the P1 functions below. No hard deletes (trigger on every table); `partner_record_events` and `shop_hours_versions` are append-only. Validation in BEFORE triggers (`22023 invalid_field:<column>`), no CHECK constraints. Every foreign key is ON DELETE RESTRICT, so a shop owner's auth user cannot be removed (D3). |
| `storage.objects` (bucket `partner-documents`, shop files) | — | I when `shop_file_upload_allowed(name)`; S when `shop_file_readable(name)` (owner), `shop_file_staff_readable(name)` (staff) or `shop_logo_staff_readable(name)` (staff, current logo) | (bypasses RLS) | P1 §6.6. Path `<owner>/<uuid>.<ext>`. Staff read needs `partner.<type>.read` and the caller's own `shop_file.opened` audit row for that file within 2 minutes; except S-UI1c (policy `shop_logo_read_staff`): a shop's current, intact, HCQ-approved logo with `partner.shop.read`, no audit row (D-3, docs/specs/shop-logo-everywhere.md). |
| `staff_alert_marks` | — | — | — | P2 (docs/specs/shop-partner-p2-staff-alerts-escalation.md): when each staff member last opened the alert list. RLS on, no policies, no grants; written only by `mark_staff_alerts_seen()`. Alerts themselves are derived from open items, never stored. |
| `partner_listings` | — | — | — | L1 (docs/specs/listing-l1-public-directory.md): public reference, staff-confirmed map pin and staff hide per approved partner. RLS on, no policies, no grants (deny-all on purpose); `directory_*` (service_role) and `admin_listing*` functions only. |
| `staff_permissions`, `staff_roles`, `staff_role_permissions`, `staff_invitations`, `staff_invitation_roles`, `staff_members`, `staff_role_assignments`, `staff_sessions` | — | — | — | Staff (docs/specs/admin-foundation.md). RLS on, no policies, no grants for any API role: reads and writes go only through the staff functions below. `staff_role_assignments` rows are never deleted (trigger). `staff_members.user_id` restricts auth user deletion. |
| `clinic_photos` | — | — | — | C11 (docs/specs/clinic-c11-tags-and-photos.md). RLS on, no policies, no grants: read and written only by definer functions. Tombstones (no delete); at most 8 not removed per clinic (hidden included). Public only through `directory_row` / `directory_clinic_photo` (listed clinic, not hidden, removed or purged, intact). Storage: `clinic_photo_read_member` lets active owners and clinic admins read their clinic's visible photo objects; staff only through the audited `admin_open_clinic_photo` (D25 unchanged). |
| `clinic_tag_removals` | — | — | — | C11. Append-only (UPDATE/DELETE/TRUNCATE rejected). Custom tags HCQ removed with the reason; read through `my_clinic_profile` (last 30 days) and `admin_clinic_get`. |

All foreign keys into `patient_profiles`, `profile_access`, `patient_addresses` and
`account_deletion_requests` use **ON DELETE RESTRICT**: deleting an auth user who has patient
profiles fails instead of erasing family data (retention TODO_HCQ).

**Catalog rule** (`supabase/tests/05_patient_profile_catalog.test.sql`): every `public` table with a
`patient_profile_id` column keeps RLS on, has a select policy calling `actable_profile_ids`, never
keys a policy on `account_id`, and gives `authenticated` no insert, update or delete grant (writes
go through definer functions). `profile_access` is the one exemption. A future module that forgets
this fails CI.

**Function grants catalog** (`supabase/tests/08_function_grants.test.sql`): every function called by an RLS policy, CHECK constraint or column default must be executable by `authenticated`.

**Capabilities** (`actable_profile_ids(capability)`): `read` includes archived profiles; `manage`
and `book` exclude them; `view_records` is the self profile plus minors (under 18 by date of birth
in IST), never adult dependents, until decision D22. Staff, doctor and admin access will be
separate helpers OR-ed into future policies; these helpers grant nothing to non-patient roles.

## Functions

| Function | anon | authenticated | service_role | Other | Notes |
|---|---|---|---|---|---|
| `has_role(app_role)` | — | X | — | | Own user only; roles other than `patient` and `partner` need `aal2`. |
| `my_auth_state()` | — | X | — | | Own user only. `has_profile` = profile AND patient role (legacy name, T1); also `has_patient_role`. |
| `finish_signup(text, boolean, consent_source)` | — | X | — | | Own, confirmed user; source must match an identity. |
| `record_consent(boolean)` | — | X | — | | Marketing only, own user. |
| `touch_last_seen()` | — | X | — | | Own user; records stale sessions as pending. |
| `complete_step_up()` | — | X | — | | Current session only: Google session or phone-only account. |
| `complete_step_up_server(uuid, uuid)` | — | — | X | | Called by the server after an email code. |
| `rate_limit_hit(text, int, int)` | — | — | X | `supabase_auth_admin` X | Shared with the future Send-SMS hook. |
| `rate_limit_reset(text)` | — | — | X | | |
| `rate_limits_cleanup()` | — | — | X | pg_cron | |
| `unconfirmed_users_older_than(interval)` | — | — | X | | Read-only lookup for the cleanup job. |
| `actable_profile_ids(profile_capability)` | — | X | — | | Set-returning; used in policies (once per statement). |
| `can_act_for(uuid, profile_capability)` | — | X | — | | Single-row form. |
| `create_dependent(...)`, `update_patient_profile(...)`, `archive_dependent(uuid)`, `restore_dependent(uuid)` | — | X | — | | Caller needs an active self grant; `manage` (restore: `read` and archived). Errors P0001 with a closed key. Audited with field names only. |
| `upsert_patient_address(...)`, `delete_patient_address(uuid)`, `set_default_address(uuid)` | — | X | — | | `manage` on the address's profile. Audited. |
| `request_account_deletion()`, `cancel_account_deletion()`, `record_sign_out_everywhere()` | — | X | — | | Signed-in caller; the server checks the recent sign-in first (docs/AUTH.md). Audited. |
| `finish_signup(text, boolean, consent_source)` | — | X | — | | Redefined (same signature): also creates the self patient profile. |
| `ensure_self_profile(uuid)`, `self_profile_id(uuid)`, `active_dependent_count(uuid)`, `dependent_cap()`, `raise_profile_error(text)`, `normalise_person_name(text)`, `ist_today()`, `mirror_profile_name()` | — | — | — | | Internal. |
| `record_consent(boolean)` (T1) | — | X | — | | Patient-side accounts only (profile, patient role, current Terms). |
| `finish_signup(...)` (T1) | — | X | — | | Serialised per user. Early path (profile + current Terms): grants `patient`, self profile, marketing only if none; never renames. Full path renames only an existing patient. |
| `finish_partner_signup(text, consent_source)` | — | X | — | | Profile if missing (never changed) and platform Terms; no role, no patient profile. Gated by onboarding open. |
| `my_partner_state()` | — | X | — | | Own user only: partner gate state and the active (else latest rejected) application. |
| `create_partner_application(partner_type)`, `submit_partner_application(uuid, text, text)`, `withdraw_partner_application(uuid)` | — | X | — | | Applicant only; row locks; create capped per day; submit checks recent session, consent versions, completeness and records both partner consents; idempotent. |
| `review_partner_application(uuid, status, text, jsonb, text)` | — | X | — | | `has_permission('partner.<type>.decide')` for the application's type (A1; aal1 while `staff_mfa_required = 0`); missing id and wrong type both `not_reviewer`; not own application; transition, reason and item rules (`partner_allowed_transitions`); grants/revokes `partner`. Stores `p_internal_note` (1–2000 chars) in `partner_review_notes` with the decision id (A2). |
| `has_permission(text)` | — | X | — | | The staff access check: usable staff record, valid staff session (registered by the admin server), active role granting the key, aal2 when `staff_mfa_required = 1`. Never raises. |
| `my_staff_state()` | — | X | — | | Own user only: `signed_out`, `no_access`, `session_invalid`, `invited`, `mfa_required` or `active` (roles, permissions). |
| `accept_staff_invitation(text)` | — | X | — | | Registered staff session; verified email matches an open invitation; idempotent; audited. |
| `invite_staff(text, text[])`, `revoke_staff_invitation(uuid)`, `grant_staff_role(uuid, text)`, `revoke_staff_role(uuid, text, text)`, `deactivate_staff(uuid, text)`, `reactivate_staff(uuid, text)` | — | X | — | | `staff.manage` under the `staff_admin` advisory lock; staff session created within `staff_recent_auth_minutes`; hourly caps counted over `audit_log`; never yourself; powerful roles and targets need an active Super Admin; the last active Super Admin is protected; reasons required. Audited (ids and role keys only). |
| `admin_staff_list(...)`, `admin_staff_get(uuid)`, `admin_staff_invitations()`, `admin_role_catalog()` | — | X | — | | `staff.read`. |
| `admin_queue_counts()` | — | X | — | | `dashboard.view`; counts only, types the caller may read. |
| `admin_partner_queue(...)`, `admin_partner_queue_summary(partner_type)` | — | X | — | | `partner.<type>.read`, else `not_authorised`; staff-visible applications only (not drafts, not withdrawn drafts); no PAN/GSTIN or applicant contact data. |
| `admin_partner_application(uuid)` | — | X | — | | `partner.<type>.read`; missing, not visible and other types all `not_found`; exact key set without `pan`, `gstin`, `owner_user_id`, storage paths; writes a de-duplicated `partner_application.viewed` audit row. |
| `admin_reveal_partner_tax_ids(uuid)` | — | X | — | | `partner.<type>.read`; full PAN/GSTIN (O2); hourly cap `staff_reveals_per_hour`; audited without values. |
| `admin_open_partner_document(uuid)` | — | X | — | | `partner.<type>.read`; openable document only; hourly cap `staff_document_opens_per_hour`; writes `partner_document.opened`, which unlocks the staff storage read for 2 minutes. |
| `admin_add_partner_note(uuid, text)` | — | X | — | | `partner.<type>.read`; never on your own application; 1–2000 chars; hourly cap over standalone notes (`staff_notes_per_hour`); audited without the text. |
| `admin_audit_page(...)` | — | X | — | | `audit.read`; `staff.*`, `partner_application.*`, `partner_document.*` and (P1, D5) `shop.*`, `shop_change.*`, `shop_file.*` only (never patient actions); metadata values only for allow-listed keys (others, such as `ref`, show as null). |
| `staff_login_allowed(text)`, `register_staff_session(uuid, uuid, uuid)` | — | — | X | | Admin server only (send gate; staff session attestation after an admin-site email code). |
| `staff_setting`, `partner_permission_key`, `verified_email`, `current_staff_session_id`, `staff_record_usable`, `staff_authorised`, `staff_lock`, `staff_actions_last_hour`, `staff_role_is_powerful`, `staff_holds_powerful_role`, `is_active_super_admin`, `staff_would_remove_last_super_admin`, `staff_reason_ok`, `audit_metadata_visible`, `staff_change_prelude`, `staff_change_actions`, `staff_require`, `staff_roles_json` | — | — | — | | Internal. |
| `start_partner_document(uuid, text, text, int)`, `finalize_partner_document(uuid)`, `discard_partner_document(uuid, text)` | — | X | — | | Owner, editable application; caps counted from rows (hour/day per user: `rate_limited`; per application total and live per type: `too_many_files`). Finalize checks the stored object's declared type and size; idempotent. |
| `partner_document_upload_allowed(text)`, `partner_document_readable(text)`, `partner_document_staff_readable(text)` | — | X | — | | Storage policy helpers (boolean only). |
| `partner_staff_visible(...)`, `partner_allowed_transitions(...)`, `staff_cap_lock()`, `staff_action_cap(...)` | — | — | — | | Internal (A2). |
| `partner_onboarding_open()`, `session_is_recent()`, `has_current_consent(...)`, `gstin_checksum_valid(text)`, `is_iso_date(text)`, `partner_type_details_ok(...)`, `partner_missing_sections(uuid)`, `partner_flush_section_audit(uuid)`, `partner_documents_missing(uuid)`, `partner_review_target_valid(...)`, partner trigger functions | — | — | — | | Internal. `ensure_self_profile` now also requires the patient role (INV-1). |
| `my_partner_workspaces()`, `my_shop_shell(uuid)`, `my_shop_dashboard(uuid)`, `my_shop_profile(uuid)`, `my_shop_hours(uuid)`, `my_partner_notifications(uuid)` | — | X | — | | P1 owner reads. Shop owner only; missing, another owner's, suspended or non-shop ids are all `not_found`; no lock taken. Never return `owner_user_id`, PAN or full GSTIN. |
| `update_shop_details`, `save_shop_hours`, `save_shop_special_day`, `remove_shop_special_day`, `set_shop_closure`, `end_shop_closure`, `start_shop_file`, `finalize_shop_file`, `discard_shop_file`, `request_shop_change`, `withdraw_shop_change`, `submit_shop_profile`, `mark_partner_notifications_read` | — | X | — | | P1 owner writes. Access check first, then the partner row lock. Hourly cap `shop_owner_writes_per_hour` over audited writes (uploads use the partner upload caps); a save that changes nothing writes and counts nothing. Change requests need a recent sign-in. Audited with field names and `ref`, never values. |
| `admin_shop_list`, `admin_shop_counts`, `admin_shop_get`, `admin_shop_history`, `admin_change_requests` | — | X | — | | P1 staff reads, `partner.shop.read` (counts empty without it). `admin_shop_get` writes a de-duplicated `shop.viewed`. |
| `admin_decide_shop_profile`, `admin_decide_shop_change`, `admin_record_shop_reverification` | — | X | — | | `partner.shop.decide`; never your own shop (`own_record`); reasons per `staff_reason_ok` (optional on approve); cap `staff_shop_decisions_per_hour`; suspended records are `not_editable`. |
| `admin_open_shop_file(uuid)` | — | X | — | | `partner.shop.read`; object version and size unchanged (`invalid_file`); cap shared with document opens; writes `shop_file.opened` before returning. |
| `shop_file_upload_allowed(text)`, `shop_file_readable(text)`, `shop_file_staff_readable(text)`, `shop_logo_staff_readable(text)` | — | X | — | | P1 (and S-UI1c) storage policy helpers (boolean only). |
| `my_shop_logo_files(uuid)` | — | X | — | | S-UI1b: shop owner only (`shop_owner_access`); storage paths of the current and pending logo, only intact files the caller owns. |
| `admin_shop_logo(uuid)` | — | X | — | | S-UI1c: `shop_staff_record(.., 'read')`; the current intact logo's file id, path and type, else null; not audited (D-3). |
| Other P1 functions (`shop_*` helpers, `partner_lock`, `partner_effective_state`, `partner_verified_on`, `partner_notify`, `partner_new_reference`, `partner_insert_with_reference`, `partner_create_shop_record`, `partner_backfill_shop_records`, `is_partner_member`, P1 trigger functions) | — | — | — | | Internal. `08_function_grants` pins the 31 granted P1 functions. |
| `admin_escalate_shop_change`, `admin_escalate_shop_profile`, `admin_send_back_shop_change`, `admin_send_back_shop_profile` | — | X | — | | P2. `partner.shop.decide`; not on your own shop; reason required; counts towards `staff_shop_decisions_per_hour`; suspended shops `not_editable`. Escalate: not by a senior, refused with `no_senior_available` when no other senior can decide. Send back: seniors (`partner.escalations.decide`) only. Escalated items are decided by seniors only (enforced in `admin_decide_shop_change` / `admin_decide_shop_profile`). Reasons are staff-only. |
| `my_staff_alerts(int)`, `my_staff_alert_counts()`, `mark_staff_alerts_seen()` | — | X | — | | P2. Open shop work the caller can act on (`partner.shop.decide`; escalated items for seniors only), never their own shops or suspended shops; no reasons or values. |
| `admin_verify_partner_document(uuid)`, `admin_reject_partner_documents(uuid, jsonb)` | — | X | — | | P3 (docs/specs/partner-p3-document-verification.md). `partner.<type>.decide` for the application's type (missing id or other type: `not_reviewer`); never your own application; only while `submitted` or `under_review`. Reject takes 1-30 documents with a note each (shown to the partner) and sends the application back through `review_partner_application`. Who verified is in the audit trail only. |
| `admin_application_documents(uuid)`, `admin_documents_gate_on()` | — | X | — | | P3. `partner.<type>.read`: verification state of an application's live documents; whether the approval gate (`partner_require_verified_documents`, ships 0) is on. |
| `admin_verify_shop_licence(uuid, shop_licence_kind)`, `admin_reject_shop_licence(uuid, shop_licence_kind, text)` | — | X | — | | P3. `partner.shop.decide`; not on your own shop; reject needs a staff reason (written for the partner); counts towards `staff_shop_decisions_per_hour`; suspended shops `not_editable`; a licence without any file `file_required`. Partner notices `licence_verified` / `licence_rejected`. |
| `directory_search(...)`, `directory_entry(text)`, `directory_cities(partner_type)` | — | — | — | X | L1. Public directory reads, **service_role only** (the web server calls them behind a per-visitor rate limit, L-8). Only listed partners (approved, listing consent, no deletion request, not hidden; shops: profile approved, drug licence valid and not rejected; clinics/doctors: verified registration document). Never owner, PAN, GSTIN, email, registration number, documents or staff data; doctors never get address, phone or coordinates. |
| `admin_listings(...)`, `admin_listing_get(text)`, `admin_listing_counts()`, `admin_listing_pin_request(uuid)`, `admin_set_listing_pin(...)`, `admin_hide_listing(uuid, text)`, `admin_show_listing(uuid)` | — | X | — | | L1. Reads need `partner.<type>.read`, writes `partner.<type>.decide`; not on your own partner; doctors never pinned; pins carry the address key (`stale_request`); hourly cap `staff_listing_actions_per_hour`; coordinates and reasons never in audit metadata. |
| `save_clinic_profile(uuid, jsonb)` (C11 keys `custom_facilities`, `custom_accessibility`) | — | X | — | | Owner or clinic admin. Tags checked only in `clinic_tags_clean` (internal): 2-30 characters, allowed characters, no phone numbers, emails, links or claims (en/hi); duplicates and fixed options dropped; at most 10. `invalid_field:custom_<group>`; tag text never in errors or audit. |
| `start_clinic_photo`, `finalize_clinic_photo`, `add_clinic_photo`, `discard_clinic_photo`, `remove_clinic_photo`, `move_clinic_photo`, `my_clinic_photos`, `my_clinic_photo_file` | — | X | — | | C11. Owner or clinic admin only (front desk `not_found`). Start needs the content confirmation; JPEG 1 B-2 MB; 3 pending, 8 photos. A photo becomes visible only through `add_clinic_photo`, after the partner server checked the bytes. Writes count towards `clinic_writes_per_hour`. |
| `admin_open_clinic_photo(uuid)` | — | X | — | | C11 (Q1 b). `partner.clinic.read`; audited `shop_file.opened` (opens cap), which the staff storage read needs for 2 minutes. |
| `admin_mark_clinic_photos_reviewed(uuid, uuid[])`, `admin_hide_clinic_photo(uuid, text, boolean)`, `admin_unhide_clinic_photo(uuid)`, `admin_remove_clinic_custom_tag(uuid, text, text, text)` | — | X | — | | C11. `partner.clinic.decide`, never for your own clinic (`own_record`); staff reason rules; `staff_clinic_decisions_per_hour`. Reasons stay in the rows, never in the audit. Hide and tag removal notify active owners and clinic admins. |
| `directory_clinic_photo(text, uuid)`, `claim_clinic_photo_purge(integer)`, `complete_clinic_photo_purge(uuid)` | — | — | X | | C11. The web photo route and the daily purge job (5-minute lease, `for update skip locked`). |
| `my_staff_alerts(integer)` (C11 kind `clinic_photos_new`) | — | X | — | | One row per clinic with unreviewed visible photos for `partner.clinic.decide`, never the caller's own clinic. Shop rows unchanged. |
| `save_doctor_profile(uuid, jsonb)` (DP1 keys `conditions`, `experience`), `request_doctor_change` (kinds `education`, `photo`; `registration_year`) | — | X | — | | DP1 (docs/specs/doctor-dp1-profile-details.md). The doctor only. Conditions from the managed list (12), entries checked in `doctor_entries_clean` (10). Education and the registration year need a proof, a photo needs a `doctor_photo` file; HCQ decides. `doctor_change_ends_verification` (internal) alone decides whether approval ends Verified and bookings. |
| `my_doctor_photo_file(uuid, boolean)`, `remove_doctor_photo(uuid)` | — | X | — | | DP1. The doctor's own approved or pending photo path; removal is immediate and withdraws a pending photo. |
| `admin_remove_doctor_photo(uuid, text)` | — | X | — | | DP1. `partner.doctor.decide`, never your own record; reason required, shown to the doctor, never audited; counts towards `staff_doctor_decisions_per_hour`. |
| `directory_doctor_photo(text)`, `directory_similar_doctors(text)`, `claim_doctor_photo_purge(integer)`, `complete_doctor_photo_purge(uuid)` | — | — | X | | DP1. Listed doctors only; similar doctors at most 3; the daily purge job (5-minute lease). |
| Tables `conditions`, `doctor_conditions`, `doctor_experience`, `doctor_education`, `doctor_photo_purges` | — | — | — | | DP1. RLS on, no privileges for any API role; reached only through the functions above and the profile and directory reads. |
| `hold_clinic_slot(text, text, timestamptz)`, `my_slot_hold()` | — | X | — | | DP3 (docs/specs/doctor-dp3-booking-on-page.md). The caller's own account only: one 5-minute hold per account, limited per hour and per doctor. Never says who holds a time. |
| `slot_holds_cleanup()` | — | — | X | | DP3. The daily cleanup job; deletes only holds that have ended. |
| Table `slot_holds` | — | — | — | | DP3. RLS on, no privileges for any API role; no patient name, phone or profile in it. Read by the free-times, booking guard and hold functions. |
| `save_doctor(text)`, `unsave_doctor(text)`, `doctor_saved(text)`, `my_saved_doctors()` | — | X | — | | DP4 (docs/specs/doctor-dp4-saved-and-reviews.md). The caller's own account only; an unlisted doctor comes back as a reference and a date, nothing else. |
| `my_reviews(uuid)`, `save_doctor_review(uuid, text)`, `delete_doctor_review(uuid)` | — | X | — | | DP4. Only the account that booked a completed visit writes, one review per visit, up to 90 days after it; always pending until HCQ approves. |
| `my_doctor_reviews(uuid)`, `report_doctor_review(uuid, uuid, integer, text)` | — | X | — | | DP4. The doctor's own record: approved reviews only, never who wrote them or which visit; read and report, never change. |
| `admin_reviews(text, integer)`, `admin_review_counts()`, `admin_decide_review(uuid, integer, text, text)` | — | X | — | | DP4. `review.moderate` (Super Admin), never your own record; rejection needs a reason; every decision audited without the text. |
| `directory_doctor_reviews(text)`, `purge_account_saved_and_reviews(uuid)` | — | — | X | | DP4. Listed doctors only: first name, month and text. The purge is for the account-erasure process, which must call it. |
| Tables `saved_doctors`, `doctor_reviews` | — | — | — | | DP4. RLS on, no privileges for any API role; reached only through the functions above. |
| `consultation_state(uuid, text)`, `consultation_join(uuid, text)`, `consultation_check_in(uuid, text, text, boolean, boolean)`, `my_consultations()` | — | X | — | | VID1 (docs/specs/consult-video-livekit.md). The booker (with access to the profile) or the doctor of that consultation; anyone else `not_found`. Join checks the booking, the doctor's approval and the window; a patient gets a room only after `consultation_admit`. |
| `consultation_admit(uuid)`, `consultation_end(uuid)`, `my_workspace_consultations(uuid)` | — | X | — | | VID1. The doctor of the consultation only. Admit needs the patient in the waiting room; End has a time rule. |
| `admin_consultation_list(text)` | — | X | — | | VID1. `partner.doctor.read`. Times, status and result; no names, rooms or events. |
| `record_consultation_event(...)`, `consultation_rooms_to_close(integer)`, `mark_consultation_room_closed(text)` | — | — | X | | VID1. The LiveKit webhook (signature checked first; a repeated event id changes nothing) and the daily room clean-up. |
| `consultations_tick()` | — | — | — | pg_cron | VID1. Every minute: closes stuck consultations and works out results. No refund or money effect. |
| `consultation_message_send(uuid, text, uuid, text)`, `consultation_messages_list(uuid, text, integer)` | — | X | — | | VID2 (docs/specs/consult-chat-waiting-room.md). The booker who may see the patient's health records (self, children under 18), or the doctor of that consultation; anyone else, staff included, `not_found`. Sending only while the admitted call is open. |
| Table `consultation_messages` | — | — | — | | VID2. HEALTH DATA. RLS on, no policy and no grant for any API role; the two functions above are the only way in. Append-only. |
| Tables `consultations`, `consultation_events` | — | X | — | | VID1. Patient and doctor read their own rows, never the room name or identities (column grants). Events are append-only for everyone, staff included; no API role writes either table. |
| `write_audit(...)`, `has_current_terms(uuid)`, `current_session_id()`, `step_up_needed(...)`, `set_updated_at()`, `reject_mutation()`, `consents_guard()`, `sync_contacts_from_auth()` | — | — | — | | Internal; called only inside other functions or triggers. |

## Triggers

- `partner_applications_create_shop` on `partner_applications` (after update of status, shop -> approved):
  creates the shop record in the reviewer's transaction (P1 §5); `review_partner_application` is unchanged.
- `sync_contacts_to_profile` on `auth.users` (after update of email, phone and their confirmations):
  copies newly confirmed values into `profiles` and audits `contact.changed`. Never raises.
- `*_append_only` / `*_no_truncate` guards on `audit_log` and `consents`; `*_set_updated_at` on
  `profiles`, `legal_versions` and the five signed-in-home tables.
- `profiles_mirror_name` on `profiles` (after update of `full_name`): copies a name change to the
  self patient profile (definer, depth-guarded).
| `admin_offers(text, integer)`, `admin_offer(uuid)`, `admin_save_offer(uuid, integer, jsonb)`, `admin_submit_offer(uuid, integer)`, `admin_decide_offer(uuid, integer, text, text)`, `admin_set_offer_state(uuid, integer, text)`, `admin_copy_offer(uuid)`, `admin_set_offers_open(boolean)` | — | X | — | | OF1 (docs/specs/offers-of1-discounts.md). `offers.manage` (Super Admin). Terms are frozen once submitted; larger budgets need a second person who neither made nor edited the offer. |
| `visit_offers(text, text)`, `apply_visit_offer(text, text, timestamptz, text)`, `book_clinic_visit(uuid, text, text, timestamptz, integer, text, integer)`, `move_my_visit(uuid, timestamptz, integer, integer)` | — | X | — | | OF1. The caller's own account and profiles they may book for. Unknown, ended and paused codes look the same; ten wrong codes an hour. No budgets or counts. |
| `set_clinic_offers(uuid, boolean)`, `my_clinic_offers_unmarked(uuid)` | — | X | — | | OF1. The clinic owner; the warning for every active member. |
| `admin_confirm_payout(uuid, text)`, `admin_settlement_visits(date, uuid)`, `admin_exclude_offer_visit(uuid, text)`, `admin_add_adjustment(uuid, bigint, text)` | — | X | — | | OF1. `settings.manage`. Whoever recorded a payment to a clinic cannot confirm it. No patient details. |
| `directory_offers(text)` | — | — | X | | OF1. Running offers marked for the site, where a listed doctor and clinic take part; no budgets or counts. |
| Tables `offers`, `offer_uses`, `settlement_exclusions`, `settlement_adjustments` | — | — | — | | OF1. RLS on, no privileges for any API role; reached only through the functions above. |
