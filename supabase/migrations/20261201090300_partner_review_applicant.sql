-- A2 M4: the applicant account behind a partner application, for reviewers
-- (docs/specs/admin-a2-review-queues.md §8.5a, rev 4). Read-only. Never returns the user id, the
-- patient side of the account, consent for marketing, or any audit value outside the allow-list.

create function public.admin_partner_applicant(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.partner_applications%rowtype;
  u auth.users%rowtype;
  p public.profiles%rowtype;
begin
  select * into a from public.partner_applications where id = p_id;
  if a.id is null
     or not public.partner_staff_visible(a.status, a.submitted_at)
     or not public.has_permission(public.partner_permission_key(a.partner_type, 'read')) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into u from auth.users where id = a.owner_user_id;
  select * into p from public.profiles where id = a.owner_user_id;

  return jsonb_build_object(
    'account', jsonb_build_object(
      'full_name', p.full_name,
      'email', coalesce(p.email, u.email),
      'email_verified', u.email_confirmed_at is not null,
      'phone', coalesce(p.phone, case when u.phone is not null and u.phone <> '' then '+' || ltrim(u.phone, '+') end),
      'phone_verified', u.phone_confirmed_at is not null,
      'preferred_language', p.preferred_language,
      'sign_in_methods', coalesce((
        select jsonb_agg(distinct i.provider order by i.provider)
        from auth.identities i where i.user_id = a.owner_user_id
      ), '[]'::jsonb),
      'account_created_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at
    ),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object(
          'consent_type', c.consent_type,
          'document_version', c.document_version,
          'granted', c.granted,
          'source', c.source,
          'recorded_at', c.created_at
        ) order by c.consent_type)
      from (
        select distinct on (x.consent_type) x.*
        from public.consents x
        where x.user_id = a.owner_user_id
          and x.consent_type in ('terms_privacy', 'partner_agreement', 'partner_listing')
        order by x.consent_type, x.created_at desc, x.id desc
      ) c
    ), '[]'::jsonb),
    'journey', coalesce((
      select jsonb_agg(jsonb_build_object(
          'action', j.action,
          'created_at', j.created_at,
          'metadata', public.audit_metadata_visible(j.metadata)
        ) order by j.created_at, j.id)
      from (
        select l.id, l.action, l.created_at, l.metadata
        from public.audit_log l
        where l.actor_id = a.owner_user_id
          and (
            (l.subject_type = 'partner_application' and l.subject_id = p_id and l.action like 'partner_application.%')
            or (l.subject_type = 'partner_document' and l.action like 'partner_document.%'
                and l.subject_id in (select d.id from public.partner_documents d where d.application_id = p_id))
          )
        order by l.created_at desc, l.id desc
        limit 200
      ) j
    ), '[]'::jsonb),
    'other_applications', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'partner_type', o.partner_type,
          'status', o.status,
          'submitted_at', o.submitted_at,
          'reviewed_at', o.reviewed_at
        ) order by o.submitted_at desc)
      from public.partner_applications o
      where o.owner_user_id = a.owner_user_id
        and o.id <> p_id
        and public.partner_staff_visible(o.status, o.submitted_at)
        and public.has_permission(public.partner_permission_key(o.partner_type, 'read'))
    ), '[]'::jsonb)
  );
end;
$$;
comment on function public.admin_partner_applicant(uuid) is 'A2 §8.5a: the account behind one staff-visible application for a reviewer with partner.<type>.read: profile contact data with verification flags, sign-in methods, account dates, latest terms/partner consents, the applicant''s own audit steps on this application and its documents (allow-listed metadata only), and their other applications of types the caller may read. Never the user id or anything from the patient side. Missing, not visible and other types raise the same not_found.';
revoke execute on function public.admin_partner_applicant(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_partner_applicant(uuid) to authenticated;
