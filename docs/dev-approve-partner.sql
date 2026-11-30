-- dev-approve-partner.sql: approve a TEST partner application on the LOCAL stack.
-- docs/specs/partner-t3-applications.md §11, updated by docs/specs/admin-foundation.md §13.2.
--
-- LOCAL ONLY. NEVER put this file in supabase/migrations/. The guard below refuses to run unless the
-- Vault secret app_environment is 'local'. On xPress (development) and production, review needs a
-- bootstrapped staff member (docs/bootstrap-super-admin.sql) and the admin app.
--
-- It builds a local test staff reviewer (Admin role, a fresh auth session and a registered staff
-- session) and calls the real review_partner_application(), so every database rule still applies.
-- It only works for @example.test reviewer accounts.
--
-- How to use: replace the two values in the "settings" block, then run the whole file.
--   reviewer_email  an existing confirmed TEST account ending in @example.test (not the applicant)
--   application_id  the id of a submitted or under_review application

begin;

create temporary table dev_settings (reviewer_email text, application_id uuid) on commit drop;
grant select on dev_settings to authenticated;
insert into dev_settings values (
  'reviewer@example.test',                  -- settings: reviewer_email
  '00000000-0000-0000-0000-000000000000'    -- settings: application_id
);

do $$
declare
  v_env text;
  v_reviewer uuid;
  v_session uuid := gen_random_uuid();
  v_email text := (select reviewer_email from dev_settings);
begin
  -- Guard 1: environment marker (fails closed when missing).
  begin
    select decrypted_secret into v_env from vault.decrypted_secrets where name = 'app_environment';
  exception when others then
    v_env := null;
  end;
  if v_env is null or v_env <> 'local' then
    raise exception 'dev-approve-partner.sql refused: app_environment is not local';
  end if;

  -- Guard 2: test reviewer accounts only.
  if v_email is null or v_email !~ '^[^@\s]+@example\.test$' then
    raise exception 'dev-approve-partner.sql refused: the reviewer must be an @example.test account';
  end if;
  select id into v_reviewer from auth.users where email = v_email and email_confirmed_at is not null;
  if v_reviewer is null then
    raise exception 'dev-approve-partner.sql refused: no confirmed account with that email';
  end if;

  insert into public.staff_members (user_id, login_email, display_name)
  values (v_reviewer, lower(v_email), 'Local test reviewer')
  on conflict (user_id) do nothing;
  insert into public.staff_role_assignments (user_id, role_key)
  select v_reviewer, 'ops_admin'
  where not exists (
    select 1 from public.staff_role_assignments
    where user_id = v_reviewer and role_key = 'ops_admin' and revoked_at is null
  );
  insert into auth.sessions (id, user_id, created_at, updated_at) values (v_session, v_reviewer, now(), now());
  insert into public.staff_sessions (session_id, user_id, chain_started_at) values (v_session, v_reviewer, now());

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_reviewer, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_session)::text, true);
end;
$$;

set local role authenticated;
select public.review_partner_application(
  (select application_id from dev_settings),
  'approved',
  'Test approval (dev script)'
);
reset role;

commit;
