-- L1.3 (docs/specs/listing-l1-public-directory.md §16.7): the patient-directory status of one application,
-- for the admin application and shop pages: listed, on the map, and why not (with the shop profile state).
-- Staff read only (partner.<type>.read). Rollback: a new migration dropping the function.

create function public.admin_listing_status(p_application uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_l public.partner_listings%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  select * into v_l from public.partner_listings where application_id = p_application;
  if v_l.application_id is null then
    -- No listing row yet (never approved) or no permission: the same answer, so ids cannot be probed.
    if exists (select 1 from public.partner_applications a where a.id = p_application
               and public.has_permission(public.partner_permission_key(a.partner_type, 'read'))) then
      return jsonb_build_object('exists', false);
    end if;
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.has_permission(public.partner_permission_key(v_l.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'exists', true,
    'reference', v_l.reference,
    'type', v_l.partner_type,
    'listed', cardinality(public.partner_listing_reasons(p_application)) = 0,
    'reasons', to_jsonb(public.partner_listing_reasons(p_application)),
    'on_map', v_l.partner_type <> 'independent_doctor' and public.partner_listing_pin_current(p_application),
    'pin_state', v_l.pin_state,
    'shop_state', case when v_l.partner_id is not null then public.partner_effective_state(v_l.partner_id)::text end);
end;
$$;
comment on function public.admin_listing_status(uuid) is 'L1.3 §16.7: patient-directory status of one application for partner.<type>.read: exists (listing row), reference, listed, reasons (partner_listing_reasons), on_map, pin_state, shop_state (effective). not_found for unknown or not permitted.';
revoke execute on function public.admin_listing_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_listing_status(uuid) to authenticated;
