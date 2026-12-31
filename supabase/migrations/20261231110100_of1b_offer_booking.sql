-- OF1b (docs/specs/offers-of1-discounts.md §5, §10.3): offers in booking. The database computes the price, reserves the
-- offer with the visit hold and decides again under a lock at booking. The deployed booking functions never apply an offer.
-- Replaced bodies: reschedule_my_appointment, my_appointments, my_appointment_detail, appointment_partner_row,
-- appointment_transition, my_clinic_profile, admin_audit_page. Rollback: restore those bodies, drop the new functions.

create function public.visit_price_json(p_appointment uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'reference', a.reference, 'starts_at', a.starts_at, 'fee_paise', a.fee_paise,
    'discount_paise', coalesce(u.discount_paise, 0), 'to_pay_paise', a.fee_paise - coalesce(u.discount_paise, 0))
  from public.appointments a left join public.offer_uses u on u.appointment_id = a.id where a.id = p_appointment;
$$;

create function public.offer_best_automatic(p_link public.clinic_doctor_links, p_fee integer, p_account uuid)
returns public.offers language sql stable security definer set search_path = '' as $$
  select o.* from public.offers o
  where o.kind = 'automatic' and o.state = 'active'
    and public.offer_person_refusal(o, p_link, p_fee, p_account) is null
    and public.offer_limit_refusal(o, p_link.clinic_id, public.offer_discount(o, p_fee), p_account) is null
  order by public.offer_discount(o, p_fee) desc, o.ends_at, o.reference limit 1;
$$;

