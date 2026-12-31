-- OF1a (docs/specs/offers-of1-discounts.md §3, §4, §10): HCQ-funded offers on clinic visits. Offers are drafts until a Super
-- Admin starts them; running terms are frozen; larger budgets need a second person. Nothing applies while 'offers_open' is 0.
-- Rollback: roll the apps back first (§10.6), set offers_open to 0, then a new migration dropping the new objects.

insert into public.app_settings (key, int_value, is_public) values
  ('offers_open', 0, false),
  ('offer_max_share_bps', 5000, false),              -- the most an offer may take off a fee (50 %); TODO_HCQ
  ('offer_approval_budget_paise', 1000000, false)    -- running budgets above this need a second person; TODO_HCQ
on conflict (key) do nothing;

insert into public.staff_permissions (key, description, sort_order) values
  ('offers.manage', 'Create, approve, pause and end offers and discounts.', 14);
insert into public.staff_role_permissions (role_key, permission_key) values ('super_admin', 'offers.manage');

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^OFR-[A-Z2-9]{6}$'),
  state text not null default 'draft' check (state in ('draft', 'waiting', 'active', 'paused', 'ended', 'discarded')),
  version integer not null default 1,
  name text not null check (char_length(name) between 3 and 80),
  title_en text not null check (char_length(title_en) between 3 and 60),
  title_hi text not null check (char_length(title_hi) between 3 and 60),
  line_en text check (char_length(line_en) between 3 and 160),
  line_hi text check (char_length(line_hi) between 3 and 160),
  kind text not null check (kind in ('code', 'automatic')),
  code text check (code ~ '^[A-Z0-9]{4,20}$'),
  amount_paise integer check (amount_paise > 0 and amount_paise % 100 = 0),
  percent_bps integer check (percent_bps between 100 and 10000 and percent_bps % 100 = 0),
  max_discount_paise integer check (max_discount_paise > 0 and max_discount_paise % 100 = 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  min_fee_paise integer not null default 0 check (min_fee_paise >= 0),
  first_visit_only boolean not null default false,
  max_uses integer not null check (max_uses between 1 and 100000),
  max_uses_per_account integer not null check (max_uses_per_account between 1 and 100),
  budget_paise bigint not null check (budget_paise between 100 and 1000000000),
  clinic_budget_paise bigint not null check (clinic_budget_paise >= 100),
  clinics uuid[] not null default '{}' check (cardinality(clinics) <= 200),
  doctors uuid[] not null default '{}' check (cardinality(doctors) <= 200),
  specialities text[] not null default '{}' check (cardinality(specialities) <= 50),
  cities text[] not null default '{}' check (cardinality(cities) <= 50),
  on_site boolean not null default false,
  applies_to text not null default 'clinic_visit' check (applies_to in ('clinic_visit')),
  funded_by text not null default 'hcq' check (funded_by in ('hcq')),
  created_by uuid not null,
  edited_by uuid[] not null default '{}',
  submitted_by uuid,
  approved_by uuid,
  reject_reason text check (char_length(reject_reason) <= 500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  activated_at timestamptz,
  ended_at timestamptz,
  check (ends_at > starts_at),
  check ((amount_paise is null) <> (percent_bps is null)),
  check ((percent_bps is null) = (max_discount_paise is null)),
  check (kind = 'code' or code is null),
  check (clinic_budget_paise <= budget_paise),
  check (state not in ('active', 'paused', 'ended') or (activated_at is not null and (kind = 'automatic' or code is not null)))
);
comment on table public.offers is 'OF1: discounts on clinic visits, paid for by HCQ. Lists narrow an offer: a visit must match every list that is not empty. Never targeted by condition or symptom. Staff ids are kept without a foreign key, like audit_log.actor_id. No API role has any privilege.';
comment on column public.offers.approved_by is 'The second person, when one was needed. Null: started by one person within the limit.';
-- A code belongs to one started offer for ever; drafts do not reserve it.
create unique index offers_code_idx on public.offers (code) where state in ('active', 'paused', 'ended');
create index offers_state_idx on public.offers (state, ends_at);
alter table public.offers enable row level security;
revoke all on public.offers from public, anon, authenticated, service_role;
create policy offers_no_direct_read on public.offers for select to authenticated using (false);

create function public.offers_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if new.version <> old.version + 1 or (new.id, new.reference, new.created_by, new.created_at) is distinct from (old.id, old.reference, old.created_by, old.created_at) then
    raise exception 'invalid_field:offer' using errcode = '22023';
  end if;
  -- The terms can change only in a draft (a submitted or started offer keeps what was agreed).
  if old.state <> 'draft' and
     (new.name, new.title_en, new.title_hi, new.line_en, new.line_hi, new.kind, new.code, new.amount_paise, new.percent_bps, new.max_discount_paise,
      new.starts_at, new.ends_at, new.min_fee_paise, new.first_visit_only, new.max_uses, new.max_uses_per_account, new.budget_paise,
      new.clinic_budget_paise, new.clinics, new.doctors, new.specialities, new.cities, new.on_site, new.applies_to, new.funded_by)
     is distinct from
     (old.name, old.title_en, old.title_hi, old.line_en, old.line_hi, old.kind, old.code, old.amount_paise, old.percent_bps, old.max_discount_paise,
      old.starts_at, old.ends_at, old.min_fee_paise, old.first_visit_only, old.max_uses, old.max_uses_per_account, old.budget_paise,
      old.clinic_budget_paise, old.clinics, old.doctors, old.specialities, old.cities, old.on_site, old.applies_to, old.funded_by) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if new.state <> old.state and (old.state, new.state) not in (
       ('draft', 'waiting'), ('draft', 'active'), ('draft', 'discarded'), ('waiting', 'active'), ('waiting', 'draft'),
       ('active', 'paused'), ('paused', 'active'), ('active', 'ended'), ('paused', 'ended')) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger offers_guard before update or delete on public.offers for each row execute function public.offers_guard();

create table public.offer_uses (
  appointment_id uuid primary key references public.appointments (id) on delete cascade,
  offer_id uuid not null references public.offers (id) on delete restrict,
  used_by uuid not null,
  discount_paise integer not null check (discount_paise > 0 and discount_paise % 100 = 0),
  created_at timestamptz not null default clock_timestamp()
);
comment on table public.offer_uses is 'OF1: the discount agreed for one visit; never changed. A use counts while its visit is not cancelled. used_by: the account whose limit it uses (kept when another guardian moves the visit). No API role has any privilege.';
create index offer_uses_offer_idx on public.offer_uses (offer_id);
create index offer_uses_used_by_idx on public.offer_uses (used_by, offer_id);
alter table public.offer_uses enable row level security;
revoke all on public.offer_uses from public, anon, authenticated, service_role;
create policy offer_uses_no_direct_read on public.offer_uses for select to authenticated using (false);

-- Never changed; deleted only together with its visit (visits themselves cannot be deleted by any API path).
create function public.visit_money_append_only()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.appointments a where a.id = old.appointment_id) then
    return old;
  end if;
  raise exception 'not_allowed' using errcode = 'P0001';
