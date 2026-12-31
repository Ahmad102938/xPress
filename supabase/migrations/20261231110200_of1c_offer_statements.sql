-- OF1c (docs/specs/offers-of1-discounts.md §6, §10.1): HCQ repays offers with the weekly statement. The platform fee stays on the
-- full fee; amount due = platform fee - offers - adjustments; below zero HCQ owes the clinic, and paying it takes two people.
-- Replaced bodies: settlement_statements_guard, settlement_statement_json, my_clinic_statement, settlement_compute (new columns),
-- admin_settlement_week, admin_issue_settlements, admin_settle_statement. Rollback: restore those bodies; keep the columns.

alter table public.settlement_statements
  add column offers_paise bigint not null default 0 check (offers_paise >= 0),
  add column unmarked_offers_paise bigint not null default 0 check (unmarked_offers_paise >= 0),
  add column adjustments_paise bigint not null default 0,
  add column payout_recorded_by uuid references public.staff_members (user_id) on delete restrict,
  add column payout_on date,
  add column payout_reference text check (payout_reference ~ '^[A-Za-z0-9 /-]{2,40}$'),
  add constraint settlement_statements_payout_check
    check ((payout_recorded_by is null) = (payout_on is null) and (payout_on is null) = (payout_reference is null)),
  add constraint settlement_statements_two_people_check
    check (due_to <> 'partner' or status <> 'settled' or (payout_recorded_by is not null and payout_recorded_by <> settled_by));
comment on column public.settlement_statements.adjustments_paise is 'OF1: corrections of earlier statements; positive in the clinic''s favour.';
comment on column public.settlement_statements.payout_recorded_by is 'OF1: who recorded HCQ''s payment to the clinic. Another person confirms it (settled_by).';

alter table public.settlement_items add column offer_paise bigint not null default 0 check (offer_paise >= 0 and offer_paise < fee_paise);

create table public.settlement_exclusions (
  appointment_id uuid primary key references public.appointments (id) on delete restrict,
  reason text not null check (char_length(reason) between 10 and 500),
  created_by uuid not null references public.staff_members (user_id) on delete restrict,
  created_at timestamptz not null default clock_timestamp()
);
comment on table public.settlement_exclusions is 'OF1: offer visits HCQ does not repay, with the reason the clinic sees. Decided before the statement is issued. No API role has any privilege.';
create table public.settlement_adjustments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete restrict,
  partner_id uuid not null references public.partners (id) on delete restrict,
  after_week date not null,
  amount_paise bigint not null check (amount_paise <> 0),
  reason text not null check (char_length(reason) between 10 and 500),
  created_by uuid not null references public.staff_members (user_id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  statement_id uuid references public.settlement_statements (id) on delete restrict
);
comment on table public.settlement_adjustments is 'OF1: a correction after a statement was issued; positive in the clinic''s favour. Never changed; statement_id is set once, by the next statement issued. No API role has any privilege.';
create index settlement_adjustments_open_idx on public.settlement_adjustments (partner_id) where statement_id is null;
create index settlement_adjustments_visit_idx on public.settlement_adjustments (appointment_id);
create index settlement_adjustments_statement_idx on public.settlement_adjustments (statement_id);
alter table public.settlement_exclusions enable row level security;
alter table public.settlement_adjustments enable row level security;
revoke all on public.settlement_exclusions, public.settlement_adjustments from public, anon, authenticated, service_role;
create policy settlement_exclusions_no_direct_read on public.settlement_exclusions for select to authenticated using (false);
create policy settlement_adjustments_no_direct_read on public.settlement_adjustments for select to authenticated using (false);
create trigger settlement_exclusions_no_change before update or delete on public.settlement_exclusions
  for each row execute function public.reject_mutation();
create function public.settlement_adjustments_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.statement_id is not null or new.statement_id is null
     or (to_jsonb(new) - 'statement_id') is distinct from (to_jsonb(old) - 'statement_id') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger settlement_adjustments_guard before update or delete on public.settlement_adjustments
  for each row execute function public.settlement_adjustments_guard();

