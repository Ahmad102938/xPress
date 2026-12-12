-- C1 truthful clinic and doctor workspaces (docs/specs/clinic-c1-truthful-workspace.md §4, §7).
-- One owner read: the patient-directory status of the caller's own approved clinic or independent-doctor
-- application. New function only; no table, policy or existing function changes.

create function public.my_listing_status(p_workspace uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_l public.partner_listings%rowtype;
  v_reasons text[];
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select l.* into v_l from public.partner_listings l
  join public.partner_applications a on a.id = l.application_id
  where l.application_id = p_workspace
    and a.owner_user_id = v_uid
    and a.status = 'approved'
    and a.partner_type in ('clinic', 'independent_doctor');
  if v_l.application_id is null then
    -- Unknown, someone else's, not approved, suspended or a shop: one answer, so ids cannot be probed.
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_reasons := public.partner_listing_reasons(v_l.application_id);
  return jsonb_build_object(
    'reference', v_l.reference,
    'type', v_l.partner_type,
    'listed', cardinality(v_reasons) = 0,
    'reasons', to_jsonb(v_reasons),
    'on_map', v_l.partner_type <> 'independent_doctor' and public.partner_listing_pin_current(v_l.application_id));
end;
$$;
comment on function public.my_listing_status(uuid) is 'C1 §4: for the owner of an approved clinic or independent-doctor application (by application id): reference, type, listed, reasons (partner_listing_reasons codes), on_map. not_found for anything else.';
revoke execute on function public.my_listing_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_listing_status(uuid) to authenticated;
