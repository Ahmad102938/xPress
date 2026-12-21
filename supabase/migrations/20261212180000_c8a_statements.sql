-- C8a weekly statements for visits paid at the clinic (docs/specs/clinic-c8a-weekly-statements.md §6 is the build
-- contract). One statement per clinic, week and collection; frozen at issue; settled once with a bank reference.
-- A report, not the double-entry ledger (C8b posts ledger rows from issued statements). No patient data.
-- Replaced: audit_metadata_visible (20261212110000), admin_audit_page (20261212120000).
-- Rollback: drop the two tables, the guard trigger and the new functions; restore the replaced bodies.

insert into public.app_settings (key, int_value, is_public) values
  ('platform_fee_bps', 1000, false),
  ('settlement_close_days', 8, false)
on conflict (key) do nothing;

create table public.settlement_statements (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete restrict,
  week_start date not null check (extract(isodow from week_start) = 1),
  collection text not null default 'clinic' check (collection in ('clinic')),
  visits integer not null check (visits >= 0),
  unmarked integer not null check (unmarked >= 0),
  no_shows integer not null check (no_shows >= 0),
  fees_paise bigint not null check (fees_paise >= 0),
  fee_bps integer not null check (fee_bps between 0 and 10000),
  platform_fee_paise bigint not null check (platform_fee_paise >= 0),
  amount_due_paise bigint not null check (amount_due_paise >= 0),
  due_to text not null check (due_to in ('hcq', 'partner')),
  status text not null default 'issued' check (status in ('issued', 'settled')),
  issued_by uuid not null references public.staff_members (user_id) on delete restrict,
  issued_at timestamptz not null default clock_timestamp(),
  settled_by uuid references public.staff_members (user_id) on delete restrict,
  settled_at timestamptz,
  settled_on date,
  bank_reference text check (bank_reference is null or bank_reference ~ '^[A-Za-z0-9 /-]{2,40}$'),
  unique (partner_id, week_start, collection),
  check ((status = 'settled') = (settled_at is not null) and (settled_at is null) = (settled_on is null)
         and (settled_at is null) = (bank_reference is null) and (settled_at is null) = (settled_by is null))
);
comment on table public.settlement_statements is 'C8a: a weekly statement per clinic (collection clinic: the clinic collected the fees, so the platform fee is due to HCQ). Frozen at issue; settled once. No patient data. No API role has any privilege.';
create index settlement_statements_week_idx on public.settlement_statements (week_start, partner_id);
alter table public.settlement_statements enable row level security;
revoke all on public.settlement_statements from public, anon, authenticated, service_role;
create policy settlement_statements_no_direct_read on public.settlement_statements for select to authenticated using (false);

create table public.settlement_items (
  statement_id uuid not null references public.settlement_statements (id) on delete restrict,
  appointment_id uuid not null unique references public.appointments (id) on delete restrict,
  fee_paise bigint not null check (fee_paise > 0),
  primary key (statement_id, appointment_id)
);
comment on table public.settlement_items is 'C8a: the completed visits a statement counted (fee snapshot). A visit is counted once. No API role has any privilege.';
alter table public.settlement_items enable row level security;
revoke all on public.settlement_items from public, anon, authenticated, service_role;
create policy settlement_items_no_direct_read on public.settlement_items for select to authenticated using (false);

create function public.settlement_statements_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.partner_id, new.week_start, new.collection, new.visits, new.unmarked, new.no_shows, new.fees_paise, new.fee_bps,
      new.platform_fee_paise, new.amount_due_paise, new.due_to, new.issued_by, new.issued_at)
     is distinct from (old.id, old.partner_id, old.week_start, old.collection, old.visits, old.unmarked, old.no_shows, old.fees_paise,
      old.fee_bps, old.platform_fee_paise, old.amount_due_paise, old.due_to, old.issued_by, old.issued_at)
     or old.status <> 'issued' then
    raise exception 'invalid_field:status' using errcode = '22023';  -- frozen at issue; settled once
  end if;
  return new;
end;
$$;
revoke execute on function public.settlement_statements_guard() from public, anon, authenticated, service_role;
create trigger settlement_statements_guard before update on public.settlement_statements
  for each row execute function public.settlement_statements_guard();
create trigger settlement_statements_no_delete before delete on public.settlement_statements
  for each row execute function public.reject_mutation();
create trigger settlement_items_no_change before update or delete on public.settlement_items
  for each row execute function public.reject_mutation();

