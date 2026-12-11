-- L2 M2 (docs/specs/listing-l2-partner-pins.md): partners place their map pin at registration (shops and
-- clinics), staff confirm it during review, approved partners ask to move it (location change requests).
-- Additive: new application columns (owner SELECT/UPDATE grants on the pin only), one new table (RLS on,
-- no policies, no grants), re-created functions from their latest bodies (edits marked "-- L2"), new
-- functions. Rollback: a new migration; the columns and table can stay unused.

-- ---------------------------------------------------------------------------------------------
-- Data
-- ---------------------------------------------------------------------------------------------
alter table public.partner_applications add column location_lat double precision;
alter table public.partner_applications add column location_lng double precision;
alter table public.partner_applications add column location_confirmed_at timestamptz;
alter table public.partner_applications add column location_confirmed_by uuid references public.staff_members (user_id) on delete restrict;
create index partner_applications_location_confirmed_by_idx on public.partner_applications (location_confirmed_by);
comment on column public.partner_applications.location_lat is 'L2 §2.1: the partner''s map pin (shops and clinics; never doctors). Not public: only a staff-confirmed listing pin is.';
comment on column public.partner_applications.location_confirmed_at is 'L2 §2.1: when staff confirmed the pin during review; set only by definer functions, cleared when the pin or address changes.';
grant select (location_lat, location_lng, location_confirmed_at) on public.partner_applications to authenticated;
grant update (location_lat, location_lng) on public.partner_applications to authenticated;

insert into public.app_settings (key, int_value, is_public)
values ('partner_pin_required', 1, false)
on conflict (key) do nothing;

create table public.partner_location_requests (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.partner_applications (id) on delete restrict,
  partner_type public.partner_type not null,
  lat double precision not null,
  lng double precision not null,
  address_key text not null,
  reason text not null,
  status text not null default 'pending',
  requested_by uuid not null references auth.users (id) on delete restrict,
  decided_by uuid references public.staff_members (user_id) on delete restrict,
  decided_at timestamptz,
  decision_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_location_requests enable row level security;
revoke all on public.partner_location_requests from public, anon, authenticated, service_role;
comment on table public.partner_location_requests is 'L2 §2.2: an approved shop or clinic asks to move its map pin; staff approve (the listing pin moves) or reject. Deny-all RLS on purpose; functions only.';
create index partner_location_requests_application_idx on public.partner_location_requests (application_id, created_at desc);
create index partner_location_requests_decided_by_idx on public.partner_location_requests (decided_by);
create index partner_location_requests_requested_by_idx on public.partner_location_requests (requested_by);
create unique index partner_location_requests_one_pending on public.partner_location_requests (application_id) where status = 'pending';

create function public.partner_location_requests_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.application_id, new.partner_type, new.lat, new.lng, new.address_key, new.reason,
                           new.requested_by, new.created_at)
     is distinct from (old.application_id, old.partner_type, old.lat, old.lng, old.address_key, old.reason,
                       old.requested_by, old.created_at) then
    raise exception 'invalid_field:application_id' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'pending' then
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  if new.partner_type not in ('shop', 'clinic') or new.lat not between 6.0 and 37.6 or new.lng not between 68.0 and 97.5 then
    raise exception 'invalid_field:lat' using errcode = '22023';
  end if;
  if char_length(btrim(new.reason)) not between 1 and 500 then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  if new.status not in ('pending', 'approved', 'rejected', 'withdrawn')
     or (new.status = 'pending') <> (new.decided_at is null)
     or (new.status = 'rejected' and (new.decision_reason is null or char_length(btrim(new.decision_reason)) not between 1 and 500)) then
    raise exception 'invalid_field:status' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.partner_location_requests_validate() from public, anon, authenticated, service_role;
create trigger partner_location_requests_validate before insert or update on public.partner_location_requests
  for each row execute function public.partner_location_requests_validate();
create trigger partner_location_requests_set_updated_at before update on public.partner_location_requests
  for each row execute function public.set_updated_at();
create trigger partner_location_requests_no_delete before delete on public.partner_location_requests
  for each row execute function public.reject_mutation();

