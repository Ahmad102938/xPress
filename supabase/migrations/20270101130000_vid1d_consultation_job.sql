-- VID1d (docs/specs/consult-video-livekit.md §6.1): every minute, close stuck consultations and work out the result of the ended ones.
-- Rows are claimed with skip locked; one bad row is skipped and never blocks the rest. No refund or money effect.
create function public.consultations_tick() returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  r record;
  t jsonb;
  v_closed integer := 0;
  v_resolved integer := 0;
  v_failed integer := 0;
  v_why text[];
begin
  for r in select c.id, a.status as booking, a.doctor_id, a.ends_at from public.consultations c join public.appointments a on a.id = c.appointment_id
           where c.status in ('scheduled', 'waiting', 'live')
             and (a.status = 'cancelled' or public.consultation_closes_at(a.ends_at) <= clock_timestamp()
                  or (c.status in ('waiting', 'live') and not public.consultation_doctor_ok(a.doctor_id)))
           order by a.ends_at limit 200 for update of c skip locked loop
    begin
      if r.booking = 'cancelled' then
        update public.consultations set status = 'cancelled' where id = r.id;
      else
        t := public.consultation_tally(r.id);
        v_why := case when public.consultation_closes_at(r.ends_at) > clock_timestamp() then array['doctor_unavailable'] else '{}'::text[] end;
        update public.consultations set status = 'ended',
          ended_at = least(coalesce((t ->> 'last_seen')::timestamptz, public.consultation_closes_at(r.ends_at)), clock_timestamp()),
          review_reasons = review_reasons || v_why, needs_review = needs_review or cardinality(v_why) > 0
        where id = r.id;
        insert into public.consultation_events (consultation_id, type, actor_role, source, occurred_at) values (r.id, 'ended', 'system', 'server', clock_timestamp());
      end if;
      v_closed := v_closed + 1;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;

  -- Two minutes after the end, so the last provider events have arrived.
  for r in select c.id, c.review_reasons from public.consultations c
           where c.status = 'ended' and c.result is null
             and (select max(e.occurred_at) from public.consultation_events e where e.consultation_id = c.id and e.type = 'ended') <= clock_timestamp() - interval '2 minutes'
           order by c.ended_at limit 200 for update of c skip locked loop
    begin
      t := public.consultation_tally(r.id);
      v_why := r.review_reasons || array(select jsonb_array_elements_text(t -> 'reasons'));
      update public.consultations set connected_seconds = (t ->> 'connected')::integer, video_seconds = (t ->> 'video')::integer,
        audio_seconds = (t ->> 'audio')::integer, started_at = (t ->> 'started_at')::timestamptz, result = t ->> 'result',
        review_reasons = v_why, needs_review = cardinality(v_why) > 0
      where id = r.id;
      v_resolved := v_resolved + 1;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('closed', v_closed, 'resolved', v_resolved, 'failed', v_failed);
end;
$$;
revoke execute on function public.consultations_tick() from public, anon, authenticated, service_role;

select cron.schedule('consultations-tick', '* * * * *', 'select public.consultations_tick()');
