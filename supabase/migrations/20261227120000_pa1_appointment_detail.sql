-- PA1 (docs/specs/patient-appointment-detail.md §4): one appointment for the patient side, with its history and the
-- clinic's directions. Functions only: no table, policy or grant change on any table; my_appointments is untouched.
-- Rollback: roll the web app back first, then a new migration dropping my_appointment_detail(uuid).

create function public.my_appointment_detail(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
      'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise, 'payment_mode', a.payment_mode,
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
$$;
comment on function public.my_appointment_detail(uuid) is 'PA1 (docs/specs/patient-appointment-detail.md §4): one visit the caller may read (the my_appointments rule): the list keys plus clinic.listed/logo, directions (the listed clinic''s confirmed pin), created_at, phase (ahead/awaiting/unrecorded/closed) and history (C7c allow-list, full times, no actor or request ids).';
revoke execute on function public.my_appointment_detail(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_appointment_detail(uuid) to authenticated;
