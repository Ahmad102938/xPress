-- A1 M5: partner review moves from has_role('partner_reviewer'/'admin') to per-type staff
-- permissions (docs/specs/admin-foundation.md §8.6). Same signature; only the authorisation block
-- changes. The rest of the body is the partner spec T3 body verbatim
-- (20261127090300_partner_applications.sql). Rollback: restore that body and its comment.

create or replace function public.review_partner_application(
  p_id uuid,
  p_decision public.partner_application_status,
  p_reason text,
  p_items jsonb default '[]'::jsonb,
  p_internal_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.partner_applications%rowtype;
  v_from public.partner_application_status;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_item jsonb;
  v_target public.partner_review_target;
  v_key text;
  v_note text;
  v_count integer;
  v_restore boolean;
  v_rows integer;
  v_type public.partner_type;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- Coarse gate: the caller holds at least one partner decide permission (A1, TD1).
  if not (public.has_permission('partner.shop.decide')
       or public.has_permission('partner.clinic.decide')
       or public.has_permission('partner.doctor.decide')) then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  if p_internal_note is not null then
    raise exception 'not_supported' using errcode = 'P0001';
  end if;

  -- Per-type check before the row lock, so no reviewer can lock another type's rows. A missing id
  -- and a wrong type raise the same key, so ids cannot be probed.
  select a.partner_type into v_type from public.partner_applications a where a.id = p_id;
  if v_type is null or not public.has_permission(public.partner_permission_key(v_type, 'decide')) then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;

  select * into v_app from public.partner_applications where id = p_id for update;
  if v_app.id is null or v_app.partner_type <> v_type then
    raise exception 'not_reviewer' using errcode = 'P0001';
  end if;
  if v_app.owner_user_id = v_uid then
    raise exception 'own_application' using errcode = 'P0001';
  end if;
  v_from := v_app.status;

  if p_decision is null or not (
       (v_from = 'submitted' and p_decision = 'under_review')
    or (v_from in ('submitted', 'under_review') and p_decision in ('needs_changes', 'approved', 'rejected'))
    or (v_from = 'needs_changes' and p_decision = 'rejected')
    or (v_from = 'approved' and p_decision = 'suspended')
    or (v_from = 'suspended' and p_decision in ('approved', 'rejected'))
  ) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_restore := v_from = 'suspended' and p_decision = 'approved';

  if v_reason is not null and char_length(v_reason) > 1000 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_reason is null and (p_decision in ('rejected', 'needs_changes', 'suspended') or v_restore) then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;
  v_count := jsonb_array_length(v_items);
  if p_decision = 'needs_changes' and v_count = 0 then
    raise exception 'items_required' using errcode = 'P0001';
  end if;
  if p_decision <> 'needs_changes' and v_count > 0 then
    raise exception 'items_not_allowed' using errcode = 'P0001';
  end if;
  if v_count > 30 then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    begin
      v_target := (v_item ->> 'target_type')::public.partner_review_target;
    exception when others then
      raise exception 'invalid_item' using errcode = 'P0001';
    end;
    v_key := v_item ->> 'target_key';
    v_note := btrim(coalesce(v_item ->> 'partner_note', ''));
    if v_target is null or v_key is null or char_length(v_note) not between 1 and 500
       or not public.partner_review_target_valid(p_id, v_target, v_key) then
      raise exception 'invalid_item' using errcode = 'P0001';
    end if;
    insert into public.partner_review_items (application_id, review_round, target_type, target_key, partner_note)
    values (p_id, v_app.review_round, v_target, v_key, v_note);
  end loop;

  perform public.partner_flush_section_audit(p_id);

  update public.partner_applications
    set status = p_decision, reviewed_by = v_uid, reviewed_at = now(), decision_reason = v_reason
    where id = p_id;

  insert into public.partner_decisions (application_id, review_round, from_status, to_status, actor_id, reason)
  values (p_id, v_app.review_round, v_from, p_decision, v_uid, v_reason);
  perform public.write_audit(v_uid, 'partner_application.status_changed', 'partner_application', p_id,
    jsonb_build_object('from', v_from, 'to', p_decision, 'round', v_app.review_round, 'items', v_count));

  if p_decision = 'approved' then
    insert into public.user_roles (user_id, role) values (v_app.owner_user_id, 'partner')
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.write_audit(v_uid, 'role.granted', 'user', v_app.owner_user_id, jsonb_build_object('role', 'partner'));
    end if;
  elsif p_decision = 'suspended' then
    delete from public.user_roles where user_id = v_app.owner_user_id and role = 'partner';
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      perform public.write_audit(v_uid, 'role.revoked', 'user', v_app.owner_user_id, jsonb_build_object('role', 'partner'));
    end if;
  end if;
end;
$$;

comment on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) is 'Staff decision on a partner application. Needs has_permission(partner.<type>.decide) for the application''s type (shop, clinic, doctor for independent_doctor), never your own application. While app_settings.staff_mfa_required = 0 this works at aal1 (docs/specs/admin-foundation.md P1). Transitions, reason and item rules per docs/specs/partner-t3-applications.md §6.12. approved grants the partner role; suspended revokes it. p_internal_note is reserved for A2.';
revoke execute on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.review_partner_application(uuid, public.partner_application_status, text, jsonb, text) to authenticated;

comment on type public.app_role is 'Platform roles. A user may hold several. patient and partner need no MFA; every other role requires aal2 in has_role(). partner (approved partner applicant) grants no access by itself. partner_reviewer and admin are DEPRECATED for staff use: staff access uses the staff tables and has_permission() (docs/specs/admin-foundation.md).';
comment on function public.has_role(public.app_role) is 'True when the calling user holds the role. Any role other than patient and partner also requires an aal2 (MFA) session. Takes no user id. Not used for staff access (deprecated for admin and partner_reviewer); staff checks use has_permission().';
