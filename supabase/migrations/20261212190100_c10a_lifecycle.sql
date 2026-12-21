-- C10a pause, close and offboarding for clinics (docs/specs/clinic-c10a-pause-close-offboarding.md §6 is the build
-- contract). Pause hides a clinic and keeps its visits; close (HCQ) also flags future visits and makes the clinic
-- read-only; an owner's deletion request flags their future visits. Nothing is cancelled silently (G17).
-- Replaced: partner_listing_reasons (20261211170000), partner_record_events_validate (20261209130100),
-- my_clinic_profile (20261211160000), admin_clinic_get and admin_clinic_list (20261211150000).
-- Rollback: drop the new functions and triggers, restore the replaced bodies, drop the five columns.

insert into public.app_settings (key, int_value, is_public) values ('clinic_lifecycle_decisions_per_hour', 30, false)
on conflict (key) do nothing;

alter table public.partners
  add column paused_at timestamptz,
  add column paused_side text check (paused_side in ('clinic', 'hcq')),
  add column pause_reason text check (pause_reason is null or char_length(pause_reason) <= 500),
  add column closed_at timestamptz,
  add column close_reason text check (close_reason is null or char_length(close_reason) <= 500),
  add constraint partners_lifecycle_check check (
    (paused_at is null) = (paused_side is null)
    and (pause_reason is null or paused_side = 'hcq')
    and (closed_at is null or paused_at is null)
    and (closed_at is null) = (close_reason is null)
    and ((paused_at is null and closed_at is null) or partner_type = 'clinic'));
comment on column public.partners.paused_at is 'C10a: the clinic is paused (hidden, not bookable; visits kept). paused_side says who paused it.';
comment on column public.partners.closed_at is 'C10a: HCQ closed the clinic (hidden, not bookable, read-only; future visits flagged).';

-- ---------------------------------------------------------------------------------------------
-- A closed clinic is read-only (guards on the clinic's own tables)
-- ---------------------------------------------------------------------------------------------
create function public.clinic_closed(p_partner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select closed_at is not null from public.partners where id = p_partner), false) $$;
revoke execute on function public.clinic_closed(uuid) from public, anon, authenticated, service_role;

create function public.clinic_closed_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_partner uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if public.clinic_closed(v_partner) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.clinic_closed_guard() from public, anon, authenticated, service_role;

create trigger clinic_profiles_closed_guard before insert or update on public.clinic_profiles
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger shop_hours_versions_closed_guard before insert on public.shop_hours_versions
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger shop_special_days_closed_guard before insert or update on public.shop_special_days
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger shop_temporary_closures_closed_guard before insert or update on public.shop_temporary_closures
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger clinic_change_requests_closed_guard before insert on public.clinic_change_requests
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger partner_members_closed_guard before insert on public.partner_members
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger shop_files_closed_guard before insert on public.shop_files
  for each row execute function public.clinic_closed_guard('partner_id');
create trigger clinic_doctor_links_closed_guard before insert on public.clinic_doctor_links
  for each row execute function public.clinic_closed_guard('clinic_id');

create function public.partners_closed_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.closed_at is not null and new.closed_at is not null and new.profile_state is distinct from old.profile_state then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.partners_closed_guard() from public, anon, authenticated, service_role;
create trigger partners_closed_guard before update of profile_state on public.partners
  for each row execute function public.partners_closed_guard();

-- ---------------------------------------------------------------------------------------------
-- Internal
-- ---------------------------------------------------------------------------------------------
create function public.clinic_lifecycle_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('state', case when p.closed_at is not null then 'closed' when p.paused_at is not null then 'paused' else 'open' end,
    'paused_at', p.paused_at, 'paused_side', p.paused_side, 'pause_reason', p.pause_reason,
    'closed_at', p.closed_at, 'close_reason', p.close_reason)
  from public.partners p where p.id = p_partner;
$$;
revoke execute on function public.clinic_lifecycle_json(uuid) from public, anon, authenticated, service_role;

