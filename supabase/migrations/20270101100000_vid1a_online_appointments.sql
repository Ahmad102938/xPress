-- VID1a (docs/specs/consult-video-livekit.md §3): online consultations as rows of public.appointments (mode = 'online',
-- no clinic, no link, prepaid). Nothing here creates an online booking; clinic readers and writers keep to clinic rows.
-- Function bodies are the current ones with only the lines marked VID1 changed.
alter table public.appointments add column mode text not null default 'clinic' constraint appointments_mode_check check (mode in ('clinic', 'online'));
comment on column public.appointments.mode is 'VID1: clinic = a visit at a linked clinic; online = a video consultation (see public.consultations).';
alter table public.appointments drop constraint appointments_payment_mode_check;
alter table public.appointments add constraint appointments_payment_mode_check check (payment_mode in ('pay_at_clinic', 'prepaid'));
alter table public.appointments alter column clinic_id drop not null, alter column link_id drop not null;
alter table public.appointments add constraint appointments_mode_shape_check check (
  case mode when 'clinic' then clinic_id is not null and link_id is not null and payment_mode = 'pay_at_clinic'
            else clinic_id is null and link_id is null and payment_mode = 'prepaid' end);

-- VID1: appointments_guard
CREATE OR REPLACE FUNCTION public.appointments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and (new.id, new.reference, new.patient_profile_id, new.booked_by, new.doctor_id, new.clinic_id, new.link_id,
       new.starts_at, new.ends_at, new.buffer_minutes, new.fee_paise, new.fee_id, new.payment_mode, new.mode, new.created_at)
     is distinct from (old.id, old.reference, old.patient_profile_id, old.booked_by, old.doctor_id, old.clinic_id, old.link_id,
       old.starts_at, old.ends_at, old.buffer_minutes, old.fee_paise, old.fee_id, old.payment_mode, old.mode, old.created_at) then
    raise exception 'invalid_field:appointment' using errcode = '22023';
  end if;
  if public.appointment_active(new.status) and (tg_op = 'INSERT' or not public.appointment_active(old.status)) then
    perform 1 from public.partners where id = new.doctor_id for no key update;  -- BP0a: same lock as partner_lock
    if exists (select 1 from public.appointments a
               where a.doctor_id = new.doctor_id and a.id <> new.id and public.appointment_active(a.status)
                 and tstzrange(a.starts_at, a.ends_at + make_interval(mins => a.buffer_minutes), '[)')
                     && tstzrange(new.starts_at, new.ends_at + make_interval(mins => new.buffer_minutes), '[)')) then
      raise exception 'slot_taken' using errcode = 'P0001';
    end if;
    -- DP3: another account is holding this time.
    if exists (select 1 from public.slot_holds h
               where h.doctor_id = new.doctor_id and h.account_id is distinct from new.booked_by and h.expires_at > clock_timestamp()
                 and tstzrange(h.starts_at, h.ends_at + make_interval(mins => h.buffer_minutes), '[)')
                     && tstzrange(new.starts_at, new.ends_at + make_interval(mins => new.buffer_minutes), '[)')) then
      raise exception 'slot_taken' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.appointments a
               where a.patient_profile_id = new.patient_profile_id and a.id <> new.id and public.appointment_active(a.status)
                 and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')) then
      raise exception 'overlaps_own' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$function$;

