-- Function grant catalog (cross-task rule 1; docs/specs/partner-t3-applications.md §10.2).
-- Every function that an RLS policy, a CHECK constraint or a column default calls runs with the
-- caller's privileges, so authenticated must be able to execute it. References come from pg_depend,
-- not from text matching. A future policy or constraint that calls an ungranted helper fails here.
begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

create temporary view called_functions as
select distinct p.oid, n.nspname, p.proname
from pg_depend d
join pg_proc p on p.oid = d.refobjid and d.refclassid = 'pg_proc'::regclass
join pg_namespace n on n.oid = p.pronamespace
where d.classid in ('pg_policy'::regclass, 'pg_constraint'::regclass, 'pg_attrdef'::regclass)
  and n.nspname = 'public'
  and (
    (d.classid = 'pg_policy'::regclass and exists (
      select 1 from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace cn on cn.oid = c.relnamespace
      where pol.oid = d.objid and cn.nspname in ('public', 'storage')))
    or (d.classid = 'pg_constraint'::regclass and exists (
      select 1 from pg_constraint con join pg_namespace cn on cn.oid = con.connamespace
      where con.oid = d.objid and cn.nspname = 'public'))
    or (d.classid = 'pg_attrdef'::regclass and exists (
      select 1 from pg_attrdef ad join pg_class c on c.oid = ad.adrelid join pg_namespace cn on cn.oid = c.relnamespace
      where ad.oid = d.objid and cn.nspname = 'public'))
  );

select is(
  (select array_agg(proname::text order by proname::text) from called_functions
   where not has_function_privilege('authenticated', oid, 'execute')),
  null,
  'every public function called by a policy, CHECK or default is executable by authenticated'
);
select ok(
  exists (select 1 from called_functions where proname = 'actable_profile_ids'),
  'the catalog finds policy helpers (actable_profile_ids)'
);
select is(
  (select array_agg(proname::text order by proname::text) from called_functions where proname like 'partner\_%'),
  array['partner_document_readable', 'partner_document_staff_readable', 'partner_document_upload_allowed'],
  'exactly the three storage policy helpers (T4 §5.4, A2 §8.2) are partner functions called by policies; none from a CHECK or default (T3-6)'
);

-- P1 explicit grant table (docs/specs/shop-partner-p1.md §8, §16.3). Every other P1 function is internal.
create temporary view p1_functions as
select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname ~ '^(shop_|my_shop_|my_partner_workspaces|my_partner_notifications|mark_partner_notifications_read|update_shop_|save_shop_|remove_shop_|set_shop_|end_shop_|start_shop_|finalize_shop_|discard_shop_|request_shop_|withdraw_shop_|submit_shop_|admin_shop_|admin_change_requests|admin_decide_shop_|admin_record_shop_|admin_open_shop_|partner_create_shop|partner_backfill|partner_notif|partner_new_reference|partner_insert_with|partner_lock|partner_effective_state|partner_verified_on|is_partner_member|partner_applications_create_shop|partner_record|partners_)';
select is(
  (select array_agg(proname::text order by proname::text) from p1_functions where has_function_privilege('authenticated', oid, 'execute')),
  array['admin_change_requests', 'admin_decide_shop_change', 'admin_decide_shop_profile', 'admin_open_shop_file',
        'admin_record_shop_reverification', 'admin_shop_counts', 'admin_shop_get', 'admin_shop_history', 'admin_shop_list', 'admin_shop_logo',
        'discard_shop_file', 'end_shop_closure', 'finalize_shop_file', 'mark_partner_notifications_read',
        'my_partner_notifications', 'my_partner_workspaces', 'my_shop_dashboard', 'my_shop_hours', 'my_shop_logo_files', 'my_shop_profile',
        'my_shop_shell', 'remove_shop_special_day', 'request_shop_change', 'save_shop_hours', 'save_shop_special_day',
        'set_shop_closure', 'shop_file_readable', 'shop_file_staff_readable', 'shop_file_upload_allowed', 'shop_logo_staff_readable', 'start_shop_file',
        'submit_shop_profile', 'update_shop_details', 'withdraw_shop_change'],
  'P1: exactly the 34 functions in the spec''s grant table are executable by authenticated');
select is(
  (select array_agg(proname::text order by proname::text) from p1_functions
   where has_function_privilege('anon', oid, 'execute') or has_function_privilege('service_role', oid, 'execute')),
  null, 'P1: no function is executable by anon or service_role');
