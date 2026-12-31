-- DP4b (docs/specs/doctor-dp4-saved-and-reviews.md §4.2, §11): moderated reviews of completed visits. HCQ approves each
-- text before it is public. The public and the doctor see a first name, a month and the text; never an account, a
-- patient, a visit or a full name.
-- Replaced (latest live bodies): admin_audit_page (20261225120100), my_staff_alerts (20261228090100),
-- mark_staff_alerts_seen (20261209120200).
-- Rollback: roll the apps back, then a new migration restoring those bodies and dropping the new objects.

create table public.doctor_reviews (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id) on delete cascade,
  account_id uuid not null references auth.users (id) on delete cascade,
  doctor_id uuid not null references public.partners (id) on delete cascade,
  shown_name text,
  body text,
  version integer not null default 1,
  rejections integer not null default 0,
  status text not null default 'pending',
  submitted_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz,
  decided_by uuid,
  reject_reason text,
  report_state text,
  report_code text,
  reported_at timestamptz
);
comment on table public.doctor_reviews is
  'DP4: one review per completed visit (unique appointment_id). Personal data: the text may hold health details, so it is never logged, audited or put in an error. A deleted review keeps its row without text, name or reason. No CHECK on purpose: a failed CHECK would print the row; doctor_reviews_validate raises value-free errors.';
comment on column public.doctor_reviews.shown_name is 'First name of the account holder when the text was sent. Null: pages say Patient.';
comment on column public.doctor_reviews.version is 'Goes up with every change; decisions and reports name the version they were made on.';
comment on column public.doctor_reviews.decided_by is 'Staff member (auth.users id), kept without a foreign key like audit_log.actor_id.';
create index doctor_reviews_doctor_idx on public.doctor_reviews (doctor_id, status, submitted_at desc);
create index doctor_reviews_status_idx on public.doctor_reviews (status, submitted_at);
create index doctor_reviews_account_idx on public.doctor_reviews (account_id);
create index doctor_reviews_reported_idx on public.doctor_reviews (reported_at) where report_state = 'open';
alter table public.doctor_reviews enable row level security;
revoke all on public.doctor_reviews from public, anon, authenticated, service_role;

insert into public.app_settings (key, int_value) values
  ('review_window_days', 90), ('review_edit_after_reject_days', 14), ('review_writes_per_day', 10),
  ('staff_review_decisions_per_hour', 120)
on conflict (key) do nothing;
insert into public.staff_permissions (key, description, sort_order) values
  ('review.moderate', 'Read patient reviews of doctors before they are public, and approve or reject them.', 13)
on conflict (key) do nothing;
insert into public.staff_role_permissions (role_key, permission_key) values ('super_admin', 'review.moderate') on conflict do nothing;

create function public.doctor_reviews_validate()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_bad text;
begin
  v_bad := case
    when new.status not in ('pending', 'approved', 'rejected', 'deleted') then 'status'
    when (new.status = 'deleted') <> (new.body is null) then 'body'
    when new.body is not null and char_length(new.body) not between 20 and 1000 then 'body'
    when char_length(new.shown_name) not between 1 and 30 or (new.status = 'deleted' and new.shown_name is not null) then 'shown_name'
    when new.status in ('approved', 'rejected') and (new.decided_at is null or new.decided_by is null) then 'decided_at'
    when new.status = 'rejected' and new.reject_reason is null then 'reject_reason'
    when new.status in ('approved', 'deleted') and new.reject_reason is not null then 'reject_reason'
    when char_length(new.reject_reason) > 500 then 'reject_reason'
    when new.report_state not in ('open', 'kept', 'upheld') then 'report_state'
    when (new.report_state is null) <> (new.report_code is null) or (new.report_state is null) <> (new.reported_at is null) then 'report_state'
    when new.report_state in ('open', 'kept') and new.status not in ('approved', 'rejected') then 'report_state'
    when new.report_state = 'open' and new.status <> 'approved' then 'report_state'
    when new.report_code not in ('private_details', 'not_about_visit', 'abusive', 'untrue', 'other') then 'report_code'
  end;
  if v_bad is null and tg_op = 'UPDATE' then
    v_bad := case
      when (new.id, new.appointment_id, new.account_id, new.doctor_id) is distinct from (old.id, old.appointment_id, old.account_id, old.doctor_id) then 'id'
      when new.version <> old.version + 1 or new.rejections < old.rejections then 'version' end;
  end if;
  if v_bad is not null then
    raise exception 'invalid_field:%', v_bad using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger doctor_reviews_validate before insert or update on public.doctor_reviews
  for each row execute function public.doctor_reviews_validate();