-- L2 §8: a NEW listing row of a shop or clinic whose application pin staff confirmed starts with that pin.
create function public.partner_listing_take_pin(p_application uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_key text;
begin
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.partner_type not in ('shop', 'clinic') or v_app.location_confirmed_at is null or v_app.location_lat is null then
    return;
  end if;
  select k.key into v_key from public.partner_listing_address(p_application) k;
  if v_key is null then
    return;
  end if;
  update public.partner_listings
    set lat = v_app.location_lat, lng = v_app.location_lng, pin_state = 'confirmed', pin_address_key = v_key,
        pin_set_at = v_app.location_confirmed_at, pin_set_by = v_app.location_confirmed_by
    where application_id = p_application and pin_state = 'none';
end;
$$;
comment on function public.partner_listing_take_pin(uuid) is 'Internal (L2 §8): copies a staff-confirmed application pin to a listing row that has no pin yet (called by partner_listing_ensure for new rows).';
revoke execute on function public.partner_listing_take_pin(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff confirm during review (§3.2)
-- ---------------------------------------------------------------------------------------------
create function public.admin_confirm_application_location(p_application uuid, p_lat double precision, p_lng double precision)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  perform public.partner_document_reviewable(p_application, 'decide');  -- not_reviewer / own_application
  select * into v_app from public.partner_applications where id = p_application for update;
  if v_app.partner_type not in ('shop', 'clinic') or p_lat is null or p_lng is null
     or p_lat not between 6.0 and 37.6 or p_lng not between 68.0 and 97.5 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_app.status not in ('submitted', 'under_review') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partner_applications
    set location_lat = p_lat, location_lng = p_lng, location_confirmed_at = now(), location_confirmed_by = v_uid
    where id = p_application;
  perform public.write_audit(v_uid, 'partner_application.location_confirmed', 'partner_application', p_application,
    jsonb_build_object('type', v_app.partner_type));
end;
$$;
comment on function public.admin_confirm_application_location(uuid, double precision, double precision) is 'L2 §3.2: staff with partner.<type>.decide (not their own application) confirm the shop or clinic map pin during review (submitted or under_review), possibly moved. Coordinates are never in audit metadata.';
revoke execute on function public.admin_confirm_application_location(uuid, double precision, double precision) from public, anon, authenticated, service_role;
grant execute on function public.admin_confirm_application_location(uuid, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Partner: location change requests (§3.1)
-- ---------------------------------------------------------------------------------------------
create function public.partner_location_owner(p_application uuid)
returns public.partner_listings
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- L2: the caller's workspace id is the application id (clinics) or the shop record id (shops).
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where (l.application_id = p_application or l.partner_id = p_application) and a.owner_user_id = v_uid;
  if v_l.application_id is null or v_l.partner_type not in ('shop', 'clinic') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select a.status from public.partner_applications a where a.id = v_l.application_id) <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  return v_l;
end;
$$;
revoke execute on function public.partner_location_owner(uuid) from public, anon, authenticated, service_role;

create function public.request_location_change(p_application uuid, p_lat double precision, p_lng double precision,
  p_reason text, p_address_key text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype := public.partner_location_owner(p_application);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_id uuid;
begin
  if p_lat is null or p_lng is null or p_lat not between 6.0 and 37.6 or p_lng not between 68.0 and 97.5
     or char_length(v_reason) not between 1 and 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if (select count(*) from public.partner_location_requests r
      where r.application_id = v_l.application_id and r.created_at > now() - interval '1 day') >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if v_l.partner_id is not null then
    perform public.partner_lock(v_l.partner_id);
  end if;
  perform 1 from public.partner_listings where application_id = v_l.application_id for update;
  if p_address_key is distinct from (select k.key from public.partner_listing_address(v_l.application_id) k) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.partner_location_requests r where r.application_id = v_l.application_id and r.status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  insert into public.partner_location_requests (application_id, partner_type, lat, lng, address_key, reason, requested_by)
  values (v_l.application_id, v_l.partner_type, p_lat, p_lng, p_address_key, v_reason, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'listing.location_requested', 'partner_listing', v_l.application_id,
    jsonb_build_object('type', v_l.partner_type));
  return v_id;
end;
$$;
comment on function public.request_location_change(uuid, double precision, double precision, text, text) is 'L2 §3.1: the owner of an approved shop or clinic asks to move its map pin (reason 1-500, for the address they saw: stale_request otherwise). One pending request at a time (already_pending), 5 a day (rate_limited). The old pin stays live until staff approve.';
revoke execute on function public.request_location_change(uuid, double precision, double precision, text, text) from public, anon, authenticated, service_role;
grant execute on function public.request_location_change(uuid, double precision, double precision, text, text) to authenticated;

create function public.withdraw_location_request(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.partner_location_requests%rowtype;
  v_l public.partner_listings%rowtype;
begin
  select * into v_r from public.partner_location_requests where id = p_id;
  if v_r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_l := public.partner_location_owner(v_r.application_id);
  if v_l.partner_id is not null then
    perform public.partner_lock(v_l.partner_id);
  end if;
  perform 1 from public.partner_listings where application_id = v_r.application_id for update;
  select * into v_r from public.partner_location_requests where id = p_id for update;
  if v_r.status <> 'pending' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  update public.partner_location_requests set status = 'withdrawn', decided_at = now() where id = p_id;
  perform public.write_audit(v_uid, 'listing.location_withdrawn', 'partner_listing', v_r.application_id,
    jsonb_build_object('type', v_r.partner_type));
end;
$$;
comment on function public.withdraw_location_request(uuid) is 'L2 §3.1: the owner withdraws their pending location change request.';
revoke execute on function public.withdraw_location_request(uuid) from public, anon, authenticated, service_role;
grant execute on function public.withdraw_location_request(uuid) to authenticated;

create function public.my_location_requests(p_application uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
  v_addr record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where (l.application_id = p_application or l.partner_id = p_application) and a.owner_user_id = v_uid and a.status = 'approved';
  if v_l.application_id is null or v_l.partner_type not in ('shop', 'clinic') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_addr from public.partner_listing_address(v_l.application_id);
  return jsonb_build_object(
    'address', v_addr.line, 'address_key', v_addr.key,
    'application_id', v_l.application_id,
    'pin', case when public.partner_listing_pin_current(v_l.application_id)
                then jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng) end,
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'lat', r.lat, 'lng', r.lng, 'reason', r.reason,
        'status', r.status, 'decision_reason', r.decision_reason, 'created_at', r.created_at, 'decided_at', r.decided_at)
        order by r.created_at desc)
      from (select * from public.partner_location_requests r where r.application_id = v_l.application_id
            order by r.created_at desc limit 5) r), '[]'::jsonb));
