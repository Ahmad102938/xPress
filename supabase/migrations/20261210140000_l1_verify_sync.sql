-- L1.2 (docs/specs/listing-l1-public-directory.md §16.6): one verification state for a shop's licence
-- documents. Staff may verify documents of any approved application (shops too); verifying an approved
-- shop's drug licence or shop registration document also verifies that shop licence (when the document is
-- still the licence's file), and verifying a shop licence also marks its source document verified.
-- Lock order everywhere: the partners row first (partner_lock), then the application, then the document.
-- Rollback: a new migration re-creating the L1.1 / P3 bodies.

create or replace function public.admin_verify_shop_licence(p_partner uuid, p_kind public.shop_licence_kind)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc record;  -- L1.2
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
  -- L1.2: the application document this licence still uses is verified too (one state on both pages).
  for v_doc in
    select d.id, d.doc_type from public.partner_documents d
    join public.shop_licences x on x.source_document_id = d.id
    where x.partner_id = p_partner and x.kind = p_kind and x.current_file_id is null
      and d.deleted_at is null and d.review_state = 'uploaded' and d.verified_at is null
  loop
    update public.partner_documents set verified_at = now() where id = v_doc.id;
    perform public.write_audit(v_uid, 'partner_document.verified', 'partner_document', v_doc.id,
      jsonb_build_object('doc_type', v_doc.doc_type, 'after_approval', true));
  end loop;
end;
$$;

create or replace function public.admin_verify_partner_document(p_id uuid)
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
  v_partner uuid;  -- L1.2
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select d.application_id into v_application from public.partner_documents d where d.id = p_id;
  if v_application is null then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  perform public.partner_document_reviewable(v_application, 'decide');
  -- L1.2: an approved shop's record is locked first (the shop-record functions' order).
  select p.id into v_partner from public.partners p where p.application_id = v_application;
  if v_partner is not null then
    perform public.partner_lock(v_partner);
  end if;
  select * into v_app from public.partner_applications where id = v_application for update;
  -- L1.1 §16.3, L1.2: documents of approved applications may be verified too (never rejected).
  if v_app.status not in ('submitted', 'under_review', 'approved') then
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
    jsonb_build_object('doc_type', v_doc.doc_type)
      || case when v_app.status = 'approved' then jsonb_build_object('after_approval', true) else '{}'::jsonb end);
  -- L1.2: the same document is a shop licence's current file: verify that licence too (notifies the partner).
  if v_app.status = 'approved' and v_partner is not null and v_doc.doc_type in ('drug_licence', 'shop_registration')
     and exists (select 1 from public.shop_licences x where x.partner_id = v_partner and x.kind::text = v_doc.doc_type
                 and x.source_document_id = p_id and x.current_file_id is null) then
    perform public.admin_verify_shop_licence(v_partner, v_doc.doc_type::public.shop_licence_kind);
  end if;
end;
$$;

comment on function public.admin_verify_partner_document(uuid) is 'P3 §3.2, L1.1 §16.3, L1.2 §16.6: staff with partner.<type>.decide mark one live uploaded document verified while the application is submitted, under_review or approved (not your own). For an approved shop, verifying the drug licence or shop registration document that is still the licence''s file also verifies that licence (admin_verify_shop_licence). Repeat calls change nothing.';
comment on function public.admin_verify_shop_licence(uuid, public.shop_licence_kind) is 'P3 §3.5 (V3), L1.2 §16.6: staff with partner.shop.decide (not the owner) verify a shop licence that has a file: sets last_verified_at, clears a rejection, refreshes the record''s verified date when approved, notifies the partner (licence_verified), and marks the application document it still uses as verified. Counts toward the hourly decision cap.';

-- Backfill (L1.2): licences verified on the shop record before this change mark the application document
-- they still use as verified, with an audit row each (actor: system).
do $$
declare
  v record;
begin
  for v in
    select d.id, d.doc_type, x.last_verified_at
    from public.shop_licences x
    join public.partner_documents d on d.id = x.source_document_id
    where x.last_verified_at is not null and x.current_file_id is null and x.rejected_at is null
      and d.deleted_at is null and d.review_state = 'uploaded' and d.verified_at is null
  loop
    update public.partner_documents set verified_at = v.last_verified_at where id = v.id;
    perform public.write_audit(null, 'partner_document.verified', 'partner_document', v.id,
      jsonb_build_object('doc_type', v.doc_type, 'after_approval', true, 'via', 'backfill'));
  end loop;
end;
$$;
