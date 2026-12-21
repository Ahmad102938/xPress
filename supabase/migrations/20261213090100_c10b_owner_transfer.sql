-- C10b admin-assisted ownership transfer for clinics (docs/specs/clinic-c10b-ownership-transfer.md §8 is the build
-- contract). HCQ proposes an active clinic admin; that person accepts (with their own partner consents) and the
-- clinic's ownership moves in one transaction. Past owners stay on record as 'transferred' member rows.
-- Owner-approved (2026-12-13): partner_members_owner_uq is recreated as one ACTIVE owner per clinic.
-- Replaced: partner_members_validate (20261212160000), partners_validate (20261207120100), admin_clinic_get (20261212190100).
-- Rollback: drop the new table, triggers and functions; restore the replaced bodies; recreate the old index (only
-- possible while no clinic has a transferred owner row).

insert into public.app_settings (key, int_value, is_public) values ('clinic_transfer_days', 7, false)
on conflict (key) do nothing;

drop index public.partner_members_owner_uq;
create unique index partner_members_owner_uq on public.partner_members (partner_id) where role = 'owner' and status = 'active';

create table public.clinic_owner_transfers (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  from_user_id uuid not null references auth.users (id) on delete restrict,
  to_user_id uuid not null references auth.users (id) on delete restrict,
  old_owner_stays boolean not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn', 'expired')),
  reason text not null check (char_length(reason) between 1 and 500),
  proposed_by uuid not null references public.staff_members (user_id) on delete restrict,
  proposed_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete restrict,
  check ((status = 'open') = (decided_at is null)),
  check (to_user_id <> from_user_id)
);
comment on table public.clinic_owner_transfers is 'C10b: HCQ''s proposals to move a clinic''s ownership to one of its active clinic admins. One open per clinic. No API role has any privilege.';
create unique index clinic_owner_transfers_one_open on public.clinic_owner_transfers (partner_id) where status = 'open';
create index clinic_owner_transfers_to_idx on public.clinic_owner_transfers (to_user_id, status);
alter table public.clinic_owner_transfers enable row level security;
revoke all on public.clinic_owner_transfers from public, anon, authenticated, service_role;
create policy clinic_owner_transfers_no_direct_read on public.clinic_owner_transfers for select to authenticated using (false);
create trigger clinic_owner_transfers_no_delete before delete on public.clinic_owner_transfers
  for each row execute function public.reject_mutation();

CREATE OR REPLACE FUNCTION public.partner_members_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.role not in ('owner', 'clinic_admin', 'clinic_staff') then raise exception 'invalid_field:role' using errcode = '22023'; end if;
  if new.status not in ('invited', 'active', 'declined', 'cancelled', 'removed', 'left', 'transferred') then  -- C10b
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  if new.invited_email is not null and (new.invited_email <> lower(new.invited_email)
     or new.invited_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(new.invited_email) > 254) then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if new.role = 'owner' and (new.status not in ('active', 'transferred') or new.user_id is null) then
    raise exception 'invalid_field:status' using errcode = '22023';  -- an owner row is active, or transferred (C10b)
  end if;
  if new.status = 'transferred' and (new.role <> 'owner' or tg_op <> 'UPDATE' or old.status <> 'active') then
    raise exception 'invalid_field:status' using errcode = '22023';  -- only the active owner row becomes transferred
  end if;
  if new.role in ('clinic_admin', 'clinic_staff') and new.invited_email is null then
    raise exception 'invalid_field:invited_email' using errcode = '22023';
  end if;
  if (new.status = 'invited' and new.user_id is not null) or (new.status = 'active' and new.user_id is null) then
    raise exception 'invalid_field:user_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.role <> old.role
     or new.invited_email is distinct from old.invited_email
     or (old.user_id is not null and new.user_id is distinct from old.user_id)
     or old.status in ('declined', 'cancelled', 'removed', 'left', 'transferred')) then
    raise exception 'invalid_field:partner_id' using errcode = '22023';  -- identity fixed; ended rows are final
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.partners_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then raise exception 'invalid_field:id' using errcode = '22023'; end if;
    if new.partner_type is distinct from old.partner_type then raise exception 'invalid_field:partner_type' using errcode = '22023'; end if;
    if new.application_id is distinct from old.application_id then raise exception 'invalid_field:application_id' using errcode = '22023'; end if;
    -- C10b: the owner changes only inside respond_clinic_owner_transfer, for the transfer accepted in this transaction.
    if new.owner_user_id is distinct from old.owner_user_id and not exists (
         select 1 from public.clinic_owner_transfers t
         where t.id::text = nullif(current_setting('app.owner_transfer', true), '') and t.status = 'accepted'
           and t.decided_at = now() and t.partner_id = new.id and t.to_user_id = new.owner_user_id) then
      raise exception 'invalid_field:owner_user_id' using errcode = '22023';
    end if;
    if new.reference is distinct from old.reference then raise exception 'invalid_field:reference' using errcode = '22023'; end if;
  end if;
  if new.reference !~ '^[A-Z]{3}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'invalid_field:reference' using errcode = '22023';
  end if;
  if (new.profile_state = 'paused') <> (new.state_before_pause is not null)
     or new.state_before_pause = 'paused' then
    raise exception 'invalid_field:state_before_pause' using errcode = '22023';
  end if;
  if new.state_reason is not null and char_length(new.state_reason) > 500 then
    raise exception 'invalid_field:state_reason' using errcode = '22023';
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Internal
-- ---------------------------------------------------------------------------------------------
-- Lazy expiry: called under the clinic lock before any proposal is read for a decision.
create function public.clinic_owner_transfer_expire(p_partner uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.clinic_owner_transfers set status = 'expired', decided_at = now()
  where partner_id = p_partner and status = 'open' and expires_at <= now();
$$;

create function public.clinic_owner_transfer_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'to', jsonb_build_object('user_id', t.to_user_id, 'name', pr.full_name),
    'old_owner_stays', t.old_owner_stays, 'reason', t.reason, 'proposed_at', t.proposed_at, 'expires_at', t.expires_at)
  from public.clinic_owner_transfers t left join public.profiles pr on pr.id = t.to_user_id
  where t.partner_id = p_partner and t.status = 'open' and t.expires_at > now();
