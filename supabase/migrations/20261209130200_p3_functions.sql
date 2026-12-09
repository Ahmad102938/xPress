-- P3 M3: functions for document verification (docs/specs/partner-p3-document-verification.md §3.2-§3.5).
-- New: admin_verify_partner_document, admin_reject_partner_documents, admin_application_documents,
-- admin_verify_shop_licence, admin_reject_shop_licence (granted to authenticated only), and the internal
-- shop_licences_staff_json. Re-created with the same signatures from their LATEST bodies (P1, or P2
-- where P2 re-created them); every edit is marked "-- P3". Comments and grants carry over.
-- Rollback: a new migration that re-creates the earlier bodies; the gate setting stays 0 until M4.

-- ---------------------------------------------------------------------------------------------
-- §3.2 Review: verify, reject in a batch, read the verification state.
-- Check order: not_authenticated, not_reviewer (missing id, wrong type or no permission: same key),
-- own_application, input rules, application row lock, status.
-- ---------------------------------------------------------------------------------------------
create function public.partner_document_reviewable(p_application uuid, p_action text)
returns public.partner_applications
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_type public.partner_type;
  v_app public.partner_applications%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select a.partner_type into v_type from public.partner_applications a where a.id = p_application;
  if v_type is null or not public.has_permission(public.partner_permission_key(v_type, p_action)) then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications a where a.id = p_application;
  if v_app.owner_user_id = v_uid then
    raise exception 'own_application' using errcode = 'P0001';
  end if;
  return v_app;
end;
$$;
comment on function public.partner_document_reviewable(uuid, text) is 'Internal (P3 §3.2): the application, after the sign-in, partner.<type>.<action> and own-application checks. No lock.';
revoke execute on function public.partner_document_reviewable(uuid, text) from public, anon, authenticated, service_role;

