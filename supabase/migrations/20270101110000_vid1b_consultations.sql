-- VID1b (docs/specs/consult-video-livekit.md §4): one consultation per online booking and its append-only timeline.
-- No patient name, phone or health data is stored here. Room and identities are random and mean nothing outside our database.
create table public.consultations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id) on delete restrict,
  room_name text not null unique default 'r_' || replace(gen_random_uuid()::text, '-', ''),
  doctor_identity text not null unique default 'd_' || replace(gen_random_uuid()::text, '-', ''),
  patient_identity text not null unique default 'p_' || replace(gen_random_uuid()::text, '-', ''),
  status text not null default 'scheduled' check (status in ('scheduled', 'waiting', 'live', 'ended', 'cancelled')),
  patient_waiting_at timestamptz,
  patient_seen_at timestamptz,
  admitted_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  room_closed_at timestamptz,
  connected_seconds integer check (connected_seconds >= 0),
  video_seconds integer check (video_seconds >= 0),
  audio_seconds integer check (audio_seconds >= 0),
  result text check (result in ('completed', 'too_short', 'doctor_absent', 'patient_absent', 'technical_failure')),
  needs_review boolean not null default false,
  review_reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint consultations_ended_check check ((status = 'ended') = (ended_at is not null)),
  constraint consultations_result_ready_check check (result is null or (status = 'ended'
    and connected_seconds is not null and video_seconds is not null and audio_seconds is not null)),
  constraint consultations_seconds_check check (connected_seconds is null or connected_seconds = video_seconds + audio_seconds),
  constraint consultations_review_check check (needs_review = (cardinality(review_reasons) > 0))
);
comment on table public.consultations is 'VID1: the video call of one online booking. Status: scheduled, waiting (patient is here), live (admitted), ended; or cancelled. Written only by the consultation functions.';
comment on column public.consultations.room_name is 'Random provider room name. Never derived from our ids; not readable by API roles.';
comment on column public.consultations.connected_seconds is 'Seconds both people were connected at the same time.';
comment on column public.consultations.review_reasons is 'Why HCQ should look at this result; empty when it is clear.';
create index consultations_open_idx on public.consultations (status) where status in ('scheduled', 'waiting', 'live');
create index consultations_unresolved_idx on public.consultations (ended_at) where status = 'ended' and result is null;

create table public.consultation_events (
  id bigint generated always as identity primary key,
  consultation_id uuid not null references public.consultations (id) on delete restrict,
  provider_event_id text unique check (char_length(provider_event_id) between 1 and 100),
  type text not null check (type in ('room_started', 'room_finished', 'joined', 'left', 'aborted', 'waiting', 'token_issued', 'admitted', 'check_in', 'ended')),
  actor_role text not null check (actor_role in ('patient', 'doctor', 'system')),
  source text not null check (source in ('webhook', 'browser', 'server')),
  occurred_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  connection_ref text check (connection_ref ~ '^[A-Za-z0-9_-]{1,64}$'),
  camera_on boolean,
  mic_on boolean,
  constraint consultation_events_provider_check check ((source = 'webhook') = (provider_event_id is not null)),
  constraint consultation_events_check_in_check check ((type = 'check_in') = (camera_on is not null and mic_on is not null))
);
comment on table public.consultation_events is 'VID1: append-only timeline of a consultation (provider webhooks, browser check-ins, our own steps). Times and roles only.';
create index consultation_events_consultation_idx on public.consultation_events (consultation_id, occurred_at);

create function public.consultations_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if (new.id, new.appointment_id, new.room_name, new.doctor_identity, new.patient_identity, new.created_at)
     is distinct from (old.id, old.appointment_id, old.room_name, old.doctor_identity, old.patient_identity, old.created_at) then
    raise exception 'invalid_field:consultation' using errcode = '22023';
  end if;
  if old.result is not null and (new.status, new.result, new.started_at, new.ended_at, new.connected_seconds, new.video_seconds, new.audio_seconds)
     is distinct from (old.status, old.result, old.started_at, old.ended_at, old.connected_seconds, old.video_seconds, old.audio_seconds) then
    raise exception 'result_final' using errcode = 'P0001';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger consultations_guard before update on public.consultations for each row execute function public.consultations_guard();
create trigger consultations_no_delete before delete on public.consultations for each row execute function public.reject_mutation();
create trigger consultations_no_truncate before truncate on public.consultations for each statement execute function public.reject_mutation();
create trigger consultation_events_append_only before update or delete on public.consultation_events for each row execute function public.reject_mutation();
create trigger consultation_events_no_truncate before truncate on public.consultation_events for each statement execute function public.reject_mutation();

-- Every online booking gets its one consultation, whichever function creates the booking later.
create function public.appointments_create_consultation() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  insert into public.consultations (appointment_id) values (new.id);
  return null;
end;
$$;
create trigger appointments_create_consultation after insert on public.appointments for each row when (new.mode = 'online')
  execute function public.appointments_create_consultation();

-- Consultations the caller is a party of: the account that booked (and may still read the profile), or the doctor.
create function public.my_consultation_ids() returns setof uuid language sql stable security definer set search_path to '' as $$
  select c.id from public.consultations c join public.appointments a on a.id = c.appointment_id
  where a.booked_by = (select auth.uid()) and a.patient_profile_id in (select public.actable_profile_ids('read'))
  union
  select c.id from public.partners p join public.appointments a on a.doctor_id = p.id and a.mode = 'online'
    join public.consultations c on c.appointment_id = a.id
  where p.owner_user_id = (select auth.uid()) and p.partner_type = 'independent_doctor';
$$;

alter table public.consultations enable row level security;
alter table public.consultation_events enable row level security;
revoke all on public.consultations, public.consultation_events from public, anon, authenticated, service_role;
grant select (id, appointment_id, status, patient_waiting_at, admitted_at, started_at, ended_at, connected_seconds, video_seconds,
  audio_seconds, result, created_at) on public.consultations to authenticated;
grant select (id, consultation_id, type, actor_role, source, occurred_at, camera_on, mic_on) on public.consultation_events to authenticated;
create policy consultations_select_party on public.consultations for select to authenticated
  using (id in (select public.my_consultation_ids()));
create policy consultation_events_select_party on public.consultation_events for select to authenticated
  using (consultation_id in (select public.my_consultation_ids()));

revoke execute on function public.consultations_guard(), public.appointments_create_consultation(), public.my_consultation_ids()
  from public, anon, authenticated, service_role;
grant execute on function public.my_consultation_ids() to authenticated;