CREATE OR REPLACE FUNCTION public.settlement_statements_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (new.id, new.partner_id, new.week_start, new.collection, new.visits, new.unmarked, new.no_shows, new.fees_paise, new.fee_bps,
      new.platform_fee_paise, new.amount_due_paise, new.due_to, new.issued_by, new.issued_at,
      new.offers_paise, new.unmarked_offers_paise, new.adjustments_paise)
     is distinct from (old.id, old.partner_id, old.week_start, old.collection, old.visits, old.unmarked, old.no_shows, old.fees_paise,
      old.fee_bps, old.platform_fee_paise, old.amount_due_paise, old.due_to, old.issued_by, old.issued_at,
      old.offers_paise, old.unmarked_offers_paise, old.adjustments_paise)
     or old.status <> 'issued' then
    raise exception 'invalid_field:status' using errcode = '22023';  -- frozen at issue; settled once
  end if;
  return new;
end;
$function$;


CREATE OR REPLACE FUNCTION public.settlement_statement_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', s.id, 'week_start', s.week_start, 'visits', s.visits, 'unmarked', s.unmarked, 'no_shows', s.no_shows,
    'fees_paise', s.fees_paise, 'fee_bps', s.fee_bps, 'platform_fee_paise', s.platform_fee_paise, 'amount_due_paise', s.amount_due_paise,
    'offers_paise', s.offers_paise, 'unmarked_offers_paise', s.unmarked_offers_paise, 'adjustments_paise', s.adjustments_paise,  -- OF1
    'due_to', s.due_to, 'status', s.status, 'settled_on', s.settled_on, 'bank_reference', s.bank_reference)
  from public.settlement_statements s where s.id = p_id;
$function$;


CREATE OR REPLACE FUNCTION public.my_clinic_statement(p_workspace uuid, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin']);
  if not exists (select 1 from public.settlement_statements where id = p_id and partner_id = v_clinic.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return public.settlement_statement_json(p_id) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object('reference', a.reference, 'starts_at', a.starts_at,
             'doctor', public.partner_listing_name(dp.application_id), 'fee_paise', i.fee_paise,
             'offer_paise', i.offer_paise, 'offer_excluded', x.reason) order by a.starts_at)
    from public.settlement_items i join public.appointments a on a.id = i.appointment_id
    join public.partners dp on dp.id = a.doctor_id 
    left join public.settlement_exclusions x on x.appointment_id = i.appointment_id
    where i.statement_id = p_id), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('reference', a.reference, 'amount_paise', d.amount_paise, 'reason', d.reason)
                                              order by d.created_at, d.id)
      from public.settlement_adjustments d join public.appointments a on a.id = d.appointment_id where d.statement_id = p_id), '[]'::jsonb));
end;
$function$;


drop function public.settlement_compute(date);
create function public.settlement_compute(p_week_start date)
returns table (partner_id uuid, visits integer, unmarked integer, no_shows integer, fees_paise bigint,
  offers_paise bigint, unmarked_offers_paise bigint, adjustments_paise bigint)
language sql stable security definer set search_path = '' as $$
  with v as (
    select a.clinic_id, count(*) filter (where a.status = 'completed')::integer as visits,
           count(*) filter (where a.status in ('confirmed', 'checked_in'))::integer as unmarked,
           count(*) filter (where a.status = 'no_show')::integer as no_shows,
           coalesce(sum(a.fee_paise) filter (where a.status = 'completed'), 0)::bigint as fees,
           coalesce(sum(u.discount_paise) filter (where a.status = 'completed' and x.appointment_id is null), 0)::bigint as offers,
           coalesce(sum(u.discount_paise) filter (where a.status in ('confirmed', 'checked_in')), 0)::bigint as unmarked_offers
    from public.appointments a left join public.offer_uses u on u.appointment_id = a.id
    left join public.settlement_exclusions x on x.appointment_id = a.id
    where a.payment_mode = 'pay_at_clinic' and a.status <> 'cancelled' and a.starts_at <@ public.settlement_week_range(p_week_start)
    group by a.clinic_id),
  d as (select x.partner_id, sum(x.amount_paise)::bigint as paise from public.settlement_adjustments x
        where x.statement_id is null and x.after_week < p_week_start group by x.partner_id)
  select coalesce(v.clinic_id, d.partner_id), coalesce(v.visits, 0), coalesce(v.unmarked, 0), coalesce(v.no_shows, 0), coalesce(v.fees, 0),
         coalesce(v.offers, 0), coalesce(v.unmarked_offers, 0), coalesce(d.paise, 0)
  from v full join d on d.partner_id = v.clinic_id;