create function public.admin_verify_partner_document(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_application uuid;
  v_app public.partner_applications%rowtype;
  v_doc public.partner_documents%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select d.application_id into v_application from public.partner_documents d where d.id = p_id;
  if v_application is null then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  perform public.partner_document_reviewable(v_application, 'decide');
  select * into v_app from public.partner_applications where id = v_application for update;
  if v_app.status not in ('submitted', 'under_review') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  select * into v_doc from public.partner_documents where id = p_id for update;
  if v_doc.deleted_at is not null or v_doc.review_state <> 'uploaded' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if v_doc.verified_at is not null then
    return;  -- already verified: no-op
  end if;
  update public.partner_documents set verified_at = now() where id = p_id;
  perform public.write_audit(v_uid, 'partner_document.verified', 'partner_document', p_id,
    jsonb_build_object('doc_type', v_doc.doc_type));
end;
$$;
comment on function public.admin_verify_partner_document(uuid) is 'P3 §3.2: staff with partner.<type>.decide mark one live uploaded document of a submitted or under_review application (not their own) as verified. Repeat calls change nothing.';
revoke execute on function public.admin_verify_partner_document(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_verify_partner_document(uuid) to authenticated;

create function public.admin_reject_partner_documents(p_application uuid, p_items jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
  v_item jsonb;
  v_id uuid;
  v_note text;
  v_first text;
  v_ids uuid[] := '{}';
  v_types text[] := '{}';
  v_review jsonb := '[]'::jsonb;
  v_type text;
  v_i integer;
begin
  perform public.partner_document_reviewable(p_application, 'decide');
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications where id = p_application for update;
  if v_app.status not in ('submitted', 'under_review') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    begin
      v_id := (v_item ->> 'document_id')::uuid;
    exception when others then
      raise exception 'invalid_item' using errcode = 'P0001';
    end;
    v_note := btrim(coalesce(v_item ->> 'partner_note', ''));
    if v_id is null or v_id = any (v_ids) or char_length(v_note) not between 1 and 500 then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    select d.doc_type into v_type from public.partner_documents d
    where d.id = v_id and d.application_id = p_application and d.deleted_at is null and d.review_state = 'uploaded'
    for update;
    if v_type is null then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    v_ids := v_ids || v_id;
    v_types := v_types || v_type;
    v_first := coalesce(v_first, v_note);
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'target_type', 'document', 'target_key', v_id::text, 'partner_note', v_note));
  end loop;
  -- The unchanged A2 decision records the decision and review items, marks each document
  -- needs_replacement and sends the application back (needs_changes).
  perform public.review_partner_application(p_application, 'needs_changes', v_first, v_review);
  for v_i in 1 .. cardinality(v_ids) loop
    perform public.write_audit(v_uid, 'partner_document.rejected', 'partner_document', v_ids[v_i],
      jsonb_build_object('doc_type', v_types[v_i]));
  end loop;
end;
$$;
comment on function public.admin_reject_partner_documents(uuid, jsonb) is 'P3 §3.2 (V1, V5): staff reject 1-30 live uploaded documents of a submitted or under_review application, each {document_id, partner_note (1-500, shown to the partner)}. Sends the application back at once through review_partner_application (needs_changes, first note as the reason). invalid_item for bad, duplicate or foreign documents.';
revoke execute on function public.admin_reject_partner_documents(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_reject_partner_documents(uuid, jsonb) to authenticated;

create function public.admin_application_documents(p_application uuid)
returns table (document_id uuid, doc_type text, verified boolean, needs_replacement boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.partner_applications a where a.id = p_application
                 and public.has_permission(public.partner_permission_key(a.partner_type, 'read'))) then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  return query
    select d.id, d.doc_type,
           d.review_state = 'uploaded' and d.verified_at is not null,
           d.review_state = 'needs_replacement'
    from public.partner_documents d
    where d.application_id = p_application and d.deleted_at is null
      and d.review_state in ('uploaded', 'needs_replacement')
    order by d.doc_type, d.uploaded_at, d.id;
end;
$$;
comment on function public.admin_application_documents(uuid) is 'P3 §3.2: the verification state of an application''s live documents for partner.<type>.read, plus whether approval needs them (gate setting) via admin_documents_gate_on().';
revoke execute on function public.admin_application_documents(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_application_documents(uuid) to authenticated;

create function public.admin_documents_gate_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and public.staff_setting('partner_require_verified_documents', 0) = 1;
$$;
comment on function public.admin_documents_gate_on() is 'P3 §3.3: whether approval currently needs every document verified (for the admin page; the database enforces it either way).';
revoke execute on function public.admin_documents_gate_on() from public, anon, authenticated, service_role;
grant execute on function public.admin_documents_gate_on() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- §3.5 Shop licences after approval. Order as admin_record_shop_reverification (P1): record and
-- permission (not_found), own_record, reason, cap, partner lock, suspended, file.
-- ---------------------------------------------------------------------------------------------
create function public.shop_licence_decidable(p_partner uuid, p_kind public.shop_licence_kind, p_reason text, p_reject boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.partners%rowtype;
  v_reason text;
  v_lic public.shop_licences%rowtype;
begin
  v_row := public.shop_staff_record(p_partner, 'decide');
  if v_row.owner_user_id = v_uid then
    raise exception 'own_record' using errcode = 'P0001';
  end if;
  if p_kind is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_reject then
    v_reason := public.shop_required_reason(p_reason);
  end if;
  perform public.shop_staff_decisions_cap();
  v_row := public.partner_lock(p_partner);
  if public.partner_effective_state(p_partner) = 'suspended' then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  select * into v_lic from public.shop_licences where partner_id = p_partner and kind = p_kind for update;
  if v_lic.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_lic.source_document_id is null and v_lic.current_file_id is null then
    raise exception 'file_required' using errcode = 'P0001';
  end if;
  return v_reason;
end;
$$;
comment on function public.shop_licence_decidable(uuid, public.shop_licence_kind, text, boolean) is 'Internal (P3 §3.5): the shared checks of the licence decisions; returns the trimmed reason (reject) and leaves the partner and licence rows locked.';
revoke execute on function public.shop_licence_decidable(uuid, public.shop_licence_kind, text, boolean) from public, anon, authenticated, service_role;

create function public.admin_verify_shop_licence(p_partner uuid, p_kind public.shop_licence_kind)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform public.shop_licence_decidable(p_partner, p_kind, null, false);
  update public.shop_licences
    set last_verified_at = now(), rejected_at = null, rejection_reason = null
    where partner_id = p_partner and kind = p_kind;
  if (select p.profile_state from public.partners p where p.id = p_partner) = 'approved' then
    update public.partners set last_verified_at = now() where id = p_partner;
  end if;
  perform public.write_audit(v_uid, 'shop.licence_verified', 'shop', p_partner,
    jsonb_build_object('fields', jsonb_build_array(p_kind::text)));
  perform public.partner_notify(p_partner, 'licence_verified', jsonb_build_object('change_kind', p_kind::text));
end;
$$;
comment on function public.admin_verify_shop_licence(uuid, public.shop_licence_kind) is 'P3 §3.5 (V3): staff with partner.shop.decide (not the owner) verify a shop licence that has a file: sets last_verified_at, clears a rejection, refreshes the record''s verified date when approved, notifies the partner (licence_verified). Counts toward the hourly decision cap.';
revoke execute on function public.admin_verify_shop_licence(uuid, public.shop_licence_kind) from public, anon, authenticated, service_role;
grant execute on function public.admin_verify_shop_licence(uuid, public.shop_licence_kind) to authenticated;

create function public.admin_reject_shop_licence(p_partner uuid, p_kind public.shop_licence_kind, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text;
  v_event uuid;
begin
  v_reason := public.shop_licence_decidable(p_partner, p_kind, p_reason, true);
  update public.shop_licences
    set rejected_at = now(), rejection_reason = v_reason
    where partner_id = p_partner and kind = p_kind;
  insert into public.partner_record_events (partner_id, kind, actor_id, reason)
  values (p_partner, 'licence_rejected', v_uid, v_reason)
  returning id into v_event;
  perform public.write_audit(v_uid, 'shop.licence_rejected', 'shop', p_partner,
    jsonb_build_object('fields', jsonb_build_array(p_kind::text), 'ref', v_event));
  perform public.partner_notify(p_partner, 'licence_rejected', jsonb_build_object('change_kind', p_kind::text));
end;
$$;
comment on function public.admin_reject_shop_licence(uuid, public.shop_licence_kind, text) is 'P3 §3.5 (V3, V8): staff with partner.shop.decide (not the owner) ask for a renewed licence with a reason written for the partner (staff reason rules). The shop stays as it is; the licence shows needs_update and the setup checklist''s documents step is not done until a renewal is approved or staff verify it. Notifies the partner (licence_rejected).';
revoke execute on function public.admin_reject_shop_licence(uuid, public.shop_licence_kind, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_reject_shop_licence(uuid, public.shop_licence_kind, text) to authenticated;

create function public.shop_licences_staff_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(j || jsonb_build_object(
      'document_id', l.source_document_id,
      'application_id', case when l.source_document_id is not null then
        (select d.application_id from public.partner_documents d where d.id = l.source_document_id) end,
      'file_id', l.current_file_id,
      'rejected_at', l.rejected_at,
      'last_verified_at', l.last_verified_at)
    order by l.kind), '[]'::jsonb)
  from jsonb_array_elements(public.shop_licences_json(p_partner)) j
  join public.shop_licences l on l.partner_id = p_partner and l.kind::text = j ->> 'kind';
$$;
comment on function public.shop_licences_staff_json(uuid) is 'Internal (P3 §3.5): shop_licences_json plus the staff keys (carried-over document and its application, current file, rejected_at, last_verified_at). Used by admin_shop_get only.';
revoke execute on function public.shop_licences_staff_json(uuid) from public, anon, authenticated, service_role;

-- partner_applications_validate: latest body from 20261127090300_partner_applications.sql, P3 edits marked "-- P3".
create or replace function public.partner_applications_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new boolean := tg_op = 'INSERT';
  v_cap text;
  v_kind text;
  v_unverified text;  -- P3
  v_reset text[] := '{}';  -- P3
  v_doc record;  -- P3
begin
  if (v_new or new.business_name is distinct from old.business_name) and new.business_name is not null
     and char_length(btrim(new.business_name)) not between 2 and 120 then
    raise exception 'invalid_field:business_name' using errcode = '22023';
  end if;
  if (v_new or new.description is distinct from old.description) and new.description is not null
     and char_length(new.description) > 500 then
    raise exception 'invalid_field:description' using errcode = '22023';
  end if;
  if (v_new or new.website is distinct from old.website) and new.website is not null
     and new.website !~ '^https?://[^\s]{3,190}$' then
    raise exception 'invalid_field:website' using errcode = '22023';
  end if;
  if (v_new or new.contact_name is distinct from old.contact_name) and new.contact_name is not null
     and char_length(btrim(new.contact_name)) not between 2 and 80 then
    raise exception 'invalid_field:contact_name' using errcode = '22023';
  end if;
  if (v_new or new.contact_designation is distinct from old.contact_designation) and new.contact_designation is not null
     and char_length(btrim(new.contact_designation)) not between 2 and 80 then
    raise exception 'invalid_field:contact_designation' using errcode = '22023';
  end if;
  if (v_new or new.business_mobile is distinct from old.business_mobile) and new.business_mobile is not null
     and new.business_mobile !~ '^\+91[6-9][0-9]{9}$' then
    raise exception 'invalid_field:business_mobile' using errcode = '22023';
  end if;
  if (v_new or new.business_email is distinct from old.business_email) and new.business_email is not null
     and (char_length(new.business_email) > 254 or new.business_email !~ '^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$') then
    raise exception 'invalid_field:business_email' using errcode = '22023';
  end if;
  if (v_new or new.pan is distinct from old.pan) and new.pan is not null
     and new.pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then
    raise exception 'invalid_field:pan' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin) and new.gstin is not null
     and (new.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' or not public.gstin_checksum_valid(new.gstin)) then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.gstin is distinct from old.gstin or new.pan is distinct from old.pan)
     and new.gstin is not null and new.pan is not null and substr(new.gstin, 3, 10) <> new.pan then
    raise exception 'invalid_field:gstin' using errcode = '22023';
  end if;
  if (v_new or new.address_line1 is distinct from old.address_line1) and new.address_line1 is not null
     and char_length(btrim(new.address_line1)) not between 3 and 120 then
    raise exception 'invalid_field:address_line1' using errcode = '22023';
  end if;
  if (v_new or new.address_line2 is distinct from old.address_line2) and new.address_line2 is not null
     and char_length(new.address_line2) > 120 then
    raise exception 'invalid_field:address_line2' using errcode = '22023';
  end if;
  if (v_new or new.landmark is distinct from old.landmark) and new.landmark is not null
     and char_length(new.landmark) > 120 then
    raise exception 'invalid_field:landmark' using errcode = '22023';
  end if;
  if (v_new or new.city is distinct from old.city) and new.city is not null
     and char_length(btrim(new.city)) not between 2 and 60 then
    raise exception 'invalid_field:city' using errcode = '22023';
  end if;
  if (v_new or new.state_code is distinct from old.state_code) and new.state_code is not null
     and not (new.state_code = any (array[
       'AN','AP','AR','AS','BR','CH','CT','DN','DL','GA','GJ','HR','HP','JK','JH','KA','KL','LA',
       'LD','MP','MH','MN','ML','MZ','NL','OR','PY','PB','RJ','SK','TN','TG','TR','UP','UT','WB'])) then
    raise exception 'invalid_field:state_code' using errcode = '22023';
  end if;
  if (v_new or new.pincode is distinct from old.pincode) and new.pincode is not null
     and new.pincode !~ '^[1-9][0-9]{5}$' then
    raise exception 'invalid_field:pincode' using errcode = '22023';
  end if;

  if v_new or new.type_details is distinct from old.type_details then
    if not public.partner_type_details_ok(new.partner_type, new.type_details, false) then
      raise exception 'invalid_field:type_details' using errcode = '22023';
    end if;
  end if;

  if v_new or new.requested_capabilities is distinct from old.requested_capabilities
     or new.type_details is distinct from old.type_details then
    foreach v_cap in array new.requested_capabilities loop
      if v_cap not in ('online_medicine_orders', 'pharmacy_dispensing') then
        raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
      end if;
    end loop;
    if new.partner_type <> 'shop' and cardinality(new.requested_capabilities) > 0 then
      raise exception 'invalid_field:requested_capabilities' using errcode = '22023';
    end if;
    -- T3-10: dispensing is requested exactly when the shop says it is a pharmacy.
    if new.partner_type = 'shop' then
      v_kind := new.type_details ->> 'shop_kind';
      new.requested_capabilities := array(
        select distinct c from unnest(new.requested_capabilities) c where c <> 'pharmacy_dispensing'
        union
        select 'pharmacy_dispensing' where v_kind in ('pharmacy', 'both')
        order by 1
      );
    end if;
  end if;

  -- P3 §3.3: approving from submitted/under_review needs every live document verified (setting).
  if tg_op = 'UPDATE' and new.status = 'approved' and old.status in ('submitted', 'under_review')
     and coalesce((select s.int_value from public.app_settings s where s.key = 'partner_require_verified_documents'), 0) = 1 then
    select string_agg(distinct d.doc_type, ',' order by d.doc_type) into v_unverified
    from public.partner_documents d
    where d.application_id = new.id and d.deleted_at is null
      and (d.review_state = 'needs_replacement' or (d.review_state = 'uploaded' and d.verified_at is null));
    if v_unverified is not null then
      raise exception 'documents_unverified' using errcode = 'P0001', detail = v_unverified;
    end if;
  end if;

  -- P3 §3.4: editing the details behind a verified document clears its verification.
  if tg_op = 'UPDATE' and new.status in ('draft', 'needs_changes') then
    if (new.type_details ->> 'drug_licence_number', new.type_details ->> 'drug_licence_issuing_authority',
        new.type_details ->> 'drug_licence_expiry') is distinct from
       (old.type_details ->> 'drug_licence_number', old.type_details ->> 'drug_licence_issuing_authority',
        old.type_details ->> 'drug_licence_expiry') then
      v_reset := v_reset || 'drug_licence'::text;
    end if;
    if new.type_details ->> 'clinic_registration_number' is distinct from old.type_details ->> 'clinic_registration_number' then
      v_reset := v_reset || 'clinic_registration_certificate'::text;
    end if;
    if (new.type_details ->> 'medical_registration_number', new.type_details ->> 'state_medical_council') is distinct from
       (old.type_details ->> 'medical_registration_number', old.type_details ->> 'state_medical_council') then
      v_reset := v_reset || 'medical_registration_certificate'::text;
    end if;
    if new.type_details -> 'qualifications' is distinct from old.type_details -> 'qualifications' then
      v_reset := v_reset || 'qualification_certificate'::text;
    end if;
    if new.gstin is distinct from old.gstin then
      v_reset := v_reset || 'gst_certificate'::text;
    end if;
    if cardinality(v_reset) > 0 then
      for v_doc in
        select d.id, d.doc_type from public.partner_documents d
        where d.application_id = new.id and d.deleted_at is null and d.verified_at is not null
          and d.doc_type = any (v_reset)
        order by d.id
      loop
        update public.partner_documents set verified_at = null where id = v_doc.id;
        perform public.write_audit((select auth.uid()), 'partner_document.verification_reset', 'partner_document',
          v_doc.id, jsonb_build_object('doc_type', v_doc.doc_type));
      end loop;
    end if;
  end if;

  return new;
end;
$$;

-- partner_create_shop_record: latest body from 20261207120600_shop_record_on_approval.sql, P3 edits marked "-- P3".
create or replace function public.partner_create_shop_record(p_application uuid, p_via text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_id uuid;
  v_doc public.partner_documents%rowtype;
  v_logo public.partner_documents%rowtype;
  v_version text;
  v_logo_file uuid;
  v_expiry date;
begin
  select id into v_id from public.partners where application_id = p_application;
  if v_id is not null then
    return v_id;   -- idempotent (restore, second backfill run)
  end if;
  select * into v_app from public.partner_applications where id = p_application;
  if v_app.id is null or v_app.partner_type <> 'shop' or v_app.status <> 'approved' or p_via not in ('approval', 'backfill') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  v_id := public.partner_insert_with_reference('shop', v_app.id, v_app.owner_user_id);

  -- Copies are normalised and never validated here (§8.1): a value that would fail an owner-write rule
  -- leaves its checklist step not done. The NOT NULL columns get '' when the application had nothing.
  insert into public.shop_profiles (partner_id, display_name, description, primary_phone, business_email,
    address_line1, address_line2, landmark, city, state_code, pincode)
  values (v_id,
    coalesce(public.shop_norm(v_app.business_name), ''),
    nullif(btrim(coalesce(v_app.description, '')), ''),
    coalesce(btrim(v_app.business_mobile), ''),
    nullif(btrim(coalesce(v_app.business_email, '')), ''),
    coalesce(public.shop_norm(v_app.address_line1), ''),
    public.shop_norm(v_app.address_line2),
    public.shop_norm(v_app.landmark),
    coalesce(public.shop_norm(v_app.city), ''),
    coalesce(btrim(v_app.state_code), ''),
    coalesce(btrim(v_app.pincode), ''));

  begin
    v_expiry := nullif(v_app.type_details ->> 'drug_licence_expiry', '')::date;
  exception when others then
    v_expiry := null;
  end;
  v_doc := public.shop_latest_document(v_app.id, 'drug_licence');
  -- P3: a licence copied from a verified document starts verified (§3.5).
  insert into public.shop_licences (partner_id, kind, number, issuing_authority, expires_on, source_document_id, last_verified_at)
  values (v_id, 'drug_licence',
    public.shop_norm(v_app.type_details ->> 'drug_licence_number'),
    public.shop_norm(v_app.type_details ->> 'drug_licence_issuing_authority'),
    v_expiry, v_doc.id, v_doc.verified_at);
  v_doc := public.shop_latest_document(v_app.id, 'shop_registration');
  insert into public.shop_licences (partner_id, kind, source_document_id, last_verified_at)
  values (v_id, 'shop_registration', v_doc.id, v_doc.verified_at);  -- P3

  -- D17: the reviewed application logo becomes the shop photo by reference (no bytes copied).
  v_logo := public.shop_latest_document(v_app.id, 'logo');
  if v_logo.id is not null and v_logo.declared_mime in ('image/jpeg', 'image/png') then
    select o.version into v_version from storage.objects o
      where o.bucket_id = 'partner-documents' and o.name = v_logo.storage_path;
    if found then
      insert into public.shop_files (partner_id, owner_user_id, purpose, storage_path, declared_mime, declared_size,
        size_bytes, object_version, state, pending_expires_at, uploaded_at, source_document_id)
      values (v_id, v_app.owner_user_id, 'logo', v_logo.storage_path, v_logo.declared_mime, v_logo.declared_size,
        v_logo.size_bytes, v_version, 'uploaded', now(), coalesce(v_logo.uploaded_at, now()), v_logo.id)
      returning id into v_logo_file;
      update public.shop_profiles set logo_file_id = v_logo_file where partner_id = v_id;
    end if;
  end if;

  perform public.write_audit((select auth.uid()), 'shop.created', 'shop', v_id, jsonb_build_object('via', p_via));
  return v_id;
end;
$$;

-- shop_apply_change: latest body from 20261207120400_shop_owner_functions.sql, P3 edits marked "-- P3".
create or replace function public.shop_apply_change(p_request uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.shop_change_requests%rowtype;
  v_new jsonb;
  v_prev jsonb;
  v_profile_state public.partner_profile_state;
begin
  select * into v_req from public.shop_change_requests where id = p_request;
  if v_req.file_id is not null and not public.shop_file_intact(v_req.file_id) then
    raise exception 'stale_request' using errcode = 'P0001';
  end if;
  begin
    v_new := public.shop_change_normalise(v_req.partner_id, v_req.kind, v_req.proposed);
  exception when sqlstate '22023' or sqlstate 'P0001' then
    raise exception 'stale_request' using errcode = 'P0001';
  end;
  v_prev := public.shop_change_current(v_req.partner_id, v_req.kind);
  begin
    if v_req.kind = 'display_name' then
      update public.shop_profiles set display_name = v_new ->> 'display_name' where partner_id = v_req.partner_id;
    elsif v_req.kind = 'primary_phone' then
      update public.shop_profiles set primary_phone = v_new ->> 'primary_phone' where partner_id = v_req.partner_id;
    elsif v_req.kind = 'logo' then
      update public.shop_profiles set logo_file_id = v_req.file_id where partner_id = v_req.partner_id;
    elsif v_req.kind = 'address' then
      update public.shop_profiles
        set address_line1 = v_new ->> 'address_line1', address_line2 = v_new ->> 'address_line2',
            landmark = v_new ->> 'landmark', city = v_new ->> 'city', state_code = v_new ->> 'state_code',
            pincode = v_new ->> 'pincode'
        where partner_id = v_req.partner_id;
    else
      update public.shop_licences
        set number = v_new ->> 'number', issuing_authority = v_new ->> 'issuing_authority',
            issued_on = (v_new ->> 'issued_on')::date, expires_on = (v_new ->> 'expires_on')::date,
            current_file_id = v_req.file_id, last_verified_at = now(),
            rejected_at = null, rejection_reason = null  -- P3: a renewal clears a rejection
        where partner_id = v_req.partner_id and kind::text = v_req.kind::text;
      select profile_state into v_profile_state from public.partners where id = v_req.partner_id;
      if v_profile_state = 'approved' then
        update public.partners set last_verified_at = now() where id = v_req.partner_id;
      end if;
    end if;
  exception when sqlstate '22023' then
    raise exception 'stale_request' using errcode = 'P0001';
  end;
  update public.shop_change_requests set previous = v_prev where id = p_request;
end;
$$;

-- shop_licences_json: latest body from 20261207120400_shop_owner_functions.sql, P3 edits marked "-- P3".
create or replace function public.shop_licences_json(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', l.kind,
      'number', l.number,
      'issuing_authority', l.issuing_authority,
      'issued_on', l.issued_on,
      'expires_on', l.expires_on,
      'status', public.shop_licence_status(l.expires_on),
      'last_verified_on', public.shop_date_ist(l.last_verified_at),
      'has_file', l.source_document_id is not null or l.current_file_id is not null,
      'file_state', case when l.current_file_id is not null then (select f.state::text from public.shop_files f where f.id = l.current_file_id)
                         when l.source_document_id is not null then 'uploaded' end,
      -- P3: staff asked for a renewed licence; the reason is written for the partner.
      'needs_update', l.rejected_at is not null,
      'rejection_reason', l.rejection_reason
    ) order by l.kind), '[]'::jsonb)
  from public.shop_licences l where l.partner_id = p_partner;
$$;

-- shop_checklist: latest body from 20261207120400_shop_owner_functions.sql, P3 edits marked "-- P3".
create or replace function public.shop_checklist(p_partner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with p as (select * from public.shop_profiles where partner_id = p_partner),
  steps(ord, key, done, required) as (
    values
      (1, 'shop_profile',
          -- Only the name and phone rules matter here; the other arguments are fixed valid values.
          (select public.shop_profile_value_error(p.display_name, null, p.primary_phone, null, null,
             'xxx', null, null, 'xx', 'MP', '462001') is null from p),
          public.shop_setting('shop_checklist_required_shop_profile', 1) = 1),
      (2, 'address', true, true),
      (3, 'hours',
          coalesce((select bool_or(jsonb_array_length(value) > 0) from jsonb_each(public.shop_current_week(p_partner))), false),
          public.shop_setting('shop_checklist_required_hours', 1) = 1),
      (4, 'documents',
          coalesce((select bool_and((l.source_document_id is not null or l.current_file_id is not null)
                                    and public.shop_licence_status(l.expires_on) <> 'expired'
                                    and l.rejected_at is null)  -- P3
                    from public.shop_licences l where l.partner_id = p_partner), false),
          public.shop_setting('shop_checklist_required_documents', 1) = 1),
      (5, 'photo',
          coalesce((select p.logo_file_id is not null from p), false),
          public.shop_setting('shop_checklist_required_photo', 0) = 1)
  )
  select jsonb_agg(jsonb_build_object('key', key, 'done', coalesce(done, false), 'required', required) order by ord)
  from steps;
$$;

-- shop_staff_decisions_cap: latest body from 20261209120200_p2_functions.sql, P3 edits marked "-- P3".
create or replace function public.shop_staff_decisions_cap()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select public.staff_action_cap(
    array['shop.profile_state_changed', 'shop_change.approved', 'shop_change.rejected', 'shop.reverified',
          -- P2 (E9): escalations and send-backs count too
          'shop_change.escalated', 'shop_change.sent_back', 'shop.profile_escalated', 'shop.profile_sent_back',
          -- P3: licence decisions
          'shop.licence_verified', 'shop.licence_rejected'],
    'staff_shop_decisions_per_hour', 120);
$$;

-- admin_shop_get: latest body from 20261209120200_p2_functions.sql, P3 edits marked "-- P3".
create or replace function public.admin_shop_get(p_partner uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.partners%rowtype := public.shop_staff_record(p_partner, 'read');
  v_app public.partner_applications%rowtype;
begin
  select * into v_app from public.partner_applications where id = v_row.application_id;
  if not exists (select 1 from public.audit_log l
                 where l.actor_id = v_uid and l.action = 'shop.viewed' and l.subject_id = p_partner
                   and l.created_at > now() - make_interval(mins => public.staff_setting('partner_view_audit_minutes', 60))) then
    perform public.write_audit(v_uid, 'shop.viewed', 'shop', p_partner, '{}'::jsonb);
  end if;
  return public.shop_profile_json(p_partner)
    || (public.shop_hours_json(p_partner) - 'effective_state' - 'limits')
    || jsonb_build_object(
      'id', p_partner,
      'licences', public.shop_licences_staff_json(p_partner),  -- P3: staff keys on top of shop_licences_json
      'checklist', public.shop_checklist(p_partner),
      'application', jsonb_build_object('id', v_app.id, 'status', v_app.status),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'purpose', f.purpose, 'state', f.state,
          'declared_mime', f.declared_mime, 'size_bytes', f.size_bytes, 'uploaded_at', f.uploaded_at,
          'carried_over', f.source_document_id is not null) order by f.created_at desc)
        from public.shop_files f where f.partner_id = p_partner and f.deleted_at is null and f.state = 'uploaded'), '[]'::jsonb),
      'change_requests', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
          select jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'proposed', r.proposed,
            'previous', r.previous, 'current', case when r.status = 'pending' then public.shop_change_current(p_partner, r.kind) end,
            'file_id', r.file_id, 'owner_reason', r.owner_reason, 'decision_reason', r.decision_reason,
            'created_at', r.created_at, 'decided_at', r.decided_at, 'withdrawn_at', r.withdrawn_at,
            'decided_by', case when r.decided_by is not null then public.shop_staff_name(r.decided_by, v_row.owner_user_id) end,
            -- P2: escalation (staff only)
            'escalated_at', r.escalated_at,
            'escalated_by', case when r.escalated_by is not null then public.shop_staff_name(r.escalated_by, v_row.owner_user_id) end,
            'escalation_reason', r.escalation_reason) as x
          from public.shop_change_requests r where r.partner_id = p_partner
          order by r.created_at desc limit 50) z), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
          select jsonb_build_object('kind', e.kind, 'from_state', e.from_state, 'to_state', e.to_state, 'reason', e.reason,
            'created_at', e.created_at, 'actor', public.shop_staff_name(e.actor_id, v_row.owner_user_id)) as x
          from public.partner_record_events e where e.partner_id = p_partner
          order by e.created_at desc limit 20) z), '[]'::jsonb),
      'owner_deletion_requested', exists (select 1 from public.account_deletion_requests d
          where d.account_id = v_row.owner_user_id and d.status = 'requested' and d.cancelled_at is null),
      -- P2: profile escalation (the reason is the latest 'escalated' event while escalated)
      'escalated_at', v_row.escalated_at,
      'escalated_by', case when v_row.escalated_by is not null then public.shop_staff_name(v_row.escalated_by, v_row.owner_user_id) end,
      'escalation_reason', case when v_row.escalated_at is not null then (select e.reason from public.partner_record_events e
          where e.partner_id = p_partner and e.kind = 'escalated' order by e.created_at desc, e.id desc limit 1) end,
      'can_decide_escalated', public.shop_is_senior(),
      'can_decide', public.has_permission(public.partner_permission_key(v_row.partner_type, 'decide'))
                    and v_row.owner_user_id <> v_uid,
      'is_self', v_row.owner_user_id = v_uid);