-- A counted visit keeps its status (the statement is frozen).
create function public.appointments_settled_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and exists (select 1 from public.settlement_items i where i.appointment_id = old.id) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.appointments_settled_guard() from public, anon, authenticated, service_role;
create trigger appointments_settled_guard before update of status on public.appointments
  for each row execute function public.appointments_settled_guard();

-- ---------------------------------------------------------------------------------------------
-- Internal
-- ---------------------------------------------------------------------------------------------
create function public.settlement_week_range(p_week_start date)
returns tstzrange
language sql
immutable
set search_path = ''
as $$
  select tstzrange((p_week_start::timestamp) at time zone 'Asia/Kolkata', ((p_week_start + 7)::timestamp) at time zone 'Asia/Kolkata', '[)');
$$;

create function public.settlement_check_week(p_week_start date)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 or p_week_start + 7 > public.ist_today() then
    raise exception 'invalid_field:week_start' using errcode = '22023';
  end if;
end;
$$;

create function public.settlement_can_issue(p_week_start date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select now() >= ((p_week_start + 7 + greatest(public.shop_setting('settlement_close_days', 8), 8))::timestamp) at time zone 'Asia/Kolkata';
$$;

-- Computed per-clinic figures for a week (pay-at-clinic visits only).
create function public.settlement_compute(p_week_start date)
returns table (partner_id uuid, visits integer, unmarked integer, no_shows integer, fees_paise bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select a.clinic_id,
         count(*) filter (where a.status = 'completed')::integer,
         count(*) filter (where a.status in ('confirmed', 'checked_in'))::integer,
         count(*) filter (where a.status = 'no_show')::integer,
         coalesce(sum(a.fee_paise) filter (where a.status = 'completed'), 0)::bigint
  from public.appointments a
  where a.payment_mode = 'pay_at_clinic' and a.status <> 'cancelled'
    and a.starts_at <@ public.settlement_week_range(p_week_start)
  group by a.clinic_id;
$$;

create function public.settlement_fee(p_fees bigint, p_bps integer)
returns bigint
language sql
immutable
set search_path = ''
as $$ select (p_fees * p_bps + 5000) / 10000 $$;

revoke execute on function public.settlement_week_range(date) from public, anon, authenticated, service_role;
revoke execute on function public.settlement_check_week(date) from public, anon, authenticated, service_role;
revoke execute on function public.settlement_can_issue(date) from public, anon, authenticated, service_role;
revoke execute on function public.settlement_compute(date) from public, anon, authenticated, service_role;
revoke execute on function public.settlement_fee(bigint, integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Staff (settings.manage)
-- ---------------------------------------------------------------------------------------------
create function public.admin_settlement_week(p_week_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bps integer := least(greatest(public.shop_setting('platform_fee_bps', 1000), 0), 10000);
begin
  perform public.staff_require('settings.manage');
  perform public.settlement_check_week(p_week_start);
  return jsonb_build_object('week_start', p_week_start, 'can_issue', public.settlement_can_issue(p_week_start), 'fee_bps', v_bps,
    'rows', coalesce((select jsonb_agg(r.j order by r.name, r.reference) from (
      select cp.reference, public.partner_listing_name(cp.application_id) as name, jsonb_build_object(
        'clinic', jsonb_build_object('id', cp.id, 'reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
        'visits', coalesce(s.visits, c.visits), 'unmarked', coalesce(s.unmarked, c.unmarked), 'no_shows', coalesce(s.no_shows, c.no_shows),
        'fees_paise', coalesce(s.fees_paise, c.fees_paise),
        'fee_bps', coalesce(s.fee_bps, v_bps),
        'platform_fee_paise', coalesce(s.platform_fee_paise, public.settlement_fee(c.fees_paise, v_bps)),
        'amount_due_paise', coalesce(s.amount_due_paise, public.settlement_fee(c.fees_paise, v_bps)),
        'statement', case when s.id is null then null else jsonb_build_object('id', s.id, 'status', s.status,
          'settled_on', s.settled_on, 'bank_reference', s.bank_reference) end) as j
      from (select coalesce(x.partner_id, y.partner_id) as partner_id from public.settlement_compute(p_week_start) x
            full join (select partner_id from public.settlement_statements where week_start = p_week_start and collection = 'clinic') y
              on y.partner_id = x.partner_id) k
      join public.partners cp on cp.id = k.partner_id
      left join public.settlement_compute(p_week_start) c on c.partner_id = k.partner_id
      left join public.settlement_statements s on s.partner_id = k.partner_id and s.week_start = p_week_start and s.collection = 'clinic'
    ) r), '[]'::jsonb));
end;
$$;
comment on function public.admin_settlement_week(date) is 'C8a: settings.manage: one finished week per clinic: frozen statement figures, or computed figures for clinics without one.';

create function public.admin_issue_settlements(p_week_start date, p_expected_fee_bps integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_bps integer := least(greatest(public.shop_setting('platform_fee_bps', 1000), 0), 10000);
  v_row record;
  v_id uuid;
  v_n integer := 0;
  v_fee bigint;
begin
  perform public.staff_require('settings.manage');
  perform public.settlement_check_week(p_week_start);
  if not public.settlement_can_issue(p_week_start) then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if p_expected_fee_bps is distinct from v_bps then
    raise exception 'fee_changed' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('settlement_week:' || p_week_start::text, 0));
  for v_row in select * from public.settlement_compute(p_week_start) loop
    v_fee := public.settlement_fee(v_row.fees_paise, v_bps);
    insert into public.settlement_statements (partner_id, week_start, collection, visits, unmarked, no_shows, fees_paise, fee_bps,
      platform_fee_paise, amount_due_paise, due_to, issued_by)
    values (v_row.partner_id, p_week_start, 'clinic', v_row.visits, v_row.unmarked, v_row.no_shows, v_row.fees_paise, v_bps,
      v_fee, v_fee, 'hcq', v_uid)
    on conflict (partner_id, week_start, collection) do nothing
    returning id into v_id;
    if v_id is not null then
      insert into public.settlement_items (statement_id, appointment_id, fee_paise)
      select v_id, a.id, a.fee_paise from public.appointments a
      where a.clinic_id = v_row.partner_id and a.payment_mode = 'pay_at_clinic' and a.status = 'completed'
        and a.starts_at <@ public.settlement_week_range(p_week_start);
      perform public.write_audit(v_uid, 'settlement.issued', 'settlement_statement', v_id,
        jsonb_build_object('week_start', p_week_start, 'fee_bps', v_bps));
      v_n := v_n + 1;
    end if;
    v_id := null;
  end loop;
  return jsonb_build_object('issued', v_n, 'fee_bps', v_bps);
end;
$$;
comment on function public.admin_issue_settlements(date, integer) is 'C8a: settings.manage issues the week''s statements (once per clinic) after the completion window closed, at the platform fee rate the caller saw.';

create function public.admin_settle_statement(p_id uuid, p_settled_on date, p_reference text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v public.settlement_statements%rowtype;
  v_ref text := btrim(coalesce(p_reference, ''));
begin
  perform public.staff_require('settings.manage');
  select * into v from public.settlement_statements where id = p_id for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status <> 'issued' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if p_settled_on is null or p_settled_on > public.ist_today() or p_settled_on < (v.issued_at at time zone 'Asia/Kolkata')::date then
    raise exception 'invalid_field:settled_on' using errcode = '22023';
  end if;
  if v_ref !~ '^[A-Za-z0-9 /-]{2,40}$' then
    raise exception 'invalid_field:reference' using errcode = '22023';
  end if;
  update public.settlement_statements set status = 'settled', settled_by = v_uid, settled_at = clock_timestamp(),
    settled_on = p_settled_on, bank_reference = v_ref where id = p_id;
  perform public.write_audit(v_uid, 'settlement.settled', 'settlement_statement', p_id,
    jsonb_build_object('week_start', v.week_start, 'fee_bps', v.fee_bps));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Partner
-- ---------------------------------------------------------------------------------------------
create function public.settlement_statement_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'week_start', s.week_start, 'visits', s.visits, 'unmarked', s.unmarked, 'no_shows', s.no_shows,
    'fees_paise', s.fees_paise, 'fee_bps', s.fee_bps, 'platform_fee_paise', s.platform_fee_paise, 'amount_due_paise', s.amount_due_paise,
    'due_to', s.due_to, 'status', s.status, 'settled_on', s.settled_on, 'bank_reference', s.bank_reference)
  from public.settlement_statements s where s.id = p_id;
$$;
revoke execute on function public.settlement_statement_json(uuid) from public, anon, authenticated, service_role;

create function public.my_clinic_statements(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  return coalesce((select jsonb_agg(public.settlement_statement_json(s.id) order by s.week_start desc)
                   from (select id, week_start from public.settlement_statements where partner_id = v_clinic.id
                         order by week_start desc limit 26) s), '[]'::jsonb);
end;
$$;

create function public.my_clinic_statement(p_workspace uuid, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if not exists (select 1 from public.settlement_statements where id = p_id and partner_id = v_clinic.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return public.settlement_statement_json(p_id) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object('reference', a.reference, 'starts_at', a.starts_at,
             'doctor', public.partner_listing_name(dp.application_id), 'fee_paise', i.fee_paise) order by a.starts_at)
    from public.settlement_items i join public.appointments a on a.id = i.appointment_id
    join public.partners dp on dp.id = a.doctor_id where i.statement_id = p_id), '[]'::jsonb));
end;
$$;

create function public.my_doctor_earnings(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  return coalesce((select jsonb_agg(jsonb_build_object('week_start', w.week_start, 'clinic', public.partner_listing_name(cp.application_id),
             'visits', w.visits, 'fees_paise', w.fees) order by w.week_start desc, public.partner_listing_name(cp.application_id))
    from (select (date_trunc('week', a.starts_at at time zone 'Asia/Kolkata'))::date as week_start, a.clinic_id,
                 count(*)::integer as visits, sum(a.fee_paise)::bigint as fees
          from public.appointments a
          where a.doctor_id = v_p.id and a.status = 'completed'
            and a.starts_at >= ((date_trunc('week', now() at time zone 'Asia/Kolkata') - interval '11 weeks')::timestamp) at time zone 'Asia/Kolkata'
          group by 1, 2) w
    join public.partners cp on cp.id = w.clinic_id), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Audit viewer (replaced)
-- ---------------------------------------------------------------------------------------------
create or replace function public.audit_metadata_visible(p_metadata jsonb)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(
    e.key,
    case when e.key = any (array[
      'roles', 'role', 'via',
      'from', 'to', 'round', 'items', 'withdrawn', 'fields',
      'doc_type', 'replaced',
      'request_id',
      'side',  -- C4
      'week_start', 'fee_bps'  -- C8a
    ]) then e.value else 'null'::jsonb end
  ), '{}'::jsonb)
  from jsonb_each(coalesce(p_metadata, '{}'::jsonb)) e;
$$;

create or replace function public.admin_audit_page(
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50,
  p_action text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  id uuid, created_at timestamptz, actor_id uuid, action text, subject_type text,
  subject_id uuid, metadata jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform public.staff_require('audit.read');
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_action is not null and (
       p_action !~ '^[a-z_]+\.[a-z_]+$'
    or not (p_action like 'staff.%' or p_action like 'partner\_application.%' or p_action like 'partner\_document.%'
            or p_action like 'shop.%' or p_action like 'shop\_change.%' or p_action like 'shop\_file.%'
            or p_action like 'listing.%'  -- L1
            or p_action like 'clinic\_team.%' or p_action like 'clinic\_profile.%'  -- C2a
            or p_action like 'doctor\_profile.%'  -- C3a
            or p_action like 'clinic\_link.%'  -- C4
            or p_action like 'doctor\_schedule.%'  -- C5a
            or p_action like 'settlement.%')  -- C8a
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%'
           or l.action like 'listing.%'  -- L1
           or l.action like 'clinic\_team.%' or l.action like 'clinic\_profile.%'  -- C2a
           or l.action like 'doctor\_profile.%'  -- C3a
           or l.action like 'clinic\_link.%'  -- C4
           or l.action like 'doctor\_schedule.%'  -- C5a
           or l.action like 'settlement.%')  -- C8a
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.admin_settlement_week(date) from public, anon, authenticated, service_role;
revoke execute on function public.admin_issue_settlements(date, integer) from public, anon, authenticated, service_role;
revoke execute on function public.admin_settle_statement(uuid, date, text) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_statements(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_clinic_statement(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.my_doctor_earnings(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_settlement_week(date) to authenticated;
grant execute on function public.admin_issue_settlements(date, integer) to authenticated;
grant execute on function public.admin_settle_statement(uuid, date, text) to authenticated;
grant execute on function public.my_clinic_statements(uuid) to authenticated;
grant execute on function public.my_clinic_statement(uuid, uuid) to authenticated;
grant execute on function public.my_doctor_earnings(uuid) to authenticated;