-- Locks every doctor on a not-ended link of the clinic, in id order (booking's doctor lock), then flags.
create function public.clinic_flag_future(p_clinic uuid, p_skip uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_doctor uuid;
begin
  for v_doctor in select distinct l.doctor_id from public.clinic_doctor_links l
                  where l.clinic_id = p_clinic and l.state in ('pending_party', 'pending_hcq', 'active')
                  order by l.doctor_id loop
    perform public.partner_lock(v_doctor);
  end loop;
  return public.appointment_flag(null, p_clinic, p_skip);
end;
$$;
revoke execute on function public.clinic_flag_future(uuid, uuid) from public, anon, authenticated, service_role;

create function public.clinic_lifecycle_notify(p_partner uuid, p_kind public.partner_notification_kind)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.partner_notifications (user_id, partner_id, kind, params)
  select m.user_id, p_partner, p_kind, '{}'::jsonb from public.partner_members m
  where m.partner_id = p_partner and m.status = 'active' and m.role in ('owner', 'clinic_admin');
$$;
revoke execute on function public.clinic_lifecycle_notify(uuid, public.partner_notification_kind) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Clinic: pause and resume its own clinic
-- ---------------------------------------------------------------------------------------------
create function public.clinic_set_paused(p_workspace uuid, p_paused boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if p_paused is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_clinic.id);
  select * into v_clinic from public.partners where id = v_clinic.id;
  if v_clinic.closed_at is not null
     or (select status from public.partner_applications where id = v_clinic.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if p_paused = (v_clinic.paused_at is not null) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if not p_paused and v_clinic.paused_side = 'hcq' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  update public.partners set paused_at = case when p_paused then now() end, paused_side = case when p_paused then 'clinic' end,
    pause_reason = null where id = v_clinic.id;
  insert into public.partner_record_events (partner_id, kind, actor_id) values (v_clinic.id, case when p_paused then 'paused' else 'resumed' end, v_uid);
  perform public.write_audit(v_uid, case when p_paused then 'clinic_lifecycle.paused' else 'clinic_lifecycle.resumed' end,
    'partner', v_clinic.id, jsonb_build_object('side', 'clinic'));
  return (select jsonb_build_object('paused_at', paused_at, 'paused_side', paused_side) from public.partners where id = v_clinic.id);
end;
$$;
comment on function public.clinic_set_paused(uuid, boolean) is 'C10a: the clinic owner or a clinic admin pauses or resumes their clinic (hidden, not bookable; visits kept). Cannot resume an HCQ pause.';

-- ---------------------------------------------------------------------------------------------
-- HCQ: pause, resume, close, reopen
-- ---------------------------------------------------------------------------------------------
create function public.admin_clinic_lifecycle(p_partner uuid, p_action text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v public.partners;
  v_flagged integer := 0;
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  if coalesce(p_action, '') not in ('pause', 'resume', 'close', 'reopen') or char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_lifecycle.paused', 'clinic_lifecycle.resumed', 'clinic_lifecycle.closed',
    'clinic_lifecycle.reopened'], 'clinic_lifecycle_decisions_per_hour', 30);
  perform public.partner_lock(p_partner);
  select * into v from public.partners where id = p_partner;
  if (select status from public.partner_applications where id = v.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if (p_action = 'pause' and (v.closed_at is not null or v.paused_side = 'hcq'))
     or (p_action = 'resume' and v.paused_at is null)
     or (p_action = 'close' and v.closed_at is not null)
     or (p_action = 'reopen' and v.closed_at is null) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partners set
    paused_at = case p_action when 'pause' then now() else null end,
    paused_side = case p_action when 'pause' then 'hcq' else null end,
    pause_reason = case p_action when 'pause' then v_reason else null end,
    closed_at = case p_action when 'close' then now() when 'reopen' then null else closed_at end,
    close_reason = case p_action when 'close' then v_reason when 'reopen' then null else close_reason end
  where id = p_partner;
  if p_action = 'close' then
    v_flagged := public.clinic_flag_future(p_partner, null);
  end if;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (p_partner, case p_action when 'pause' then 'paused' when 'resume' then 'resumed' when 'close' then 'closed' else 'reopened' end,
    v_uid, v_reason);
  perform public.clinic_lifecycle_notify(p_partner, (case p_action when 'pause' then 'clinic_paused' when 'resume' then 'clinic_resumed'
    when 'close' then 'clinic_closed' else 'clinic_reopened' end)::public.partner_notification_kind);
  perform public.write_audit(v_uid, 'clinic_lifecycle.' || case p_action when 'pause' then 'paused' when 'resume' then 'resumed'
    when 'close' then 'closed' else 'reopened' end, 'partner', p_partner, jsonb_build_object('side', 'hcq'));
  return jsonb_build_object('state', public.clinic_lifecycle_json(p_partner) ->> 'state', 'flagged', v_flagged);
end;
$$;
comment on function public.admin_clinic_lifecycle(uuid, text, text) is 'C10a: partner.clinic.decide pauses, resumes, closes or reopens a clinic with a reason. Close flags future confirmed visits (G17) after locking every linked doctor.';

-- ---------------------------------------------------------------------------------------------
-- An owner's deletion request flags their clinic's or their own future visits (once each).
-- ---------------------------------------------------------------------------------------------
create function public.account_deletion_flag_visits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  for v in select p.id, p.partner_type from public.partners p
           where p.owner_user_id = new.account_id and p.partner_type in ('clinic', 'independent_doctor') order by p.id loop
    perform public.partner_lock(v.id);
    if v.partner_type = 'clinic' then
      perform public.clinic_flag_future(v.id, v.id);
    else
      perform public.appointment_flag(null, v.id, v.id);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.account_deletion_flag_visits() from public, anon, authenticated, service_role;
create trigger account_deletion_flag_visits after insert on public.account_deletion_requests
  for each row execute function public.account_deletion_flag_visits();

-- ---------------------------------------------------------------------------------------------
-- Replaced
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.partner_listing_reasons(p_application uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_app public.partner_applications%rowtype;
  v_l public.partner_listings%rowtype;
  v_out text[] := '{}';
  v_doc text;
begin
  select * into v_app from public.partner_applications where id = p_application;
  select * into v_l from public.partner_listings where application_id = p_application;
  if v_app.id is null or v_l.application_id is null then
    return array['not_approved'];
  end if;
  if v_app.status <> 'approved' then
    v_out := v_out || 'not_approved'::text;
  end if;
  -- L-5: the latest listing consent row is granted, any version.
  if not coalesce((select c.granted from public.consents c
                   where c.user_id = v_app.owner_user_id and c.consent_type = 'partner_listing'
                   order by c.created_at desc, c.id desc limit 1), false) then
    v_out := v_out || 'no_consent'::text;
  end if;
  if exists (select 1 from public.account_deletion_requests d
             where d.account_id = v_app.owner_user_id and d.status = 'requested' and d.cancelled_at is null) then
    v_out := v_out || 'deletion_requested'::text;
  end if;
  if v_l.hidden_at is not null then
    v_out := v_out || 'hidden'::text;
  end if;
  if v_app.partner_type = 'shop' then
    if v_l.partner_id is null or public.partner_effective_state(v_l.partner_id) <> 'approved' then
      v_out := v_out || 'shop_state'::text;
    end if;
    if exists (select 1 from public.shop_licences x where x.partner_id = v_l.partner_id and x.kind = 'drug_licence'
               and public.shop_licence_status(x.expires_on) = 'expired') then
      v_out := v_out || 'licence_expired'::text;
    end if;
    if exists (select 1 from public.shop_licences x where x.partner_id = v_l.partner_id and x.rejected_at is not null) then
      v_out := v_out || 'licence_rejected'::text;
    end if;
  else
    v_doc := case v_app.partner_type when 'clinic' then 'clinic_registration_certificate'
                                     else 'medical_registration_certificate' end;
    if not exists (select 1 from public.partner_documents d
                   where d.application_id = p_application and d.doc_type = v_doc and d.deleted_at is null
                     and d.review_state = 'uploaded' and d.verified_at is not null) then
      v_out := v_out || 'registration_unverified'::text;
    end if;
    -- C2b-3b: a clinic is shown only once HCQ approved its clinic profile.
    if v_app.partner_type = 'clinic' and exists (select 1 from public.partners p where p.application_id = p_application
         and p.partner_type = 'clinic' and p.profile_state <> 'approved') then
      v_out := v_out || 'clinic_profile'::text;
    end if;
    -- C10a: a paused or closed clinic is not shown.
    if v_app.partner_type = 'clinic' and exists (select 1 from public.partners p where p.application_id = p_application
         and p.partner_type = 'clinic' and p.paused_at is not null) then
      v_out := v_out || 'paused'::text;
    end if;
    if v_app.partner_type = 'clinic' and exists (select 1 from public.partners p where p.application_id = p_application
         and p.partner_type = 'clinic' and p.closed_at is not null) then
      v_out := v_out || 'closed'::text;
    end if;
  end if;
  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.partner_record_events_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.kind not in ('state_changed', 'reverified', 'escalated', 'sent_back', 'licence_rejected',
                      'paused', 'resumed', 'closed', 'reopened') then  -- C10a
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  if new.kind = 'state_changed' and (new.from_state is null or new.to_state is null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind <> 'state_changed' and (new.from_state is not null or new.to_state is not null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind in ('escalated', 'sent_back', 'licence_rejected', 'closed', 'reopened') and (new.reason is null or char_length(btrim(new.reason)) = 0) then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  if new.reason is not null and char_length(new.reason) > 500 then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_clinic_profile(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_c public.clinic_profiles%rowtype;
begin
  v_p := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_c from public.clinic_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'reference', v_p.reference,
    'role', public.clinic_member_role(p_workspace),
    'name', coalesce(v_c.display_name, v_a.business_name),
    'phone', coalesce(v_c.main_phone, v_a.business_mobile),
    'address', concat_ws(', ', nullif(btrim(v_a.address_line1), ''), nullif(btrim(v_a.address_line2), ''),
                         nullif(btrim(v_a.city), ''), nullif(btrim(v_a.pincode), '')),
    'description', v_c.description,
    'email', v_c.email,
    'facilities', to_jsonb(coalesce(v_c.facilities, '{}')),
    'accessibility', to_jsonb(coalesce(v_c.accessibility, '{}')),
    'appointment_instructions', v_c.appointment_instructions,
    'updated_at', v_c.updated_at,
    'licence', public.clinic_licence_json(v_p.id),  -- C2b-2
    'logo', case when v_c.logo_file_id is not null and public.shop_file_intact(v_c.logo_file_id)  -- C2b-3c
                 then jsonb_build_object('file_id', v_c.logo_file_id, 'version', left(v_c.logo_file_id::text, 8)) end,
    'lifecycle', public.clinic_lifecycle_json(v_p.id),  -- C10a
    'review', jsonb_build_object('state', v_p.profile_state,  -- C2b-3b
      'reason', case when v_p.profile_state = 'changes_requested' then v_p.state_reason end,
      'submitted_at', v_p.submitted_at, 'missing', to_jsonb(public.clinic_checklist(v_p.id))),
    'address_parts', jsonb_build_object('line1', v_a.address_line1, 'line2', v_a.address_line2, 'landmark', v_a.landmark,  -- C2b-3a
      'city', v_a.city, 'state_code', v_a.state_code, 'pincode', v_a.pincode),
    'pin', (select jsonb_build_object('lat', l.lat, 'lng', l.lng) from public.partner_listings l
            where l.application_id = v_p.application_id and l.lat is not null),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at,
                  'decision_reason', case when r.status = 'rejected' then r.decision_reason end)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from (select * from public.clinic_change_requests x where x.partner_id = v_p.id
                      and (x.status = 'pending' or x.id in (select y.id from public.clinic_change_requests y
                        where y.partner_id = v_p.id and y.status <> 'pending' order by y.decided_at desc limit 5))) r));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_clinic_get(p_partner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_c public.clinic_profiles%rowtype;
begin
  v_p := public.clinic_staff_record(p_partner, 'read');
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_c from public.clinic_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'id', v_p.id, 'workspace_id', v_a.id, 'reference', v_p.reference,
    'name', coalesce(v_c.display_name, v_a.business_name), 'phone', coalesce(v_c.main_phone, v_a.business_mobile),
    'application_name', v_a.business_name, 'application_status', v_a.status,
    'city', v_a.city, 'description', v_c.description,
    'licence', public.clinic_licence_json(v_p.id),
    'logo', case when v_c.logo_file_id is not null then jsonb_build_object('file_id', v_c.logo_file_id) end,  -- C2b-3c
    'lifecycle', public.clinic_lifecycle_json(v_p.id),  -- C10a
    'review', jsonb_build_object('state', v_p.profile_state, 'reason', v_p.state_reason,  -- C2b-3b
      'submitted_at', v_p.submitted_at, 'missing', to_jsonb(public.clinic_checklist(v_p.id))),
    'can_decide', public.has_permission('partner.clinic.decide') and v_p.owner_user_id <> (select auth.uid())
                  and not exists (select 1 from public.partner_members m where m.partner_id = v_p.id
                                  and m.user_id = (select auth.uid()) and m.status = 'active'),
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests d
                                        where d.account_id = v_p.owner_user_id and d.status = 'requested' and d.cancelled_at is null),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.full_name, 'role', m.role, 'status', m.status)
               order by (m.role = 'owner') desc, m.created_at), '[]'::jsonb)
             from public.partner_members m left join public.profiles pr on pr.id = m.user_id
             where m.partner_id = v_p.id and m.status in ('active', 'invited')),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'current', public.clinic_current_value(v_p.id, r.kind),
                  'status', r.status, 'requested_at', r.requested_at, 'requested_by', rp.full_name,
                  'decided_at', r.decided_at, 'decided_by', ds.display_name, 'decision_reason', r.decision_reason)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from public.clinic_change_requests r
                left join public.profiles rp on rp.id = r.requested_by
                left join public.staff_members ds on ds.user_id = r.decided_by
                where r.partner_id = v_p.id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_clinic_list(p_q text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q text := nullif(lower(btrim(coalesce(p_q, ''))), '');
begin
  perform public.staff_require('partner.clinic.read');
  if v_q is not null and char_length(v_q) > 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(row_to_json(z)::jsonb order by (z.profile_state = 'in_review') desc, z.pending desc, z.name, z.reference), '[]'::jsonb) from (
    select p.id, a.id as workspace_id, p.reference, coalesce(c.display_name, a.business_name) as name, a.city,
           a.status::text as application_status,
           (select count(*) from public.partner_members m where m.partner_id = p.id and m.status = 'active') as team_size,
           (select count(*) from public.clinic_change_requests r where r.partner_id = p.id and r.status = 'pending') as pending,
           public.clinic_licence_json(p.id) ->> 'status' as licence_status,
           c.licence_verified_at is not null as licence_verified,
           p.profile_state::text as profile_state,  -- C2b-3b
           case when p.closed_at is not null then 'closed' when p.paused_at is not null then 'paused' else 'open' end as lifecycle  -- C10a
    from public.partners p
    join public.partner_applications a on a.id = p.application_id
    join public.clinic_profiles c on c.partner_id = p.id
    where p.partner_type = 'clinic' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(c.display_name, a.business_name)) like '%' || v_q || '%' or lower(p.reference) like '%' || v_q || '%')
    limit 200) z);
end;
$function$;

revoke execute on function public.clinic_set_paused(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.admin_clinic_lifecycle(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.clinic_set_paused(uuid, boolean) to authenticated;
grant execute on function public.admin_clinic_lifecycle(uuid, text, text) to authenticated;
