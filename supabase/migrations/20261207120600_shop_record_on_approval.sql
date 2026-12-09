-- P1 M7: the shop record is created when a shop application becomes approved (docs/specs/shop-partner-p1.md
-- §5, §8.1, §11). An AFTER UPDATE OF status trigger on partner_applications calls the creator inside the
-- reviewer's transaction, so a structural failure rolls the approval back. review_partner_application's
-- body is not changed (only its comment gains a pointer here). The creator copies normalised,
-- HCQ-reviewed application values and never fails on data. Then the one-off backfill runs.
-- Rollback before any record exists: drop the trigger and functions. After: drop the trigger only.

create function public.shop_norm(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(regexp_replace(btrim(coalesce(p_value, '')), '\s+', ' ', 'g'), '') $$;
revoke execute on function public.shop_norm(text) from public, anon, authenticated, service_role;

create function public.shop_latest_document(p_application uuid, p_doc_type text)
returns public.partner_documents
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.partner_documents d
  where d.application_id = p_application and d.doc_type = p_doc_type
    and d.deleted_at is null and d.review_state = 'uploaded'
  order by d.uploaded_at desc nulls last, d.id desc
  limit 1;
$$;
comment on function public.shop_latest_document(uuid, text) is 'P1 §8.1: the application''s latest live uploaded document of a type (ties by id).';
revoke execute on function public.shop_latest_document(uuid, text) from public, anon, authenticated, service_role;

create function public.partner_create_shop_record(p_application uuid, p_via text)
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
  insert into public.shop_licences (partner_id, kind, number, issuing_authority, expires_on, source_document_id)
  values (v_id, 'drug_licence',
    public.shop_norm(v_app.type_details ->> 'drug_licence_number'),
    public.shop_norm(v_app.type_details ->> 'drug_licence_issuing_authority'),
    v_expiry, v_doc.id);
  v_doc := public.shop_latest_document(v_app.id, 'shop_registration');
  insert into public.shop_licences (partner_id, kind, source_document_id)
  values (v_id, 'shop_registration', v_doc.id);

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
comment on function public.partner_create_shop_record(uuid, text) is 'P1 §8.1: creates the shop record (partners, shop_profiles, two shop_licences, the carried-over logo) for an approved shop application. Idempotent. Copies normalised application values without owner-write validation; copies no PAN, GSTIN, owner name, pharmacist or contact data (D7). Audit shop.created (via approval|backfill).';
revoke execute on function public.partner_create_shop_record(uuid, text) from public, anon, authenticated, service_role;

create function public.partner_applications_create_shop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partner_create_shop_record(new.id, 'approval');
  return null;
end;
$$;
comment on function public.partner_applications_create_shop() is 'P1 §5, §8.1 (docs/specs/shop-partner-p1.md): when a shop application becomes approved (first approval or restore), creates its shop record in the same transaction. A failure rolls the approval back.';
revoke execute on function public.partner_applications_create_shop() from public, anon, authenticated, service_role;

create trigger partner_applications_create_shop
  after update of status on public.partner_applications
  for each row
  when (new.status = 'approved' and new.partner_type = 'shop' and old.status is distinct from new.status)
  execute function public.partner_applications_create_shop();
comment on trigger partner_applications_create_shop on public.partner_applications is 'P1 (docs/specs/shop-partner-p1.md §5): creates the shop record on shop approval. Coupled with review_partner_application, whose body is unchanged.';

comment on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) is 'Staff decision on a partner application. Needs has_permission(partner.<type>.decide) for the application''s type (shop, clinic, doctor for independent_doctor), never your own application. While app_settings.staff_mfa_required = 0 this works at aal1 (docs/specs/admin-foundation.md P1). Transitions, reason and item rules per docs/specs/partner-t3-applications.md §6.12. approved grants the partner role; suspended revokes it. p_internal_note (optional, 1-2000 characters after trimming) is stored in partner_review_notes with the decision id (A2 §8.9). Transitions come from partner_allowed_transitions. P1: approving a shop also creates its shop record through the trigger partner_applications_create_shop (docs/specs/shop-partner-p1.md §5).';

create function public.partner_backfill_shop_records()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_app uuid;
  v_count integer := 0;
begin
  for v_app in
    select a.id from public.partner_applications a
    where a.partner_type = 'shop' and a.status = 'approved'
      and not exists (select 1 from public.partners p where p.application_id = a.id)
    order by a.reviewed_at nulls first, a.id
  loop
    perform public.partner_create_shop_record(v_app, 'backfill');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
comment on function public.partner_backfill_shop_records() is 'P1 §11: creates a record for every approved shop application that has none; changes no application; returns the count (0 on a second run). Run by this migration; afterwards only by the database owner role for recovery.';
revoke execute on function public.partner_backfill_shop_records() from public, anon, authenticated, service_role;

select public.partner_backfill_shop_records();
