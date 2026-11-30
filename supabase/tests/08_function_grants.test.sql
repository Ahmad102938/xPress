-- Function grant catalog (cross-task rule 1; docs/specs/partner-t3-applications.md §10.2).
-- Every function that an RLS policy, a CHECK constraint or a column default calls runs with the
-- caller's privileges, so authenticated must be able to execute it. References come from pg_depend,
-- not from text matching. A future policy or constraint that calls an ungranted helper fails here.
begin;
create extension if not exists pgtap with schema extensions;

select plan(3);

create temporary view called_functions as
select distinct p.oid, n.nspname, p.proname
from pg_depend d
join pg_proc p on p.oid = d.refobjid and d.refclassid = 'pg_proc'::regclass
join pg_namespace n on n.oid = p.pronamespace
where d.classid in ('pg_policy'::regclass, 'pg_constraint'::regclass, 'pg_attrdef'::regclass)
  and n.nspname = 'public'
  and (
    (d.classid = 'pg_policy'::regclass and exists (
      select 1 from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace cn on cn.oid = c.relnamespace
      where pol.oid = d.objid and cn.nspname in ('public', 'storage')))
    or (d.classid = 'pg_constraint'::regclass and exists (
      select 1 from pg_constraint con join pg_namespace cn on cn.oid = con.connamespace
      where con.oid = d.objid and cn.nspname = 'public'))
    or (d.classid = 'pg_attrdef'::regclass and exists (
      select 1 from pg_attrdef ad join pg_class c on c.oid = ad.adrelid join pg_namespace cn on cn.oid = c.relnamespace
      where ad.oid = d.objid and cn.nspname = 'public'))
  );

select is(
  (select array_agg(proname::text order by proname::text) from called_functions
   where not has_function_privilege('authenticated', oid, 'execute')),
  null,
  'every public function called by a policy, CHECK or default is executable by authenticated'
);
select ok(
  exists (select 1 from called_functions where proname = 'actable_profile_ids'),
  'the catalog finds policy helpers (actable_profile_ids)'
);
select is(
  (select array_agg(proname::text order by proname::text) from called_functions where proname like 'partner\_%'),
  array['partner_document_readable', 'partner_document_staff_readable', 'partner_document_upload_allowed'],
  'exactly the three storage policy helpers (T4 §5.4, A2 §8.2) are partner functions called by policies; none from a CHECK or default (T3-6)'
);

select * from finish();
rollback;
