-- C7c (docs/specs/clinic-c7c-appointment-detail.md §6): partner appointment list views and the per-visit detail.
-- Functions only: no table, policy or grant change on any table. appointment_partner_rows keeps its signature, keys
-- and limits for the deployed app (it now builds each row through the shared helper below).
-- Rollback: a new migration restoring the BP0a body of appointment_partner_rows (20261225120000) and revoking the
-- two new my_workspace_* functions; roll the partner app back first.

-- ---------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------

-- One visit as the partner list shows it (same keys, masking and can_* rules as BP0a), shared by list and detail.
-- Takes the id (not the row type) so the database API never exposes it as a computed column of appointments.
create function public.appointment_partner_row(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'reference', a.reference,
    'patient_name', case when d.id is null then a.patient_name else 'Patient' end,
    'patient_phone', case when d.id is null and a.starts_at > now() - make_interval(days => public.shop_setting('appointment_phone_days', 7))
                          then a.patient_phone end,
    'doctor', jsonb_build_object('reference', dp.reference, 'name', public.partner_listing_name(dp.application_id)),
    'clinic', jsonb_build_object('reference', cp.reference, 'name', public.partner_listing_name(cp.application_id)),
    'starts_at', a.starts_at, 'ends_at', a.ends_at, 'fee_paise', a.fee_paise, 'status', a.status,
    'cancelled_side', a.cancelled_side, 'cancel_code', a.cancel_code,
    'needs_attention', public.appointment_active(a.status) and a.starts_at > now() and not public.appointment_slot_valid(a.id),
    'can_check_in', public.appointment_status_allowed(a.status, 'checked_in', a.starts_at),
    'can_complete', public.appointment_status_allowed(a.status, 'completed', a.starts_at),
    'can_no_show', public.appointment_status_allowed(a.status, 'no_show', a.starts_at),
    'can_cancel', public.appointment_status_allowed(a.status, 'cancelled', a.starts_at))
  from public.appointments a
  join public.partners dp on dp.id = a.doctor_id
  join public.partners cp on cp.id = a.clinic_id
  left join lateral (select r.id from public.account_deletion_requests r where r.account_id = a.booked_by
                     and r.status = 'requested' and r.cancelled_at is null limit 1) d on true
  where a.id = p_id;
$$;
comment on function public.appointment_partner_row(uuid) is 'C7c: internal. One visit as partners see it (BP0a keys, masking and can_* rules); used by appointment_partner_rows and my_workspace_appointment.';
revoke execute on function public.appointment_partner_row(uuid) from public, anon, authenticated, service_role;

-- The caller's party for a clinic or doctor workspace: (party id, side, role). Raises not_authenticated / not_found
-- through the existing access helpers (approved parties and active members only).
create function public.appointment_workspace_party(p_workspace uuid, out party_id uuid, out side text, out role text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.partners;
begin
  if (select p.partner_type from public.partners p where p.application_id = p_workspace) = 'clinic' then
    v := public.clinic_member_access(p_workspace, array['owner', 'clinic_admin', 'clinic_staff']);
    party_id := v.id;
    side := 'clinic';
    -- clinic_member_role never answers clinic_staff (C7b-1), so read the caller's active membership directly.
    select m.role into role from public.partner_members m
    where m.partner_id = v.id and m.user_id = (select auth.uid()) and m.status = 'active';
  else
    v := public.doctor_owner_record(p_workspace);
    party_id := v.id;
    side := 'doctor';
    role := 'doctor';
  end if;
end;
$$;
comment on function public.appointment_workspace_party(uuid) is 'C7c: internal. The caller''s clinic (any active member role) or doctor record for a workspace, with the side and the caller''s role; else not_authenticated / not_found.';
revoke execute on function public.appointment_workspace_party(uuid) from public, anon, authenticated, service_role;

-- The range of visit start dates (IST) a role may read: clinic staff yesterday to today+13 (the C7b-1 window),
-- everyone else today-30 to today+60 (the C7a/BP0a window).
create function public.appointment_partner_window(p_role text, out from_day date, out to_day date)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_role = 'clinic_staff' then public.ist_today() - 1 else public.ist_today() - 30 end,
         case when p_role = 'clinic_staff' then public.ist_today() + 13 else public.ist_today() + 60 end;
$$;
comment on function public.appointment_partner_window(text) is 'C7c: internal. Readable visit dates per role: clinic_staff today-1..today+13, others today-30..today+60 (IST).';
revoke execute on function public.appointment_partner_window(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- appointment_partner_rows: same signature, checks, limit and keys; rows built by the shared helper.
-- ---------------------------------------------------------------------------------------------
create or replace function public.appointment_partner_rows(p_clinic uuid, p_doctor uuid, p_from date, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_from < public.ist_today() - 30 or p_from > public.ist_today() + 60 then
    raise exception 'invalid_field:from' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > 14 then
    raise exception 'invalid_field:days' using errcode = '22023';
  end if;
  return (select coalesce(jsonb_agg(public.appointment_partner_row(z.id) order by z.starts_at), '[]'::jsonb) from (
    select a.id, a.starts_at from public.appointments a
    where (p_clinic is null or a.clinic_id = p_clinic) and (p_doctor is null or a.doctor_id = p_doctor)
      and a.starts_at >= (p_from::timestamp) at time zone 'Asia/Kolkata'
      and a.starts_at < ((p_from + p_days)::timestamp) at time zone 'Asia/Kolkata'
    limit 500) z);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- List views
-- ---------------------------------------------------------------------------------------------
create function public.my_workspace_appointment_list(p_workspace uuid, p_view text, p_from date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    where (case when v.side = 'clinic' then a.clinic_id else a.doctor_id end) = v.party_id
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
      where (case when v.side = 'clinic' then a.clinic_id else a.doctor_id end) = v.party_id
        and a.starts_at >= (v_lo::timestamp) at time zone 'Asia/Kolkata'
        and a.starts_at < ((v_hi + 1)::timestamp) at time zone 'Asia/Kolkata'
        and case p_view
              when 'cancelled' then a.status = 'cancelled' and a.cancel_code is distinct from 'rescheduled'
              else a.status <> 'cancelled'
            end
      offset 300 limit 1),
    'rows', v_rows);
end;
$$;
comment on function public.my_workspace_appointment_list(uuid, text, date) is 'C7c §6.1: a clinic member''s or doctor''s visits for one view (upcoming from p_from for 7 days, past 30 days, cancelled), ordered then limited to 300, inside the caller''s window; clinic staff read upcoming only.';

-- ---------------------------------------------------------------------------------------------
-- One visit
-- ---------------------------------------------------------------------------------------------
create function public.my_workspace_appointment(p_workspace uuid, p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
  where x.reference = p_reference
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
$$;
comment on function public.my_workspace_appointment(uuid, text) is 'C7c §6.1: one visit by reference for a clinic member or the doctor, inside the caller''s window: the list row plus created_on, payment_mode, speciality, address, role, history (allow-listed audit events, no actor ids) and the caller''s unread notice ids for it.';

revoke execute on function public.my_workspace_appointment_list(uuid, text, date) from public, anon, authenticated, service_role;
revoke execute on function public.my_workspace_appointment(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.my_workspace_appointment_list(uuid, text, date) to authenticated;
grant execute on function public.my_workspace_appointment(uuid, text) to authenticated;