end;
$$;
create trigger offer_uses_append_only before update or delete on public.offer_uses
  for each row execute function public.visit_money_append_only();

-- A visit hold may also reserve an offer (§10.3): it expires, is replaced and is cleaned up with the hold.
alter table public.slot_holds
  add column offer_id uuid references public.offers (id) on delete set null,
  add column discount_paise integer;
create index slot_holds_offer_idx on public.slot_holds (offer_id) where offer_id is not null;

alter table public.clinic_profiles add column accepts_offers boolean not null default false;
comment on column public.clinic_profiles.accepts_offers is 'OF1: the clinic owner agreed to collect less at the desk and be repaid by HCQ with the weekly statement.';

-- ---------------------------------------------------------------------------------------------
-- Helpers (internal)
-- ---------------------------------------------------------------------------------------------
create function public.offer_share_limit(p_fee integer)
returns bigint language sql stable security definer set search_path = '' as $$
  select (p_fee::bigint * least(greatest(public.shop_setting('offer_max_share_bps', 5000), 0), 10000) / 10000) / 100 * 100;
$$;
comment on function public.offer_share_limit(integer) is 'OF1: the most any offer takes off this fee, in whole rupees.';

create function public.offer_discount(p_offer public.offers, p_fee integer)
returns integer language sql stable security definer set search_path = '' as $$
  -- §10.1: the one price rule. Whole rupees, never the whole fee; 0 means the offer does not apply.
  select case when p_fee is null then 0 else greatest(least(
    coalesce(p_offer.amount_paise::bigint, least(p_fee::bigint * p_offer.percent_bps / 10000, p_offer.max_discount_paise::bigint)),
    public.offer_share_limit(p_fee), p_fee::bigint - 100) / 100 * 100, 0)::integer end;
$$;

create function public.offer_own_clinic(p_clinic uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                 where p.id = p_clinic and a.owner_user_id = p_account)
      or exists (select 1 from public.partner_members m where m.partner_id = p_clinic and m.user_id = p_account and m.status = 'active')
      or exists (select 1 from public.clinic_doctor_links l join public.partners d on d.id = l.doctor_id
                 join public.partner_applications a on a.id = d.application_id
                 where l.clinic_id = p_clinic and l.state = 'active' and a.owner_user_id = p_account);