create function public.visit_lines(p_fee integer, p_offer public.offers, p_reserved boolean, p_refused text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('fee_paise', p_fee, 'discount_paise', z.d, 'to_pay_paise', p_fee - z.d,
    'offer', case when z.d > 0 then public.offer_public_json(p_offer) end, 'reserved', coalesce(p_reserved, false) and z.d > 0, 'refused', p_refused)
  from (select case when p_offer.id is null then 0 else public.offer_discount(p_offer, p_fee) end as d) z;
$$;

create function public.visit_offers(p_clinic_reference text, p_doctor_reference text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_fee integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
  if v_link.id is null or v_fee is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- accepting: the page shows a code field only where some offer could work.
  return public.visit_lines(v_fee, public.offer_best_automatic(v_link, v_fee, v_uid), false, null) || jsonb_build_object(
    'accepting', public.shop_setting('offers_open', 0) = 1
      and exists (select 1 from public.clinic_profiles c where c.partner_id = v_link.clinic_id and c.accepts_offers)
      and not public.offer_own_clinic(v_link.clinic_id, v_uid),
    'codes', coalesce((select jsonb_agg(public.offer_public_json(o) || jsonb_build_object('discount_paise', public.offer_discount(o, v_fee))
                                        order by public.offer_discount(o, v_fee) desc, o.ends_at, o.reference)
      from (select * from public.offers x where x.kind = 'code' and x.on_site and x.state = 'active'
              and public.offer_person_refusal(x, v_link, v_fee, v_uid) is null
              and public.offer_limit_refusal(x, v_link.clinic_id, public.offer_discount(x, v_fee), v_uid) is null
            order by x.ends_at, x.reference limit 10) o), '[]'::jsonb));
end;
$$;
comment on function public.visit_offers(text, text) is 'OF1: what this account would pay at this clinic: the automatic offer and the codes marked for the site. Reserves nothing.';

create function public.apply_visit_offer(p_clinic_reference text, p_doctor_reference text, p_starts_at timestamptz, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_fee integer;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_key text;
  v_auto public.offers;
  v_offer public.offers;
  v_pick public.offers;
  v_hold public.slot_holds%rowtype;
  v_refused text;
  v_again text;
  v_reserved boolean := false;
begin
  -- Refusals are returned, not raised: an exception would undo the count of wrong codes.
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
  if v_link.id is null or v_fee is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  v_auto := public.offer_best_automatic(v_link, v_fee, v_uid);
  v_pick := v_auto;
  if v_code <> '' then
    v_key := encode(sha256(convert_to('offer_code:' || v_uid::text, 'UTF8')), 'hex');
    if exists (select 1 from public.rate_limits r where r.key_hash = v_key and r.hits >= 10 and r.window_start > now() - interval '1 hour') then
      v_refused := 'rate_limited';
    else
      if v_code ~ '^[A-Z0-9]{4,20}$' then
        select * into v_offer from public.offers o where o.kind = 'code' and o.code = v_code and o.state in ('active', 'paused', 'ended');
      end if;
      v_refused := coalesce(public.offer_person_refusal(v_offer, v_link, v_fee, v_uid),
                            public.offer_limit_refusal(v_offer, v_link.clinic_id, public.offer_discount(v_offer, v_fee), v_uid));
      if v_refused = 'not_valid' then
        perform public.rate_limit_hit(v_key, 3600, 10);
      elsif v_refused is null and (v_auto.id is null or public.offer_discount(v_offer, v_fee) >= public.offer_discount(v_auto, v_fee)) then
        v_pick := v_offer;  -- otherwise the automatic offer is better and stays
      end if;
    end if;
  end if;

  select * into v_hold from public.slot_holds h
  where h.account_id = v_uid and h.link_id = v_link.id and h.starts_at = p_starts_at and h.expires_at > clock_timestamp();
  if v_hold.account_id is not null then
    if v_pick.id is not null then
      v_reserved := v_hold.offer_id is not distinct from v_pick.id;
      -- A fresh reservation of the same offer and time: three an hour, then only booking decides.
      if not v_reserved and public.rate_limit_hit(encode(sha256(convert_to('offer_hold:' || v_uid::text || ':' || v_pick.id::text || ':'
           || v_link.id::text || ':' || extract(epoch from p_starts_at)::text, 'UTF8')), 'hex'), 3600, 3) then
        v_pick := public.offer_lock(v_pick.id);  -- the only offer this transaction locks
        v_again := case when not public.offer_running(v_pick) then 'not_valid'
                        else public.offer_limit_refusal(v_pick, v_link.clinic_id, public.offer_discount(v_pick, v_fee), v_uid) end;
        v_reserved := v_again is null;
        if v_again is not null then  -- taken or stopped a moment ago
          if v_pick.id = v_offer.id then
            v_refused := v_again;
            v_pick := v_auto;
          else
            v_pick := null;
          end if;
        end if;
      end if;
    end if;
    update public.slot_holds set offer_id = case when v_reserved then v_pick.id end,
      discount_paise = case when v_reserved then public.offer_discount(v_pick, v_fee) end where account_id = v_uid;
  end if;
  return public.visit_lines(v_fee, v_pick, v_reserved, v_refused)
    || jsonb_build_object('better_kept', v_code <> '' and v_refused is null and v_pick.id is distinct from v_offer.id);
end;
$$;
comment on function public.apply_visit_offer(text, text, timestamptz, text) is 'OF1: checks a code, or with none the automatic offer, and reserves the better one with the visit hold. Always returns the price lines; refused: not_valid, min_fee, first_visit_only, already_used, used_up, rate_limited.';

create function public.book_clinic_visit(p_profile uuid, p_clinic_reference text, p_doctor_reference text, p_starts_at timestamptz,
  p_expected_fee_paise integer, p_offer_reference text default null, p_expected_discount_paise integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_offer public.offers;
  v_fee integer;
  v_id uuid;
  v_discount integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_profile is null or not exists (select 1 from public.actable_profile_ids('book') x where x = p_profile) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  if v_link.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  -- A double click gets the visit already booked, with the price agreed then.
  select a.id into v_id from public.appointments a where a.patient_profile_id = p_profile and a.link_id = v_link.id
    and a.starts_at = p_starts_at and public.appointment_active(a.status);
  if v_id is not null then
    delete from public.slot_holds where account_id = v_uid and link_id = v_link.id and starts_at = p_starts_at;
    return public.visit_price_json(v_id);
  end if;
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    raise exception 'booking_closed' using errcode = 'P0001';
  end if;
  if p_offer_reference is not null then
    v_fee := public.directory_public_fee(v_link.doctor_id, v_link.id);
    if v_fee is distinct from p_expected_fee_paise then
      raise exception 'fee_changed' using errcode = 'P0001';
    end if;
    select * into v_offer from public.offers where reference = p_offer_reference;
    -- Asked before the new visit exists, so "first visit" is judged correctly.
    if public.offer_person_refusal(v_offer, v_link, v_fee, v_uid) is not null then
      raise exception 'offer_changed' using errcode = 'P0001';
    end if;
  elsif coalesce(p_expected_discount_paise, 0) <> 0 then
    raise exception 'offer_changed' using errcode = 'P0001';
  end if;
  v_id := (public.appointment_book_internal(p_profile, p_clinic_reference, p_doctor_reference, p_starts_at, p_expected_fee_paise,
    false, 'appointment.booked', null) ->> 'id')::uuid;
  if v_offer.id is not null then
    v_offer := public.offer_lock(v_offer.id);  -- account, doctor, then the offer: always this order
    v_discount := public.offer_discount(v_offer, v_fee);
    if not public.offer_running(v_offer) or not public.offer_place_ok(v_offer, v_link) or v_discount = 0
       or v_discount is distinct from p_expected_discount_paise
       or public.offer_limit_refusal(v_offer, v_link.clinic_id, v_discount, v_uid) is not null then
      raise exception 'offer_changed' using errcode = 'P0001';  -- the whole booking is undone; the page shows the new price
    end if;
    insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise) values (v_id, v_offer.id, v_uid, v_discount);
    perform public.write_audit(v_uid, 'offer.used', 'offer', v_offer.id, jsonb_build_object('side', 'patient'));
  end if;
  return public.visit_price_json(v_id);
end;
$$;
comment on function public.book_clinic_visit(uuid, text, text, timestamptz, integer, text, integer) is 'OF1: books a visit with the offer and discount the patient agreed to, or refuses with offer_changed. Without an offer it books the full fee.';


CREATE OR REPLACE FUNCTION public.visit_move_internal(p_id uuid, p_new_starts_at timestamp with time zone, p_expected_fee_paise integer, p_expected_discount integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v public.appointments%rowtype;
  v_new public.appointments%rowtype;
  v_clinic text;
  v_doctor text;
  v_use public.offer_uses%rowtype;
  v_out jsonb;
  v_discount integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_new_starts_at is null then
    raise exception 'invalid_field:starts_at' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  -- BP0a: the doctor row before the appointment row (the order every flagging path uses). doctor_id never changes
  -- (appointments_guard), and the locked read below re-checks everything.
  perform public.partner_lock(a.doctor_id) from public.appointments a
  where a.id = p_id and a.patient_profile_id in (select public.actable_profile_ids('book'));
  select * into v from public.appointments where id = p_id
    and patient_profile_id in (select public.actable_profile_ids('book'))
  for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.status = 'cancelled' and v.cancel_code = 'rescheduled' then
    select * into v_new from public.appointments a where a.patient_profile_id = v.patient_profile_id and a.doctor_id = v.doctor_id
      and a.starts_at = p_new_starts_at and public.appointment_active(a.status);
    if v_new.id is not null then  -- a double click: the move already happened
      return public.visit_price_json(v_new.id);
    end if;
  end if;
  if v.status <> 'confirmed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v.starts_at < now() + make_interval(mins => public.shop_setting('patient_cancel_notice_minutes', 120)) then
    raise exception 'too_late' using errcode = 'P0001';
  end if;
  if v.starts_at = p_new_starts_at then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  update public.appointments set status = 'cancelled', cancelled_side = 'patient', cancel_code = 'rescheduled',
    status_changed_by = v_uid, status_changed_at = clock_timestamp() where id = p_id;
  select reference into v_clinic from public.partners where id = v.clinic_id;
  select reference into v_doctor from public.partners where id = v.doctor_id;
  -- Every refusal raises and rolls back the whole change, so the old visit stays.
  v_out := public.appointment_book_internal(v.patient_profile_id, v_clinic, v_doctor, p_new_starts_at, p_expected_fee_paise,
    false, 'appointment.rescheduled', p_id);
  -- OF1: the visit keeps its discount, never more than the share limit of the new fee. Nothing else is asked again, and no
  -- offer lock is needed: the old use stops counting in the same moment the new one starts, for the same amount or less.
  select * into v_use from public.offer_uses where appointment_id = p_id;
  if v_use.appointment_id is not null then
    v_discount := greatest(least(v_use.discount_paise, public.offer_share_limit((v_out ->> 'fee_paise')::integer), (v_out ->> 'fee_paise')::integer - 100), 0);
  end if;
  if p_expected_discount is null and v_discount < coalesce(v_use.discount_paise, 0) then
    raise exception 'fee_changed' using errcode = 'P0001';  -- an app that cannot show the new price must not agree to it
  elsif p_expected_discount is not null and p_expected_discount <> v_discount then
    raise exception 'offer_changed' using errcode = 'P0001';
  end if;
  if v_discount > 0 then
    insert into public.offer_uses (appointment_id, offer_id, used_by, discount_paise)
    values ((v_out ->> 'id')::uuid, v_use.offer_id, v_use.used_by, v_discount);
  end if;
  return public.visit_price_json((v_out ->> 'id')::uuid);
end;
$function$;


create or replace function public.reschedule_my_appointment(p_id uuid, p_new_starts_at timestamptz, p_expected_fee_paise integer)
returns jsonb language sql security definer set search_path = '' as $$
  select public.visit_move_internal(p_id, p_new_starts_at, p_expected_fee_paise, null);
$$;

create function public.move_my_visit(p_id uuid, p_starts_at timestamptz, p_expected_fee_paise integer, p_expected_discount_paise integer)
returns jsonb language sql security definer set search_path = '' as $$
  select public.visit_move_internal(p_id, p_starts_at, p_expected_fee_paise, coalesce(p_expected_discount_paise, 0));
$$;
comment on function public.move_my_visit(uuid, timestamptz, integer, integer) is 'OF1: the patient moves a visit and agrees to the new fee and discount.';

-- Lists and details ---------------------------------------------------------------------------

create function public.appointment_correctable(p_status text, p_target text, p_starts_at timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  -- Completed and no-show can be corrected into each other by the clinic while the outcome window is open.
  select (p_status, p_target) in (('completed', 'no_show'), ('no_show', 'completed'))
     and public.appointment_status_allowed('confirmed', p_target, p_starts_at);
$$;
revoke execute on function public.appointment_correctable(text, text, timestamptz) from public, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.my_appointments(p_tab text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_notice integer := public.shop_setting('patient_cancel_notice_minutes', 120);
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if coalesce(p_tab, '') not in ('upcoming', 'past', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(z.j order by case when p_tab = 'upcoming' then extract(epoch from z.starts_at)
                                                       else -extract(epoch from z.starts_at) end), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object(
      'id', a.id, 'reference', a.reference, 'patient_name', a.patient_name,
      'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                   'speciality', da.type_details ->> 'speciality'),
      'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id),
                                   'address', concat_ws(', ', ca.address_line1, ca.address_line2, ca.city, ca.pincode)),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise,
      'discount_paise', coalesce((select u.discount_paise from public.offer_uses u where u.appointment_id = a.id), 0),  -- OF1
      'to_pay_paise', a.fee_paise - coalesce((select u.discount_paise from public.offer_uses u where u.appointment_id = a.id), 0),
      'offer', (select jsonb_build_object('title_en', x.title_en, 'title_hi', x.title_hi) from public.offer_uses u
                join public.offers x on x.id = u.offer_id where u.appointment_id = a.id),
      'payment_mode', a.payment_mode,
      'status', a.status, 'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
      'can_cancel', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice),
      -- C7b-1
      'can_reschedule', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice)
        and public.shop_setting('clinic_booking_open', 0) = 1 and public.appointment_bookable(a.link_id)
        and a.patient_profile_id in (select public.actable_profile_ids('book'))) as j
    from public.appointments a
    join public.partners dp on dp.id = a.doctor_id join public.partner_applications da on da.id = dp.application_id
    join public.partners cp on cp.id = a.clinic_id join public.partner_applications ca on ca.id = cp.application_id
    where a.patient_profile_id in (select public.actable_profile_ids('read'))
      and case p_tab
            when 'cancelled' then a.status = 'cancelled'
            when 'upcoming' then public.appointment_active(a.status) and a.ends_at > now()
            else a.status <> 'cancelled' and not (public.appointment_active(a.status) and a.ends_at > now()) end
    limit 100) z);
end;
$function$;


CREATE OR REPLACE FUNCTION public.my_appointment_detail(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_notice integer := public.shop_setting('patient_cancel_notice_minutes', 120);
  v_outcome_days integer := least(greatest(public.shop_setting('appointment_outcome_days', 7), 1),
                                  greatest(public.shop_setting('settlement_close_days', 8), 8) - 1);
  a public.appointments;
  v_clinic_app uuid;
  v_listed boolean;
  v_logo uuid;
  v_pin jsonb;
  v_history jsonb;
  v_phase text;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_id is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  -- The list's access rule (my_appointments): a profile the caller may read. Missing and foreign look the same.
  select x.* into a from public.appointments x
  where x.id = p_id and x.patient_profile_id in (select public.actable_profile_ids('read'));
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  -- The clinic as the public directory sees it: listed, its approved logo and its confirmed pin only while listed.
  select cp.application_id, c.logo_file_id into v_clinic_app, v_logo
  from public.partners cp left join public.clinic_profiles c on c.partner_id = cp.id
  where cp.id = a.clinic_id;
  v_listed := cardinality(public.partner_listing_reasons(v_clinic_app)) = 0;
  if v_listed and public.partner_listing_pin_current(v_clinic_app) then
    select jsonb_build_object('lat', l.lat, 'lng', l.lng) into v_pin
    from public.partner_listings l where l.application_id = v_clinic_app and l.lat is not null and l.lng is not null;
  end if;

  -- History: the C7c allow-list (copied on purpose, see 20261226120000); full times, because it is the patient's own
  -- visit; sides only from the fixed set; never actor ids, request ids or other metadata. No deletion masking (§4).
  select coalesce(jsonb_agg(e.j order by e.created_at, e.id), '[]'::jsonb) into v_history from (
    select l.id, l.created_at, jsonb_build_object(
      'event', split_part(l.action, '.', 2),
      'at', l.created_at,
      'side', case when l.metadata ->> 'side' in ('patient', 'clinic', 'doctor', 'hcq') then l.metadata ->> 'side' end) as j
    from public.audit_log l
    where l.subject_type = 'appointment' and l.subject_id = a.id
      and l.action in ('appointment.booked', 'appointment.rescheduled', 'appointment.checked_in',
                       'appointment.completed', 'appointment.no_show', 'appointment.cancelled')) e;
  -- A visit replaced by a move is cancelled without an audit row: close its history from the row itself (as C7c).
  if a.status = 'cancelled' and a.cancel_code = 'rescheduled' then
    v_history := v_history || jsonb_build_array(jsonb_build_object(
      'event', 'moved_away',
      'at', coalesce(a.status_changed_at, a.created_at),
      'side', case when a.cancelled_side in ('patient', 'clinic', 'doctor', 'hcq') then a.cancelled_side end));
  end if;

  -- Where the visit stands; the app only shows it. The outcome window is the one appointment_status_allowed uses.
  v_phase := case
    when not public.appointment_active(a.status) then 'closed'
    when a.ends_at > now() then 'ahead'
    when now() < a.starts_at + make_interval(days => v_outcome_days) then 'awaiting'
    else 'unrecorded' end;

  -- The shared keys are the same expressions as the current my_appointments body (20261212160000); pgTAP checks
  -- that they stay equal to the list element.
  return (
    select jsonb_build_object(
      'id', a.id, 'reference', a.reference, 'patient_name', a.patient_name,
      'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id),
                                   'speciality', da.type_details ->> 'speciality'),
      'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id),
                                   'address', concat_ws(', ', ca.address_line1, ca.address_line2, ca.city, ca.pincode),
                                   'listed', v_listed,
                                   'logo', case when v_listed and v_logo is not null and public.shop_file_intact(v_logo)
                                                then left(v_logo::text, 8) end),
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise,
      'discount_paise', coalesce((select u.discount_paise from public.offer_uses u where u.appointment_id = a.id), 0),  -- OF1
      'to_pay_paise', a.fee_paise - coalesce((select u.discount_paise from public.offer_uses u where u.appointment_id = a.id), 0),
      'offer', (select jsonb_build_object('title_en', x.title_en, 'title_hi', x.title_hi) from public.offer_uses u
                join public.offers x on x.id = u.offer_id where u.appointment_id = a.id),
      'payment_mode', a.payment_mode,
      'status', a.status, 'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
      'can_cancel', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice),
      'can_reschedule', a.status = 'confirmed' and a.starts_at >= now() + make_interval(mins => v_notice)
        and public.shop_setting('clinic_booking_open', 0) = 1 and public.appointment_bookable(a.link_id)
        and a.patient_profile_id in (select public.actable_profile_ids('book')),
      'created_at', a.created_at,
      'directions', v_pin,
      'phase', v_phase,
      'history', v_history)
    from public.partners dp join public.partner_applications da on da.id = dp.application_id
    join public.partners cp on cp.id = a.clinic_id join public.partner_applications ca on ca.id = cp.application_id
    where dp.id = a.doctor_id);