end;
$$;
comment on function public.my_location_requests(uuid) is 'L2 §3.1: for the owner of an approved shop or clinic (by application id or shop record id): the current address line and key, the confirmed public pin (if any) and the latest 5 location requests with decisions. Never staff names.';
revoke execute on function public.my_location_requests(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_location_requests(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Staff: location requests (§3.2, §8)
-- ---------------------------------------------------------------------------------------------
create function public.admin_location_requests(p_after jsonb default null, p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_after_at timestamptz;
  v_after_id uuid;
  v_rows jsonb;
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_after is not null then
    begin
      v_after_at := (p_after ->> 'at')::timestamptz;
      v_after_id := (p_after ->> 'id')::uuid;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_after_at is null or v_after_id is null then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;
  with base as (
    select r.id, r.application_id, r.partner_type, r.created_at, l.reference
    from public.partner_location_requests r
    join public.partner_listings l on l.application_id = r.application_id
    where r.status = 'pending' and public.has_permission(public.partner_permission_key(r.partner_type, 'read'))
      and (p_after is null or (r.created_at, r.id) > (v_after_at, v_after_id))
    order by r.created_at, r.id
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'application_id', b.application_id, 'reference', b.reference,
           'type', b.partner_type, 'name', public.partner_listing_name(b.application_id), 'created_at', b.created_at)
           order by b.created_at, b.id), '[]'::jsonb), count(*)
  into v_rows, v_count from base b;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r), '[]'::jsonb) from (select r from jsonb_array_elements(v_rows) with ordinality t(r, o) where o <= v_limit) z),
    'next', case when v_count > v_limit then jsonb_build_object('at', v_rows -> (v_limit - 1) ->> 'created_at', 'id', v_rows -> (v_limit - 1) ->> 'id') end);