-- ---------------------------------------------------------------------------------------------
-- Helpers (internal)
-- ---------------------------------------------------------------------------------------------
create function public.account_closing(p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_deletion_requests r where r.account_id = p_account and r.status = 'requested');
$$;
comment on function public.account_closing(uuid) is 'DP4: internal. The account has an open deletion request: its reviews are hidden from everyone else.';

create function public.review_text_clean(p_body text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_t text := btrim(regexp_replace(normalize(coalesce(p_body, ''), NFC), '\s+', ' ', 'g'));
  v_low text;
  v_digits text;
  v_from text := (select string_agg(chr(b + d), '' order by b, d)
                  from unnest(array[2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 3558]) b, generate_series(0, 9) d);
begin
  if char_length(v_t) not between 20 and 1000
     -- control, zero-width space and text-direction characters; the joiners (200C, 200D) belong to Hindi and stay
     or v_t ~ '[\u0001-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' then
    raise exception 'invalid_field:body' using errcode = '22023';
  end if;
  -- Contact details, on a folded copy (full-width and Indic digits become 0-9, joiners go, dates are taken out).
  v_low := regexp_replace(translate(lower(normalize(v_t, NFKC)), v_from, repeat('0123456789', 10)), '[\u200C\u200D]', '', 'g');
  v_digits := regexp_replace(regexp_replace(v_low, '\m[0-9]{1,2}[-/.][0-9]{1,2}[-/.]([0-9]{4}|[0-9]{2})\M', 'x', 'g'), '[\s().+-]', '', 'g');
  if v_digits ~ '[0-9]{10}' or v_low ~ '[^\s@]+@[^\s@]+' or v_low ~ '(https?:|www\.)'
     or v_low ~ '[a-z0-9]\.(com|in|org|net|co|info|me)(/|\M)' then
    raise exception 'contact_details' using errcode = 'P0001';
  end if;
  return v_t;
end;
$$;
comment on function public.review_text_clean(text) is 'DP4: internal. The review text with white space collapsed: 20-1000 characters (invalid_field:body), no phone number, email or link (contact_details). The error never holds the text.';

create function public.review_first_name(p_account uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_w text;
  v_word text;
begin
  select regexp_replace(normalize(full_name, NFC), '\s+', ' ', 'g') into v_w from public.profiles where id = p_account;
  foreach v_word in array coalesce(regexp_split_to_array(btrim(v_w), ' '), '{}') loop
    if lower(rtrim(v_word, '.')) = any (array['dr', 'mr', 'mrs', 'ms', 'miss', 'shri', 'sri', 'smt', 'km', 'prof',
         'डॉ', 'डॉक्टर', 'श्री', 'श्रीमती', 'सुश्री', 'कुमारी']) then
      continue;
    end if;
    return case when char_length(v_word) <= 30 and v_word !~ '[0-9@/:<>]' and v_word ~ '[[:alpha:]\u0900-\u0DFF]' then v_word end;
  end loop;
  return null;
end;
$$;
comment on function public.review_first_name(uuid) is 'DP4 (D6): internal. The account holder''s own first name for a public review, without a title; null when there is no usable one. Never the family member''s.';

create function public.review_conflict(p_doctor uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  -- The doctor themselves, or anyone in a clinic the doctor works with.
  select exists (select 1 from public.partners p join public.partner_applications a on a.id = p.application_id
                 where p.id = p_doctor and a.owner_user_id = p_account)
      or exists (select 1 from public.clinic_doctor_links l join public.partner_members m on m.partner_id = l.clinic_id
                 where l.doctor_id = p_doctor and l.state = 'active' and m.user_id = p_account and m.status = 'active');
$$;
comment on function public.review_conflict(uuid, uuid) is 'DP4: internal. The account is the doctor or an active member of a clinic the doctor works with: it may neither review the doctor nor decide their reviews.';

create function public.review_month(p_at timestamptz)
returns text language sql stable set search_path = '' as $$ select to_char(p_at at time zone 'Asia/Kolkata', 'YYYY-MM') $$;

-- Until when the caller may write for this visit.
create function public.review_until(p_starts_at timestamptz, p_status text, p_decided_at timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(p_starts_at + make_interval(days => greatest(public.shop_setting('review_window_days', 90), 1)),
    case when p_status = 'rejected' then p_decided_at + make_interval(days => greatest(public.shop_setting('review_edit_after_reject_days', 14), 0)) end);
$$;

-- ---------------------------------------------------------------------------------------------
-- The patient
-- ---------------------------------------------------------------------------------------------
create function public.my_reviews(p_appointment uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text;
  v_closing boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  v_name := public.review_first_name(v_uid);
  v_closing := public.account_closing(v_uid);
  return (select coalesce(jsonb_agg(z.j order by z.starts_at desc), '[]'::jsonb) from (
    select a.starts_at, jsonb_build_object(
      'appointment_id', a.id,
      'state', case when r.id is null or r.status = 'deleted' then 'none' else r.status end,
      'body', r.body,
      'reject_reason', case when r.status = 'rejected' then r.reject_reason end,
      'submitted_at', case when r.status <> 'deleted' then r.submitted_at end,
      'shown_name', case when r.status in ('pending', 'approved') then r.shown_name else v_name end,
      'until', u.until,
      'can_write', (r.id is null or r.status in ('deleted', 'rejected')) and a.status = 'completed' and now() < u.until and not v_closing
        and a.patient_profile_id in (select public.actable_profile_ids('read')) and not public.review_conflict(a.doctor_id, v_uid),
      'can_delete', coalesce(r.status <> 'deleted', false)) as j
    from public.appointments a
    left join public.doctor_reviews r on r.appointment_id = a.id
    cross join lateral (select public.review_until(a.starts_at, r.status, r.decided_at) as until) u
    where a.booked_by = v_uid and (p_appointment is null or a.id = p_appointment)
      and (r.account_id = v_uid or (a.status = 'completed' and a.patient_profile_id in (select public.actable_profile_ids('read'))))
    order by a.starts_at desc limit 100) z);
end;
$$;
comment on function public.my_reviews(uuid) is 'DP4: for the caller''s completed visits (one, or the newest 100): the review''s state, text, HCQ''s reason when rejected, the name it shows, and whether it can be written or deleted now.';

create function public.save_doctor_review(p_appointment uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  a public.appointments%rowtype;
  r public.doctor_reviews%rowtype;
  v_body text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('doctor_reviews:' || v_uid::text, 0));
  select x.* into a from public.appointments x
  where x.id = p_appointment and x.booked_by = v_uid and x.patient_profile_id in (select public.actable_profile_ids('read'));
  if a.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if a.status <> 'completed' then
    raise exception 'not_completed' using errcode = 'P0001';
  end if;
  if public.account_closing(v_uid) then
    raise exception 'deletion_requested' using errcode = 'P0001';
  end if;
  if public.review_conflict(a.doctor_id, v_uid) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  select * into r from public.doctor_reviews where appointment_id = a.id for update;
  if r.status in ('pending', 'approved') then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  if now() >= public.review_until(a.starts_at, r.status, r.decided_at) then
    raise exception 'review_closed' using errcode = 'P0001';
  end if;
  v_body := public.review_text_clean(p_body);
  -- Counts saved texts: any refusal above or below rolls its count back with it.
  if not public.rate_limit_hit(encode(sha256(convert_to('doctor_review:' || v_uid::text, 'UTF8')), 'hex'), 86400,
                               greatest(public.shop_setting('review_writes_per_day', 10), 1)) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if r.id is null then
    insert into public.doctor_reviews (appointment_id, account_id, doctor_id, shown_name, body)
    values (a.id, v_uid, a.doctor_id, public.review_first_name(v_uid), v_body)
    on conflict (appointment_id) do nothing returning * into r;
    if r.id is null then
      raise exception 'already_reviewed' using errcode = 'P0001';
    end if;
    perform public.write_audit(v_uid, 'review.submitted', 'doctor_review', r.id, jsonb_build_object('side', 'patient'));
  else
    -- HCQ's last reason stays with an edited text, so the next reviewer sees it.
    update public.doctor_reviews set body = v_body, shown_name = public.review_first_name(v_uid), status = 'pending',
      submitted_at = clock_timestamp(), decided_at = null, decided_by = null, report_state = null, report_code = null, reported_at = null,
      version = version + 1
    where id = r.id;
    perform public.write_audit(v_uid, case r.status when 'rejected' then 'review.edited' else 'review.submitted' end, 'doctor_review', r.id,
                               jsonb_build_object('side', 'patient'));
  end if;
end;
$$;
comment on function public.save_doctor_review(uuid, text) is 'DP4: the account that booked a completed visit sends its review, or a new text for a rejected one. Always pending until HCQ approves it.';

create function public.delete_doctor_review(p_appointment uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  update public.doctor_reviews set status = 'deleted', body = null, shown_name = null, reject_reason = null,
    report_state = null, report_code = null, reported_at = null, version = version + 1
  where appointment_id = p_appointment and account_id = (select auth.uid()) and status <> 'deleted'
  returning id into v_id;
  if v_id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform public.write_audit((select auth.uid()), 'review.deleted', 'doctor_review', v_id, jsonb_build_object('side', 'patient'));
end;
$$;
comment on function public.delete_doctor_review(uuid) is 'DP4 (D4): the author deletes a review in any state. The text, name and reason go; an empty marker row stays.';

create function public.purge_account_saved_and_reviews(p_account uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.account_closing(p_account) then
    raise exception 'not_requested' using errcode = 'P0001';
  end if;
  delete from public.saved_doctors where account_id = p_account;
  delete from public.doctor_reviews where account_id = p_account;
end;
$$;
comment on function public.purge_account_saved_and_reviews(uuid) is 'DP4 (D7): deletes an account''s saved doctors and reviews, only while its deletion request is open. For the account erasure process, which is not built yet (HCQ retention rules); nothing calls it today.';

-- ---------------------------------------------------------------------------------------------
-- The doctor (doctor_owner_record always runs first)
-- ---------------------------------------------------------------------------------------------
create function public.my_doctor_reviews(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_p public.partners;
begin
  v_p := public.doctor_owner_record(p_workspace);
  return (select coalesce(jsonb_agg(z.j order by z.submitted_at desc, z.id), '[]'::jsonb) from (
    select r.id, r.submitted_at, jsonb_build_object('id', r.id, 'version', r.version, 'name', r.shown_name,
      'month', public.review_month(r.submitted_at), 'body', r.body, 'report_state', r.report_state) as j
    from public.doctor_reviews r
    where r.doctor_id = v_p.id and r.status = 'approved' and not public.account_closing(r.account_id)
    order by r.submitted_at desc, r.id limit 100) z);
end;
$$;
comment on function public.my_doctor_reviews(uuid) is 'DP4 (D5): the doctor''s own approved reviews (newest 100), as the public sees them, plus the state of their report. Never an account, visit or full name.';

create function public.report_doctor_review(p_workspace uuid, p_id uuid, p_version integer, p_code text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_p public.partners;
  r public.doctor_reviews%rowtype;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_code is null or p_code not in ('private_details', 'not_about_visit', 'abusive', 'untrue', 'other') then
    raise exception 'invalid_field:code' using errcode = '22023';
  end if;
  select * into r from public.doctor_reviews where id = p_id and doctor_id = v_p.id for update;
  if r.id is null or r.status <> 'approved' or public.account_closing(r.account_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if r.report_state is not null then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if r.version is distinct from p_version then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  update public.doctor_reviews set report_state = 'open', report_code = p_code, reported_at = clock_timestamp(), version = version + 1 where id = r.id;
  perform public.write_audit((select auth.uid()), 'review.reported', 'doctor_review', r.id, jsonb_build_object('side', 'doctor'));
end;
$$;
comment on function public.report_doctor_review(uuid, uuid, integer, text) is 'DP4 (D5): the doctor reports an approved review, once per text, with a code only (no free text, so no patient detail is typed). It stays public until HCQ decides.';

-- ---------------------------------------------------------------------------------------------
-- HCQ
-- ---------------------------------------------------------------------------------------------
create function public.admin_reviews(p_tab text, p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
  v_rows jsonb;
begin
  perform public.staff_require('review.moderate');
  if coalesce(p_tab, '') not in ('pending', 'reported', 'approved', 'rejected') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(z.j order by z.k, z.id), '[]'::jsonb) into v_rows from (
    select r.id, k.k, jsonb_build_object('id', r.id, 'version', r.version, 'status', r.status, 'name', r.shown_name, 'body', r.body,
      'submitted_at', r.submitted_at, 'decided_at', r.decided_at,
      'decided_by', (select s.display_name from public.staff_members s where s.user_id = r.decided_by),
      'reject_reason', r.reject_reason, 'rejections', r.rejections,
      'report_state', r.report_state, 'report_code', r.report_code, 'reported_at', r.reported_at,
      'doctor', jsonb_build_object('id', p.id, 'reference', p.reference, 'name', public.partner_listing_name(p.application_id)),
      'own_record', r.account_id = (select auth.uid()) or public.review_conflict(r.doctor_id, (select auth.uid()))) as j
    from public.doctor_reviews r join public.partners p on p.id = r.doctor_id
    -- Waiting work oldest first, decided work newest first.
    cross join lateral (select case p_tab when 'pending' then extract(epoch from r.submitted_at) when 'reported' then extract(epoch from r.reported_at)
                               else -extract(epoch from r.decided_at) end as k) k
    where case p_tab when 'reported' then r.status = 'approved' and r.report_state = 'open' else r.status = p_tab end
      and not public.account_closing(r.account_id)
    order by k.k, r.id limit 51 offset (v_page - 1) * 50) z;
  return jsonb_build_object('rows', case when jsonb_array_length(v_rows) > 50 then v_rows - 50 else v_rows end,
                            'more', jsonb_array_length(v_rows) > 50);
end;
$$;
comment on function public.admin_reviews(text, integer) is 'DP4: review.moderate. Reviews waiting, reported, approved or rejected, 50 a page. The name as shown only; never the account, the visit or the full name.';

create function public.admin_review_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.staff_require('review.moderate');
  return (select jsonb_build_object('pending', count(*) filter (where r.status = 'pending'),
                                    'reported', count(*) filter (where r.status = 'approved' and r.report_state = 'open'))
          from public.doctor_reviews r
          where (r.status = 'pending' or r.report_state = 'open') and not public.account_closing(r.account_id)
            and r.account_id <> (select auth.uid()) and not public.review_conflict(r.doctor_id, (select auth.uid())));
end;
$$;
comment on function public.admin_review_counts() is 'DP4: review.moderate. How many reviews wait for the caller, and how many are reported (never their own records).';

create function public.admin_decide_review(p_id uuid, p_version integer, p_decision text, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  r public.doctor_reviews%rowtype;
begin
  perform public.staff_require('review.moderate');
  if coalesce(p_decision, '') not in ('approve', 'reject', 'keep') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['review.approved', 'review.rejected', 'review.report_kept'], 'staff_review_decisions_per_hour', 120);
  select * into r from public.doctor_reviews where id = p_id for update;
  if r.id is null or r.status = 'deleted' or public.account_closing(r.account_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if r.account_id = v_uid or public.review_conflict(r.doctor_id, v_uid) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  -- Nobody decides on a text, report or state they have not seen.
  if r.version is distinct from p_version
     or (p_decision = 'approve' and r.status <> 'pending')
     or (p_decision = 'reject' and r.status not in ('pending', 'approved'))
     or (p_decision = 'keep' and r.report_state is distinct from 'open') then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  if p_decision = 'reject' and not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_decision = 'approve' then
    update public.doctor_reviews set status = 'approved', decided_at = clock_timestamp(), decided_by = v_uid, reject_reason = null,
      version = version + 1 where id = r.id;
  elsif p_decision = 'reject' then
    update public.doctor_reviews set status = 'rejected', decided_at = clock_timestamp(), decided_by = v_uid, reject_reason = btrim(p_reason),
      rejections = rejections + 1, report_state = case when report_state = 'open' then 'upheld' else report_state end, version = version + 1
    where id = r.id;
  else
    update public.doctor_reviews set report_state = 'kept', version = version + 1 where id = r.id;
  end if;
  perform public.write_audit(v_uid, case p_decision when 'approve' then 'review.approved' when 'reject' then 'review.rejected' else 'review.report_kept' end,
                             'doctor_review', r.id, jsonb_build_object('side', 'hcq'));
end;
$$;
comment on function public.admin_decide_review(uuid, integer, text, text) is 'DP4: review.moderate, never the caller''s own review, record or clinic. approve (pending), reject (pending or approved; a reason the patient sees, never audited), keep (closes an open report). stale_request when anything changed since the caller read it.';

-- ---------------------------------------------------------------------------------------------
-- The public
-- ---------------------------------------------------------------------------------------------
create function public.directory_doctor_reviews(p_reference text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_doctor uuid;
begin
  if p_reference is null or p_reference !~ '^DOC-[A-Z2-9]{6}$' then
    return null;
  end if;
  select p.id into v_doctor from public.partners p
  where p.reference = p_reference and p.partner_type = 'independent_doctor'
    and cardinality(public.partner_listing_reasons(p.application_id)) = 0;
  if v_doctor is null then
    return null;
  end if;
  return jsonb_build_object('reviews', (select coalesce(jsonb_agg(z.j order by z.submitted_at desc, z.id), '[]'::jsonb) from (
    select r.id, r.submitted_at, jsonb_strip_nulls(jsonb_build_object('name', r.shown_name, 'month', public.review_month(r.submitted_at), 'body', r.body)) as j
    from public.doctor_reviews r
    where r.doctor_id = v_doctor and r.status = 'approved' and not public.account_closing(r.account_id)
    order by r.submitted_at desc, r.id limit 50) z));
end;
$$;
comment on function public.directory_doctor_reviews(text) is 'DP4 (D3): a listed doctor''s approved reviews (newest 50) for the web server: first name, month sent and text, nothing else. No ids at all.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array['doctor_reviews_validate()', 'account_closing(uuid)', 'review_text_clean(text)', 'review_first_name(uuid)',
    'review_conflict(uuid, uuid)', 'review_month(timestamptz)', 'review_until(timestamptz, text, timestamptz)', 'my_reviews(uuid)',
    'save_doctor_review(uuid, text)', 'delete_doctor_review(uuid)', 'purge_account_saved_and_reviews(uuid)', 'my_doctor_reviews(uuid)',
    'report_doctor_review(uuid, uuid, integer, text)', 'admin_reviews(text, integer)', 'admin_review_counts()',
    'admin_decide_review(uuid, integer, text, text)', 'directory_doctor_reviews(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated, service_role';
  end loop;
end;
$$;
grant execute on function public.my_reviews(uuid) to authenticated;
grant execute on function public.save_doctor_review(uuid, text) to authenticated;
grant execute on function public.delete_doctor_review(uuid) to authenticated;
grant execute on function public.my_doctor_reviews(uuid) to authenticated;
grant execute on function public.report_doctor_review(uuid, uuid, integer, text) to authenticated;
grant execute on function public.admin_reviews(text, integer) to authenticated;
grant execute on function public.admin_review_counts() to authenticated;
grant execute on function public.admin_decide_review(uuid, integer, text, text) to authenticated;
grant execute on function public.directory_doctor_reviews(text) to service_role;
grant execute on function public.purge_account_saved_and_reviews(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Replaced bodies (grants are kept by create or replace)
-- ---------------------------------------------------------------------------------------------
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
            or p_action like 'review.%')  -- DP4
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    -- BP0a (OD-12): a patient's own booking actions show no actor, and cannot be found by actor.
    select l.id, l.created_at,
           case when (l.action like 'appointment.%' or l.action like 'review.%') and coalesce(l.metadata ->> 'side', 'patient') = 'patient' then null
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
           or l.action like 'review.%')  -- DP4
      and (p_action is null or l.action = p_action)
      and (p_actor is null or (l.actor_id = p_actor
           and not ((l.action like 'appointment.%' or l.action like 'review.%') and coalesce(l.metadata ->> 'side', 'patient') = 'patient')))
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_staff_alerts(p_limit integer DEFAULT 50)
 RETURNS TABLE(kind text, partner_id uuid, ref_id uuid, shop_name text, reference text, change_kind shop_change_kind, since timestamp with time zone, is_new boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_senior boolean;
  v_seen timestamptz;
  v_shop boolean := public.has_permission('partner.shop.decide');
  v_clinic boolean := public.has_permission('partner.clinic.decide');  -- C11
  v_review boolean := public.has_permission('review.moderate');  -- DP4
begin
  if v_uid is null or not (v_shop or v_clinic or v_review) then
    return;
  end if;
  v_senior := public.shop_is_senior();
  select m.seen_at into v_seen from public.staff_alert_marks m where m.staff_user_id = v_uid;
  return query
    with live as (
      select p.id, p.reference, p.profile_state, p.submitted_at, p.escalated_at, s.display_name
      from public.partners p
      join public.partner_applications a on a.id = p.application_id and a.status = 'approved'
      join public.shop_profiles s on s.partner_id = p.id
      where v_shop and p.partner_type = 'shop' and p.owner_user_id <> v_uid
    ), items as (
      select case when r.escalated_at is null then 'change_requested' else 'change_escalated' end as k,
             l.id as pid, r.id as rid, l.display_name, l.reference, r.kind as ck,
             coalesce(r.escalated_at, r.created_at) as at
      from public.shop_change_requests r join live l on l.id = r.partner_id
      where r.status = 'pending' and (r.escalated_at is null or v_senior)
      union all
      select case when l.escalated_at is null then 'profile_submitted' else 'profile_escalated' end,
             l.id, null::uuid, l.display_name, l.reference, null::public.shop_change_kind,
             coalesce(l.escalated_at, l.submitted_at)
      from live l
      where l.profile_state = 'in_review' and (l.escalated_at is null or v_senior)
      union all
      -- C11 §6.6: one row per clinic with visible photos no one has looked at yet (never the caller's own clinic).
      select 'clinic_photos_new', p.id, null::uuid, coalesce(max(c.display_name), max(a.business_name)), p.reference,
             null::public.shop_change_kind, max(ph.created_at)
      from public.clinic_photos ph
      join public.partners p on p.id = ph.partner_id and p.partner_type = 'clinic'
      join public.partner_applications a on a.id = p.application_id and a.status = 'approved'
      left join public.clinic_profiles c on c.partner_id = p.id
      where v_clinic and ph.reviewed_at is null and ph.removed_at is null and ph.hidden_at is null
        and p.owner_user_id <> v_uid
        and not exists (select 1 from public.partner_members m where m.partner_id = p.id and m.user_id = v_uid and m.status = 'active')
      group by p.id, p.reference
      union all
      -- DP4: one row per doctor with reviews waiting, and one per doctor with reported ones (never the caller's own).
      select case when r.report_state = 'open' then 'reviews_reported' else 'reviews_pending' end, p.id, null::uuid,
             public.partner_listing_name(p.application_id), p.reference, null::public.shop_change_kind,
             max(coalesce(r.reported_at, r.submitted_at))
      from public.doctor_reviews r join public.partners p on p.id = r.doctor_id
      where v_review and (r.status = 'pending' or r.report_state = 'open') and r.account_id <> v_uid
        and not public.review_conflict(r.doctor_id, v_uid) and not public.account_closing(r.account_id)
      group by 1, p.id, p.application_id, p.reference
    )
    select i.k, i.pid, i.rid, i.display_name, i.reference, i.ck, i.at,
           i.at > coalesce(v_seen, '-infinity'::timestamptz)
    from items i
    order by i.at desc, i.pid, i.rid nulls first
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mark_staff_alerts_seen()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not (public.has_permission('partner.shop.decide')
     or public.has_permission('partner.clinic.decide') or public.has_permission('review.moderate')) then
    return;
  end if;
  insert into public.staff_alert_marks (staff_user_id, seen_at) values (v_uid, clock_timestamp())
  on conflict (staff_user_id) do update set seen_at = excluded.seen_at;
end;
$function$;
comment on function public.my_staff_alerts(integer) is 'P2 §4.5 (E6), C11 §6.6, DP4: open work the caller can act on: shop change requests and profiles in review (partner.shop.decide; escalated ones for senior reviewers only), clinics with unreviewed photos (partner.clinic.decide), and doctors with waiting or reported reviews (review.moderate; the doctor''s name is in shop_name). Excludes the caller''s own records and suspended shops. Never returns reasons or values.';
update public.staff_permissions set description = 'See the audit log: staff, partner, booking and review events (patient identities are not shown).'
where key = 'audit.read';