end;
$function$;


CREATE OR REPLACE FUNCTION public.appointment_partner_row(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', a.id, 'reference', a.reference,
    'patient_name', case when d.id is null then a.patient_name else 'Patient' end,
    'patient_phone', case when d.id is null and a.starts_at > now() - make_interval(days => public.shop_setting('appointment_phone_days', 7))
                          then a.patient_phone end,
    'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id)),
    'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
    'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise,
    'discount_paise', coalesce(ou.discount_paise, 0), 'to_pay_paise', a.fee_paise - coalesce(ou.discount_paise, 0),  -- OF1
    'status', a.status,
    'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
    'can_correct', public.appointment_correctable(a.status, case a.status when 'completed' then 'no_show' else 'completed' end, a.starts_at),  -- the clinic only
    'needs_attention', public.appointment_active(a.status) and a.starts_at > now() and not public.appointment_slot_valid(a.id),
    'can_check_in', public.appointment_status_allowed(a.status, 'checked_in', a.starts_at),
    'can_complete', public.appointment_status_allowed(a.status, 'completed', a.starts_at),
    'can_no_show', public.appointment_status_allowed(a.status, 'no_show', a.starts_at),
    'can_cancel', public.appointment_status_allowed(a.status, 'cancelled', a.starts_at))
  from public.appointments a
  join public.partners dp on dp.id = a.doctor_id
  join public.partners cp on cp.id = a.clinic_id
  left join public.offer_uses ou on ou.appointment_id = a.id
  left join lateral (select r.id from public.account_deletion_requests r where r.account_id = a.booked_by
                     and r.status = 'requested' and r.cancelled_at is null limit 1) d on true
  where a.id = p_id;