-- VID1: appointment_flag
CREATE OR REPLACE FUNCTION public.appointment_flag(p_where_link uuid, p_where_partner uuid, p_skip uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_doctor uuid;
  v_id uuid;
  v_n integer := 0;
begin
  if p_where_partner is not null then
    perform public.partner_lock(p_where_partner);  -- BP0a: first, so a first booking cannot slip past unflagged
  end if;
  for v_doctor in
    select distinct a.doctor_id from public.appointments a
    where a.mode = 'clinic' and a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null
      and (a.link_id = p_where_link or a.clinic_id = p_where_partner or a.doctor_id = p_where_partner)
    order by a.doctor_id
  loop
    perform public.partner_lock(v_doctor);  -- same lock as booking: nothing slips past
  end loop;
  for v_id in
    update public.appointments a set attention_at = now()
    where a.mode = 'clinic' and a.status = 'confirmed' and a.starts_at > now() and a.attention_at is null
      and (a.link_id = p_where_link or a.clinic_id = p_where_partner or a.doctor_id = p_where_partner)
    returning a.id
  loop
    insert into public.patient_notifications (account_id, appointment_id, kind)
    select booked_by, id, 'needs_attention' from public.appointments where id = v_id;
    perform public.appointment_partner_notice(v_id, 'appointment_attention',
      (select clinic_id from public.appointments where id = v_id) is distinct from p_skip,
      (select doctor_id from public.appointments where id = v_id) is distinct from p_skip);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;

-- VID1: appointment_partner_rows
CREATE OR REPLACE FUNCTION public.appointment_partner_rows(p_clinic uuid, p_doctor uuid, p_from date, p_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_from is null or p_from < public.ist_today() - 30 or p_from > public.ist_today() + 60 then
    raise exception 'invalid_field:from' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > 14 then
    raise exception 'invalid_field:days' using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(public.appointment_partner_row(z.id) order by z.starts_at), '[]'::jsonb) from (
    select a.id, a.starts_at from public.appointments a
    where a.mode = 'clinic' and (p_clinic is null or a.clinic_id = p_clinic) and (p_doctor is null or a.doctor_id = p_doctor)
      and a.starts_at >= (p_from::timestamp) at time zone 'Asia/Kolkata'
      and a.starts_at < ((p_from + p_days)::timestamp) at time zone 'Asia/Kolkata'
    limit 500) z);
end;
$function$;