$$;
comment on function public.offer_own_clinic(uuid, uuid) is 'OF1: the account owns or works in this clinic, or is a doctor there. Offers are refused, so HCQ never pays for a partner''s own bookings.';

create function public.offer_committed(p_offer uuid, p_clinic uuid, p_except_account uuid, out uses bigint, out paise bigint)
language sql stable security definer set search_path = '' as $$
  select count(*), coalesce(sum(z.d), 0)::bigint from (
    select u.discount_paise as d from public.offer_uses u join public.appointments a on a.id = u.appointment_id
    where u.offer_id = p_offer and a.status <> 'cancelled' and (p_clinic is null or a.clinic_id = p_clinic)
    union all
    select h.discount_paise from public.slot_holds h join public.clinic_doctor_links l on l.id = h.link_id
    where h.offer_id = p_offer and h.expires_at > clock_timestamp() and h.account_id is distinct from p_except_account
      and (p_clinic is null or l.clinic_id = p_clinic)) z;
$$;
comment on function public.offer_committed(uuid, uuid, uuid) is 'OF1: uses and paise promised by visits that are not cancelled and by live holds.';

create function public.offer_running(p_offer public.offers)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.shop_setting('offers_open', 0) = 1 and p_offer.state = 'active'
     and now() >= p_offer.starts_at and now() < p_offer.ends_at;
$$;

create function public.offer_place_ok(p_offer public.offers, p_link public.clinic_doctor_links)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.partners c join public.partner_applications ca on ca.id = c.application_id
    join public.clinic_profiles cp on cp.partner_id = c.id and cp.accepts_offers
    join public.partners d on d.id = p_link.doctor_id join public.partner_applications da on da.id = d.application_id
    where c.id = p_link.clinic_id
      and (cardinality(p_offer.clinics) = 0 or c.id = any (p_offer.clinics))
      and (cardinality(p_offer.doctors) = 0 or d.id = any (p_offer.doctors))
      and (cardinality(p_offer.specialities) = 0 or lower(btrim(da.type_details ->> 'speciality')) = any (p_offer.specialities))
      and (cardinality(p_offer.cities) = 0 or lower(btrim(ca.city)) = any (p_offer.cities)));
$$;

create function public.offer_person_refusal(p_offer public.offers, p_link public.clinic_doctor_links, p_fee integer, p_account uuid)
returns text language sql stable security definer set search_path = '' as $$
  -- not_valid gives one answer for unknown, ended, paused and "not here", so codes cannot be probed.
  select case
    when p_offer.id is null or not public.offer_running(p_offer) or not public.offer_place_ok(p_offer, p_link)
         or public.offer_own_clinic(p_link.clinic_id, p_account) then 'not_valid'
    when p_fee < p_offer.min_fee_paise then 'min_fee'
    when public.offer_discount(p_offer, p_fee) = 0 then 'not_valid'
    when p_offer.first_visit_only and exists (select 1 from public.appointments a where a.booked_by = p_account and a.status <> 'cancelled') then 'first_visit_only'
    when (select count(*) from public.offer_uses u join public.appointments a on a.id = u.appointment_id
          where u.offer_id = p_offer.id and u.used_by = p_account and a.status <> 'cancelled') >= p_offer.max_uses_per_account then 'already_used'
  end;
$$;

create function public.offer_limit_refusal(p_offer public.offers, p_clinic uuid, p_discount integer, p_account uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_all record;
  v_clinic record;
begin
  select * into v_all from public.offer_committed(p_offer.id, null, p_account);
  select * into v_clinic from public.offer_committed(p_offer.id, p_clinic, p_account);
  if v_all.uses + 1 > p_offer.max_uses or v_all.paise + p_discount > p_offer.budget_paise
     or v_clinic.paise + p_discount > p_offer.clinic_budget_paise then
    return 'used_up';
  end if;
  return null;
end;
$$;

create function public.offer_lock(p_offer uuid)
returns public.offers language sql security definer set search_path = '' as $$
  -- Always the last lock (account, doctor, hold, offer), and never two offers in one transaction.
  select * from public.offers where id = p_offer for no key update;
$$;

create function public.offer_public_json(p_offer public.offers)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('reference', p_offer.reference, 'kind', p_offer.kind, 'code', p_offer.code,
    'title_en', p_offer.title_en, 'title_hi', p_offer.title_hi, 'line_en', p_offer.line_en, 'line_hi', p_offer.line_hi,
    'amount_paise', p_offer.amount_paise, 'percent', p_offer.percent_bps / 100, 'max_discount_paise', p_offer.max_discount_paise,
    'min_fee_paise', nullif(p_offer.min_fee_paise, 0), 'first_visit_only', p_offer.first_visit_only, 'ends_at', p_offer.ends_at));
