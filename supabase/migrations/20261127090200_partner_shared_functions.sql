-- T3 M2: shared function changes for partner onboarding (docs/specs/partner-t3-applications.md §6.2).
-- Kept apart from the partner tables because the patient site uses these functions; each has its own
-- rollback (spec §12). Same signatures and grants as before.

-- ---------------------------------------------------------------------------------------------
-- has_role: partner joins patient as a role that needs no aal2 session (T3-2)
-- ---------------------------------------------------------------------------------------------

create or replace function public.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1
      from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.role = p_role
    )
    and (
      p_role in ('patient', 'partner')
      or coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    );
$$;
comment on function public.has_role(public.app_role) is 'True when the calling user holds the role. Any role other than patient and partner also requires an aal2 (MFA) session. Takes no user id.';
revoke execute on function public.has_role(public.app_role) from public, anon, authenticated, service_role;
grant execute on function public.has_role(public.app_role) to authenticated;

comment on type public.app_role is 'Platform roles. A user may hold several. patient and partner need no MFA; every other role requires aal2 in has_role(). partner (approved partner applicant) grants no access by itself; partner_reviewer reviews partner applications.';

-- ---------------------------------------------------------------------------------------------
-- write_audit: adds an untrusted request id when the request header carries a UUID (T3-19)
-- ---------------------------------------------------------------------------------------------

create or replace function public.write_audit(
  p_actor_id uuid,
  p_action text,
  p_subject_type text,
  p_subject_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rid text;
  v_meta jsonb := coalesce(p_metadata, '{}'::jsonb);
begin
  -- A missing or malformed header must never fail the write.
  begin
    v_rid := nullif(current_setting('request.headers', true), '')::json ->> 'x-request-id';
  exception when others then
    v_rid := null;
  end;
  if v_rid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_meta := v_meta || jsonb_build_object('request_id', v_rid);
  end if;

  insert into public.audit_log (actor_id, action, subject_type, subject_id, metadata)
  values (p_actor_id, p_action, p_subject_type, p_subject_id, v_meta);
end;
$$;
comment on function public.write_audit(uuid, text, text, uuid, jsonb) is 'Internal: appends an audit row. Adds metadata.request_id from the x-request-id request header when it is a UUID; that value is an untrusted correlation id (a direct API caller can set it). Called only from other SECURITY DEFINER functions; no API role may execute it.';
revoke execute on function public.write_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- session_is_recent: the database recent sign-in check (T3-18, T2-8)
-- ---------------------------------------------------------------------------------------------

create function public.session_is_recent()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.created_at > now() - make_interval(mins => coalesce((
      select a.int_value from public.app_settings a where a.key = 'recent_auth_minutes'
    ), 15))
    from auth.sessions s
    where s.id = public.current_session_id()
  ), false);
$$;
comment on function public.session_is_recent() is 'Internal: the current session was created within app_settings.recent_auth_minutes. False without a session. A direct phone change can create a fresh session, so this is weak until SEC-1 (docs/specs/partner-t2-shared-auth.md §3).';
revoke execute on function public.session_is_recent() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- has_current_consent: the latest row of a type is granted at the current version (T3-15)
-- ---------------------------------------------------------------------------------------------

create function public.has_current_consent(p_user_id uuid, p_type public.consent_type)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select c.granted and c.document_version = lv.version
    from public.consents c
    join public.legal_versions lv on lv.consent_type = c.consent_type
    where c.user_id = p_user_id and c.consent_type = p_type
    order by c.created_at desc, c.id desc
    limit 1
  ), false);
$$;
comment on function public.has_current_consent(uuid, public.consent_type) is 'Internal: the latest consent row of this type for the user is granted and at the current legal_versions version. Used for partner_agreement and partner_listing; Terms keep has_current_terms.';
revoke execute on function public.has_current_consent(uuid, public.consent_type) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Partner legal documents (TODO_HCQ: real text and versions)
-- ---------------------------------------------------------------------------------------------

insert into public.legal_versions (consent_type, version) values
  ('partner_agreement', 'draft-2026-11'),
  ('partner_listing', 'draft-2026-11');

comment on type public.consent_type is 'Consent kinds recorded in public.consents: terms_privacy, marketing (patient), partner_agreement and partner_listing (partner applicants, recorded at submit).';
comment on type public.consent_source is 'Origin of a consent row: sign-in method at Finish sign-up, profile (marketing toggle), or partner_onboarding (partner submit).';
comment on table public.consents is 'Append-only consent evidence. Written only by finish_signup(), record_consent(), finish_partner_signup() and submit_partner_application(). Version comes from legal_versions, never from the caller. No updated_at: rows never change except user_id -> null on user deletion.';