select is(
  (select array_agg(proname::text order by proname::text) from called_functions where proname like 'shop\_%'),
  array['shop_file_readable', 'shop_file_staff_readable', 'shop_file_upload_allowed', 'shop_logo_staff_readable'],
  'P1 + S-UI1c: exactly the four shop storage policy helpers are called by policies');

-- P2 grant table (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.4-§4.5).
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('admin_escalate_shop_change', 'admin_send_back_shop_change', 'admin_escalate_shop_profile',
       'admin_send_back_shop_profile', 'my_staff_alerts', 'my_staff_alert_counts', 'mark_staff_alerts_seen',
       'shop_is_senior', 'shop_senior_available', 'shop_escalation_reason')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_escalate_shop_change', 'admin_escalate_shop_profile', 'admin_send_back_shop_change',
        'admin_send_back_shop_profile', 'mark_staff_alerts_seen', 'my_staff_alert_counts', 'my_staff_alerts'],
  'P2: exactly the 7 staff functions are executable by authenticated (never anon or service_role); the 3 helpers are internal');
-- P3 grant table (docs/specs/partner-p3-document-verification.md §5).
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('admin_verify_partner_document', 'admin_reject_partner_documents', 'admin_application_documents',
       'admin_documents_gate_on', 'admin_verify_shop_licence', 'admin_reject_shop_licence',
       'partner_document_reviewable', 'shop_licence_decidable', 'shop_licences_staff_json', 'partner_documents_verified_rules')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_application_documents', 'admin_documents_gate_on', 'admin_reject_partner_documents',
        'admin_reject_shop_licence', 'admin_verify_partner_document', 'admin_verify_shop_licence'],
  'P3: exactly the 6 staff functions are executable by authenticated (never anon or service_role); the 4 helpers are internal');
-- L1 grant tables (docs/specs/listing-l1-public-directory.md §4.4-§4.5).
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'directory\_%'
     and has_function_privilege('service_role', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('authenticated', p.oid, 'execute')),
  array['directory_cities', 'directory_clinic_photo', 'directory_doctor_photo', 'directory_doctor_reviews', 'directory_entry', 'directory_free_slots', 'directory_logo', 'directory_nearest', 'directory_offers', 'directory_online_doctors', 'directory_places', 'directory_search', 'directory_similar_doctors'],
  'L1/L1.1/C2b-3c/C6/C7a/C11/DP1/DP4/OF1: the 13 public directory reads are for the web server (service_role) only; directory_row, directory_city_key, directory_doctor_city_keys and directory_public_fee are internal');
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and (p.proname like 'admin\_listing%' or p.proname like 'admin\_%\_listing%' or p.proname like 'partner\_listing%')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_hide_listing', 'admin_listing_counts', 'admin_listing_get', 'admin_listing_pin_request', 'admin_listing_status',
        'admin_listings', 'admin_set_listing_pin', 'admin_show_listing'],
  'L1: exactly the 8 staff functions are executable by authenticated; partner_listing_* helpers are internal');
-- L2 grant table (docs/specs/listing-l2-partner-pins.md).
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('admin_confirm_application_location', 'request_location_change', 'withdraw_location_request',
       'my_location_requests', 'admin_location_requests', 'admin_location_request_get', 'admin_decide_location_request',
       'partner_location_owner', 'partner_listing_take_pin', 'partner_location_requests_validate')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_confirm_application_location', 'admin_decide_location_request', 'admin_location_request_get',
        'admin_location_requests', 'my_location_requests', 'request_location_change', 'withdraw_location_request'],
  'L2: exactly the 7 pin functions are executable by authenticated; 3 helpers are internal');
-- C1 owner listing status (docs/specs/clinic-c1-truthful-workspace.md §4).
select ok(has_function_privilege('authenticated', 'public.my_listing_status(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_listing_status(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.my_listing_status(uuid)', 'execute'),
  'C1: my_listing_status is executable by authenticated only');
-- C2a clinic team and profile (docs/specs/clinic-c2a-record-and-team.md §6.4); helpers internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('my_team_state', 'clinic_team', 'clinic_invite_member', 'clinic_cancel_invite', 'clinic_remove_member',
       'respond_clinic_invite', 'leave_clinic', 'my_clinic_profile', 'save_clinic_profile', 'partner_create_clinic_record',
       'clinic_member_access', 'clinic_member_role', 'clinic_team_rate', 'my_confirmed_email', 'partner_members_validate')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['clinic_cancel_invite', 'clinic_invite_member', 'clinic_remove_member', 'clinic_team', 'leave_clinic',
        'my_clinic_profile', 'my_team_state', 'respond_clinic_invite', 'save_clinic_profile'],
  'C2a: exactly the 9 team and profile functions are executable by authenticated; 6 helpers are internal');
