-- P1 M8 (decision D5, approved 2026-12-08): the audit viewer also shows the P1 actions shop.*,
-- shop_change.* and shop_file.* (docs/specs/shop-partner-p1.md §13.4). Same signature, return shape,
-- grants and error keys; only the two action allow-lists and the comment change. P1 audit rows carry
-- the extra metadata key ref, which audit_metadata_visible already blanks.
-- Rollback: a new migration restoring the A1 body quoted below (20261127090900_staff_reads.sql).
--
-- create function public.admin_audit_page(
--   p_before_at timestamptz default null,
--   p_before_id uuid default null,
--   p_limit integer default 50,
--   p_action text default null,
--   p_actor uuid default null,
--   p_from timestamptz default null,
--   p_to timestamptz default null
-- )
-- returns table (
--   id uuid, created_at timestamptz, actor_id uuid, action text, subject_type text,
--   subject_id uuid, metadata jsonb
-- )
-- language plpgsql
-- stable
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
-- begin
--   perform public.staff_require('audit.read');
--   if (p_before_at is null) <> (p_before_id is null) then
--     raise exception 'invalid_input' using errcode = 'P0001';
--   end if;
--   if p_action is not null and (
--        p_action !~ '^[a-z_]+\.[a-z_]+$'
--     or not (p_action like 'staff.%' or p_action like 'partner\_application.%' or p_action like 'partner\_document.%')
--   ) then
--     raise exception 'invalid_input' using errcode = 'P0001';
--   end if;
--   return query
--     select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
--            public.audit_metadata_visible(l.metadata)
--     from public.audit_log l
--     where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%')
--       and (p_action is null or l.action = p_action)
--       and (p_actor is null or l.actor_id = p_actor)
--       and (p_from is null or l.created_at >= p_from)
--       and (p_to is null or l.created_at < p_to)
--       and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
--     order by l.created_at desc, l.id desc
--     limit v_limit;
-- end;
-- $$;
-- comment on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) is 'Keyset page of audit rows for audit.read: staff.*, partner_application.* and partner_document.* only (never patient actions); metadata values only for allow-listed keys (Q1). Limit 1..100; both cursor arguments or neither.';
-- revoke execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
-- grant execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) to authenticated;

create or replace function public.admin_audit_page(
  p_before_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50,
  p_action text default null,
  p_actor uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  id uuid, created_at timestamptz, actor_id uuid, action text, subject_type text,
  subject_id uuid, metadata jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
            or p_action like 'shop.%' or p_action like 'shop\_change.%' or p_action like 'shop\_file.%')
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  return query
    select l.id, l.created_at, l.actor_id, l.action, l.subject_type, l.subject_id,
           public.audit_metadata_visible(l.metadata)
    from public.audit_log l
    where (l.action like 'staff.%' or l.action like 'partner\_application.%' or l.action like 'partner\_document.%'
           or l.action like 'shop.%' or l.action like 'shop\_change.%' or l.action like 'shop\_file.%')
      and (p_action is null or l.action = p_action)
      and (p_actor is null or l.actor_id = p_actor)
      and (p_from is null or l.created_at >= p_from)
      and (p_to is null or l.created_at < p_to)
      and (p_before_at is null or (l.created_at, l.id) < (p_before_at, p_before_id))
    order by l.created_at desc, l.id desc
    limit v_limit;
end;
$$;
comment on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) is 'Keyset page of audit rows for audit.read: staff.*, partner_application.*, partner_document.* and (P1, D5) shop.*, shop_change.*, shop_file.* only (never patient actions); metadata values only for allow-listed keys (Q1). Limit 1..100; both cursor arguments or neither.';
revoke execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.admin_audit_page(timestamptz, uuid, integer, text, uuid, timestamptz, timestamptz) to authenticated;