$function$;


CREATE OR REPLACE FUNCTION public.appointment_transition(p_id uuid, p_status text, p_code text, p_side text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.appointments%rowtype;
  v_day_end timestamptz;
begin
  select * into v from public.appointments where id = p_id for update;
  v_day_end := (((v.starts_at at time zone 'Asia/Kolkata')::date + 1)::timestamp) at time zone 'Asia/Kolkata';
  -- BP0a B6: the windows come from app_settings through one helper (defaults = the old fixed values).
  if not (public.appointment_status_allowed(v.status, p_status, v.starts_at)
          or (p_side = 'clinic' and public.appointment_correctable(v.status, p_status, v.starts_at))) then  -- OF1
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and (p_code is null
       or (p_side = 'clinic' and p_code not in ('doctor_unavailable', 'clinic_closed', 'patient_request', 'other'))
       or (p_side = 'doctor' and p_code not in ('doctor_unavailable', 'other'))) then
    raise exception 'invalid_field:code' using errcode = '22023';
  end if;
  update public.appointments set status = p_status,
    cancelled_side = case when p_status = 'cancelled' then p_side end,
    cancel_code = case when p_status = 'cancelled' then p_code end,
    status_changed_by = (select auth.uid()), status_changed_at = clock_timestamp()
  where id = p_id;
  if p_status = 'cancelled' then
    perform public.appointment_notify(p_id, 'cancelled');  -- C7b-2
  end if;
  perform public.write_audit((select auth.uid()), 'appointment.' || p_status, 'appointment', p_id, jsonb_build_object('side', p_side));
end;
$function$;


CREATE OR REPLACE FUNCTION public.my_clinic_profile(p_workspace uuid)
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
    'custom_facilities', to_jsonb(coalesce(v_c.custom_facilities, '{}')),  -- C11
    'custom_accessibility', to_jsonb(coalesce(v_c.custom_accessibility, '{}')),  -- C11
    'tag_removals', (select coalesce(jsonb_agg(jsonb_build_object('group', t.tag_group, 'tag', t.tag, 'reason', t.reason,  -- C11
                       'removed_at', t.created_at) order by t.created_at desc), '[]'::jsonb)
                     from public.clinic_tag_removals t where t.partner_id = v_p.id and t.created_at > now() - interval '30 days'),
    'accepts_offers', coalesce(v_c.accepts_offers, false),  -- OF1
    'updated_at', v_c.updated_at,
    'licence', public.clinic_licence_json(v_p.id),  -- C2b-2
    'logo', case when v_c.logo_file_id is not null and public.shop_file_intact(v_c.logo_file_id)  -- C2b-3c
                 then jsonb_build_object('file_id', v_c.logo_file_id, 'version', left(v_c.logo_file_id::text, 8)) end,
    'lifecycle', public.clinic_lifecycle_json(v_p.id),  -- C10a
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
$function$;


CREATE OR REPLACE FUNCTION public.admin_audit_page(p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_action text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, actor_id uuid, action text, subject_type text, subject_id uuid, metadata jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
            or p_action like 'settlement.%'  -- C8a
            or p_action like 'appointment.%' or p_action like 'clinic\_lifecycle.%'  -- BP0a
            or p_action like 'review.%'  -- DP4
            or p_action like 'offer.%')  -- OF1
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    -- BP0a (OD-12): a patient's own booking actions show no actor, and cannot be found by actor.
    select l.id, l.created_at,
           case when (l.action like 'appointment.%' or l.action like 'review.%' or l.action = 'offer.used') and coalesce(l.metadata ->> 'side', 'patient') = 'patient' then null
                else l.actor_id end,
           l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%'
           or l.action like 'listing.%'  -- L1
           or l.action like 'clinic\_team.%' or l.action like 'clinic\_profile.%'  -- C2a
           or l.action like 'doctor\_profile.%'  -- C3a
           or l.action like 'clinic\_link.%'  -- C4
           or l.action like 'doctor\_schedule.%'  -- C5a
           or l.action like 'settlement.%'  -- C8a
           or l.action like 'appointment.%' or l.action like 'clinic\_lifecycle.%'  -- BP0a
           or l.action like 'review.%'  -- DP4
           or l.action like 'offer.%')  -- OF1
      and (p_action is null or l.action = p_action)
      and (p_actor is null or (l.actor_id = p_actor
           and not ((l.action like 'appointment.%' or l.action like 'review.%' or l.action = 'offer.used') and coalesce(l.metadata ->> 'side', 'patient') = 'patient')))
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$function$;