end;
$$;
comment on function public.admin_location_requests(jsonb, integer) is 'L2 §8: pending location change requests the caller may read (partner.<type>.read), oldest first, keyset {at,id}, 1-100.';
revoke execute on function public.admin_location_requests(jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_location_requests(jsonb, integer) to authenticated;

create function public.admin_location_request_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.partner_location_requests%rowtype;
  v_l public.partner_listings%rowtype;
  v_owner uuid;
  v_addr record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_r from public.partner_location_requests where id = p_id;
  if v_r.id is null or not public.has_permission(public.partner_permission_key(v_r.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_l from public.partner_listings where application_id = v_r.application_id;
  select a.owner_user_id into v_owner from public.partner_applications a where a.id = v_r.application_id;
  select * into v_addr from public.partner_listing_address(v_r.application_id);
  return jsonb_build_object(
    'id', v_r.id, 'application_id', v_r.application_id, 'reference', v_l.reference, 'type', v_r.partner_type,
    'name', public.partner_listing_name(v_r.application_id),
    'address', v_addr.line, 'address_current', v_r.address_key = v_addr.key,
    'old_pin', case when v_l.pin_state <> 'none' then jsonb_build_object('lat', v_l.lat, 'lng', v_l.lng, 'state', v_l.pin_state) end,
    'new_pin', jsonb_build_object('lat', v_r.lat, 'lng', v_r.lng),
    'reason', v_r.reason, 'status', v_r.status, 'decision_reason', v_r.decision_reason,
    'created_at', v_r.created_at, 'decided_at', v_r.decided_at,
    'decided_by', case when v_r.decided_by is not null then public.shop_staff_name(v_r.decided_by, v_owner) end,
    'can_decide', public.has_permission(public.partner_permission_key(v_r.partner_type, 'decide')) and v_owner <> v_uid,
    'is_self', v_owner = v_uid);
end;
$$;
comment on function public.admin_location_request_get(uuid) is 'L2 §8: one location request for partner.<type>.read: old and new pin, reason, address and whether it is still the address the partner saw, status, can_decide, is_self.';
revoke execute on function public.admin_location_request_get(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_location_request_get(uuid) to authenticated;

create function public.admin_decide_location_request(p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.partner_location_requests%rowtype;
  v_l public.partner_listings%rowtype;
begin
  select * into v_r from public.partner_location_requests where id = p_id;
  if v_r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_l := public.partner_listing_staff(v_r.application_id, 'decide');  -- not_found / own_record
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' and not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform public.partner_listing_cap();
  v_l := public.partner_listing_lock(v_r.application_id);
  select * into v_r from public.partner_location_requests where id = p_id for update;
  if v_r.status <> 'pending' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_decision = 'approve' then
    if v_r.address_key is distinct from (select k.key from public.partner_listing_address(v_r.application_id) k) then
      raise exception 'stale_request' using errcode = 'P0001';
    end if;
    update public.partner_listings
      set lat = v_r.lat, lng = v_r.lng, pin_state = 'confirmed', pin_address_key = v_r.address_key,
          pin_set_at = now(), pin_set_by = v_uid
      where application_id = v_r.application_id;
    update public.partner_location_requests
      set status = 'approved', decided_by = v_uid, decided_at = now(), decision_reason = nullif(btrim(coalesce(p_reason, '')), '')
      where id = p_id;
  else
    update public.partner_location_requests
      set status = 'rejected', decided_by = v_uid, decided_at = now(), decision_reason = btrim(p_reason)
      where id = p_id;
  end if;
  perform public.write_audit(v_uid, case p_decision when 'approve' then 'listing.location_approved' else 'listing.location_rejected' end,
    'partner_listing', v_r.application_id, jsonb_build_object('type', v_r.partner_type));
  if v_l.partner_id is not null then
    perform public.partner_notify(v_l.partner_id,
      (case p_decision when 'approve' then 'location_approved' else 'location_rejected' end)::public.partner_notification_kind, '{}'::jsonb);
  end if;
end;
$$;
comment on function public.admin_decide_location_request(uuid, text, text) is 'L2 §3.2: staff with partner.<type>.decide (not the owner) approve (the public pin moves; refused as stale_request when the address changed since the request) or reject (staff reason, shown to the partner) a pending location request. Hourly listing cap; shops get a notice.';
revoke execute on function public.admin_decide_location_request(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_decide_location_request(uuid, text, text) to authenticated;

-- partner_applications_validate: latest body from 20261209130200_p3_functions.sql, L2 edits marked "-- L2".
create or replace function public.partner_applications_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new boolean := tg_op = 'INSERT';
  v_cap text;
  v_kind text;
  v_unverified text;  -- P3
  v_reset text[] := '{}';  -- P3
  v_doc record;  -- P3
begin
  if (v_new or new.business_name is distinct from old.business_name) and new.business_name is not null
     and char_length(btrim(new.business_name)) not between 2 and 120 then
    raise exception 'invalid_field:business_name' using errcode = '22023';
  end if;
  if (v_new or new.description is distinct from old.description) and new.description is not null
     and char_length(new.description) > 500 then
    raise exception 'invalid_field:description' using errcode = '22023';
  end if;
  if (v_new or new.website is distinct from old.website) and new.website is not null
     and new.website !~ '^https?://[^\s]{3,190}$' then
    raise exception 'invalid_field:website' using errcode = '22023';
  end if;
  if (v_new or new.contact_name is distinct from old.contact_name) and new.contact_name is not null
     and char_length(btrim(new.contact_name)) not between 2 and 80 then
    raise exception 'invalid_field:contact_name' using errcode = '22023';
  end if;
  if (v_new or new.contact_designation is distinct from old.contact_designation) and new.contact_designation is not null
     and char_length(btrim(new.contact_designation)) not between 2 and 80 then
    raise exception 'invalid_field:contact_designation' using errcode = '22023';
  end if;
  if (v_new or new.business_mobile is distinct from old.business_mobile) and new.business_mobile is not null
     and new.business_mobile !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'invalid_field:business_mobile' using errcode = '22023';
  end if;
  if (v_new or new.business_email is distinct from old.business_email) and new.business_email is not null
     and (char_length(new.business_email) > 254 or new.business_email !~ '^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$') then
    raise exception 'invalid_field:business_email' using errcode = '22023';
  end if;
  if (v_new or new.pan is distinct from old.pan) and new.pan is not null
     and new.pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then
    raise exception 'invalid_field:pan' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin) and new.gstin is not null
     and (new.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' or not public.gstin_checksum_valid(new.gstin)) then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin or new.pan is distinct from old.pan)
     and new.gstin is not null and new.pan is not null and substr(new.gstin, 3, 10) <> new.pan then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.address_line1 is distinct from old.address_line1) and new.address_line1 is not null
     and char_length(btrim(new.address_line1)) not between 3 and 120 then
    raise exception 'invalid_field:address_line1' using errcode = '22023';
  end if;
  if (v_new or new.address_line2 is distinct from old.address_line2) and new.address_line2 is not null
     and char_length(new.address_line2) > 120 then
    raise exception 'invalid_field:address_line2' using errcode = '22023';
  end if;
  if (v_new or new.landmark is distinct from old.landmark) and new.landmark is not null
     and char_length(new.landmark) > 120 then
    raise exception 'invalid_field:landmark' using errcode = '22023';
  end if;
  if (v_new or new.city is distinct from old.city) and new.city is not null
     and char_length(btrim(new.city)) not between 2 and 60 then
    raise exception 'invalid_field:city' using errcode = '22023';
  end if;
  if (v_new or new.state_code is distinct from old.state_code) and new.state_code is not null
     and not (new.state_code = any (array[
       'AN','AP','AR','AS','BR','CH','CT','DN','DL','GA','GJ','HR','HP','JK','JH','KA','KL','LA',
       'LD','MP','MH','MN','ML','MZ','NL','OR','PY','PB','RJ','SK','TN','TG','TR','UP','UT','WB'])) then
    raise exception 'invalid_field:state_code' using errcode = '22023';
  end if;
  if (v_new or new.pincode is distinct from old.pincode) and new.pincode is not null
     and new.pincode !~ '^[1-9][0-9]{5}$' then
    raise exception 'invalid_field:pincode' using errcode = '22023';
  end if;

  if v_new or new.type_details is distinct from old.type_details then
    if not public.partner_type_details_ok(new.partner_type, new.type_details, false) then
      raise exception 'invalid_field:type_details' using errcode = '22023';
    end if;
  end if;

  if v_new or new.requested_capabilities is distinct from old.requested_capabilities
     or new.type_details is distinct from old.type_details then
    foreach v_cap in array new.requested_capabilities loop
      if v_cap not in ('online_medicine_orders', 'pharmacy_dispensing') then
        raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
      end if;
    end loop;
    if new.partner_type <> 'shop' and cardinality(new.requested_capabilities) > 0 then
      raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
    end if;
    -- T3-10: dispensing is requested exactly when the shop says it is a pharmacy.
    if new.partner_type = 'shop' then
      v_kind := new.type_details ->> 'shop_kind';
      new.requested_capabilities := array(
        select distinct c from unnest(new.requested_capabilities) c where c <> 'pharmacy_dispensing'
        union
        select 'pharmacy_dispensing' where v_kind in ('pharmacy', 'both')
        order by 1
      );
    end if;
  end if;

  -- L2 §2.3: the map pin (shops and clinics only; both or neither; India box) and its staff confirmation.
  if (new.location_lat is null) <> (new.location_lng is null)
     or (new.location_lat is not null and (new.location_lat not between 6.0 and 37.6 or new.location_lng not between 68.0 and 97.5))
     or (new.location_lat is not null and new.partner_type = 'independent_doctor') then
    raise exception 'invalid_field:location_lat' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.location_confirmed_at is not null
     and new.location_confirmed_at is not distinct from old.location_confirmed_at
     and (new.location_lat, new.location_lng, new.address_line1, new.address_line2, new.landmark, new.city, new.state_code, new.pincode)
         is distinct from (old.location_lat, old.location_lng, old.address_line1, old.address_line2, old.landmark, old.city, old.state_code, old.pincode) then
    new.location_confirmed_at := null;  -- a moved pin or a changed address needs a new staff confirmation
    new.location_confirmed_by := null;
  end if;
  if (new.location_confirmed_at is null) <> (new.location_confirmed_by is null)
     or (new.location_confirmed_at is not null and new.location_lat is null) then
    raise exception 'invalid_field:location_confirmed_at' using errcode = '22023';
  end if;

  -- P3 §3.3: approving from submitted/under_review needs every live document verified (setting).
  if tg_op = 'UPDATE' and new.status = 'approved' and old.status in ('submitted', 'under_review')
     and coalesce((select s.int_value from public.app_settings s where s.key = 'partner_require_verified_documents'), 0) = 1 then
    select string_agg(distinct d.doc_type, ',' order by d.doc_type) into v_unverified
    from public.partner_documents d
    where d.application_id = new.id and d.deleted_at is null
      and (d.review_state = 'needs_replacement' or (d.review_state = 'uploaded' and d.verified_at is null));
    if v_unverified is not null then
      raise exception 'documents_unverified' using errcode = 'P0001', detail = v_unverified;
    end if;
  end if;

  -- L2 §8: a shop or clinic with a map pin needs it confirmed by staff before approval (after the P3 gate).
  if tg_op = 'UPDATE' and new.status = 'approved' and old.status in ('submitted', 'under_review')
     and new.partner_type in ('shop', 'clinic') and new.location_lat is not null and new.location_confirmed_at is null then
    raise exception 'location_unconfirmed' using errcode = 'P0001';
  end if;

  -- P3 §3.4: editing the details behind a verified document clears its verification.
  if tg_op = 'UPDATE' and new.status in ('draft', 'needs_changes') then
    if (new.type_details ->> 'drug_licence_number', new.type_details ->> 'drug_licence_issuing_authority',
        new.type_details ->> 'drug_licence_expiry') is distinct from
       (old.type_details ->> 'drug_licence_number', old.type_details ->> 'drug_licence_issuing_authority',
        old.type_details ->> 'drug_licence_expiry') then
      v_reset := v_reset || 'drug_licence'::text;
    end if;
    if new.type_details ->> 'clinic_registration_number' is distinct from old.type_details ->> 'clinic_registration_number' then
      v_reset := v_reset || 'clinic_registration_certificate'::text;
    end if;
    if (new.type_details ->> 'medical_registration_number', new.type_details ->> 'state_medical_council') is distinct from
       (old.type_details ->> 'medical_registration_number', old.type_details ->> 'state_medical_council') then
      v_reset := v_reset || 'medical_registration_certificate'::text;
    end if;
    if new.type_details -> 'qualifications' is distinct from old.type_details -> 'qualifications' then
      v_reset := v_reset || 'qualification_certificate'::text;
    end if;
    if new.gstin is distinct from old.gstin then
      v_reset := v_reset || 'gst_certificate'::text;
    end if;
    if cardinality(v_reset) > 0 then
      for v_doc in
        select d.id, d.doc_type from public.partner_documents d
        where d.application_id = new.id and d.deleted_at is null and d.verified_at is not null
          and d.doc_type = any (v_reset)
        order by d.id
      loop
        update public.partner_documents set verified_at = null where id = v_doc.id;
        perform public.write_audit((select auth.uid()), 'partner_document.verification_reset', 'partner_document',
          v_doc.id, jsonb_build_object('doc_type', v_doc.doc_type));
      end loop;
    end if;
  end if;

  return new;
end;
$$;

-- partner_missing_sections: latest body from 20261127090300_partner_applications.sql, L2 edits marked "-- L2".
create or replace function public.partner_missing_sections(p_application_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.partner_applications%rowtype;
  v_missing text[] := '{}';
  v_gstin_required integer;
  v_expiry text;
begin
  select * into a from public.partner_applications where id = p_application_id;

  if a.business_name is null or a.description is null or char_length(btrim(a.description)) < 20 then
    v_missing := array_append(v_missing, 'business');
  end if;
  if a.pan is null then
    v_missing := array_append(v_missing, 'pan');
  end if;
  v_gstin_required := coalesce((select int_value from public.app_settings
                                where key = 'partner_gstin_required_' || a.partner_type::text), 0);
  if v_gstin_required = 1 and a.gstin is null then
    v_missing := array_append(v_missing, 'gstin');
  end if;
  if a.address_line1 is null or a.city is null or a.state_code is null or a.pincode is null then
    v_missing := array_append(v_missing, 'address');
  end if;
  if a.contact_name is null or a.contact_designation is null or a.business_mobile is null or a.business_email is null then
    v_missing := array_append(v_missing, 'contact');
  end if;
  if not public.partner_type_details_ok(a.partner_type, a.type_details, true) then
    v_missing := array_append(v_missing, 'type_details');
  elsif a.partner_type = 'shop' then
    v_expiry := a.type_details ->> 'drug_licence_expiry';
    if v_expiry::date <= public.ist_today() then
      v_missing := array_append(v_missing, 'type_details');
    end if;
  end if;

  -- L2 §8: shops and clinics place their map pin (setting partner_pin_required, default on).
  if a.partner_type in ('shop', 'clinic') and a.location_lat is null
     and coalesce((select s.int_value from public.app_settings s where s.key = 'partner_pin_required'), 1) = 1 then
    v_missing := array_append(v_missing, 'location');
  end if;
  return v_missing || public.partner_documents_missing(p_application_id);
end;
$$;

-- partner_listing_ensure: latest body from 20261210120100_l1_functions.sql, L2 edits marked "-- L2".
create or replace function public.partner_listing_ensure(p_application uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_partner public.partners%rowtype;
  v_constraint text;
begin
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.id is null or exists (select 1 from public.partner_listings where application_id = p_application) then
    return;
  end if;
  if v_app.partner_type = 'shop' then
    select * into v_partner from public.partners where application_id = p_application;
    if v_partner.id is null then
      return;  -- the shop record comes first (partner_create_shop_record); ensure runs after it
    end if;
    insert into public.partner_listings (application_id, partner_type, partner_id, reference)
    values (p_application, 'shop', v_partner.id, v_partner.reference)
    on conflict (application_id) do nothing;
    perform public.partner_listing_take_pin(p_application);  -- L2
    return;
  end if;
  for v_attempt in 1..5 loop
    begin
      insert into public.partner_listings (application_id, partner_type, reference)
      values (p_application, v_app.partner_type, public.partner_new_reference(v_app.partner_type))
      on conflict (application_id) do nothing;
      perform public.partner_listing_take_pin(p_application);  -- L2
      return;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'partner_listings_reference_key' then
        raise;
      end if;
    end;
  end loop;
  raise exception 'reference_unavailable' using errcode = 'P0001';
end;
$$;

-- admin_partner_application: latest body from 20261201090100_partner_review_reads.sql, L2 edits marked "-- L2".
create or replace function public.admin_partner_application(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  a public.partner_applications%rowtype;
  v_self boolean;
  v_decide boolean;
  v_items_round integer;
begin
  select * into a from public.partner_applications where id = p_id;
  if a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_self := a.owner_user_id = v_uid;
  v_decide := public.has_permission(public.partner_permission_key(a.partner_type, 'decide')) and not v_self;

  -- Detail views are audited at most once per staff member per application per window (Q1).
  if not exists (
    select 1 from public.audit_log l
    where l.actor_id = v_uid
      and l.action = 'partner_application.viewed'
      and l.subject_id = p_id
      and l.created_at > now() - make_interval(mins => public.staff_setting('partner_view_audit_minutes', 60))
  ) then
    perform public.write_audit(v_uid, 'partner_application.viewed', 'partner_application', p_id,
      jsonb_build_object('round', a.review_round));
  end if;

  select max(i.review_round) into v_items_round from public.partner_review_items i where i.application_id = p_id;

  return jsonb_build_object(
    'application', jsonb_build_object(
      'id', a.id,
      'partner_type', a.partner_type,
      'status', a.status,
      'review_round', a.review_round,
      'business_name', a.business_name,
      'description', a.description,
      'website', a.website,
      'contact_name', a.contact_name,
      'contact_designation', a.contact_designation,
      'business_mobile', a.business_mobile,
      'business_email', a.business_email,
      'pan_last4', a.pan_last4,
      'gstin_last4', a.gstin_last4,
      'address_line1', a.address_line1,
      'address_line2', a.address_line2,
      'landmark', a.landmark,
      'city', a.city,
      'state_code', a.state_code,
      'pincode', a.pincode,
      'requested_capabilities', to_jsonb(a.requested_capabilities),
      'type_details', a.type_details,
      'submitted_at', a.submitted_at,
      'reviewed_at', a.reviewed_at,
      'decision_reason', a.decision_reason,
      'created_at', a.created_at,
      'updated_at', a.updated_at
    ),
    'picked_up_by_name', case when a.status = 'under_review'
      then (select m.display_name from public.staff_members m where m.user_id = a.reviewed_by) end,
    'is_self', v_self,
    'can_decide', v_decide,
    -- L2 §8: the partner's map pin and its staff confirmation (shops and clinics).
    'location', case when a.location_lat is not null then jsonb_build_object('lat', a.location_lat, 'lng', a.location_lng,
      'confirmed_at', a.location_confirmed_at,
      'confirmed_by_name', (select m.display_name from public.staff_members m where m.user_id = a.location_confirmed_by)) end,
    'allowed_decisions', case when v_decide then coalesce((
        select jsonb_agg(t order by ord)
        from unnest(public.partner_allowed_transitions(a.status)) with ordinality as u(t, ord)
        where t <> 'suspended' and not (a.status = 'suspended' and t = 'approved')
      ), '[]'::jsonb) else '[]'::jsonb end,
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'doc_type', d.doc_type,
          'declared_mime', d.declared_mime,
          'size_bytes', d.size_bytes,
          'review_state', d.review_state,
          'uploaded_at', d.uploaded_at
        ) order by d.doc_type, d.uploaded_at)
      from public.partner_documents d
      where d.application_id = p_id and d.deleted_at is null
        and d.review_state in ('uploaded', 'needs_replacement')
    ), '[]'::jsonb),
    'missing_documents', to_jsonb(coalesce(public.partner_documents_missing(p_id), '{}'::text[])),
    'decisions', coalesce((
      select jsonb_agg(jsonb_build_object(
          'review_round', x.review_round,
          'from_status', x.from_status,
          'to_status', x.to_status,
          'reason', x.reason,
          'withdrawn', x.withdrawn,
          'created_at', x.created_at,
          'actor_kind', case when m.user_id is not null then 'staff'
                             when x.actor_id = a.owner_user_id then 'applicant'
                             else 'unknown' end,
          'actor_name', m.display_name
        ) order by x.created_at, x.id)
      from public.partner_decisions x
      left join public.staff_members m on m.user_id = x.actor_id
      where x.application_id = p_id
    ), '[]'::jsonb),
    'review_items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'review_round', i.review_round,
          'target_type', i.target_type,
          'target_key', i.target_key,
          'partner_note', i.partner_note,
          'doc_type', d.doc_type
        ) order by i.created_at, i.id)
      from public.partner_review_items i
      left join public.partner_documents d on i.target_type = 'document' and d.id::text = i.target_key
      where i.application_id = p_id and i.review_round = v_items_round
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', n.id,
          'body', n.body,
          'author_name', n.author_name,
          'created_at', n.created_at,
          'decision_id', n.decision_id
        ) order by n.created_at desc, n.id desc)
      from (
        select rn.id, rn.body, rn.created_at, rn.decision_id, m.display_name as author_name
        from public.partner_review_notes rn
        left join public.staff_members m on m.user_id = rn.author_id
        where rn.application_id = p_id
        order by rn.created_at desc, rn.id desc
        limit 200
      ) n
    ), '[]'::jsonb),
    'notes_total', (select count(*)::integer from public.partner_review_notes rn where rn.application_id = p_id)
  );