$$;

create or replace function public.admin_settlement_week(p_week_start date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_bps integer := least(greatest(public.shop_setting('platform_fee_bps', 1000), 0), 10000);
  v_uid uuid := (select auth.uid());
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
        'offers_paise', coalesce(s.offers_paise, c.offers_paise),  -- OF1
        'unmarked_offers_paise', coalesce(s.unmarked_offers_paise, c.unmarked_offers_paise),
        'adjustments_paise', coalesce(s.adjustments_paise, c.adjustments_paise),
        'amount_due_paise', coalesce(s.amount_due_paise, abs(n.net)),
        'due_to', coalesce(s.due_to, case when n.net < 0 then 'partner' else 'hcq' end),
        'statement', case when s.id is null then null else jsonb_build_object('id', s.id, 'status', s.status,
          'settled_on', s.settled_on, 'bank_reference', s.bank_reference,
          'payout', case when s.payout_recorded_by is not null then jsonb_build_object('on', s.payout_on, 'reference', s.payout_reference,
            'by', (select m.display_name from public.staff_members m where m.user_id = s.payout_recorded_by),
            'can_confirm', s.status = 'issued' and s.payout_recorded_by <> v_uid) end) end) as j
      from (select coalesce(x.partner_id, y.partner_id) as partner_id from public.settlement_compute(p_week_start) x
            full join (select partner_id from public.settlement_statements where week_start = p_week_start and collection = 'clinic') y
              on y.partner_id = x.partner_id) k
      join public.partners cp on cp.id = k.partner_id
      left join public.settlement_compute(p_week_start) c on c.partner_id = k.partner_id
      left join public.settlement_statements s on s.partner_id = k.partner_id and s.week_start = p_week_start and s.collection = 'clinic'
      cross join lateral (select public.settlement_fee(c.fees_paise, v_bps) - c.offers_paise - c.adjustments_paise as net) n
    ) r), '[]'::jsonb));
end;
$$;

