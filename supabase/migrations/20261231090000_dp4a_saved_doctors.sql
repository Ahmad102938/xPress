-- DP4a (docs/specs/doctor-dp4-saved-and-reviews.md §4.1, §11): doctors a patient saved to come back to. A private list:
-- only the account itself reaches it, through the functions below. Additive.
-- Rollback: roll the web app back, then a new migration dropping the functions and the table.
create table public.saved_doctors (
  account_id uuid not null references auth.users (id) on delete cascade,
  doctor_id uuid not null references public.partners (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (account_id, doctor_id)
);
comment on table public.saved_doctors is
  'DP4: doctors saved by a patient account. Personal data (it can hint at a health concern): never shown to doctors, clinics or staff, never logged. RLS on, no API privileges.';
create index saved_doctors_doctor_idx on public.saved_doctors (doctor_id);
alter table public.saved_doctors enable row level security;
revoke all on public.saved_doctors from public, anon, authenticated, service_role;

insert into public.app_settings (key, int_value) values ('saved_doctors_max', 100) on conflict (key) do nothing;

create function public.save_doctor(p_reference text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_doctor uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- One answer for an unknown reference and a doctor who is not listed.
  select p.id into v_doctor from public.partners p
  where p.reference = upper(btrim(coalesce(p_reference, ''))) and p.partner_type = 'independent_doctor'
    and cardinality(public.partner_listing_reasons(p.application_id)) = 0;
  if v_doctor is null or not exists (select 1 from public.profiles pr where pr.id = v_uid) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('saved_doctors:' || v_uid::text, 0));
  if exists (select 1 from public.saved_doctors s where s.account_id = v_uid and s.doctor_id = v_doctor) then
    return;
  end if;
  if (select count(*) from public.saved_doctors s where s.account_id = v_uid) >= greatest(public.shop_setting('saved_doctors_max', 100), 1) then
    raise exception 'limit_reached' using errcode = 'P0001';
  end if;
  insert into public.saved_doctors (account_id, doctor_id) values (v_uid, v_doctor);
end;
$$;
comment on function public.save_doctor(text) is 'DP4: the caller saves a listed doctor. Saving again does nothing. not_found, limit_reached.';

create function public.unsave_doctor(p_reference text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  delete from public.saved_doctors s using public.partners p
  where p.id = s.doctor_id and p.reference = upper(btrim(coalesce(p_reference, ''))) and s.account_id = (select auth.uid());
end;
$$;
comment on function public.unsave_doctor(text) is 'DP4: the caller removes a saved doctor, listed or not. Nothing to remove is not an error.';

create function public.doctor_saved(p_reference text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.saved_doctors s join public.partners p on p.id = s.doctor_id
                 where s.account_id = (select auth.uid()) and p.reference = upper(btrim(coalesce(p_reference, ''))));
$$;
comment on function public.doctor_saved(text) is 'DP4: whether the caller saved this doctor.';

create function public.my_saved_doctors()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  return (
    select coalesce(jsonb_agg(case when x.listed then
        jsonb_strip_nulls(jsonb_build_object('reference', x.reference, 'saved_at', x.created_at, 'listed', true,
          'name', x.r ->> 'name', 'speciality', x.r ->> 'speciality', 'city', coalesce(x.r -> 'clinic_cities' ->> 0, x.r ->> 'city'),
          'photo', x.r ->> 'photo', 'verified', x.r ? 'verification'))
      else jsonb_build_object('reference', x.reference, 'saved_at', x.created_at, 'listed', false) end
      order by x.created_at desc, x.reference), '[]'::jsonb)
    from (
      select z.reference, z.created_at, z.listed, case when z.listed then public.directory_row(z.application_id, false) end as r
      from (select p.reference, p.application_id, s.created_at,
                   cardinality(public.partner_listing_reasons(p.application_id)) = 0 as listed
            from public.saved_doctors s join public.partners p on p.id = s.doctor_id
            where s.account_id = (select auth.uid())) z) x);
end;
$$;
comment on function public.my_saved_doctors() is 'DP4: the caller''s saved doctors, newest first, with public details only while the doctor is listed.';

revoke all on function public.save_doctor(text) from public, anon, authenticated, service_role;
revoke all on function public.unsave_doctor(text) from public, anon, authenticated, service_role;
revoke all on function public.doctor_saved(text) from public, anon, authenticated, service_role;
revoke all on function public.my_saved_doctors() from public, anon, authenticated, service_role;
grant execute on function public.save_doctor(text) to authenticated;
grant execute on function public.unsave_doctor(text) to authenticated;
grant execute on function public.doctor_saved(text) to authenticated;
grant execute on function public.my_saved_doctors() to authenticated;
