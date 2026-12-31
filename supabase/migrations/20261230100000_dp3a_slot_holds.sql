-- DP3 (docs/specs/doctor-dp3-booking-on-page.md): a short hold on one visit time while a signed-in patient checks the
-- details. One per account, no patient name, phone or profile. Written only by the functions below.
create table public.slot_holds (
  account_id uuid primary key references auth.users (id) on delete cascade,
  doctor_id uuid not null references public.partners (id) on delete cascade,
  link_id uuid not null references public.clinic_doctor_links (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 60),
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  check (ends_at > starts_at)
);
comment on table public.slot_holds is
  'DP3: a visit time kept for one account for a few minutes. Live while expires_at is ahead; an expired row blocks nobody. Rows are deleted, never archived: on booking, when replaced, and at the latest by the daily cleanup.';
create index slot_holds_doctor_idx on public.slot_holds (doctor_id, starts_at);
create index slot_holds_link_idx on public.slot_holds (link_id);
create index slot_holds_expires_idx on public.slot_holds (expires_at);
alter table public.slot_holds enable row level security;
revoke all on public.slot_holds from public, anon, authenticated, service_role;

insert into public.app_settings (key, int_value) values
  ('booking_hold_minutes', 5), ('booking_holds_per_hour', 30), ('booking_holds_per_doctor_per_hour', 6)
on conflict (key) do nothing;

create function public.hold_clinic_slot(p_clinic_reference text, p_doctor_reference text, p_starts_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_hold public.slot_holds%rowtype;
  v_fee integer;
  v_slot record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    raise exception 'booking_closed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.actable_profile_ids('book')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  if v_link.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_starts_at is null or p_starts_at < now()
     or p_starts_at > now() + make_interval(days => public.shop_setting('booking_horizon_days', 14)) then
    raise exception 'invalid_field:starts_at' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  select * into v_hold from public.slot_holds h
  where h.account_id = v_uid and h.link_id = v_link.id and h.starts_at = p_starts_at and h.expires_at > clock_timestamp();
  if v_hold.account_id is not null then  -- the same time again: never extended
    return jsonb_build_object('starts_at', v_hold.starts_at, 'ends_at', v_hold.ends_at, 'expires_at', v_hold.expires_at);
  end if;
  -- From here refusals are returned, not raised: an exception would undo this attempt's own count.
  if not public.rate_limit_hit(encode(sha256(convert_to('slot_hold:' || v_uid::text, 'UTF8')), 'hex'), 3600,
                               greatest(public.shop_setting('booking_holds_per_hour', 30), 1))
     or not public.rate_limit_hit(encode(sha256(convert_to('slot_hold:' || v_uid::text || ':' || v_link.doctor_id::text, 'UTF8')), 'hex'), 3600,
                                  greatest(public.shop_setting('booking_holds_per_doctor_per_hour', 6), 1)) then
    return jsonb_build_object('refused', 'rate_limited');
  end if;
  if (select count(*) from public.appointments a where a.booked_by = v_uid and public.appointment_active(a.status) and a.starts_at > now())
     >= public.shop_setting('patient_max_upcoming', 6) then
    return jsonb_build_object('refused', 'limit_reached');
  end if;
  perform public.partner_lock(v_link.doctor_id);  -- the lock every booking takes
  if not public.appointment_bookable(v_link.id) then
    return jsonb_build_object('refused', 'not_bookable');
  end if;
  select f.amount_paise into v_fee from public.doctor_fees f
  where f.doctor_id = v_link.doctor_id and f.link_id = v_link.id order by f.set_at desc, f.id desc limit 1;
  if v_fee is null or public.doctor_fee_outside(v_fee) then
    return jsonb_build_object('refused', 'not_bookable');
  end if;
  select s.starts_at, s.ends_at into v_slot from public.doctor_free_slots(v_link.doctor_id, v_link.id,
    (p_starts_at at time zone 'Asia/Kolkata')::date, 1) s where s.starts_at = p_starts_at;
  if v_slot.starts_at is null then
    return jsonb_build_object('refused', 'slot_taken');
  end if;
  delete from public.slot_holds h where h.account_id = v_uid or (h.doctor_id = v_link.doctor_id and h.expires_at <= clock_timestamp());
  insert into public.slot_holds (account_id, doctor_id, link_id, starts_at, ends_at, buffer_minutes, expires_at)
  values (v_uid, v_link.doctor_id, v_link.id, v_slot.starts_at, v_slot.ends_at, public.shop_setting('doctor_slot_buffer_minutes', 0),
    -- Never past the moment the notice rule stops the booking itself.
    least(clock_timestamp() + make_interval(mins => least(greatest(public.shop_setting('booking_hold_minutes', 5), 1), 30)),
          v_slot.starts_at - make_interval(mins => public.shop_setting('doctor_slot_min_notice_minutes', 60))))
  returning * into v_hold;
  return jsonb_build_object('starts_at', v_hold.starts_at, 'ends_at', v_hold.ends_at, 'expires_at', v_hold.expires_at);
end;
$$;

create function public.my_slot_hold()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('clinic_reference', c.reference, 'doctor_reference', d.reference,
    'starts_at', h.starts_at, 'ends_at', h.ends_at, 'expires_at', h.expires_at)
  from public.slot_holds h
  join public.clinic_doctor_links l on l.id = h.link_id
  join public.partners c on c.id = l.clinic_id
  join public.partners d on d.id = h.doctor_id
  where h.account_id = (select auth.uid()) and h.expires_at > clock_timestamp();
$$;

create function public.slot_holds_cleanup()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_deleted integer;
begin
  delete from public.slot_holds where expires_at < now() - interval '1 hour';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.hold_clinic_slot(text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.my_slot_hold() from public, anon, authenticated, service_role;
revoke all on function public.slot_holds_cleanup() from public, anon, authenticated, service_role;
grant execute on function public.hold_clinic_slot(text, text, timestamptz) to authenticated;
grant execute on function public.my_slot_hold() to authenticated;
grant execute on function public.slot_holds_cleanup() to service_role;
