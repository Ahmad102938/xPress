-- T4 M2: partner documents and storage (docs/specs/partner-t4-documents.md §5).
--
-- Bytes go straight from the browser to the private bucket with a signed upload link; no service
-- role. The owner finalises a document and SQL checks the stored object's size and declared type.
-- Step 0 showed Storage checks only the DECLARED type, so the admin review UI may not ship before a
-- service-role verifier and malware scanner exist (§5.9). Objects are never deleted here (retention).

-- ---------------------------------------------------------------------------------------------
-- Settings (§5.6). partner_max_docs_per_application was planned in T3 but is created here.
-- ---------------------------------------------------------------------------------------------

insert into public.app_settings (key, int_value, is_public) values
  ('partner_max_docs_per_application', 30, true),
  ('partner_max_uploads_per_hour', 20, true),
  ('partner_max_uploads_per_day', 60, true),
  ('partner_max_live_docs_per_type', 3, true),
  ('partner_pending_upload_hours', 3, false),
  ('partner_document_retention_days', null, false);   -- TODO_HCQ: retention period; no deletion job

-- ---------------------------------------------------------------------------------------------
-- Doc type rules (§5.1)
-- ---------------------------------------------------------------------------------------------

create function public.partner_doc_type_mimes(p_type public.partner_type, p_doc_type text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_doc_type in ('id_proof', 'gst_certificate') then array['application/pdf', 'image/jpeg', 'image/png']
    when p_doc_type = 'logo' then array['image/jpeg', 'image/png']
    when p_type = 'shop' and p_doc_type in ('drug_licence', 'shop_registration') then array['application/pdf', 'image/jpeg', 'image/png']
    when p_type = 'shop' and p_doc_type = 'name_board_photo' then array['image/jpeg', 'image/png']
    when p_type = 'clinic' and p_doc_type in ('clinic_registration_certificate', 'authorisation_letter') then array['application/pdf', 'image/jpeg', 'image/png']
    when p_type = 'independent_doctor' and p_doc_type in ('medical_registration_certificate', 'qualification_certificate') then array['application/pdf', 'image/jpeg', 'image/png']
    else null
  end;
$$;
comment on function public.partner_doc_type_mimes(public.partner_type, text) is 'Internal: allowed MIME types for a doc type of a partner type, or null when the doc type is not allowed (docs/specs/partner-t4-documents.md §5.1).';
revoke execute on function public.partner_doc_type_mimes(public.partner_type, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- partner_documents (§5.3)
-- ---------------------------------------------------------------------------------------------

create table public.partner_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.partner_applications (id) on delete restrict,
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  doc_type text not null check (doc_type ~ '^[a-z_]{2,40}$'),
  storage_path text not null unique,
  declared_mime text not null check (declared_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  declared_size integer not null check (declared_size between 1 and 5242880),
  size_bytes integer,
  review_state public.partner_document_state not null default 'pending_check',
  pending_expires_at timestamptz not null,
  uploaded_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_documents enable row level security;
comment on table public.partner_documents is 'Partner application documents: one row per object in the private bucket partner-documents. Written only by definer functions; soft delete only (retention). The client file name is never stored.';
comment on column public.partner_documents.storage_path is '<owner_user_id>/<id>.<ext>; the extension comes from the declared MIME type.';
comment on column public.partner_documents.pending_expires_at is 'After this time a pending_check row blocks nothing and can no longer be finalised.';

create index partner_documents_live_idx on public.partner_documents (application_id, doc_type) where deleted_at is null;
create index partner_documents_owner_created_idx on public.partner_documents (owner_user_id, created_at);

create trigger partner_documents_set_updated_at
  before update on public.partner_documents
  for each row execute function public.set_updated_at();

revoke all on table public.partner_documents from public, anon, authenticated, service_role;
grant select on public.partner_documents to authenticated, service_role;

create policy partner_documents_select_own
  on public.partner_documents
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Bucket and storage policies (§5.2, §5.4)
-- ---------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-documents', 'partner-documents', false, 5242880,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create function public.partner_document_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.partner_onboarding_open() and exists (
    select 1
    from public.partner_documents d
    join public.partner_applications a on a.id = d.application_id
    where d.storage_path = p_name
      and d.owner_user_id = (select auth.uid())
      and d.review_state = 'pending_check'
      and d.deleted_at is null
      and d.pending_expires_at > now()
      and a.status in ('draft', 'needs_changes')
  );
$$;
comment on function public.partner_document_upload_allowed(text) is 'Storage policy helper: the caller may upload this object name (a live, unexpired pending row of an editable application they own, onboarding open). Checked when the signed upload link is created.';
revoke execute on function public.partner_document_upload_allowed(text) from public, anon, authenticated, service_role;
grant execute on function public.partner_document_upload_allowed(text) to authenticated;

create function public.partner_document_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_documents d
    where d.storage_path = p_name and d.owner_user_id = (select auth.uid()) and d.deleted_at is null
  );
$$;
comment on function public.partner_document_readable(text) is 'Storage policy helper: the caller owns a live document with this object name (any application status).';
revoke execute on function public.partner_document_readable(text) from public, anon, authenticated, service_role;
grant execute on function public.partner_document_readable(text) to authenticated;

create policy partner_documents_upload_own
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'partner-documents' and public.partner_document_upload_allowed(name));