$$;

create function public.clinic_owner_notify(p_partner uuid, p_user uuid, p_kind public.partner_notification_kind)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.partner_notifications (user_id, partner_id, kind, params) values (p_user, p_partner, p_kind, '{}'::jsonb);
$$;

revoke execute on function public.clinic_owner_transfer_expire(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_owner_transfer_json(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.clinic_owner_notify(uuid, uuid, public.partner_notification_kind) from public, anon, authenticated, service_role;

-- The proposed person leaving or being removed withdraws the open proposal (the old owner can block a transfer).
create function public.partner_members_withdraw_transfer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.clinic_owner_transfers set status = 'withdrawn', decided_at = now()
  where partner_id = new.partner_id and to_user_id = new.user_id and status = 'open';
  return null;
end;
$$;
revoke execute on function public.partner_members_withdraw_transfer() from public, anon, authenticated, service_role;
create trigger partner_members_withdraw_transfer after update of status on public.partner_members
  for each row when (old.status = 'active' and new.status in ('removed', 'left') and new.role = 'clinic_admin')
  execute function public.partner_members_withdraw_transfer();

-- ---------------------------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------------------------
create function public.admin_propose_clinic_owner(p_partner uuid, p_user uuid, p_old_owner_stays boolean, p_reason text)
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
  v_id uuid;
begin
  perform public.clinic_staff_record(p_partner, 'decide');
  if p_user is null or p_old_owner_stays is null or char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not public.staff_reason_ok(v_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['clinic_team.owner_proposed', 'clinic_team.owner_withdrawn'], 'clinic_lifecycle_decisions_per_hour', 30);
  perform public.partner_lock(p_partner);
  perform public.clinic_owner_transfer_expire(p_partner);
  select * into v from public.partners where id = p_partner;
  if (select status from public.partner_applications where id = v.application_id) <> 'approved' or v.closed_at is not null then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  perform public.clinic_owner_check_target(v.id, p_user);
  if exists (select 1 from public.clinic_owner_transfers where partner_id = p_partner and status = 'open') then
    raise exception 'already_open' using errcode = 'P0001';
  end if;
  insert into public.clinic_owner_transfers (partner_id, from_user_id, to_user_id, old_owner_stays, reason, proposed_by, expires_at)
  values (p_partner, v.owner_user_id, p_user, p_old_owner_stays, v_reason, v_uid,
    now() + make_interval(days => public.shop_setting('clinic_transfer_days', 7)))
  returning id into v_id;
  perform public.clinic_owner_notify(p_partner, p_user, 'owner_transfer_proposed');
  perform public.clinic_owner_notify(p_partner, v.owner_user_id, 'owner_transfer_proposed');
  perform public.write_audit(v_uid, 'clinic_team.owner_proposed', 'partner', p_partner, '{}'::jsonb);
  return jsonb_build_object('id', v_id);
end;
$$;

-- The proposed person: an active clinic admin of the clinic, not staff, no application of their own, no open
-- deletion request.
create function public.clinic_owner_check_target(p_partner uuid, p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.partner_members m where m.partner_id = p_partner and m.user_id = p_user
                 and m.role = 'clinic_admin' and m.status = 'active')
     or exists (select 1 from public.staff_members s where s.user_id = p_user) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.partner_applications a where a.owner_user_id = p_user and a.status <> 'rejected') then
    raise exception 'has_own_application' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.account_deletion_requests d where d.account_id = p_user and d.status = 'requested'
             and d.cancelled_at is null) then
    raise exception 'deletion_requested' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.clinic_owner_check_target(uuid, uuid) from public, anon, authenticated, service_role;