create function public.my_clinic_offers_unmarked(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_clinic public.partners;
begin
  v_clinic := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
  -- Offer visits that ended without an outcome and can still be marked; after that HCQ does not repay them.
  return (select jsonb_build_object('visits', count(*), 'offers_paise', coalesce(sum(u.discount_paise), 0),
      'first_deadline', min(a.starts_at + make_interval(days => least(greatest(public.shop_setting('appointment_outcome_days', 7), 1),
                                                                     greatest(public.shop_setting('settlement_close_days', 8), 8) - 1))))
    from public.appointments a join public.offer_uses u on u.appointment_id = a.id
    where a.clinic_id = v_clinic.id and a.status in ('confirmed', 'checked_in') and a.ends_at < now()
      and public.appointment_status_allowed(a.status, 'completed', a.starts_at));
end;
$$;
comment on function public.my_clinic_offers_unmarked(uuid) is 'OF1: the warning on the clinic dashboard: offer visits still to be marked, their repayment and the first deadline.';

revoke execute on function public.visit_price_json(uuid), public.offer_best_automatic(public.clinic_doctor_links, integer, uuid),
  public.visit_lines(integer, public.offers, boolean, text), public.visit_move_internal(uuid, timestamptz, integer, integer),
  public.visit_offers(text, text), public.apply_visit_offer(text, text, timestamptz, text),
  public.book_clinic_visit(uuid, text, text, timestamptz, integer, text, integer), public.move_my_visit(uuid, timestamptz, integer, integer),
  public.my_clinic_offers_unmarked(uuid) from public, anon, authenticated, service_role;
grant execute on function public.visit_offers(text, text), public.apply_visit_offer(text, text, timestamptz, text),
  public.book_clinic_visit(uuid, text, text, timestamptz, integer, text, integer), public.move_my_visit(uuid, timestamptz, integer, integer),
  public.my_clinic_offers_unmarked(uuid) to authenticated;