create or replace function public.admin_issue_settlements(p_week_start date, p_expected_fee_bps integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_bps integer := least(greatest(public.shop_setting('platform_fee_bps', 1000), 0), 10000);
  v_row record;
  v_id uuid;
  v_n integer := 0;
  v_fee bigint;
  v_net bigint;
begin
  perform public.staff_require('settings.manage');
  perform public.settlement_check_week(p_week_start);
  if not public.settlement_can_issue(p_week_start) then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if p_expected_fee_bps is distinct from v_bps then
    raise exception 'fee_changed' using errcode = 'P0001';
  end if;
  -- OF1: one lock for issuing, exclusions and adjustments, so a correction lands in exactly one statement.
  perform pg_advisory_xact_lock(hashtextextended('settlement_books', 0));
  for v_row in select * from public.settlement_compute(p_week_start) loop
    v_fee := public.settlement_fee(v_row.fees_paise, v_bps);
    v_net := v_fee - v_row.offers_paise - v_row.adjustments_paise;
    insert into public.settlement_statements (partner_id, week_start, collection, visits, unmarked, no_shows, fees_paise, fee_bps,
      platform_fee_paise, offers_paise, unmarked_offers_paise, adjustments_paise, amount_due_paise, due_to, issued_by,
      status, settled_by, settled_at, settled_on, bank_reference)
    values (v_row.partner_id, p_week_start, 'clinic', v_row.visits, v_row.unmarked, v_row.no_shows, v_row.fees_paise, v_bps,
      v_fee, v_row.offers_paise, v_row.unmarked_offers_paise, v_row.adjustments_paise, abs(v_net), case when v_net < 0 then 'partner' else 'hcq' end, v_uid,
      case when v_net = 0 then 'settled' else 'issued' end, case when v_net = 0 then v_uid end,  -- nothing to pay
      case when v_net = 0 then clock_timestamp() end, case when v_net = 0 then public.ist_today() end, case when v_net = 0 then 'NIL' end)
    on conflict (partner_id, week_start, collection) do nothing
    returning id into v_id;
    if v_id is not null then
      insert into public.settlement_items (statement_id, appointment_id, fee_paise, offer_paise)
      select v_id, a.id, a.fee_paise, case when x.appointment_id is null then coalesce(u.discount_paise, 0) else 0 end
      from public.appointments a left join public.offer_uses u on u.appointment_id = a.id
      left join public.settlement_exclusions x on x.appointment_id = a.id
      where a.clinic_id = v_row.partner_id and a.payment_mode = 'pay_at_clinic' and a.status = 'completed'
        and a.starts_at <@ public.settlement_week_range(p_week_start);
      update public.settlement_adjustments set statement_id = v_id
      where partner_id = v_row.partner_id and statement_id is null and after_week < p_week_start;
      perform public.write_audit(v_uid, 'settlement.issued', 'settlement_statement', v_id,
        jsonb_build_object('week_start', p_week_start, 'fee_bps', v_bps));
      v_n := v_n + 1;
    end if;
    v_id := null;
  end loop;
  return jsonb_build_object('issued', v_n, 'fee_bps', v_bps);
end;
$$;

create or replace function public.admin_settle_statement(p_id uuid, p_settled_on date, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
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
  if v.due_to = 'partner' then  -- OF1: HCQ paid the clinic; recorded here, settled when another person confirms
    update public.settlement_statements set payout_recorded_by = v_uid, payout_on = p_settled_on, payout_reference = v_ref where id = p_id;
  else
    update public.settlement_statements set status = 'settled', settled_by = v_uid, settled_at = clock_timestamp(),
      settled_on = p_settled_on, bank_reference = v_ref where id = p_id;
  end if;
  perform public.write_audit(v_uid, case v.due_to when 'partner' then 'settlement.payout_recorded' else 'settlement.settled' end,
    'settlement_statement', p_id, jsonb_build_object('week_start', v.week_start, 'fee_bps', v.fee_bps));
end;
$$;

create function public.admin_confirm_payout(p_id uuid, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v public.settlement_statements%rowtype;
begin
  perform public.staff_require('settings.manage');
  select * into v from public.settlement_statements where id = p_id for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status <> 'issued' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v.payout_recorded_by is null or v.payout_reference is distinct from p_reference then
    raise exception 'stale_request' using errcode = 'P0001';  -- the reference the person saw is the one confirmed
  end if;
  if v.payout_recorded_by = v_uid then
    raise exception 'second_person' using errcode = 'P0001';
  end if;
  update public.settlement_statements set status = 'settled', settled_by = v_uid, settled_at = clock_timestamp(),
    settled_on = v.payout_on, bank_reference = v.payout_reference where id = p_id;
  perform public.write_audit(v_uid, 'settlement.settled', 'settlement_statement', p_id,
    jsonb_build_object('week_start', v.week_start, 'fee_bps', v.fee_bps));
end;
$$;
comment on function public.admin_confirm_payout(uuid, text) is 'OF1: a second person confirms HCQ''s payment to a clinic.';

create function public.admin_settlement_visits(p_week_start date, p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.staff_require('settings.manage');
  perform public.settlement_check_week(p_week_start);
  -- No patient details. Used to leave an offer visit out, or to correct one after issue.
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'reference', a.reference, 'starts_at', a.starts_at, 'status', a.status,
      'doctor', public.partner_listing_name(d.application_id), 'fee_paise', a.fee_paise, 'discount_paise', coalesce(u.discount_paise, 0),
      'offer', o.reference, 'excluded', x.reason, 'issued', s.id is not null,
      'adjustments', coalesce((select jsonb_agg(jsonb_build_object('amount_paise', j.amount_paise, 'reason', j.reason, 'counted', j.statement_id is not null)
                                                order by j.created_at) from public.settlement_adjustments j where j.appointment_id = a.id), '[]'::jsonb))
      order by a.starts_at, a.reference)
    from public.appointments a join public.partners d on d.id = a.doctor_id
    left join public.offer_uses u on u.appointment_id = a.id left join public.offers o on o.id = u.offer_id
    left join public.settlement_exclusions x on x.appointment_id = a.id
    left join public.settlement_statements s on s.partner_id = a.clinic_id and s.week_start = p_week_start and s.collection = 'clinic'
    where a.clinic_id = p_clinic and a.payment_mode = 'pay_at_clinic' and a.status <> 'cancelled'
      and a.starts_at <@ public.settlement_week_range(p_week_start)), '[]'::jsonb);