create function public.admin_withdraw_clinic_owner(p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v public.clinic_owner_transfers;
begin
  select * into v from public.clinic_owner_transfers where id = p_id;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.clinic_staff_record(v.partner_id, 'decide');
  if not public.staff_reason_ok(nullif(btrim(coalesce(p_reason, '')), '')) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v.partner_id);
  perform public.clinic_owner_transfer_expire(v.partner_id);
  update public.clinic_owner_transfers set status = 'withdrawn', decided_at = now(), decided_by = v_uid
  where id = p_id and status = 'open';
  if not found then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  perform public.write_audit(v_uid, 'clinic_team.owner_withdrawn', 'partner', v.partner_id, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Partner
-- ---------------------------------------------------------------------------------------------
-- The open proposal as the owner or the proposed person sees it (null otherwise).
create function public.my_clinic_owner_transfer(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
  v_t jsonb;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  v_t := public.clinic_owner_transfer_json(v_clinic.id);
  if v_t is null or (v_uid <> v_clinic.owner_user_id and (v_t -> 'to' ->> 'user_id')::uuid <> v_uid) then
    return null;
  end if;
  return (v_t - 'reason') || jsonb_build_object('mine', (v_t -> 'to' ->> 'user_id')::uuid = v_uid,
    'agreement_version', (select version from public.legal_versions where consent_type = 'partner_agreement'),
    'listing_version', (select version from public.legal_versions where consent_type = 'partner_listing'));
end;
$$;

create function public.respond_clinic_owner_transfer(p_workspace uuid, p_id uuid, p_accept boolean,
  p_agreement_version text, p_listing_version text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clinic public.partners;
  v public.clinic_owner_transfers;
  v_email text;
  v_type public.consent_type;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['clinic_admin']);
  if p_id is null or p_accept is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_clinic.id);
  perform public.clinic_owner_transfer_expire(v_clinic.id);
  select * into v from public.clinic_owner_transfers where id = p_id and partner_id = v_clinic.id and to_user_id = v_uid;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status <> 'open' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if not p_accept then
    update public.clinic_owner_transfers set status = 'declined', decided_at = now(), decided_by = v_uid where id = v.id;
    perform public.clinic_owner_notify(v.partner_id, v.from_user_id, 'owner_transfer_declined');
    perform public.write_audit(v_uid, 'clinic_team.owner_declined', 'partner', v.partner_id, '{}'::jsonb);
    return jsonb_build_object('status', 'declined');
  end if;
  -- Re-check everything at acceptance.
  select * into v_clinic from public.partners where id = v_clinic.id;
  if (select status from public.partner_applications where id = v_clinic.application_id) <> 'approved' or v_clinic.closed_at is not null
     or v_clinic.owner_user_id <> v.from_user_id then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  perform public.clinic_owner_check_target(v_clinic.id, v_uid);
  if not public.session_is_recent() then
    raise exception 'reauth_required' using errcode = 'P0001';
  end if;
  if p_agreement_version is distinct from (select version from public.legal_versions where consent_type = 'partner_agreement')
     or p_listing_version is distinct from (select version from public.legal_versions where consent_type = 'partner_listing') then
    raise exception 'consent_version_mismatch' using errcode = 'P0001';
  end if;
  if v.old_owner_stays then
    select lower(email) into v_email from auth.users where id = v.from_user_id;
    if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'no_email' using errcode = 'P0001';  -- HCQ proposes again with "old owner leaves"
    end if;
  end if;

  update public.clinic_owner_transfers set status = 'accepted', decided_at = now(), decided_by = v_uid where id = v.id;
  -- The consents are the new owner's own (never copied).
  foreach v_type in array array['partner_agreement', 'partner_listing']::public.consent_type[] loop
    if not public.has_current_consent(v_uid, v_type) then
      insert into public.consents (user_id, consent_type, document_version, granted, source)
      values (v_uid, v_type, (select version from public.legal_versions where consent_type = v_type), true, 'partner_onboarding');
      perform public.write_audit(v_uid, 'consent.recorded', 'user', v_uid, jsonb_build_object('type', v_type));
    end if;
  end loop;
  -- Member rows: the old owner row is kept as transferred; the new owner's admin row ends; a new owner row.
  update public.partner_members set status = 'transferred', ended_at = now(), ended_by = v_uid
  where partner_id = v_clinic.id and role = 'owner' and status = 'active';
  update public.partner_members set status = 'left', ended_at = now(), ended_by = v_uid
  where partner_id = v_clinic.id and user_id = v_uid and role = 'clinic_admin' and status = 'active';
  insert into public.partner_members (partner_id, user_id, role, status, responded_at) values (v_clinic.id, v_uid, 'owner', 'active', now());
  if v.old_owner_stays then
    insert into public.partner_members (partner_id, user_id, invited_email, role, status, invited_by, invited_at, responded_at)
    values (v_clinic.id, v.from_user_id, v_email, 'clinic_admin', 'active', v_uid, now(), now());
  end if;
  -- Owner references: application (column grants only) and the record (allowed for this accepted transfer).
  perform set_config('app.owner_transfer', v.id::text, true);
  update public.partners set owner_user_id = v_uid where id = v_clinic.id;
  perform set_config('app.owner_transfer', '', true);
  update public.partner_applications set owner_user_id = v_uid,
    contact_name = left(coalesce((select nullif(btrim(full_name), '') from public.profiles where id = v_uid), contact_name), 120),
    contact_designation = 'Owner'
  where id = v_clinic.application_id;
  -- Roles: the new owner is a partner; the old owner owns nothing now (one application per person).
  insert into public.user_roles (user_id, role) values (v_uid, 'partner') on conflict do nothing;
  delete from public.user_roles where user_id = v.from_user_id and role = 'partner';
  -- HCQ re-checks the licence for the new owner (owner decision 2026-12-13); the clinic stays listed meanwhile.
  update public.clinic_profiles set licence_verified_at = null, licence_verified_by = null where partner_id = v_clinic.id;
  perform public.clinic_owner_notify(v_clinic.id, v_uid, 'owner_transfer_done');
  perform public.clinic_owner_notify(v_clinic.id, v.from_user_id, 'owner_transfer_done');
  perform public.write_audit(v_uid, 'clinic_team.owner_transferred', 'partner', v_clinic.id, '{}'::jsonb);
  return jsonb_build_object('status', 'accepted');
end;
$$;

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
    'owner_transfer', public.clinic_owner_transfer_json(v_p.id),  -- C10b
    'transfer_candidates', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', pr.full_name) order by pr.full_name, m.user_id), '[]'::jsonb)
      from public.partner_members m left join public.profiles pr on pr.id = m.user_id
      where m.partner_id = v_p.id and m.role = 'clinic_admin' and m.status = 'active'),  -- C10b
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

revoke execute on function public.admin_propose_clinic_owner(uuid, uuid, boolean, text) from public, anon, authenticated, service_role;
revoke execute on function public.admin_withdraw_clinic_owner(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_owner_transfer(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.respond_clinic_owner_transfer(uuid, uuid, boolean, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_propose_clinic_owner(uuid, uuid, boolean, text) to authenticated;
grant execute on function public.admin_withdraw_clinic_owner(uuid, text) to authenticated;
grant execute on function public.my_clinic_owner_transfer(uuid) to authenticated;
grant execute on function public.respond_clinic_owner_transfer(uuid, uuid, boolean, text, text) to authenticated;
