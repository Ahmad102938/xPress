-- DP1c doctor photo, and the reviewed kinds education and photo (docs/specs/doctor-dp1-profile-details.md §13).
-- HCQ reviews a photo before patients see it; it never affects the badge. Files that are no longer needed are
-- deleted from storage by the daily purge job (nothing else deletes shop_files bytes).
-- Replaced (latest live bodies): shop_files_validate, start/finalize/discard_doctor_file, doctor_file_in_use,
-- admin_open_doctor_file, request_doctor_change, admin_decide_doctor_change, doctor_staff_record,
-- my_doctor_profile, admin_doctor_get.
-- Rollback: a new migration restoring those bodies; doctor_photo_purges may stay.

create table public.doctor_photo_purges (
  file_id uuid primary key references public.shop_files (id) on delete restrict,
  claimed_until timestamptz,
  bytes_deleted_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.doctor_photo_purges is 'DP1: the purge job''s lease and result per doctor photo file. No API role has any privilege.';
alter table public.doctor_photo_purges enable row level security;
revoke all on public.doctor_photo_purges from public, anon, authenticated, service_role;

create function public.doctor_photo_key(p_partner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(d.photo_file_id::text, 8) from public.doctor_profiles d
  where d.partner_id = p_partner and d.photo_file_id is not null and public.shop_file_intact(d.photo_file_id);
$$;
comment on function public.doctor_photo_key(uuid) is 'DP1: internal. The cache key of the approved, intact photo, else null.';
revoke execute on function public.doctor_photo_key(uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_files_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.storage_path !~ ('^' || new.owner_user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$') then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if not (new.declared_mime = any (case new.purpose when 'logo' then array['image/jpeg', 'image/png']
                                    when 'agreement' then array['application/pdf']  -- C3b-2
                                    when 'doctor_photo' then array['image/jpeg']  -- DP1
                                    when 'clinic_photo' then array['image/jpeg']  -- C11: resized in the browser
                                    else array['application/pdf', 'image/jpeg', 'image/png'] end)) then
    raise exception 'invalid_field:declared_mime' using errcode = '22023';
  end if;
  if new.purpose = 'agreement' and new.storage_path !~ '\.pdf$' then  -- C3b-2
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if new.purpose in ('clinic_photo', 'doctor_photo') and new.storage_path !~ '\.jpg$' then  -- C11
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  if new.purpose = 'doctor_photo' and new.declared_size > 2097152 then  -- DP1
    raise exception 'invalid_field:declared_size' using errcode = '22023';
  end if;
  if new.declared_size not between 1 and 5242880 then
    raise exception 'invalid_field:declared_size' using errcode = '22023';
  end if;
  if new.state not in ('pending_check', 'uploaded') then
    raise exception 'invalid_field:state' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.owner_user_id <> old.owner_user_id
     or new.storage_path <> old.storage_path or new.purpose <> old.purpose) then
    raise exception 'invalid_field:storage_path' using errcode = '22023';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.start_doctor_file(p_workspace uuid, p_purpose text, p_mime text, p_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_purpose public.shop_file_purpose;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_expires timestamptz;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  if coalesce(p_purpose, '') not in ('credential_proof', 'agreement', 'doctor_photo') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_purpose := p_purpose::public.shop_file_purpose;
  if p_mime is null or not (p_mime = any (case p_purpose when 'agreement' then array['application/pdf']
                                          when 'doctor_photo' then array['image/jpeg']  -- DP1
                                          else array['application/pdf', 'image/jpeg', 'image/png'] end))
     or p_size is null or p_size < 1 or p_size > (case p_purpose when 'doctor_photo' then 2097152 else 5242880 end) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '1 hour')
     >= public.shop_setting('partner_max_uploads_per_hour', 20)
     or (select count(*) from public.shop_files where owner_user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.shop_setting('partner_max_uploads_per_day', 60) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.shop_files where partner_id = v_p.id and purpose = v_purpose
      and state = 'pending_check' and deleted_at is null and pending_expires_at > now()) >= 3 then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_path := v_uid::text || '/' || v_id::text || '.' ||
    case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' else 'png' end;
  v_expires := now() + make_interval(hours => public.shop_setting('partner_pending_upload_hours', 3));
  insert into public.shop_files (id, partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, v_p.id, v_uid, v_purpose, v_path, p_mime, p_size, v_expires);
  perform public.write_audit(v_uid, 'shop_file.upload_started', 'shop_file', v_id, jsonb_build_object('doc_type', p_purpose));
  return jsonb_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$function$;
CREATE OR REPLACE FUNCTION public.finalize_doctor_file(p_workspace uuid, p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_file public.shop_files%rowtype;
  v_mime text;
  v_size bigint;
  v_version text;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_file from public.shop_files
  where id = p_file and partner_id = v_p.id and owner_user_id = v_uid and purpose in ('credential_proof', 'agreement', 'doctor_photo') for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.state = 'uploaded' and v_file.deleted_at is null then
    return;
  end if;
  if v_file.deleted_at is not null or v_file.state <> 'pending_check' or v_file.pending_expires_at <= now() then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;
  select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint, o.version into v_mime, v_size, v_version
  from storage.objects o where o.bucket_id = 'partner-documents' and o.name = v_file.storage_path;
  if not found then
    raise exception 'upload_missing' using errcode = 'P0001';
  end if;
  if v_mime is distinct from v_file.declared_mime or v_size is null or v_size < 1 or v_size > (case v_file.purpose when 'doctor_photo' then 2097152 else 5242880 end) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  update public.shop_files set state = 'uploaded', size_bytes = v_size, object_version = v_version, uploaded_at = now()
  where id = p_file;
  perform public.write_audit(v_uid, 'shop_file.uploaded', 'shop_file', p_file, jsonb_build_object('doc_type', v_file.purpose));
end;
$function$;
CREATE OR REPLACE FUNCTION public.discard_doctor_file(p_workspace uuid, p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_file public.shop_files%rowtype;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select * into v_file from public.shop_files where id = p_file and partner_id = v_p.id
    and purpose in ('credential_proof', 'agreement', 'doctor_photo') for update;
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_file.deleted_at is not null then
    return;
  end if;
  if public.doctor_file_in_use(p_file) then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.shop_files set deleted_at = now() where id = p_file;
  perform public.write_audit((select auth.uid()), 'shop_file.discarded', 'shop_file', p_file, jsonb_build_object('doc_type', v_file.purpose));
end;
$function$;
CREATE OR REPLACE FUNCTION public.doctor_file_in_use(p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.doctor_change_requests r where r.file_id = p_file
                 and (r.status = 'pending' or (r.status = 'approved' and r.kind <> 'photo')))  -- DP1: an old photo is not evidence
      or exists (select 1 from public.doctor_profiles d where d.photo_file_id = p_file)
      or exists (select 1 from public.doctor_profiles d where d.agreement_file_id = p_file)
      or exists (select 1 from public.doctor_verifications v where v.agreement_file_id = p_file);
$function$;
CREATE OR REPLACE FUNCTION public.admin_open_doctor_file(p_file uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_file public.shop_files%rowtype;
begin
  perform public.staff_require('partner.doctor.read');
  select f.* into v_file from public.shop_files f join public.partners p on p.id = f.partner_id
  where f.id = p_file and p.partner_type = 'independent_doctor'
    and ((f.purpose in ('credential_proof', 'doctor_photo') and exists (select 1 from public.doctor_change_requests r where r.file_id = f.id))
         or (f.purpose = 'agreement' and (exists (select 1 from public.doctor_profiles d where d.agreement_file_id = f.id)
                                          or exists (select 1 from public.doctor_verifications v where v.agreement_file_id = f.id))));
  if v_file.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.shop_file_intact(v_file.id) then
    raise exception 'file_unavailable' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['partner_document.opened', 'shop_file.opened'], 'staff_document_opens_per_hour', 120);
  perform public.write_audit(v_uid, 'shop_file.opened', 'shop_file', v_file.id, jsonb_build_object('doc_type', v_file.purpose));
  return v_file.storage_path;
end;
$function$;
CREATE OR REPLACE FUNCTION public.doctor_staff_record(p_partner uuid)
 RETURNS partners
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners%rowtype;
begin
  perform public.staff_require('partner.doctor.decide');
  select * into v_p from public.partners where id = p_partner and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select a.owner_user_id from public.partner_applications a where a.id = v_p.application_id) = (select auth.uid()) then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  perform public.staff_action_cap(array['doctor_profile.verified', 'doctor_profile.verification_revoked', 'doctor_profile.booking_set',
    'doctor_profile.change_approved', 'doctor_profile.change_rejected', 'doctor_profile.photo_removed_by_staff'],  -- C3b-2
    'staff_doctor_decisions_per_hour', 120);
  perform public.partner_lock(p_partner);
  return v_p;
end;
$function$;
CREATE OR REPLACE FUNCTION public.request_doctor_change(p_workspace uuid, p_kind text, p_proposed jsonb, p_file uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_proposed jsonb;
  v_current jsonb;
  v_id uuid;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  v_proposed := public.doctor_change_normalise(p_kind, p_proposed);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  if not public.partner_type_details_ok('independent_doctor', v_a.type_details || public.doctor_change_details(p_kind, v_proposed), false) then
    raise exception 'invalid_field:%', (select k from jsonb_object_keys(v_proposed) k order by k limit 1) using errcode = '22023';
  end if;
  if p_kind = 'consult_mode' and p_file is not null then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  if p_kind <> 'consult_mode' and p_file is null then
    raise exception 'file_required' using errcode = 'P0001';
  end if;
  v_current := public.doctor_change_current(v_a.id, p_kind);
  if p_kind = 'photo' then
    v_proposed := jsonb_build_object('photo_file_id', p_file);
  elsif p_kind = 'registration' and not v_proposed ? 'registration_year' and v_current ? 'registration_year'
        and v_proposed = v_current - 'registration_year' then
    v_proposed := v_current;  -- DP1: an older app sends no year; it is kept only for the same number and council
  end if;
  if v_current = v_proposed then
    raise exception 'no_change' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_change_requests where partner_id = v_p.id and kind = p_kind and status = 'pending') then
    raise exception 'already_pending' using errcode = 'P0001';
  end if;
  if p_file is not null and (
       not exists (select 1 from public.shop_files f where f.id = p_file and f.partner_id = v_p.id and f.purpose = (case p_kind when 'photo' then 'doctor_photo' else 'credential_proof' end)::public.shop_file_purpose
                   and f.state = 'uploaded' and f.deleted_at is null)
       or not public.shop_file_intact(p_file)
       or exists (select 1 from public.doctor_change_requests r where r.file_id = p_file and r.status in ('pending', 'approved'))) then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;
  perform public.doctor_write_cap(v_p.id);
  insert into public.doctor_change_requests (partner_id, kind, proposed, previous, file_id, requested_by)
  values (v_p.id, p_kind, v_proposed, coalesce(v_current, '{}'::jsonb), p_file, v_uid)
  returning id into v_id;
  perform public.write_audit(v_uid, 'doctor_profile.change_requested', 'partner', v_p.id,
    jsonb_build_object('fields', jsonb_build_array(p_kind)));
  return v_id;
end;
$function$;
comment on function public.request_doctor_change(uuid, text, jsonb, uuid) is 'C3b-2, DP1: an approved doctor asks HCQ to change name, registration (with its year), qualifications or education (with an uploaded proof), photo (the photo file) or consultation mode (no file). One pending request per kind.';
CREATE OR REPLACE FUNCTION public.admin_decide_doctor_change(p_id uuid, p_decision text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_r public.doctor_change_requests%rowtype;
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_details jsonb;
begin
  perform public.staff_require('partner.doctor.decide');
  select * into v_r from public.doctor_change_requests where id = p_id;
  if v_r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_p := public.doctor_staff_record(v_r.partner_id);
  select * into v_r from public.doctor_change_requests where id = p_id for update;
  if v_r.status <> 'pending' then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  select * into v_a from public.partner_applications where id = v_p.application_id for update;
  if v_a.status <> 'approved' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  if p_decision = 'reject' then
    if not public.staff_reason_ok(v_reason) then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    update public.doctor_change_requests set status = 'rejected', decided_at = clock_timestamp(), decided_by = v_uid,
      decision_reason = v_reason where id = p_id;
    perform public.write_audit(v_uid, 'doctor_profile.change_rejected', 'partner', v_p.id,
      jsonb_build_object('fields', jsonb_build_array(v_r.kind)));
    return;
  end if;

  if v_r.kind <> 'photo' and public.doctor_change_current(v_a.id, v_r.kind) is distinct from v_r.previous then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  if v_r.file_id is not null then
    if not public.shop_file_intact(v_r.file_id) then
      raise exception 'stale_request' using errcode = 'P0001';
    end if;
    if not public.staff_opened_file(v_r.file_id) then
      raise exception 'proof_not_opened' using errcode = 'P0001';
    end if;
  end if;
  if v_r.kind = 'education' then  -- DP1
    delete from public.doctor_education where partner_id = v_p.id;
    insert into public.doctor_education (partner_id, position, degree, institution, start_year, end_year, request_id)
    select v_p.id, n, x ->> 'degree', x ->> 'institution', (x ->> 'start_year')::smallint, (x ->> 'end_year')::smallint, v_r.id
    from jsonb_array_elements(v_r.proposed -> 'entries') with ordinality e(x, n);
  elsif v_r.kind = 'photo' then
    update public.shop_files set deleted_at = now()
    where id = (select d.photo_file_id from public.doctor_profiles d where d.partner_id = v_p.id) and id <> v_r.file_id and deleted_at is null;
    update public.doctor_profiles set photo_file_id = v_r.file_id, photo_removed_at = null, photo_removed_reason = null
    where partner_id = v_p.id;
  elsif v_r.kind = 'registration' then
    update public.doctor_profiles set registration_year = (v_r.proposed ->> 'registration_year')::smallint where partner_id = v_p.id;
  end if;
  v_details := public.doctor_change_details(v_r.kind, v_r.proposed);
  if v_r.kind not in ('education', 'photo') then  -- DP1: these never touch the application
  -- A staff-approved write: partner_applications_section_audit skips it (the decision is the audit record).
  perform set_config('app.clinic_staff_change', '1', true);
  update public.partner_applications
  set type_details = type_details || v_details,
      business_name = case when v_r.kind = 'name' then v_details ->> 'full_name' else business_name end
  where id = v_a.id;
  perform set_config('app.clinic_staff_change', '', true);
  end if;
  update public.doctor_change_requests set status = 'approved', decided_at = clock_timestamp(), decided_by = v_uid,
    decision_reason = v_reason where id = p_id;
  perform public.write_audit(v_uid, 'doctor_profile.change_approved', 'partner', v_p.id,
    jsonb_build_object('fields', jsonb_build_array(v_r.kind)));
  -- Addendum B step 6: a credential change ends Verified (by the rule above) and switches bookings off.
  if public.doctor_change_ends_verification(v_r.kind, v_r.previous, v_r.proposed)  -- DP1
     and coalesce((select booking_enabled from public.doctor_profiles where partner_id = v_p.id), false) then
    update public.doctor_profiles set booking_enabled = false, booking_set_by = v_uid, booking_set_at = now() where partner_id = v_p.id;
    perform public.write_audit(v_uid, 'doctor_profile.booking_set', 'partner', v_p.id, jsonb_build_object('cause', 'credential_change'));
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.my_doctor_profile(p_workspace uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners;
  v_a public.partner_applications%rowtype;
  v_d public.doctor_profiles%rowtype;
begin
  v_p := public.doctor_owner_record(p_workspace);
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_d from public.doctor_profiles where partner_id = v_p.id;
  return jsonb_build_object(
    'reference', v_p.reference,
    'full_name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
    'qualifications', v_a.type_details ->> 'qualifications',
    'speciality', v_a.type_details ->> 'speciality',
    'registration_number', v_a.type_details ->> 'medical_registration_number',
    'state_council', v_a.type_details ->> 'state_medical_council',
    'consult_mode', v_a.type_details ->> 'consult_mode',
    'registration_verified', exists (select 1 from public.partner_documents d where d.application_id = v_a.id
      and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
      and d.verified_at is not null),
    'biography', v_d.biography,
    'languages', coalesce(to_jsonb(v_d.languages), v_a.type_details -> 'languages', '[]'::jsonb),
    'years_experience', coalesce(to_jsonb(v_d.years_experience), v_a.type_details -> 'years_experience'),
    'updated_at', v_d.updated_at,
    -- DP1
    'registration_year', v_d.registration_year,
    'experience', public.doctor_experience_json(v_p.id),
    'education', public.doctor_education_json(v_p.id),
    'photo', public.doctor_photo_key(v_p.id),
    'photo_removed_reason', v_d.photo_removed_reason,
    'conditions', (select coalesce(jsonb_agg(dc.condition_slug order by dc.position), '[]'::jsonb) from public.doctor_conditions dc where dc.partner_id = v_p.id),
    'condition_options', (select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'en', c.name_en, 'hi', c.name_hi) order by c.sort_order, c.slug), '[]'::jsonb)
      from public.conditions c where c.active or exists (select 1 from public.doctor_conditions dc where dc.partner_id = v_p.id and dc.condition_slug = c.slug)),
    -- What a request would do now if approved; the database decides again at approval.
    'first_fill', jsonb_build_object('registration_year', v_d.registration_year is null,
      'education', not exists (select 1 from public.doctor_education e where e.partner_id = v_p.id)),
    'verification', public.doctor_verification_state(v_p.id),  -- C3b-1
    'booking_enabled', v_d.booking_enabled,
    -- C3b-2: the agreement on file and the change requests (pending + last 5 decided; no staff names).
    'agreement', case when v_d.agreement_file_id is not null and public.shop_file_intact(v_d.agreement_file_id)
                      then jsonb_build_object('uploaded_on', public.shop_date_ist(v_d.agreement_uploaded_at)) end,
    -- DP1: the pending and the latest decided request of each kind.
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind,
                  'proposed', case when r.kind = 'photo' then '{}'::jsonb else r.proposed end,
                  'ends_verification', public.doctor_change_ends_verification(r.kind, r.previous, r.proposed),
                  'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at,
                  'decision_reason', case when r.status = 'rejected' then r.decision_reason end)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from (select distinct on (x.kind, x.status = 'pending') x.* from public.doctor_change_requests x
                      where x.partner_id = v_p.id
                      order by x.kind, x.status = 'pending', x.decided_at desc nulls first) r));
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_doctor_get(p_partner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_p public.partners%rowtype;
  v_a public.partner_applications%rowtype;
  v_d public.doctor_profiles%rowtype;
  v_last public.doctor_verifications%rowtype;
begin
  perform public.staff_require('partner.doctor.read');
  select * into v_p from public.partners where id = p_partner and partner_type = 'independent_doctor';
  if v_p.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_a from public.partner_applications where id = v_p.application_id;
  select * into v_d from public.doctor_profiles where partner_id = v_p.id;
  select * into v_last from public.doctor_verifications where partner_id = v_p.id order by verified_at desc, id desc limit 1;
  return jsonb_build_object(
    'id', v_p.id, 'workspace_id', v_a.id, 'reference', v_p.reference, 'application_status', v_a.status,
    'name', coalesce(nullif(btrim(v_a.type_details ->> 'full_name'), ''), v_a.business_name),
    'qualifications', v_a.type_details ->> 'qualifications', 'speciality', v_a.type_details ->> 'speciality',
    'registration_number', v_a.type_details ->> 'medical_registration_number',
    'state_council', v_a.type_details ->> 'state_medical_council', 'consult_mode', v_a.type_details ->> 'consult_mode',
    'registration_verified', exists (select 1 from public.partner_documents d where d.application_id = v_a.id
      and d.doc_type = 'medical_registration_certificate' and d.deleted_at is null and d.review_state = 'uploaded'
      and d.verified_at is not null),
    'biography', v_d.biography,
    -- DP1
    'registration_year', v_d.registration_year,
    'experience', public.doctor_experience_json(v_p.id),
    'education', public.doctor_education_json(v_p.id),
    'photo', public.doctor_photo_key(v_p.id),
    'photo_removed_reason', v_d.photo_removed_reason,
    'photo_file_id', v_d.photo_file_id,
    'conditions', (select coalesce(jsonb_agg(c.name_en order by dc.position), '[]'::jsonb) from public.doctor_conditions dc
                   join public.conditions c on c.slug = dc.condition_slug where dc.partner_id = v_p.id),
    'languages', coalesce(to_jsonb(v_d.languages), v_a.type_details -> 'languages', '[]'::jsonb),
    'years_experience', coalesce(to_jsonb(v_d.years_experience), v_a.type_details -> 'years_experience'),
    'verification', public.doctor_verification_state(v_p.id) || jsonb_build_object('agreement_file_id', v_last.agreement_file_id),
    'missing_checks', to_jsonb(public.doctor_missing_checks(v_a.id)),
    'booking_enabled', v_d.booking_enabled,
    'can_decide', public.has_permission('partner.doctor.decide') and v_a.owner_user_id <> (select auth.uid()),
    'owner_deletion_requested', exists (select 1 from public.account_deletion_requests r
      where r.account_id = v_p.owner_user_id and r.status = 'requested' and r.cancelled_at is null),
    -- C3b-2
    'agreement', case when v_d.agreement_file_id is not null then jsonb_build_object('file_id', v_d.agreement_file_id,
                   'uploaded_on', public.shop_date_ist(v_d.agreement_uploaded_at),
                   'intact', public.shop_file_intact(v_d.agreement_file_id)) end,
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'proposed', r.proposed,
                  'previous', r.previous, 'current', public.doctor_change_current(v_a.id, r.kind), 'file_id', r.file_id,
                  'ends_verification', public.doctor_change_ends_verification(r.kind, r.previous, r.proposed),  -- DP1
                  'status', r.status, 'requested_at', r.requested_at, 'requested_by', rp.full_name,
                  'decided_at', r.decided_at, 'decided_by', ds.display_name, 'decision_reason', r.decision_reason)
                  order by (r.status = 'pending') desc, r.requested_at desc), '[]'::jsonb)
                from public.doctor_change_requests r
                left join public.profiles rp on rp.id = r.requested_by
                left join public.staff_members ds on ds.user_id = r.decided_by
                where r.partner_id = v_p.id));
