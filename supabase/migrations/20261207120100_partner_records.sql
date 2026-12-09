-- P1 M2: partner records (docs/specs/shop-partner-p1.md §6.2, §8.0, §10).
-- New: the P1 settings, partners, partner_record_events, their validate triggers and the record helpers.
-- No table privilege for any API role; RLS on with no policies (D16): all access goes through definer
-- functions (M5, M6). No CHECK constraints (§6): rules live in BEFORE triggers that raise
-- invalid_field:<column> (22023) without values.
-- Rollback before any record exists: drop the helpers, then the tables. After records exist: keep.

-- ---------------------------------------------------------------------------------------------
-- Settings (§10)
-- ---------------------------------------------------------------------------------------------
insert into public.app_settings (key, int_value, is_public) values
  ('shop_max_intervals_per_day', 3, true),
  ('shop_max_special_days', 60, true),
  ('shop_special_day_horizon_days', 365, true),
  ('shop_max_pending_changes', 5, true),
  ('shop_owner_writes_per_hour', 60, false),
  ('shop_licence_reminder_days', 60, true),
  ('shop_checklist_required_shop_profile', 1, true),
  ('shop_checklist_required_hours', 1, true),
  ('shop_checklist_required_documents', 1, true),
  ('shop_checklist_required_photo', 0, true),
  ('staff_shop_decisions_per_hour', 120, false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- partners
-- ---------------------------------------------------------------------------------------------
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  partner_type public.partner_type not null,
  application_id uuid not null unique references public.partner_applications (id) on delete restrict,
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  reference text not null unique,
  profile_state public.partner_profile_state not null default 'draft',
  state_before_pause public.partner_profile_state,
  state_reason text,
  state_changed_at timestamptz not null default now(),
  submitted_at timestamptz,
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.partners is 'P1 §6.2: one record per approved partner business (P1 creates shops only). The id is the shop workspace id. Written only by definer functions; no API role has any privilege (D16).';
comment on column public.partners.last_verified_at is 'P-8. Shown only through partner_verified_on(), which returns it only while profile_state = approved.';
create index partners_owner_user_id_idx on public.partners (owner_user_id);
create index partners_state_idx on public.partners (profile_state, state_changed_at, id);

alter table public.partners enable row level security;
revoke all on public.partners from public, anon, authenticated, service_role;

create function public.partners_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then raise exception 'invalid_field:id' using errcode = '22023'; end if;
    if new.partner_type is distinct from old.partner_type then raise exception 'invalid_field:partner_type' using errcode = '22023'; end if;
    if new.application_id is distinct from old.application_id then raise exception 'invalid_field:application_id' using errcode = '22023'; end if;
    if new.owner_user_id is distinct from old.owner_user_id then raise exception 'invalid_field:owner_user_id' using errcode = '22023'; end if;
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
$$;
comment on function public.partners_validate() is 'P1 §6.2: immutable identity columns, reference format, pause bookkeeping, reason length. Raises invalid_field:<column> without values.';
revoke execute on function public.partners_validate() from public, anon, authenticated, service_role;
create trigger partners_validate before insert or update on public.partners
  for each row execute function public.partners_validate();
create trigger partners_set_updated_at before update on public.partners
  for each row execute function public.set_updated_at();
create trigger partners_no_delete before delete on public.partners
  for each row execute function public.reject_mutation();   -- P-15: no hard deletes

-- ---------------------------------------------------------------------------------------------
-- partner_record_events (append-only)
-- ---------------------------------------------------------------------------------------------
create table public.partner_record_events (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind text not null,
  from_state public.partner_profile_state,
  to_state public.partner_profile_state,
  actor_id uuid,
  reason text,
  created_at timestamptz not null default clock_timestamp()   -- ordered within one transaction too
);
comment on table public.partner_record_events is 'P1 §6.2: append-only, reason-bearing history of profile decisions and re-verifications. audit_log rows point here through metadata.ref (§8.8). actor_id is opaque (no FK).';
create index partner_record_events_partner_idx on public.partner_record_events (partner_id, created_at desc);

alter table public.partner_record_events enable row level security;
revoke all on public.partner_record_events from public, anon, authenticated, service_role;

create function public.partner_record_events_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind not in ('state_changed', 'reverified') then
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  if new.kind = 'state_changed' and (new.from_state is null or new.to_state is null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind = 'reverified' and (new.from_state is not null or new.to_state is not null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.reason is not null and char_length(new.reason) > 500 then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.partner_record_events_validate() from public, anon, authenticated, service_role;
create trigger partner_record_events_validate before insert on public.partner_record_events
  for each row execute function public.partner_record_events_validate();
create trigger partner_record_events_append_only before update or delete on public.partner_record_events
  for each row execute function public.reject_mutation();
create trigger partner_record_events_no_truncate before truncate on public.partner_record_events
  for each statement execute function public.reject_mutation();

-- ---------------------------------------------------------------------------------------------
-- Helpers (§8.0), all internal
-- ---------------------------------------------------------------------------------------------
create function public.is_partner_member(p_partner uuid, p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_role = 'owner', false) and exists (
    select 1 from public.partners p where p.id = p_partner and p.owner_user_id = (select auth.uid())
  );
$$;
comment on function public.is_partner_member(uuid, text) is 'P1 §5 (D6): the caller may act on this record in this role. P1 has only the owner, compared with owner_user_id; a later phase replaces this body and adds a membership table.';
revoke execute on function public.is_partner_member(uuid, text) from public, anon, authenticated, service_role;

create function public.partner_new_reference(p_type public.partner_type)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 characters, no 0 O 1 I L
  v_out text := '';
  v_bytes bytea;
  v_byte integer;
begin
  if p_type is distinct from 'shop' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  while char_length(v_out) < 6 loop
    v_bytes := uuid_send(gen_random_uuid());
    for v_i in 0..15 loop
      continue when v_i in (6, 8);       -- version and variant bits are not random
      v_byte := get_byte(v_bytes, v_i);
      continue when v_byte >= 248;       -- rejection sampling: 248 = 8 * 31, no modulo bias
      v_out := v_out || substr(v_alphabet, (v_byte % 31) + 1, 1);
      exit when char_length(v_out) = 6;
    end loop;
  end loop;
  return 'SHP-' || v_out;
end;
$$;
comment on function public.partner_new_reference(public.partner_type) is 'P1 §8.0 (P-2): SHP- plus 6 random characters from a 31-character unambiguous alphabet, from gen_random_uuid() bytes with rejection sampling. Not unique by itself: partner_insert_with_reference retries.';
revoke execute on function public.partner_new_reference(public.partner_type) from public, anon, authenticated, service_role;

create function public.partner_insert_with_reference(p_type public.partner_type, p_application uuid, p_owner uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_constraint text;
begin
  for v_attempt in 1..5 loop
    begin
      insert into public.partners (partner_type, application_id, owner_user_id, reference)
      values (p_type, p_application, p_owner, public.partner_new_reference(p_type))
      returning id into v_id;
      return v_id;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'partners_reference_key' then
        raise;
      end if;
    end;
  end loop;
  raise exception 'reference_unavailable' using errcode = 'P0001';
end;
$$;
comment on function public.partner_insert_with_reference(public.partner_type, uuid, uuid) is 'P1 §8.0: inserts a partners row, retrying up to 5 times on a reference collision, then raises reference_unavailable.';
revoke execute on function public.partner_insert_with_reference(public.partner_type, uuid, uuid) from public, anon, authenticated, service_role;

create function public.partner_lock(p_partner uuid)
returns public.partners
language sql
volatile
security definer
set search_path = ''
as $$
  select * from public.partners where id = p_partner for update;
$$;
comment on function public.partner_lock(uuid) is 'P1 §8.0: locks one record. Every P1 write locks the partners row before any other row, and only after its access check.';
revoke execute on function public.partner_lock(uuid) from public, anon, authenticated, service_role;

create function public.partner_effective_state(p_partner uuid)
returns public.partner_effective_state
language sql
stable
security definer
set search_path = ''
as $$
  select case when a.status = 'approved' then p.profile_state::text::public.partner_effective_state
              else 'suspended'::public.partner_effective_state end
  from public.partners p
  join public.partner_applications a on a.id = p.application_id
  where p.id = p_partner;
$$;
comment on function public.partner_effective_state(uuid) is 'P1 §7.1 (P-10): the only place the profile state and the application status are combined. suspended when the application is not approved.';
revoke execute on function public.partner_effective_state(uuid) from public, anon, authenticated, service_role;

create function public.partner_verified_on(p_partner uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.profile_state = 'approved' and p.last_verified_at is not null
              then (p.last_verified_at at time zone 'Asia/Kolkata')::date end
  from public.partners p
  where p.id = p_partner;
$$;
comment on function public.partner_verified_on(uuid) is 'P1 §7.1 (P-8, D2): the "Verified on" date (IST), only while the profile is approved; null means "Registered partner". Every read returns this, never the raw column.';
revoke execute on function public.partner_verified_on(uuid) from public, anon, authenticated, service_role;