create policy partner_documents_read_own
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'partner-documents' and public.partner_document_readable(name));

-- ---------------------------------------------------------------------------------------------
-- start / finalize / discard (§5.5). Lock order: application, then document.
-- ---------------------------------------------------------------------------------------------

create function public.start_partner_document(p_application uuid, p_doc_type text, p_mime text, p_size integer)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
  v_mimes text[];
  v_id uuid := gen_random_uuid();
  v_path text;
  v_expires timestamptz;
  v_setting integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications where id = p_application for update;
  if v_app.id is null or v_app.owner_user_id <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_app.status not in ('draft', 'needs_changes') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if not public.partner_onboarding_open() then
    raise exception 'onboarding_closed' using errcode = 'P0001';
  end if;

  v_mimes := public.partner_doc_type_mimes(v_app.partner_type, p_doc_type);
  if v_mimes is null then
    raise exception 'invalid_doc_type' using errcode = 'P0001';
  end if;
  if p_mime is null or not (p_mime = any (v_mimes)) or p_size is null or p_size < 1 or p_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;

  v_setting := coalesce((select int_value from public.app_settings where key = 'partner_max_uploads_per_hour'), 20);
  if (select count(*) from public.partner_documents where owner_user_id = v_uid
      and created_at > now() - interval '1 hour') >= v_setting then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  v_setting := coalesce((select int_value from public.app_settings where key = 'partner_max_uploads_per_day'), 60);
  if (select count(*) from public.partner_documents where owner_user_id = v_uid
      and created_at > now() - interval '24 hours') >= v_setting then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  v_setting := coalesce((select int_value from public.app_settings where key = 'partner_max_docs_per_application'), 30);
  if (select count(*) from public.partner_documents where application_id = p_application) >= v_setting then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;
  v_setting := coalesce((select int_value from public.app_settings where key = 'partner_max_live_docs_per_type'), 3);
  if (select count(*) from public.partner_documents
      where application_id = p_application and doc_type = p_doc_type and deleted_at is null
        and (review_state = 'uploaded' or (review_state = 'pending_check' and pending_expires_at > now()))) >= v_setting then
    raise exception 'too_many_files' using errcode = 'P0001';
  end if;

  v_path := v_uid::text || '/' || v_id::text || '.' ||
    case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' else 'png' end;
  v_expires := now() + make_interval(hours => coalesce(
    (select int_value from public.app_settings where key = 'partner_pending_upload_hours'), 3));

  insert into public.partner_documents
    (id, application_id, owner_user_id, doc_type, storage_path, declared_mime, declared_size, pending_expires_at)
  values (v_id, p_application, v_uid, p_doc_type, v_path, p_mime, p_size, v_expires);

  perform public.write_audit(v_uid, 'partner_document.upload_started', 'partner_document', v_id,
    jsonb_build_object('doc_type', p_doc_type));
  return json_build_object('id', v_id, 'storage_path', v_path, 'pending_expires_at', v_expires);