$$;

-- ---------------------------------------------------------------------------------------------
-- Staff (offers.manage)
-- ---------------------------------------------------------------------------------------------
create function public.offer_staff_json(p_offer public.offers)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_offer.id, 'reference', p_offer.reference, 'state', p_offer.state, 'version', p_offer.version,
    'phase', case when p_offer.state <> 'active' then p_offer.state
                  when now() >= p_offer.ends_at then 'finished' when now() < p_offer.starts_at then 'scheduled'
                  when c.uses >= p_offer.max_uses or c.paise + 100 > p_offer.budget_paise then 'used_up' else 'live' end,
    'name', p_offer.name, 'title_en', p_offer.title_en, 'title_hi', p_offer.title_hi, 'line_en', p_offer.line_en, 'line_hi', p_offer.line_hi,
    'kind', p_offer.kind, 'code', p_offer.code, 'amount_paise', p_offer.amount_paise, 'percent', p_offer.percent_bps / 100,
    'max_discount_paise', p_offer.max_discount_paise, 'starts_at', p_offer.starts_at, 'ends_at', p_offer.ends_at,
    'min_fee_paise', p_offer.min_fee_paise, 'first_visit_only', p_offer.first_visit_only, 'max_uses', p_offer.max_uses,
    'max_uses_per_account', p_offer.max_uses_per_account, 'budget_paise', p_offer.budget_paise, 'clinic_budget_paise', p_offer.clinic_budget_paise,
    'on_site', p_offer.on_site, 'specialities', to_jsonb(p_offer.specialities), 'cities', to_jsonb(p_offer.cities),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('reference', p.reference, 'name', public.partner_listing_name(p.application_id)) order by p.reference)
                         from public.partners p where p.id = any (p_offer.clinics)), '[]'::jsonb),
    'doctors', coalesce((select jsonb_agg(jsonb_build_object('reference', p.reference, 'name', public.partner_listing_name(p.application_id)) order by p.reference)
                         from public.partners p where p.id = any (p_offer.doctors)), '[]'::jsonb),
    'uses', c.uses, 'committed_paise', c.paise,
    'created_by', (select display_name from public.staff_members where user_id = p_offer.created_by),
    'approved_by', (select display_name from public.staff_members where user_id = p_offer.approved_by),
    'reject_reason', p_offer.reject_reason,
    'can_decide', p_offer.state = 'waiting' and not ((select auth.uid()) = any (p_offer.edited_by || p_offer.created_by || p_offer.submitted_by)),
    'updated_at', p_offer.updated_at)
  from public.offer_committed(p_offer.id, null, null) c;
$$;

create function public.admin_offers(p_tab text, p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_states text[] := case p_tab when 'running' then array['active', 'paused'] when 'waiting' then array['waiting']
                                when 'draft' then array['draft'] when 'ended' then array['ended'] end;
  v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
  v_rows jsonb;
begin
  perform public.staff_require('offers.manage');
  if v_states is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(public.offer_staff_json(o) order by o.updated_at desc, o.id), '[]'::jsonb) into v_rows
  from (select * from public.offers x where x.state = any (v_states) order by x.updated_at desc, x.id limit 26 offset (v_page - 1) * 25) o;
  return jsonb_build_object('rows', case when jsonb_array_length(v_rows) > 25 then v_rows - 25 else v_rows end,
    'more', jsonb_array_length(v_rows) > 25, 'open', public.shop_setting('offers_open', 0) = 1,
    'waiting', (select count(*) from public.offers where state = 'waiting'),
    'max_share_bps', public.shop_setting('offer_max_share_bps', 5000), 'approval_budget_paise', public.shop_setting('offer_approval_budget_paise', 1000000),
    'clinics_accepting', (select count(*) from public.clinic_profiles where accepts_offers));
end;
$$;

