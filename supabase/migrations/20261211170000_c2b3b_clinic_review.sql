-- C2b-3b HCQ review of the clinic profile before listing (docs/specs/clinic-c2b3b-profile-review.md).
-- Clinics already shown to patients are marked approved first; then partner_listing_reasons hides any clinic
-- whose profile is not approved. New: clinic_checklist, submit_clinic_profile, admin_decide_clinic_profile.
-- Replaced (latest bodies): partner_listing_reasons, my_clinic_profile, admin_clinic_list, admin_clinic_get.

-- Grandfather (runs before the new rule): a clinic counts as reviewed when nothing about its own profile
-- hides it today. Reasons that are not about the profile (hidden by HCQ, no listing consent, deletion
-- requested, application suspended) do not send it back to review when they clear.
with done as (
  update public.partners p set profile_state = 'approved', state_changed_at = now()
  where p.partner_type = 'clinic' and p.profile_state = 'draft'
    and cardinality(array(select r from unnest(public.partner_listing_reasons(p.application_id)) r
                          where r not in ('hidden', 'no_consent', 'deletion_requested', 'not_approved'))) = 0
  returning p.id
)
insert into public.partner_record_events (partner_id, kind, from_state, to_state, actor_id, reason)
select id, 'state_changed', 'draft', 'approved', null, 'Listed before clinic profile review (C2b-3b)' from done;

create function public.clinic_checklist(p_partner uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when nullif(btrim(coalesce(c.description, '')), '') is null then 'description' end,
    case when not coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(public.shop_current_week(p_partner))), false)
         then 'hours' end,
    case when not public.partner_listing_pin_current(p.application_id) then 'location' end,
    case when c.licence_number is null then 'licence' end], null)
  from public.partners p join public.clinic_profiles c on c.partner_id = p.id
  where p.id = p_partner;
$$;
comment on function public.clinic_checklist(uuid) is 'C2b-3b: internal. The clinic profile steps still missing, in order: description, hours, location (confirmed current pin), licence.';
revoke execute on function public.clinic_checklist(uuid) from public, anon, authenticated, service_role;

create or replace function public.partner_listing_reasons(p_application uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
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
  end if;
  return v_out;
end;
$$;

create function public.submit_clinic_profile(p_workspace uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_partner uuid;
  v_state public.partner_profile_state;
  v_missing text[];
begin
  v_partner := public.clinic_member_lock(p_workspace);
  select profile_state into v_state from public.partners where id = v_partner;
  if v_state not in ('draft', 'changes_requested') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_missing := public.clinic_checklist(v_partner);
  if cardinality(v_missing) > 0 then
    raise exception 'checklist_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
  end if;
  perform public.clinic_write_cap(v_partner);
  update public.partners set profile_state = 'in_review', state_changed_at = now(), submitted_at = now(), state_reason = null
  where id = v_partner;
  insert into public.partner_record_events (partner_id, kind, from_state, to_state, actor_id)
  values (v_partner, 'state_changed', v_state, 'in_review', (select auth.uid()));
  perform public.write_audit((select auth.uid()), 'clinic_profile.submitted', 'partner', v_partner, '{}'::jsonb);
end;
$$;
comment on function public.submit_clinic_profile(uuid) is 'C2b-3b: an active clinic owner or admin submits the complete clinic profile for HCQ review (from draft or changes_requested).';

create function public.admin_decide_clinic_profile(p_partner uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_state public.partner_profile_state;
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  if coalesce(p_decision, '') not in ('approve', 'changes') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_decision = 'changes' and not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_profile.change_approved', 'clinic_profile.change_rejected', 'clinic_profile.licence_verified',
    'clinic_profile.profile_approved', 'clinic_profile.profile_changes_requested'], 'staff_clinic_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  if (select a.status from public.partners p join public.partner_applications a on a.id = p.application_id where p.id = p_partner) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select profile_state into v_state from public.partners where id = p_partner;
  if v_state <> 'in_review' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_decision = 'approve' then
    update public.partners set profile_state = 'approved', state_changed_at = now(), last_verified_at = now(), state_reason = null
    where id = p_partner;
  else
    update public.partners set profile_state = 'changes_requested', state_changed_at = now(), state_reason = v_reason
    where id = p_partner;
  end if;
  insert into public.partner_record_events (partner_id, kind, from_state, to_state, actor_id, reason)
  values (p_partner, 'state_changed', 'in_review',
          case when p_decision = 'approve' then 'approved' else 'changes_requested' end::public.partner_profile_state, v_uid, v_reason);
  perform public.write_audit(v_uid, case when p_decision = 'approve' then 'clinic_profile.profile_approved'
                                        else 'clinic_profile.profile_changes_requested' end, 'partner', p_partner, '{}'::jsonb);
end;
$$;
comment on function public.admin_decide_clinic_profile(uuid, text, text) is 'C2b-3b: partner.clinic.decide approves a clinic profile in review (the clinic becomes listable) or asks for changes with a reason. Not for a clinic the caller registered or is on the team of.';

create or replace function public.my_clinic_profile(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.admin_clinic_list(p_q text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
           p.profile_state::text as profile_state  -- C2b-3b
    from public.partners p
    join public.partner_applications a on a.id = p.application_id
    join public.clinic_profiles c on c.partner_id = p.id
    where p.partner_type = 'clinic' and a.status in ('approved', 'suspended')
      and (v_q is null or lower(coalesce(c.display_name, a.business_name)) like '%' || v_q || '%' or lower(p.reference) like '%' || v_q || '%')
    limit 200) z);
end;
$$;

create or replace function public.admin_clinic_get(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

revoke execute on function public.submit_clinic_profile(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_decide_clinic_profile(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_clinic_profile(uuid) to authenticated;
grant execute on function public.admin_decide_clinic_profile(uuid, text, text) to authenticated;