end;
$$;

-- admin_shop_list: latest body from 20261209120200_p2_functions.sql, P3 edits marked "-- P3".
create or replace function public.admin_shop_list(
  p_view text default 'in_review',
  p_search text default null,
  p_after jsonb default null,
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_view text := coalesce(p_view, 'in_review');
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_licence boolean := v_view in ('licence_expired', 'licence_due_soon');
  v_asc boolean := v_view in ('in_review', 'changes_requested', 'escalated');
  v_after_at timestamptz;
  v_after_on date;
  v_after_id uuid;
  v_rows jsonb;
  v_count integer;
  v_last jsonb;
  v_today date := public.ist_today();
  v_due_by date := public.ist_today() + public.shop_setting('shop_licence_reminder_days', 60);
begin
  perform public.staff_require('partner.shop.read');
  if v_view not in ('in_review', 'changes_requested', 'paused', 'approved', 'draft', 'suspended',
                    'licence_expired', 'licence_due_soon', 'all', 'escalated', 'licence_needs_update') then  -- P3
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_q is not null and char_length(v_q) not between 2 and 60 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_after is not null then
    begin
      v_after_id := (p_after ->> 'id')::uuid;
      if v_licence then v_after_on := (p_after ->> 'on')::date; else v_after_at := (p_after ->> 'at')::timestamptz; end if;
    exception when others then
      raise exception 'invalid_input' using errcode = 'P0001';
    end;
    if v_after_id is null or (v_licence and v_after_on is null) or (not v_licence and v_after_at is null) then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;

  with base as (
    select p.id, p.reference, s.display_name, s.city, s.state_code, p.state_changed_at, p.last_verified_at, p.escalated_at,
           p.profile_state,
           case when a.status = 'approved' then p.profile_state::text else 'suspended' end as eff,
           (select min(l.expires_on) from public.shop_licences l where l.partner_id = p.id
              and l.expires_on <= v_today) as expired_on,
           -- Same windows as shop_licence_status, computed once per call.
           (select min(l.expires_on) from public.shop_licences l where l.partner_id = p.id
              and l.expires_on > v_today and l.expires_on <= v_due_by) as due_on,
           (select count(*) from public.shop_change_requests r where r.partner_id = p.id and r.status = 'pending') as open_changes,
           exists (select 1 from public.shop_licences l where l.partner_id = p.id and l.rejected_at is not null) as licence_rejected  -- P3
    from public.partners p
    join public.shop_profiles s on s.partner_id = p.id
    join public.partner_applications a on a.id = p.application_id
    where p.partner_type = 'shop'
      and (v_q is null
           or (v_q ~* '^SHP-[A-Z2-9]{6}$' and p.reference = upper(v_q))
           or (v_q !~* '^SHP-[A-Z2-9]{6}$' and lower(s.display_name) like public.shop_like_prefix(v_q)))
  ),
  filtered as (
    select b.*, case v_view when 'licence_expired' then b.expired_on when 'licence_due_soon' then b.due_on end as k_on
    from base b
    where case v_view
      when 'all' then true
      when 'suspended' then b.eff = 'suspended'
      when 'escalated' then b.eff = 'in_review' and b.escalated_at is not null  -- P2
      when 'licence_expired' then b.eff <> 'suspended' and b.expired_on is not null
      when 'licence_due_soon' then b.eff <> 'suspended' and b.due_on is not null
      when 'licence_needs_update' then b.eff <> 'suspended' and b.licence_rejected  -- P3
      else b.eff = v_view end
  ),
  paged as (
    select f.* from filtered f
    where p_after is null
       or (v_licence and (f.k_on, f.id) > (v_after_on, v_after_id))
       or (not v_licence and v_asc and (f.state_changed_at, f.id) > (v_after_at, v_after_id))
       or (not v_licence and not v_asc and (f.state_changed_at, f.id) < (v_after_at, v_after_id))
    order by case when v_licence then f.k_on end asc,
             case when not v_licence and v_asc then f.state_changed_at end asc,
             case when not v_licence and not v_asc then f.state_changed_at end desc,
             case when v_licence or v_asc then f.id end asc,
             case when not v_licence and not v_asc then f.id end desc
    limit v_limit + 1
  ),
  numbered as (
    select p.*, row_number() over (
      order by case when v_licence then p.k_on end asc,
               case when not v_licence and v_asc then p.state_changed_at end asc,
               case when not v_licence and not v_asc then p.state_changed_at end desc,
               case when v_licence or v_asc then p.id end asc,
               case when not v_licence and not v_asc then p.id end desc) as rn
    from paged p
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id, 'reference', n.reference, 'display_name', n.display_name, 'city', n.city,
           'state_code', n.state_code, 'effective_state', n.eff,
           'licence_status', case when n.expired_on is not null then 'expired' when n.due_on is not null then 'due_soon' else 'valid' end,
           'open_changes', n.open_changes, 'state_changed_at', n.state_changed_at,
           'escalated', n.escalated_at is not null,
           'licence_needs_update', n.licence_rejected,  -- P3
           'verified_on', case when n.profile_state = 'approved' then public.shop_date_ist(n.last_verified_at) end,
           '_cursor', case when v_licence then jsonb_build_object('on', n.k_on, 'id', n.id)
                           else jsonb_build_object('at', n.state_changed_at, 'id', n.id) end
         ) order by n.rn) filter (where n.rn <= v_limit), '[]'::jsonb),
         count(*)
  into v_rows, v_count
  from numbered n;

  v_last := case when v_count > v_limit then v_rows -> (v_limit - 1) -> '_cursor' end;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(r - '_cursor'), '[]'::jsonb) from jsonb_array_elements(v_rows) r),
    'next', v_last);