end;
$$;
comment on function public.start_partner_document(uuid, text, text, integer) is 'Starts a partner document upload for the caller''s editable application: checks doc type, declared MIME and size, and the caps (per hour and per day per user: rate_limited; per application total and live per type: too_many_files). Returns {id, storage_path, pending_expires_at}.';
revoke execute on function public.start_partner_document(uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.start_partner_document(uuid, text, text, integer) to authenticated;

create function public.finalize_partner_document(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc public.partner_documents%rowtype;
  v_app public.partner_applications%rowtype;
  v_mime text;
  v_size bigint;
  v_replaced integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_doc from public.partner_documents where id = p_id;
  if v_doc.id is null or v_doc.owner_user_id <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications where id = v_doc.application_id for update;
  select * into v_doc from public.partner_documents where id = p_id for update;

  if v_doc.review_state = 'uploaded' and v_doc.deleted_at is null then
    return;   -- idempotent retry
  end if;
  if v_app.status not in ('draft', 'needs_changes') or not public.partner_onboarding_open() then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if v_doc.deleted_at is not null or v_doc.review_state <> 'pending_check' or v_doc.pending_expires_at <= now() then
    raise exception 'upload_expired' using errcode = 'P0001';
  end if;

  select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint into v_mime, v_size
  from storage.objects o
  where o.bucket_id = 'partner-documents' and o.name = v_doc.storage_path;
  if not found then
    raise exception 'upload_missing' using errcode = 'P0001';
  end if;
  if v_mime is distinct from v_doc.declared_mime or v_size is null or v_size < 1 or v_size > 5242880 then
    raise exception 'invalid_file' using errcode = 'P0001';
  end if;

  update public.partner_documents
    set review_state = 'uploaded', size_bytes = v_size, uploaded_at = now()
    where id = p_id;

  -- Replacement: flagged documents of the same type are superseded by this upload.
  update public.partner_documents
    set deleted_at = now()
    where application_id = v_doc.application_id and doc_type = v_doc.doc_type
      and review_state = 'needs_replacement' and deleted_at is null;
  get diagnostics v_replaced = row_count;

  perform public.write_audit(v_uid, 'partner_document.uploaded', 'partner_document', p_id,
    jsonb_build_object('doc_type', v_doc.doc_type, 'replaced', v_replaced));
end;
$$;
comment on function public.finalize_partner_document(uuid) is 'Owner finalises a pending document: the object must exist in partner-documents with the declared MIME type and a size of 1 byte to 5 MB (from storage.objects metadata; no caller claims). Replaces flagged documents of the same type. Idempotent once uploaded.';
revoke execute on function public.finalize_partner_document(uuid) from public, anon, authenticated, service_role;
grant execute on function public.finalize_partner_document(uuid) to authenticated;

create function public.discard_partner_document(p_id uuid, p_reason text default 'user')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc public.partner_documents%rowtype;
  v_app public.partner_applications%rowtype;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('user', 'check_failed') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select * into v_doc from public.partner_documents where id = p_id;
  if v_doc.id is null or v_doc.owner_user_id <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into v_app from public.partner_applications where id = v_doc.application_id for update;
  select * into v_doc from public.partner_documents where id = p_id for update;
  if v_app.status not in ('draft', 'needs_changes') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  if v_doc.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  update public.partner_documents set deleted_at = now() where id = p_id;
  perform public.write_audit(v_uid, 'partner_document.deleted', 'partner_document', p_id,
    jsonb_build_object('doc_type', v_doc.doc_type, 'reason', p_reason));
end;
$$;
comment on function public.discard_partner_document(uuid, text) is 'Owner soft-deletes a live document while the application is editable. p_reason: user or check_failed (the UX file check). The object is kept (retention).';
revoke execute on function public.discard_partner_document(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.discard_partner_document(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- T3 hooks replaced (T3-24)
-- ---------------------------------------------------------------------------------------------

create or replace function public.partner_documents_missing(p_application_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app public.partner_applications%rowtype;
  v_required text[];
  v_type text;
  v_missing text[] := '{}';
begin
  select * into v_app from public.partner_applications where id = p_application_id;
  if v_app.id is null then
    return v_missing;
  end if;

  v_required := array['id_proof', 'logo'] || case v_app.partner_type
    when 'shop' then array['drug_licence', 'shop_registration', 'name_board_photo']
    when 'clinic' then array['clinic_registration_certificate']
      || case when (v_app.type_details ->> 'applicant_is_owner') = 'false' then array['authorisation_letter'] else '{}'::text[] end
    else array['medical_registration_certificate', 'qualification_certificate']
  end;

  foreach v_type in array v_required loop
    if not exists (
      select 1 from public.partner_documents d
      where d.application_id = p_application_id and d.doc_type = v_type
        and d.deleted_at is null and d.review_state = 'uploaded'
    ) then
      v_missing := array_append(v_missing, 'doc:' || v_type);
    end if;
  end loop;

  for v_type in
    select distinct d.doc_type from public.partner_documents d
    where d.application_id = p_application_id and d.deleted_at is null and d.review_state = 'needs_replacement'
    order by 1
  loop
    v_missing := array_append(v_missing, 'replace:' || v_type);
  end loop;

  if exists (
    select 1 from public.partner_documents d
    where d.application_id = p_application_id and d.deleted_at is null
      and d.review_state = 'pending_check' and d.pending_expires_at > now()
  ) then
    v_missing := array_append(v_missing, 'pending_uploads');
  end if;
  return v_missing;
end;
$$;
comment on function public.partner_documents_missing(uuid) is 'Internal hook used by submit: doc:<type> for each required type without a live uploaded document, replace:<type> for each flagged type, then pending_uploads while an unexpired upload is in progress.';
revoke execute on function public.partner_documents_missing(uuid) from public, anon, authenticated, service_role;

create or replace function public.partner_review_target_valid(p_application_id uuid, p_type public.partner_review_target, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_type = 'section' then
      coalesce(p_key = any (array['business', 'gstin', 'pan', 'address', 'contact', 'type_details']), false)
    when p_type = 'document' then
      coalesce(p_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
      and exists (
        select 1 from public.partner_documents d
        where d.id = (case when p_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_key::uuid end)
          and d.application_id = p_application_id
          and d.deleted_at is null
          and d.review_state = 'uploaded'
      )
    else false
  end;
$$;
comment on function public.partner_review_target_valid(uuid, public.partner_review_target, text) is 'Internal hook: a review item target is a form section key, or the id of a live uploaded document of the same application.';
revoke execute on function public.partner_review_target_valid(uuid, public.partner_review_target, text) from public, anon, authenticated, service_role;

-- Flag documents targeted by review items.
create function public.partner_review_items_mark_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.target_type = 'document' then
    update public.partner_documents
      set review_state = 'needs_replacement'
      where id = new.target_key::uuid and application_id = new.application_id and deleted_at is null;
  end if;
  return null;
end;
$$;
comment on function public.partner_review_items_mark_document() is 'Trigger: a review item that targets a document marks that document needs_replacement.';
revoke execute on function public.partner_review_items_mark_document() from public, anon, authenticated, service_role;

create trigger partner_review_items_mark_document
  after insert on public.partner_review_items
  for each row execute function public.partner_review_items_mark_document();