-- C2b-1 clinic hours (docs/specs/clinic-c2b1-hours-and-public-profile.md); helpers internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('my_clinic_hours', 'save_clinic_hours', 'save_clinic_special_day', 'remove_clinic_special_day',
       'clinic_write_cap', 'clinic_member_lock')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['my_clinic_hours', 'remove_clinic_special_day', 'save_clinic_hours', 'save_clinic_special_day'],
  'C2b-1: exactly the 4 clinic hours functions are executable by authenticated; 2 helpers are internal');
-- C2b-2 clinic changes and staff Clinics area; helpers internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('request_clinic_change', 'withdraw_clinic_change', 'admin_clinic_list', 'admin_clinic_get',
       'admin_decide_clinic_change', 'admin_verify_clinic_licence', 'clinic_change_value', 'clinic_current_value',
       'clinic_licence_json', 'clinic_staff_record', 'clinic_change_requests_validate')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_clinic_get', 'admin_clinic_list', 'admin_decide_clinic_change', 'admin_verify_clinic_licence',
        'request_clinic_change', 'withdraw_clinic_change'],
  'C2b-2: exactly the 6 clinic change and staff functions are executable by authenticated; 5 helpers are internal');
-- C2b-3b clinic profile review; the checklist helper is internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('submit_clinic_profile', 'admin_decide_clinic_profile', 'clinic_checklist')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_decide_clinic_profile', 'submit_clinic_profile'],
  'C2b-3b: submit and decide are executable by authenticated; the checklist is internal');
-- C2b-3c clinic logo functions.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('start_clinic_logo', 'finalize_clinic_logo', 'discard_clinic_logo',
     'my_clinic_logo_files', 'admin_open_clinic_logo', 'clinic_logo_readable')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_open_clinic_logo', 'clinic_logo_readable', 'discard_clinic_logo', 'finalize_clinic_logo', 'my_clinic_logo_files', 'start_clinic_logo'],
  'C2b-3c: the 6 clinic logo functions (incl. the storage policy helper) are executable by authenticated only');
-- C3a doctor record and profile; helpers internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('my_doctor_profile', 'save_doctor_profile', 'admin_doctor_list', 'admin_doctor_get',
     'partner_create_doctor_record', 'doctor_owner_record')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_doctor_get', 'admin_doctor_list', 'my_doctor_profile', 'save_doctor_profile'],
  'C3a: exactly the 4 doctor profile functions are executable by authenticated; 2 helpers are internal');
-- C3b-1 doctor verification; helpers internal.
select is(
  (select array_agg(p.proname::text order by p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('admin_verify_doctor', 'admin_revoke_doctor_verification', 'admin_set_doctor_booking',
     'doctor_missing_checks', 'doctor_document_verified', 'doctor_verification_current', 'doctor_verification_state', 'doctor_staff_record')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and not has_function_privilege('service_role', p.oid, 'execute')),
  array['admin_revoke_doctor_verification', 'admin_set_doctor_booking', 'admin_verify_doctor'],
  'C3b-1: exactly the 3 staff verification functions are executable by authenticated; 5 helpers are internal');
-- BP0a grant table (docs/specs/booking-bp0a.md §7): the booking-open check (signed-in users and the web server) and the
-- staff doctor booking state; the window helper is internal.
select is(
  (select array_agg(p.proname::text || ':' || has_function_privilege('authenticated', p.oid, 'execute')::text || ':'
     || has_function_privilege('service_role', p.oid, 'execute')::text || ':' || has_function_privilege('anon', p.oid, 'execute')::text
     order by p.proname::text)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('booking_open', 'admin_doctor_booking_state', 'appointment_status_allowed')),
  array['admin_doctor_booking_state:true:false:false', 'appointment_status_allowed:false:false:false', 'booking_open:true:true:false'],
  'BP0a: booking_open for authenticated and service_role, admin_doctor_booking_state for authenticated (staff check inside), the window helper internal; never anon');
select * from finish();
rollback;
