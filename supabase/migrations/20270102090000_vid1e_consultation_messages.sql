-- VID2 (docs/specs/consult-chat-waiting-room.md): the written chat of an online consultation, kept with the visit.
-- HEALTH DATA: the two functions below are the only way in. No API role reads the table, and staff have no function for it.
create table public.consultation_messages (
  consultation_id uuid not null references public.consultations (id) on delete restrict,
  seq integer not null check (seq > 0),
  sender_role text not null check (sender_role in ('patient', 'doctor')),
  client_id uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  sent_at timestamptz not null default clock_timestamp(),
  primary key (consultation_id, seq),
  unique (consultation_id, sender_role, client_id)
);
comment on table public.consultation_messages is 'VID2: chat messages of a consultation. Health data, append-only. Written and read only through consultation_message_send and consultation_messages_list; never by staff.';
create trigger consultation_messages_append_only before update or delete on public.consultation_messages for each row execute function public.reject_mutation();
create trigger consultation_messages_no_truncate before truncate on public.consultation_messages for each statement execute function public.reject_mutation();
alter table public.consultation_messages enable row level security;
revoke all on public.consultation_messages from public, anon, authenticated, service_role;

-- Whether the account that booked may see this patient's health records: the same rule as actable_profile_ids('view_records')
-- (self, and children under 18), but for the booker, so that the doctor's side can ask it too. When it is false nobody is
-- offered a chat: the doctor must never write advice that the patient's side cannot read.
create function public.consultation_chat_allowed(a public.appointments) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.profile_access pa join public.patient_profiles pp on pp.id = pa.patient_profile_id
    where pa.account_id = a.booked_by and pa.patient_profile_id = a.patient_profile_id and pa.revoked_at is null and pp.archived_at is null
      and (pa.relationship = 'self' or (pp.date_of_birth is not null
        and pp.date_of_birth > ((now() at time zone 'Asia/Kolkata')::date - interval '18 years')))) $$;

create function public.consultation_message_json(m public.consultation_messages) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('seq', m.seq, 'from', m.sender_role, 'body', m.body, 'sent_at', m.sent_at) $$;

-- Every check comes before the insert, so a failed constraint can never write a message into the database log.
create function public.consultation_message_send(p_id uuid, p_side text, p_client_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  a public.appointments;
  m public.consultation_messages;
  c public.consultations;
  v_body text;
begin
  a := public.consultation_party(p_id, p_side);
  if not public.consultation_chat_allowed(a) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Control characters (not the line break) and text-direction overrides go; joiners stay, Hindi needs them.
  v_body := regexp_replace(coalesce(p_body, ''), '[\u0001-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]', '', 'g');
  v_body := regexp_replace(v_body, '^\s+|\s+$', '', 'g');
  if p_client_id is null or char_length(v_body) not between 1 and 1000 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  perform 1 from public.consultations where id = p_id for update;
  -- Sent before, answer lost: the same answer again, even if the call has ended since. Other words need another id.
  select * into m from public.consultation_messages x where x.consultation_id = p_id and x.sender_role = p_side and x.client_id = p_client_id;
  if found then
    if m.body is distinct from v_body then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    return public.consultation_message_json(m);
  end if;
  c := public.consultation_access(p_id, p_side);
  if c.status <> 'live' then
    raise exception 'not_admitted' using errcode = 'P0001';
  end if;
  if (select count(*) >= 250 or count(*) filter (where x.sent_at > clock_timestamp() - interval '1 minute') >= 20
      from public.consultation_messages x where x.consultation_id = p_id and x.sender_role = p_side) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  -- The row lock makes seq gapless and in order: whoever has listed up to n has everything up to n.
  insert into public.consultation_messages (consultation_id, seq, sender_role, client_id, body)
  select p_id, coalesce(max(x.seq), 0) + 1, p_side, p_client_id, v_body from public.consultation_messages x where x.consultation_id = p_id
  returning * into m;
  return public.consultation_message_json(m);
end;
$$;

-- Oldest first, after p_after. Also after the call: the patient's side while it may see the records, and the doctor of the visit.
create function public.consultation_messages_list(p_id uuid, p_side text, p_after integer default 0) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  a public.appointments;
begin
  a := public.consultation_party(p_id, p_side);
  if not public.consultation_chat_allowed(a)
     and (p_side = 'patient' or exists (select 1 from public.consultations c where c.id = p_id and c.status not in ('ended', 'cancelled'))) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return (select coalesce(jsonb_agg(public.consultation_message_json(m) order by m.seq), '[]')
          from public.consultation_messages m where m.consultation_id = p_id and m.seq > coalesce(p_after, 0));
end;
$$;

revoke execute on function public.consultation_chat_allowed(public.appointments), public.consultation_message_json(public.consultation_messages),
  public.consultation_message_send(uuid, text, uuid, text), public.consultation_messages_list(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.consultation_message_send(uuid, text, uuid, text), public.consultation_messages_list(uuid, text, integer) to authenticated;