end;
$$;

-- admin_listing_counts: latest body from 20261210120100_l1_functions.sql, L2 edits marked "-- L2".
create or replace function public.admin_listing_counts()
returns table (view_name text, item_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select l.* from public.partner_listings l
    where (select auth.uid()) is not null and public.has_permission(public.partner_permission_key(l.partner_type, 'read'))
  )
  select 'pins'::text, count(*)::bigint from mine l
  where l.partner_type <> 'independent_doctor' and l.hidden_at is null
    and not public.partner_listing_pin_current(l.application_id)
    and cardinality(public.partner_listing_reasons(l.application_id)) = 0
  union all
  select 'hidden', count(*)::bigint from mine l where l.hidden_at is not null
  -- L2: pending location change requests
  union all
  select 'location_requests', count(*)::bigint from public.partner_location_requests r
  where r.status = 'pending' and (select auth.uid()) is not null
    and public.has_permission(public.partner_permission_key(r.partner_type, 'read'));
$$;

-- partner_listing_cap: latest body from 20261210120100_l1_functions.sql, L2 edits marked "-- L2".
create or replace function public.partner_listing_cap()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.staff_action_cap(
    array['listing.pin_suggest_requested', 'listing.pin_suggested', 'listing.pin_confirmed', 'listing.hidden', 'listing.shown',
          'listing.location_approved', 'listing.location_rejected'],  -- L2
    'staff_listing_actions_per_hour', 120);
$$;
