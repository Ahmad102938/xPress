-- P2 M2: escalation data and rules (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.2).
-- Additive only: a permission, nullable columns, validation triggers, the alert "seen" marks table.
-- P1 tables keep D16 (RLS on, no policies, no API privileges). Rollback: a new migration that drops
-- the triggers; the columns and table stay unused.

-- ---------------------------------------------------------------------------------------------
-- Senior reviewer permission (E1): data, granted explicitly to Admin and Super Admin.
-- ---------------------------------------------------------------------------------------------
insert into public.staff_permissions (key, description, sort_order) values
  ('partner.escalations.decide', 'Decide escalated partner requests and send them back.', 12)
on conflict (key) do nothing;
insert into public.staff_role_permissions (role_key, permission_key) values
  ('ops_admin', 'partner.escalations.decide'),
  ('super_admin', 'partner.escalations.decide')
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- Change request escalation (§3.1)
-- ---------------------------------------------------------------------------------------------
alter table public.shop_change_requests
  add column escalated_at timestamptz,
  add column escalated_by uuid,
  add column escalation_reason text;
comment on column public.shop_change_requests.escalation_reason is 'P2: staff-only free text. Never returned to the partner, never in notices, alerts, audit metadata or logs (§4.7).';

create function public.shop_change_requests_escalation_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and (new.escalated_at is not null or new.escalated_by is not null or new.escalation_reason is not null) then
    raise exception 'invalid_field:escalated_at' using errcode = '22023';
  end if;
  if (new.escalated_at is null) <> (new.escalated_by is null) or (new.escalated_at is null) <> (new.escalation_reason is null) then
    raise exception 'invalid_field:escalated_at' using errcode = '22023';
  end if;
  if new.escalation_reason is not null and char_length(btrim(new.escalation_reason)) not between 1 and 500 then
    raise exception 'invalid_field:escalation_reason' using errcode = '22023';
  end if;
  -- Escalation changes only while the request is pending (decided rows are frozen by P1).
  if tg_op = 'UPDATE' and new.escalated_at is distinct from old.escalated_at and new.status <> 'pending' then
    raise exception 'invalid_field:escalated_at' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.shop_change_requests_escalation_validate() from public, anon, authenticated, service_role;
create trigger shop_change_requests_escalation_validate before insert or update on public.shop_change_requests
  for each row execute function public.shop_change_requests_escalation_validate();

-- ---------------------------------------------------------------------------------------------
-- Profile review escalation (§3.2): the reason lives in partner_record_events.
-- ---------------------------------------------------------------------------------------------
alter table public.partners
  add column escalated_at timestamptz,
  add column escalated_by uuid;

create function public.partners_escalation_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- One rule (E8): every profile state change, pause included, clears an escalation.
  if new.profile_state is distinct from old.profile_state then
    new.escalated_at := null;
    new.escalated_by := null;
  end if;
  if (new.escalated_at is null) <> (new.escalated_by is null) then
    raise exception 'invalid_field:escalated_at' using errcode = '22023';
  end if;
  if new.escalated_at is not null and new.profile_state <> 'in_review' then
    raise exception 'invalid_field:escalated_at' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.partners_escalation_rules() from public, anon, authenticated, service_role;
create trigger partners_escalation_rules before update on public.partners
  for each row execute function public.partners_escalation_rules();

-- Record events also hold escalation and send-back reasons (from/to null, reason required).
create or replace function public.partner_record_events_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind not in ('state_changed', 'reverified', 'escalated', 'sent_back') then
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  if new.kind = 'state_changed' and (new.from_state is null or new.to_state is null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind <> 'state_changed' and (new.from_state is not null or new.to_state is not null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind in ('escalated', 'sent_back') and (new.reason is null or char_length(btrim(new.reason)) = 0) then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  if new.reason is not null and char_length(new.reason) > 500 then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Alert "seen" marks (§4.5): one row per staff member; alerts themselves are derived, never stored.
-- ---------------------------------------------------------------------------------------------
create table public.staff_alert_marks (
  staff_user_id uuid primary key references public.staff_members (user_id) on delete restrict,
  seen_at timestamptz not null
);
comment on table public.staff_alert_marks is 'P2 §4.5: when each staff member last opened the alert list ("new since you last looked"). RLS on, no API privileges; written by mark_staff_alerts_seen().';
alter table public.staff_alert_marks enable row level security;
revoke all on public.staff_alert_marks from public, anon, authenticated, service_role;