end;
$$;

create function public.admin_exclude_offer_visit(p_appointment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  a public.appointments;
begin
  perform public.staff_require('settings.manage');
  if not public.staff_reason_ok(p_reason) or char_length(btrim(p_reason)) < 10 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('settlement_books', 0));
  select x.* into a from public.appointments x join public.offer_uses u on u.appointment_id = x.id where x.id = p_appointment and x.status <> 'cancelled';
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.settlement_exclusions x where x.appointment_id = a.id)
     or exists (select 1 from public.settlement_statements s where s.partner_id = a.clinic_id
                and s.week_start = date_trunc('week', a.starts_at at time zone 'Asia/Kolkata')::date) then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  insert into public.settlement_exclusions (appointment_id, reason, created_by) values (a.id, btrim(p_reason), v_uid);
  perform public.write_audit(v_uid, 'settlement.offer_excluded', 'appointment', a.id);
end;
$$;

create function public.admin_add_adjustment(p_appointment uuid, p_amount_paise bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  a public.appointments;
  v_week date;
begin
  perform public.staff_require('settings.manage');
  if not public.staff_reason_ok(p_reason) or char_length(btrim(p_reason)) < 10 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('settlement_books', 0));
  select x.* into a from public.appointments x where x.id = p_appointment;
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_week := date_trunc('week', a.starts_at at time zone 'Asia/Kolkata')::date;
  if not exists (select 1 from public.settlement_statements s where s.partner_id = a.clinic_id and s.week_start = v_week) then
    raise exception 'too_soon' using errcode = 'P0001';  -- before issue the visit itself is corrected or left out
  end if;
  if coalesce(p_amount_paise, 0) = 0 or abs(p_amount_paise + coalesce((select sum(j.amount_paise) from public.settlement_adjustments j
       where j.appointment_id = a.id), 0)) > a.fee_paise then
    raise exception 'invalid_field:amount' using errcode = '22023';  -- never more than the visit's fee in total
  end if;
  insert into public.settlement_adjustments (appointment_id, partner_id, after_week, amount_paise, reason, created_by)
  values (a.id, a.clinic_id, v_week, p_amount_paise, btrim(p_reason), v_uid);
  perform public.write_audit(v_uid, 'settlement.adjusted', 'appointment', a.id);
end;
$$;
comment on function public.admin_add_adjustment(uuid, bigint, text) is 'OF1: corrects an issued statement in the clinic''s next one; positive in the clinic''s favour.';

revoke execute on function public.settlement_compute(date), public.settlement_adjustments_guard(), public.admin_confirm_payout(uuid, text),
  public.admin_settlement_visits(date, uuid), public.admin_exclude_offer_visit(uuid, text), public.admin_add_adjustment(uuid, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_confirm_payout(uuid, text), public.admin_settlement_visits(date, uuid),
  public.admin_exclude_offer_visit(uuid, text), public.admin_add_adjustment(uuid, bigint, text) to authenticated;