end;
$$;

-- admin_shop_counts: latest body from 20261209120200_p2_functions.sql, P3 edits marked "-- P3".
create or replace function public.admin_shop_counts()
returns table (view_name text, item_count bigint, oldest_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.ist_today();
  v_due_by date := public.ist_today() + public.shop_setting('shop_licence_reminder_days', 60);
begin
  if not public.has_permission('partner.shop.read') then
    return;
  end if;
  return query
    with live as (
      select p.* from public.partners p
      join public.partner_applications a on a.id = p.application_id
      where p.partner_type = 'shop' and a.status = 'approved'
    )
    select 'profiles_in_review'::text, count(*)::bigint, min(l.state_changed_at) from live l where l.profile_state = 'in_review'
    union all
    select 'changes_pending', count(*)::bigint, min(r.created_at)
      from public.shop_change_requests r join live l on l.id = r.partner_id where r.status = 'pending'
    union all
    select 'licences_expired', count(distinct l.id)::bigint, null::timestamptz
      from live l join public.shop_licences x on x.partner_id = l.id
      where x.expires_on <= v_today
    union all
    select 'licences_due_soon', count(distinct l.id)::bigint, null::timestamptz
      from live l join public.shop_licences x on x.partner_id = l.id
      where x.expires_on > v_today and x.expires_on <= v_due_by
    -- P2: escalated work
    union all
    select 'changes_escalated', count(*)::bigint, min(r.escalated_at)
      from public.shop_change_requests r join live l on l.id = r.partner_id
      where r.status = 'pending' and r.escalated_at is not null
    union all
    select 'profiles_escalated', count(*)::bigint, min(l.escalated_at)
      from live l where l.profile_state = 'in_review' and l.escalated_at is not null
    -- P3: licences staff asked to renew
    union all
    select 'licences_needs_update', count(distinct l.id)::bigint, min(x.rejected_at)
      from live l join public.shop_licences x on x.partner_id = l.id
      where x.rejected_at is not null;
end;
$$;
