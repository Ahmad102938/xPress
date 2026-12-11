-- L1 M1: public directory listings (docs/specs/listing-l1-public-directory.md §4.2, §4.3).
-- One row per approved partner (any type) holding staff-managed state only: public reference, map pin and
-- staff hide. Who is listed is decided at read time (partner_listing_visible, M2). RLS on with no policies
-- and no grants on purpose: every read and write goes through definer functions.
-- Rollback: a new migration; the table can stay unused.

create table public.partner_listings (
  application_id uuid primary key references public.partner_applications (id) on delete restrict,
  partner_type public.partner_type not null,
  partner_id uuid references public.partners (id) on delete restrict,
  reference text not null constraint partner_listings_reference_key unique,
  lat double precision,
  lng double precision,
  pin_state text not null default 'none',
  pin_address_key text,
  pin_set_at timestamptz,
  pin_set_by uuid references public.staff_members (user_id) on delete restrict,
  hidden_at timestamptz,
  hidden_reason text,
  hidden_by uuid references public.staff_members (user_id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_listings enable row level security;
revoke all on public.partner_listings from public, anon, authenticated, service_role;
comment on table public.partner_listings is 'L1 §4.2: one row per approved partner: public reference (SHP-/CLN-/DOC-), staff-confirmed map pin and staff hide. Deny-all RLS on purpose; directory_* (service_role) and admin_listing* functions are the only access. Visibility is computed at read time.';
comment on column public.partner_listings.pin_address_key is 'md5 of the normalised address the pin was set for; the pin counts only while it equals the current address key (partner_listing_address).';
comment on column public.partner_listings.hidden_reason is 'Staff-only reason (1-500); never public, never in audit metadata.';

create index partner_listings_partner_idx on public.partner_listings (partner_id);
create index partner_listings_pin_set_by_idx on public.partner_listings (pin_set_by);
create index partner_listings_hidden_by_idx on public.partner_listings (hidden_by);
create index partner_listings_type_created_idx on public.partner_listings (partner_type, created_at, application_id);

create function public.partner_listings_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.application_id <> old.application_id or new.partner_type <> old.partner_type
                           or new.reference <> old.reference) then
    raise exception 'invalid_field:application_id' using errcode = '22023';
  end if;
  if new.reference !~ '^(SHP|CLN|DOC)-[A-Z2-9]{6}$' then
    raise exception 'invalid_field:reference' using errcode = '22023';
  end if;
  if new.pin_state not in ('none', 'suggested', 'confirmed') then
    raise exception 'invalid_field:pin_state' using errcode = '22023';
  end if;
  -- none <=> no coordinates; a pin has both coordinates inside India's bounding box (web isInIndia).
  if (new.pin_state = 'none') <> (new.lat is null and new.lng is null)
     or (new.lat is null) <> (new.lng is null)
     or (new.lat is not null and (new.lat not between 6.0 and 37.6 or new.lng not between 68.0 and 97.5)) then
    raise exception 'invalid_field:lat' using errcode = '22023';
  end if;
  if new.partner_type = 'independent_doctor' and new.pin_state <> 'none' then
    raise exception 'invalid_field:lat' using errcode = '22023';  -- doctors are never on the map
  end if;
  if (new.pin_state = 'none') <> (new.pin_address_key is null) then
    raise exception 'invalid_field:pin_address_key' using errcode = '22023';
  end if;
  if (new.hidden_at is null) <> (new.hidden_reason is null) or (new.hidden_at is null) <> (new.hidden_by is null)
     or (new.hidden_reason is not null and char_length(btrim(new.hidden_reason)) not between 1 and 500) then
    raise exception 'invalid_field:hidden_reason' using errcode = '22023';
  end if;
  return new;
end;
$$;
comment on function public.partner_listings_validate() is 'Trigger (L1 §4.2): fixed identity columns, reference format, pin state/coordinates/India box/address key rules, doctors never pinned, hide fields all-or-none.';
revoke execute on function public.partner_listings_validate() from public, anon, authenticated, service_role;
create trigger partner_listings_validate before insert or update on public.partner_listings
  for each row execute function public.partner_listings_validate();
create trigger partner_listings_set_updated_at before update on public.partner_listings
  for each row execute function public.set_updated_at();
create trigger partner_listings_no_delete before delete on public.partner_listings
  for each row execute function public.reject_mutation();

insert into public.app_settings (key, int_value, is_public)
values ('staff_listing_actions_per_hour', 120, false)
on conflict (key) do nothing;

-- P1 body with a type prefix: SHP- (shop), CLN- (clinic), DOC- (independent doctor).
create or replace function public.partner_new_reference(p_type public.partner_type)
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
  if p_type is null then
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
  return case p_type when 'shop' then 'SHP-' when 'clinic' then 'CLN-' else 'DOC-' end || v_out;
end;
$$;
comment on function public.partner_new_reference(public.partner_type) is 'P1 §8.0 (P-2), L1 §4.3: SHP-/CLN-/DOC- by type plus 6 random characters from a 31-character unambiguous alphabet, from gen_random_uuid() bytes with rejection sampling. Not unique by itself: callers retry on their unique constraint.';
