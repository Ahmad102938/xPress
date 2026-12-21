-- S-UI1b: shop logo previews for the owner (docs/specs/shop-logo-preview.md §3.1).
-- One read function, security definer, empty search_path, revoked from every role, granted to authenticated.
-- Owner access check first (shop_owner_access: not_authenticated; not_found for foreign, missing, non-shop and
-- suspended records), without a lock. Returns only intact files the caller owns, matching the storage read
-- policy shop_files_read_own, so every returned path can be signed with the caller's own session.
-- No table, grant or storage policy changes.
-- Rollback: drop function public.my_shop_logo_files(uuid); the partner app falls back to the shop's initial.

create function public.my_shop_logo_files(p_partner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.shop_owner_access(p_partner);
  return jsonb_build_object(
    'current', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path)
                from public.shop_profiles s
                join public.shop_files f on f.id = s.logo_file_id
                where s.partner_id = p_partner
                  and f.owner_user_id = (select auth.uid())
                  and public.shop_file_intact(f.id)),
    -- At most one row: one open change per kind (shop_change_requests_one_open_idx).
    'pending', (select jsonb_build_object('file_id', f.id, 'path', f.storage_path)
                from public.shop_change_requests r
                join public.shop_files f on f.id = r.file_id
                where r.partner_id = p_partner and r.kind = 'logo' and r.status = 'pending'
                  and f.owner_user_id = (select auth.uid())
                  and public.shop_file_intact(f.id)));
end;
$$;
comment on function public.my_shop_logo_files(uuid) is 'S-UI1b: for the shop owner: storage paths of the current logo and of a pending logo change, so the partner server can sign 60 s preview links. Returns only intact files the caller owns, matching the shop_files_read_own storage policy.';
revoke execute on function public.my_shop_logo_files(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_shop_logo_files(uuid) to authenticated;