-- VID1: my_workspace_appointment_list
CREATE OR REPLACE FUNCTION public.my_workspace_appointment_list(p_workspace uuid, p_view text, p_from date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v record;
  w record;
  v_today date := public.ist_today();
  v_lo date;
  v_hi date;
  v_rows jsonb;
begin
  select * into v from public.appointment_workspace_party(p_workspace);
  select * into w from public.appointment_partner_window(v.role);
  -- After access: bad input is invalid_field (the app shows "not available"); staff read Upcoming only.
  if p_view is null or p_view not in ('upcoming', 'past', 'cancelled') or (v.role = 'clinic_staff' and p_view <> 'upcoming') then
    raise exception 'invalid_field:view' using errcode = '22023';
  end if;
  if p_view = 'upcoming' then
    v_lo := coalesce(p_from, v_today);
    if v_lo < w.from_day or v_lo > w.to_day then
      raise exception 'invalid_field:from' using errcode = '22023';
    end if;
    v_hi := least(v_lo + 6, w.to_day);
  elsif p_view = 'past' then
    v_lo := greatest(v_today - 30, w.from_day);
    v_hi := v_today - 1;
  else
    v_lo := w.from_day;
    v_hi := w.to_day;
  end if;

  select coalesce(jsonb_agg(public.appointment_partner_row(z.id) order by z.n), '[]'::jsonb)
    into v_rows
  from (
    select a.id, row_number() over (order by
             case when p_view = 'upcoming' then extract(epoch from a.starts_at) else -extract(epoch from a.starts_at) end,
             a.id) as n
    from public.appointments a
    where a.mode = 'clinic' and (case when v.side = 'clinic' then a.clinic_id else a.doctor_id end) = v.party_id
      and a.starts_at >= (v_lo::timestamp) at time zone 'Asia/Kolkata'
      and a.starts_at < ((v_hi + 1)::timestamp) at time zone 'Asia/Kolkata'
      and case p_view
            when 'cancelled' then a.status = 'cancelled' and a.cancel_code is distinct from 'rescheduled'
            else a.status <> 'cancelled'
          end
    order by n
    limit 300) z;

  return jsonb_build_object('view', p_view, 'from', v_lo, 'to', v_hi, 'role', v.role,
    'truncated', exists (
      select 1 from public.appointments a
      where a.mode = 'clinic' and (case when v.side = 'clinic' then a.clinic_id else a.doctor_id end) = v.party_id
        and a.starts_at >= (v_lo::timestamp) at time zone 'Asia/Kolkata'
        and a.starts_at < ((v_hi + 1)::timestamp) at time zone 'Asia/Kolkata'
        and case p_view
              when 'cancelled' then a.status = 'cancelled' and a.cancel_code is distinct from 'rescheduled'
              else a.status <> 'cancelled'
            end
      offset 300 limit 1),
    'rows', v_rows);
end;
$function$;

-- VID1: my_workspace_appointment
CREATE OR REPLACE FUNCTION public.my_workspace_appointment(p_workspace uuid, p_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v record;
  w record;
  a public.appointments;
  v_deleting boolean;
  v_history jsonb;
  v_speciality text;
  v_address text;
  v_unread uuid[];
begin
  select * into v from public.appointment_workspace_party(p_workspace);
  if p_reference is null or p_reference !~ '^APT-[A-Z2-9]{8}$' then
    raise exception 'invalid_field:reference' using errcode = '22023';
  end if;
  select * into w from public.appointment_partner_window(v.role);
  select x.* into a from public.appointments x
  where x.reference = p_reference and x.mode = 'clinic'
    and (case when v.side = 'clinic' then x.clinic_id else x.doctor_id end) = v.party_id
    and x.starts_at >= (w.from_day::timestamp) at time zone 'Asia/Kolkata'
    and x.starts_at < ((w.to_day + 1)::timestamp) at time zone 'Asia/Kolkata';
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_deleting := exists (select 1 from public.account_deletion_requests r where r.account_id = a.booked_by
                        and r.status = 'requested' and r.cancelled_at is null);

  -- What happened: a fixed allow-list of audit actions; sides from the audit metadata; no actor or request ids.
  -- Patient-side events carry the date only; while the account is being deleted only "booked" remains, undated.
  select coalesce(jsonb_agg(e.j order by e.created_at, e.id), '[]'::jsonb) into v_history from (
    select l.id, l.created_at, jsonb_build_object(
      'event', split_part(l.action, '.', 2),
      'on', case when v_deleting and l.metadata ->> 'side' = 'patient' then null
                 else (l.created_at at time zone 'Asia/Kolkata')::date end,
      'at', case when l.metadata ->> 'side' = 'patient' then null else l.created_at end,
      'side', case when l.metadata ->> 'side' in ('patient', 'clinic', 'doctor') then l.metadata ->> 'side' end,
      'code', case when l.action = 'appointment.cancelled' then a.cancel_code end) as j
    from public.audit_log l
    where l.subject_type = 'appointment' and l.subject_id = a.id
      and l.action in ('appointment.booked', 'appointment.rescheduled', 'appointment.checked_in',
                       'appointment.completed', 'appointment.no_show', 'appointment.cancelled')
      and not (v_deleting and l.metadata ->> 'side' = 'patient' and l.action <> 'appointment.booked')) e;
  -- A visit replaced by a move is cancelled without an audit row: close its history from the row itself.
  if a.status = 'cancelled' and a.cancel_code = 'rescheduled' and not (v_deleting and a.cancelled_side = 'patient') then
    v_history := v_history || jsonb_build_array(jsonb_build_object(
      'event', 'moved_away',
      'on', (coalesce(a.status_changed_at, a.created_at) at time zone 'Asia/Kolkata')::date,
      'at', case when a.cancelled_side = 'patient' then null else a.status_changed_at end,
      'side', case when a.cancelled_side in ('patient', 'clinic', 'doctor') then a.cancelled_side end,
      'code', null));
  end if;

  select da.type_details ->> 'speciality' into v_speciality
  from public.partners dp join public.partner_applications da on da.id = dp.application_id where dp.id = a.doctor_id;
  select concat_ws(', ', ca.address_line1, ca.address_line2, ca.city, ca.pincode) into v_address
  from public.partners cp join public.partner_applications ca on ca.id = cp.application_id where cp.id = a.clinic_id;

  select coalesce(array_agg(n.id order by n.created_at), '{}') into v_unread
  from public.partner_notifications n
  where n.user_id = (select auth.uid()) and n.partner_id = v.party_id and n.read_at is null
    and n.kind::text like 'appointment\_%' and n.params ->> 'reference' = a.reference;

  return public.appointment_partner_row(a.id)
    || jsonb_build_object(
      'created_on', (a.created_at at time zone 'Asia/Kolkata')::date,
      'payment_mode', a.payment_mode,
      'role', v.role,
      'history', v_history,
      'unread_notice_ids', to_jsonb(v_unread))
    || jsonb_build_object(
      'doctor', (public.appointment_partner_row(a.id) -> 'doctor') || jsonb_build_object('speciality', v_speciality),
      'clinic', (public.appointment_partner_row(a.id) -> 'clinic') || jsonb_build_object('address', v_address));
end;
$function$;

-- VID1: my_appointment_detail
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
  where x.id = p_id and x.mode = 'clinic' and x.patient_profile_id in (select public.actable_profile_ids('read'));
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

-- VID1: set_doctor_appointment_status
CREATE OR REPLACE FUNCTION public.set_doctor_appointment_status(p_workspace uuid, p_id uuid, p_status text, p_code text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if coalesce(p_status, '') not in ('checked_in', 'completed', 'no_show', 'cancelled') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.appointments where id = p_id and doctor_id = v_p.id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select mode from public.appointments where id = p_id) <> 'clinic' then
    raise exception 'wrong_mode' using errcode = 'P0001';  -- VID1
  end if;
  perform public.appointment_transition(p_id, p_status, p_code, 'doctor');
end;
$function$;

-- VID1: cancel_my_appointment
CREATE OR REPLACE FUNCTION public.cancel_my_appointment(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v public.appointments%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v from public.appointments where id = p_id
    and patient_profile_id in (select public.actable_profile_ids('read'))
  for update;
  if v.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v.mode <> 'clinic' then
    raise exception 'wrong_mode' using errcode = 'P0001';  -- VID1
  end if;
  if v.status <> 'confirmed' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if v.starts_at < now() + make_interval(mins => public.shop_setting('patient_cancel_notice_minutes', 120)) then
    raise exception 'too_late' using errcode = 'P0001';
  end if;
  update public.appointments set status = 'cancelled', cancelled_side = 'patient', cancel_code = 'patient_request',
    status_changed_by = v_uid, status_changed_at = clock_timestamp() where id = p_id;
  perform public.appointment_notify(p_id, 'cancelled');  -- C7b-2
  perform public.write_audit(v_uid, 'appointment.cancelled', 'appointment', p_id, jsonb_build_object('side', 'patient'));
end;
$function$;

-- VID1: visit_move_internal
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
  if v.mode <> 'clinic' then
    raise exception 'wrong_mode' using errcode = 'P0001';  -- VID1
  end if;
  if v.status = 'cancelled' and v.cancel_code = 'rescheduled' then
    select * into v_new from public.appointments a where a.patient_profile_id = v.patient_profile_id and a.doctor_id = v.doctor_id
      and a.mode = 'clinic' and a.starts_at = p_new_starts_at and public.appointment_active(a.status);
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

-- VID1: appointment_book_internal
CREATE OR REPLACE FUNCTION public.appointment_book_internal(p_profile uuid, p_clinic_reference text, p_doctor_reference text, p_starts_at timestamp with time zone, p_expected_fee_paise integer, p_idempotent boolean, p_action text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_link public.clinic_doctor_links;
  v_fee integer;
  v_fee_id uuid;
  v_slot record;
  v_existing public.appointments%rowtype;
  v_name text;
  v_phone text;
  v_id uuid;
  v_ref text;
  v_try integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if public.shop_setting('clinic_booking_open', 0) <> 1 then
    raise exception 'booking_closed' using errcode = 'P0001';
  end if;
  if p_profile is null or not exists (select 1 from public.actable_profile_ids('book') x where x = p_profile) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_link := public.appointment_link(upper(btrim(coalesce(p_clinic_reference, ''))), upper(btrim(coalesce(p_doctor_reference, ''))));
  if v_link.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_starts_at is null or p_starts_at < now() or p_starts_at > now() + make_interval(days => public.shop_setting('booking_horizon_days', 14)) then
    raise exception 'invalid_field:starts_at' using errcode = '22023';
  end if;
  -- Account caps under an account lock (always before the doctor lock).
  perform pg_advisory_xact_lock(hashtextextended('appointment_account:' || v_uid::text, 0));
  if (select count(*) from public.appointments a where a.booked_by = v_uid and a.created_at > now() - interval '1 hour')
     >= public.shop_setting('patient_bookings_per_hour', 10) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  -- Double click: the same profile, doctor and start already booked returns that appointment.
  select * into v_existing from public.appointments a where a.patient_profile_id = p_profile and a.doctor_id = v_link.doctor_id
    and a.mode = 'clinic' and a.starts_at = p_starts_at and public.appointment_active(a.status);
  if v_existing.id is not null and not p_idempotent then
    raise exception 'already_booked' using errcode = 'P0001';  -- C7b-1: a move onto an existing visit is refused
  end if;
  if v_existing.id is not null and p_idempotent then
    delete from public.slot_holds where account_id = v_uid and link_id = v_link.id and starts_at = p_starts_at;  -- DP3
    return jsonb_build_object('id', v_existing.id, 'reference', v_existing.reference, 'starts_at', v_existing.starts_at,
      'fee_paise', v_existing.fee_paise);
  end if;
  if (select count(*) from public.appointments a where a.booked_by = v_uid and public.appointment_active(a.status) and a.starts_at > now())
     >= public.shop_setting('patient_max_upcoming', 6) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  perform public.partner_lock(v_link.doctor_id);
  select * into v_link from public.clinic_doctor_links where id = v_link.id;
  if not public.appointment_bookable(v_link.id) then
    raise exception 'not_bookable' using errcode = 'P0001';
  end if;
  select f.id, f.amount_paise into v_fee_id, v_fee from public.doctor_fees f
  where f.doctor_id = v_link.doctor_id and f.link_id = v_link.id order by f.set_at desc, f.id desc limit 1;
  if v_fee is null or public.doctor_fee_outside(v_fee) then
    raise exception 'not_bookable' using errcode = 'P0001';
  end if;
  if p_expected_fee_paise is distinct from v_fee then
    raise exception 'fee_changed' using errcode = 'P0001';
  end if;
  select s.starts_at, s.ends_at into v_slot from public.doctor_free_slots(v_link.doctor_id, v_link.id,
    (p_starts_at at time zone 'Asia/Kolkata')::date, 1) s where s.starts_at = p_starts_at;
  if v_slot.starts_at is null then
    raise exception 'slot_taken' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.appointments a where a.patient_profile_id = p_profile and a.doctor_id = v_link.doctor_id
             and a.mode = 'clinic' and public.appointment_active(a.status)
             and (a.starts_at at time zone 'Asia/Kolkata')::date = (p_starts_at at time zone 'Asia/Kolkata')::date) then
    raise exception 'already_booked' using errcode = 'P0001';
  end if;
  select pp.full_name, coalesce(pp.contact_phone, (select pr.phone from public.profiles pr where pr.id = v_uid))
    into v_name, v_phone from public.patient_profiles pp where pp.id = p_profile;
  for v_try in 1..5 loop
    v_ref := public.appointment_new_reference();
    begin
      insert into public.appointments (reference, patient_profile_id, booked_by, patient_name, patient_phone, doctor_id, clinic_id,
        link_id, starts_at, ends_at, buffer_minutes, fee_paise, fee_id)
      values (v_ref, p_profile, v_uid, left(btrim(v_name), 80), v_phone, v_link.doctor_id, v_link.clinic_id, v_link.id,
        v_slot.starts_at, v_slot.ends_at, public.shop_setting('doctor_slot_buffer_minutes', 0), v_fee, v_fee_id)
      returning id into v_id;
      exit;
    exception when unique_violation then
      if v_try = 5 then
        raise exception 'reference_unavailable' using errcode = 'P0001';
      end if;
    end;
  end loop;
  delete from public.slot_holds where account_id = v_uid and link_id = v_link.id and starts_at = p_starts_at;  -- DP3
  -- C7b-2: one notice per event, only after a real insert (never on the double-click return path).
  perform public.appointment_notify(v_id, case when p_action = 'appointment.rescheduled' then 'moved' else 'booked' end);
  perform public.write_audit(v_uid, p_action, 'appointment', v_id,
    case when p_request is null then jsonb_build_object('side', 'patient')
         else jsonb_build_object('side', 'patient', 'request_id', p_request) end);
  return jsonb_build_object('id', v_id, 'reference', v_ref, 'starts_at', v_slot.starts_at, 'fee_paise', v_fee);
end;
$function$;