end;
$function$;

-- ---------------------------------------------------------------------------------------------
-- Photo: view, remove, purge
-- ---------------------------------------------------------------------------------------------
create function public.my_doctor_photo_file(p_workspace uuid, p_pending boolean default false)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
  v_file uuid;
begin
  v_p := public.doctor_owner_record(p_workspace);
  if p_pending then
    select r.file_id into v_file from public.doctor_change_requests r where r.partner_id = v_p.id and r.kind = 'photo' and r.status = 'pending';
  else
    select d.photo_file_id into v_file from public.doctor_profiles d where d.partner_id = v_p.id;
  end if;
  if v_file is null or not public.shop_file_intact(v_file) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return (select f.storage_path from public.shop_files f where f.id = v_file);
end;
$$;
comment on function public.my_doctor_photo_file(uuid, boolean) is 'DP1: the storage path of the doctor''s own approved (or pending) photo, for the partner app''s byte route.';

create function public.remove_doctor_photo(p_workspace uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.partners;
  v_file uuid;
  v_pending uuid;
begin
  v_p := public.doctor_owner_lock(p_workspace);
  select photo_file_id into v_file from public.doctor_profiles where partner_id = v_p.id;
  select file_id into v_pending from public.doctor_change_requests where partner_id = v_p.id and kind = 'photo' and status = 'pending' for update;
  if v_file is null and v_pending is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- No write cap: taking a photo down always works.
  update public.doctor_change_requests set status = 'withdrawn', decided_at = clock_timestamp(), decided_by = v_uid
  where partner_id = v_p.id and kind = 'photo' and status = 'pending';
  update public.doctor_profiles set photo_file_id = null, photo_removed_at = now(), photo_removed_reason = null where partner_id = v_p.id;
  update public.shop_files set deleted_at = now() where id in (v_file, v_pending) and deleted_at is null;
  perform public.write_audit(v_uid, 'doctor_profile.photo_removed', 'partner', v_p.id, '{}'::jsonb);
end;
$$;
comment on function public.remove_doctor_photo(uuid) is 'DP1: the doctor takes their photo down at once and withdraws a pending one. The purge job then deletes the files.';

create function public.admin_remove_doctor_photo(p_partner uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.partners;
  v_file uuid;
begin
  v_p := public.doctor_staff_record(p_partner);
  if not public.staff_reason_ok(p_reason) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select photo_file_id into v_file from public.doctor_profiles where partner_id = v_p.id;
  if v_file is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.doctor_profiles set photo_file_id = null, photo_removed_at = now(), photo_removed_reason = btrim(p_reason) where partner_id = v_p.id;
  update public.shop_files set deleted_at = now() where id = v_file and deleted_at is null;
  perform public.write_audit((select auth.uid()), 'doctor_profile.photo_removed_by_staff', 'partner', v_p.id, '{}'::jsonb);
end;
$$;
comment on function public.admin_remove_doctor_photo(uuid, text) is 'DP1: partner.doctor.decide takes a doctor''s approved photo down, with a reason the doctor sees (kept on the profile, never audited). Works for suspended doctors.';

create function public.doctor_photo_purgeable(p_file uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.shop_files f where f.id = p_file and f.purpose = 'doctor_photo' and f.pending_expires_at < now())
     and not public.doctor_file_in_use(p_file);
$$;
comment on function public.doctor_photo_purgeable(uuid) is 'DP1: internal. A doctor photo file past its upload window that is neither the current photo nor on a pending request (removed, replaced, rejected, withdrawn or abandoned).';

create function public.claim_doctor_photo_purge(p_limit integer)
returns table (file_id uuid, storage_path text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into public.doctor_photo_purges (file_id)
  select f.id from public.shop_files f
  where f.purpose = 'doctor_photo' and public.doctor_photo_purgeable(f.id)
    and not exists (select 1 from public.doctor_photo_purges x where x.file_id = f.id)
  order by f.created_at limit 200
  on conflict do nothing;
  return query
    with c as (
      select x.file_id from public.doctor_photo_purges x
      where x.bytes_deleted_at is null and (x.claimed_until is null or x.claimed_until < now())
        and public.doctor_photo_purgeable(x.file_id)
      order by x.created_at limit least(greatest(coalesce(p_limit, 50), 1), 200)
      for update skip locked
    ), gone as (  -- deleted first in the database, so it can never be requested again while its bytes go
      update public.shop_files f set deleted_at = coalesce(f.deleted_at, now()) from c where f.id = c.file_id returning f.id, f.storage_path
    )
    update public.doctor_photo_purges p set claimed_until = now() + interval '5 minutes' from gone where p.file_id = gone.id
    returning p.file_id, gone.storage_path;
end;
$$;
comment on function public.claim_doctor_photo_purge(integer) is 'DP1: the purge job leases up to p_limit unneeded doctor photo files for 5 minutes and gets their storage paths.';

create function public.complete_doctor_photo_purge(p_file uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.doctor_photo_purges set bytes_deleted_at = now(), claimed_until = null
  where file_id = p_file and bytes_deleted_at is null and claimed_until is not null;
  if found then
    perform public.write_audit(null, 'shop_file.purged', 'shop_file', p_file, jsonb_build_object('doc_type', 'doctor_photo'));
  end if;
end;
$$;
comment on function public.complete_doctor_photo_purge(uuid) is 'DP1: the purge job records that a leased doctor photo''s storage object was deleted. Idempotent.';

revoke execute on function public.my_doctor_photo_file(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.remove_doctor_photo(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.admin_remove_doctor_photo(uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.doctor_photo_purgeable(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.claim_doctor_photo_purge(integer) from public, anon, authenticated, service_role;
revoke execute on function public.complete_doctor_photo_purge(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_doctor_photo_file(uuid, boolean) to authenticated;
grant execute on function public.remove_doctor_photo(uuid) to authenticated;
grant execute on function public.admin_remove_doctor_photo(uuid, text) to authenticated;
grant execute on function public.claim_doctor_photo_purge(integer) to service_role;
grant execute on function public.complete_doctor_photo_purge(uuid) to service_role;