create function public.admin_offer(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.offers;
begin
  perform public.staff_require('offers.manage');
  select * into o from public.offers where id = p_id;
  if o.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return public.offer_staff_json(o) || jsonb_build_object('max_share_bps', public.shop_setting('offer_max_share_bps', 5000),
    'by_clinic', coalesce((
    select jsonb_agg(jsonb_build_object('id', cp.id, 'reference', cp.reference, 'name', public.partner_listing_name(cp.application_id),
             'booked', z.booked, 'completed', z.completed, 'no_shows', z.no_shows, 'unmarked', z.unmarked, 'owed_paise', z.owed) order by z.owed desc, cp.reference)
    from (select a.clinic_id, count(*) filter (where public.appointment_active(a.status) and a.ends_at > now()) as booked,
                 count(*) filter (where a.status = 'completed') as completed, count(*) filter (where a.status = 'no_show') as no_shows,
                 count(*) filter (where public.appointment_active(a.status) and a.ends_at <= now()) as unmarked,
                 coalesce(sum(u.discount_paise) filter (where a.status = 'completed'), 0)::bigint as owed
          from public.offer_uses u join public.appointments a on a.id = u.appointment_id
          where u.offer_id = o.id and a.status <> 'cancelled' group by a.clinic_id order by 6 desc limit 200) z
    join public.partners cp on cp.id = z.clinic_id), '[]'::jsonb));
end;
$$;

create function public.offer_partner_ids(p_value jsonb, p_type public.partner_type, p_field text)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare
  v_refs text[];
  v_ids uuid[];
begin
  if jsonb_typeof(coalesce(p_value, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid_field:%', p_field using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct upper(btrim(x))) filter (where btrim(x) <> ''), '{}') into v_refs from jsonb_array_elements_text(coalesce(p_value, '[]'::jsonb)) x;
  select coalesce(array_agg(p.id order by p.reference), '{}') into v_ids from public.partners p where p.reference = any (v_refs) and p.partner_type = p_type;
  if cardinality(v_ids) <> cardinality(v_refs) or cardinality(v_ids) > 200 then
    raise exception 'invalid_field:%', p_field using errcode = '22023';
  end if;
  return v_ids;
end;
$$;

create function public.offer_words(p_value jsonb, p_field text)
returns text[] language plpgsql immutable security definer set search_path = '' as $$
declare
  v text[];
begin
  if jsonb_typeof(coalesce(p_value, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid_field:%', p_field using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct lower(btrim(x))) filter (where btrim(x) <> ''), '{}') into v from jsonb_array_elements_text(coalesce(p_value, '[]'::jsonb)) x;
  if cardinality(v) > 50 or exists (select 1 from unnest(v) w where char_length(w) > 80) then
    raise exception 'invalid_field:%', p_field using errcode = '22023';
  end if;
  return v;
end;
$$;

create function public.admin_save_offer(p_id uuid, p_version integer, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o public.offers;
  n public.offers;
  v_bad text;
  v_try integer;
begin
  perform public.staff_require('offers.manage');
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_id is not null then
    o := public.offer_lock(p_id);
    if o.id is null then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    if o.version is distinct from p_version then
      raise exception 'stale_request' using errcode = 'P0001';
    end if;
    if o.state <> 'draft' then
      raise exception 'not_editable' using errcode = 'P0001';
    end if;
  end if;
  begin
    n.name := btrim(p_fields ->> 'name');
    n.title_en := btrim(p_fields ->> 'title_en');
    n.title_hi := btrim(p_fields ->> 'title_hi');
    n.line_en := nullif(btrim(p_fields ->> 'line_en'), '');
    n.line_hi := nullif(btrim(p_fields ->> 'line_hi'), '');
    n.kind := p_fields ->> 'kind';
    n.code := case when p_fields ->> 'kind' = 'code' then nullif(upper(btrim(p_fields ->> 'code')), '') end;
    n.amount_paise := (p_fields ->> 'amount_paise')::integer;
    n.percent_bps := (p_fields ->> 'percent')::integer * 100;
    n.max_discount_paise := (p_fields ->> 'max_discount_paise')::integer;
    n.starts_at := (p_fields ->> 'starts_at')::timestamptz;
    n.ends_at := (p_fields ->> 'ends_at')::timestamptz;
    n.min_fee_paise := coalesce((p_fields ->> 'min_fee_paise')::integer, 0);
    n.first_visit_only := coalesce((p_fields ->> 'first_visit_only')::boolean, false);
    n.max_uses := (p_fields ->> 'max_uses')::integer;
    n.max_uses_per_account := (p_fields ->> 'max_uses_per_account')::integer;
    n.budget_paise := (p_fields ->> 'budget_paise')::bigint;
    n.clinic_budget_paise := (p_fields ->> 'clinic_budget_paise')::bigint;
    n.on_site := coalesce((p_fields ->> 'on_site')::boolean, false);
  exception when others then
    raise exception 'invalid_input' using errcode = 'P0001';
  end;
  n.clinics := public.offer_partner_ids(p_fields -> 'clinics', 'clinic', 'clinics');
  n.doctors := public.offer_partner_ids(p_fields -> 'doctors', 'independent_doctor', 'doctors');
  n.specialities := public.offer_words(p_fields -> 'specialities', 'specialities');
  n.cities := public.offer_words(p_fields -> 'cities', 'cities');
  v_bad := case
    when coalesce(char_length(n.name), 0) not between 3 and 80 then 'name'
    when coalesce(char_length(n.title_en), 0) not between 3 and 60 then 'title_en'
    when coalesce(char_length(n.title_hi), 0) not between 3 and 60 then 'title_hi'
    when char_length(n.line_en) not between 3 and 160 then 'line_en'
    when char_length(n.line_hi) not between 3 and 160 then 'line_hi'
    when n.kind is null or n.kind not in ('code', 'automatic') then 'kind'
    when n.code !~ '^[A-Z0-9]{4,20}$' then 'code'
    when (n.amount_paise is null) = (n.percent_bps is null) then 'amount_paise'
    when n.amount_paise <= 0 or n.amount_paise % 100 <> 0 then 'amount_paise'
    when n.percent_bps not between 100 and 10000 then 'percent'
    when n.percent_bps is not null and (n.max_discount_paise is null or n.max_discount_paise <= 0 or n.max_discount_paise % 100 <> 0) then 'max_discount_paise'
    when n.amount_paise is not null and n.max_discount_paise is not null then 'max_discount_paise'
    when n.starts_at is null then 'starts_at'
    when n.ends_at is null or n.ends_at <= n.starts_at or n.ends_at > n.starts_at + interval '1 year' then 'ends_at'
    when n.min_fee_paise < 0 then 'min_fee_paise'
    when n.max_uses is null or n.max_uses not between 1 and 100000 then 'max_uses'
    when n.max_uses_per_account is null or n.max_uses_per_account not between 1 and 100 then 'max_uses_per_account'
    when n.budget_paise is null or n.budget_paise not between 100 and 1000000000 then 'budget_paise'
    when n.clinic_budget_paise is null or n.clinic_budget_paise < 100 or n.clinic_budget_paise > n.budget_paise then 'clinic_budget_paise'
  end;
  if v_bad is not null then
    raise exception 'invalid_field:%', v_bad using errcode = '22023';
  end if;
  if o.id is null then
    for v_try in 1..5 loop
      begin
        insert into public.offers (reference, name, title_en, title_hi, line_en, line_hi, kind, code, amount_paise, percent_bps, max_discount_paise,
          starts_at, ends_at, min_fee_paise, first_visit_only, max_uses, max_uses_per_account, budget_paise, clinic_budget_paise, clinics, doctors,
          specialities, cities, on_site, created_by, edited_by)
        values ('OFR-' || split_part(public.partner_new_reference('shop'), '-', 2), n.name, n.title_en, n.title_hi, n.line_en, n.line_hi, n.kind, n.code,
          n.amount_paise, n.percent_bps, n.max_discount_paise, n.starts_at, n.ends_at, n.min_fee_paise, n.first_visit_only, n.max_uses,
          n.max_uses_per_account, n.budget_paise, n.clinic_budget_paise, n.clinics, n.doctors, n.specialities, n.cities, n.on_site, v_uid, array[v_uid])
        returning * into o;
        exit;
      exception when unique_violation then
        if v_try = 5 then
          raise exception 'reference_unavailable' using errcode = 'P0001';
        end if;
      end;
    end loop;
    perform public.write_audit(v_uid, 'offer.created', 'offer', o.id);
  else
    update public.offers set name = n.name, title_en = n.title_en, title_hi = n.title_hi, line_en = n.line_en, line_hi = n.line_hi, kind = n.kind,
      code = n.code, amount_paise = n.amount_paise, percent_bps = n.percent_bps, max_discount_paise = n.max_discount_paise, starts_at = n.starts_at,
      ends_at = n.ends_at, min_fee_paise = n.min_fee_paise, first_visit_only = n.first_visit_only, max_uses = n.max_uses,
      max_uses_per_account = n.max_uses_per_account, budget_paise = n.budget_paise, clinic_budget_paise = n.clinic_budget_paise, clinics = n.clinics,
      doctors = n.doctors, specialities = n.specialities, cities = n.cities, on_site = n.on_site,
      edited_by = case when v_uid = any (edited_by) then edited_by else edited_by || v_uid end, version = version + 1, updated_at = clock_timestamp()
    where id = o.id returning * into o;
    perform public.write_audit(v_uid, 'offer.updated', 'offer', o.id);
  end if;
  return jsonb_build_object('id', o.id, 'version', o.version);
end;
$$;

create function public.offer_start_check(p_offer public.offers)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_offer.ends_at <= now() then
    raise exception 'invalid_field:ends_at' using errcode = '22023';
  end if;
  if p_offer.kind = 'code' and p_offer.code is null then
    raise exception 'invalid_field:code' using errcode = '22023';
  end if;
  if p_offer.code is not null and exists (select 1 from public.offers x where x.code = p_offer.code and x.state in ('active', 'paused', 'ended')) then
    raise exception 'code_taken' using errcode = 'P0001';
  end if;
end;
$$;

create function public.offer_needs_second(p_offer public.offers)
returns boolean language sql stable security definer set search_path = '' as $$
  -- This budget plus what every running offer started by one person can still spend (so a big budget cannot be split).
  select p_offer.budget_paise + coalesce((select sum(greatest(x.budget_paise - c.paise, 0))
           from public.offers x cross join lateral public.offer_committed(x.id, null, null) c
           where x.state in ('active', 'paused') and x.approved_by is null and x.ends_at > now()), 0)
         > public.shop_setting('offer_approval_budget_paise', 1000000);
$$;

create function public.admin_submit_offer(p_id uuid, p_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o public.offers;
  v_state text;
begin
  perform public.staff_require('offers.manage');
  perform pg_advisory_xact_lock(hashtextextended('offer_start', 0));  -- two starts at once cannot both fit under the limit
  o := public.offer_lock(p_id);
  if o.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if o.version is distinct from p_version or o.state <> 'draft' then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  perform public.offer_start_check(o);
  v_state := case when public.offer_needs_second(o) then 'waiting' else 'active' end;
  update public.offers set state = v_state, submitted_by = v_uid, reject_reason = null, version = version + 1, updated_at = clock_timestamp(),
    activated_at = case when v_state = 'active' then clock_timestamp() end where id = o.id;
  perform public.write_audit(v_uid, case v_state when 'active' then 'offer.activated' else 'offer.submitted' end, 'offer', o.id);
  return jsonb_build_object('state', v_state);
end;
$$;

create function public.admin_decide_offer(p_id uuid, p_version integer, p_decision text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o public.offers;
begin
  perform public.staff_require('offers.manage');
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('offer_start', 0));
  o := public.offer_lock(p_id);
  if o.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if o.version is distinct from p_version or o.state <> 'waiting' then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  if v_uid = any (o.edited_by || o.created_by || o.submitted_by) then
    raise exception 'second_person' using errcode = 'P0001';
  end if;
  if p_decision = 'approve' then
    perform public.offer_start_check(o);
    update public.offers set state = 'active', approved_by = v_uid, activated_at = clock_timestamp(), version = version + 1, updated_at = clock_timestamp()
    where id = o.id;
    perform public.write_audit(v_uid, 'offer.approved', 'offer', o.id);
  else
    if not public.staff_reason_ok(p_reason) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    update public.offers set state = 'draft', reject_reason = btrim(p_reason), version = version + 1, updated_at = clock_timestamp() where id = o.id;
    perform public.write_audit(v_uid, 'offer.rejected', 'offer', o.id);
  end if;
end;
$$;

create function public.admin_set_offer_state(p_id uuid, p_version integer, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o public.offers;
  v_to text := case p_action when 'withdraw' then 'draft' when 'pause' then 'paused' when 'resume' then 'active' when 'end' then 'ended' when 'discard' then 'discarded' end;
begin
  perform public.staff_require('offers.manage');
  if v_to is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  o := public.offer_lock(p_id);
  if o.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if o.version is distinct from p_version
     or not (case p_action when 'withdraw' then o.state = 'waiting' when 'pause' then o.state = 'active' when 'resume' then o.state = 'paused'
                           when 'end' then o.state in ('active', 'paused') else o.state = 'draft' end) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  update public.offers set state = v_to, ended_at = case when v_to = 'ended' then clock_timestamp() end, version = version + 1, updated_at = clock_timestamp()
  where id = o.id;
  perform public.write_audit(v_uid, 'offer.' || case p_action when 'withdraw' then 'withdrawn' when 'pause' then 'paused' when 'resume' then 'resumed'
    when 'end' then 'ended' else 'discarded' end, 'offer', o.id);
end;
$$;

create function public.admin_copy_offer(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  o public.offers;
  v_id uuid;
begin
  perform public.staff_require('offers.manage');
  select * into o from public.offers where id = p_id;
  if o.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into public.offers (reference, name, title_en, title_hi, line_en, line_hi, kind, amount_paise, percent_bps, max_discount_paise, starts_at, ends_at,
    min_fee_paise, first_visit_only, max_uses, max_uses_per_account, budget_paise, clinic_budget_paise, clinics, doctors, specialities, cities, on_site,
    created_by, edited_by)
  values ('OFR-' || split_part(public.partner_new_reference('shop'), '-', 2), o.name, o.title_en, o.title_hi, o.line_en, o.line_hi, o.kind,
    o.amount_paise, o.percent_bps, o.max_discount_paise, o.starts_at, o.ends_at, o.min_fee_paise, o.first_visit_only, o.max_uses, o.max_uses_per_account,
    o.budget_paise, o.clinic_budget_paise, o.clinics, o.doctors, o.specialities, o.cities, o.on_site, v_uid, array[v_uid])
  returning id into v_id;
  perform public.write_audit(v_uid, 'offer.created', 'offer', v_id);
  return jsonb_build_object('id', v_id);
end;
$$;

create function public.admin_set_offers_open(p_open boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.staff_require('offers.manage');
  if p_open is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.app_settings set int_value = case when p_open then 1 else 0 end where key = 'offers_open';
  perform public.write_audit((select auth.uid()), 'staff.setting_changed', 'staff_member', (select auth.uid()),
    jsonb_build_object('fields', jsonb_build_array('offers_open'), 'to', case when p_open then 'on' else 'off' end));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The clinic takes part by choice (owner only)
-- ---------------------------------------------------------------------------------------------
create function public.set_clinic_offers(p_workspace uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner']);
  if p_on is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_clinic.id);
  if coalesce((select accepts_offers from public.clinic_profiles where partner_id = v_clinic.id), false) = p_on then
    return;
  end if;
  insert into public.clinic_profiles (partner_id, accepts_offers) values (v_clinic.id, p_on)
  on conflict (partner_id) do update set accepts_offers = excluded.accepts_offers;
  perform public.write_audit((select auth.uid()), case when p_on then 'clinic_profile.offers_accepted' else 'clinic_profile.offers_declined' end,
    'partner', v_clinic.id, jsonb_build_object('side', 'clinic'));
end;
$$;
comment on function public.set_clinic_offers(uuid, boolean) is 'OF1: the clinic owner accepts or stops HCQ-funded offers. Visits already booked keep their price.';

-- A new owner decides for themselves.
create function public.clinic_offers_owner_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.clinic_profiles c set accepts_offers = false from public.partners p
  where p.application_id = new.id and c.partner_id = p.id and c.accepts_offers and not public.clinic_closed(p.id);
  return null;
end;
$$;
create trigger clinic_offers_owner_reset after update of owner_user_id on public.partner_applications
  for each row when (old.owner_user_id is distinct from new.owner_user_id) execute function public.clinic_offers_owner_reset();

-- ---------------------------------------------------------------------------------------------
-- Public reads (web server only)
-- ---------------------------------------------------------------------------------------------
create function public.directory_offers(p_doctor_reference text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  -- Offers marked for the site that somebody can still use; for one doctor, with the clinics where they apply.
  select coalesce(jsonb_agg(z.j order by z.ends_at, z.reference), '[]'::jsonb) from (
    select o.ends_at, o.reference, public.offer_public_json(o) || case when p_doctor_reference is null then '{}'::jsonb
             else jsonb_build_object('clinics', p.refs) end as j
    from public.offers o
    cross join lateral public.offer_committed(o.id, null, null) c
    cross join lateral (
      select jsonb_agg(distinct cp.reference) as refs, count(*) as n from public.clinic_doctor_links l
      join public.partners cp on cp.id = l.clinic_id join public.partners dp on dp.id = l.doctor_id
      where l.state = 'active' and (p_doctor_reference is null or dp.reference = p_doctor_reference)
        and public.offer_place_ok(o, l)
        and public.offer_discount(o, public.directory_public_fee(l.doctor_id, l.id)) > 0
        and public.directory_public_fee(l.doctor_id, l.id) >= o.min_fee_paise
        and public.appointment_bookable(l.id)) p
    where o.on_site and public.offer_running(o) and c.uses < o.max_uses and c.paise + 100 <= o.budget_paise and p.n > 0
    order by o.ends_at, o.reference limit 12) z;
$$;
comment on function public.directory_offers(text) is 'OF1: the web server reads live offers marked for the site, everywhere or for one doctor. No counts, no budgets.';

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'offer\_%' or p.proname like 'offers\_%' or p.proname like '%offer' or p.proname like '%offers' or p.proname like 'admin\_%offer%'
         or p.proname in ('visit_money_append_only', 'clinic_offers_owner_reset', 'directory_offers')) loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
grant execute on function public.admin_offers(text, integer), public.admin_offer(uuid), public.admin_save_offer(uuid, integer, jsonb),
  public.admin_submit_offer(uuid, integer), public.admin_decide_offer(uuid, integer, text, text), public.admin_set_offer_state(uuid, integer, text),
  public.admin_copy_offer(uuid), public.admin_set_offers_open(boolean), public.set_clinic_offers(uuid, boolean) to authenticated;
grant execute on function public.directory_offers(text) to service_role;
