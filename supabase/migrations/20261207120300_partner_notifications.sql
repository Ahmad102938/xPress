-- P1 M4: in-app notifications (docs/specs/shop-partner-p1.md §6.7, §8.7). Rows hold no text: the apps
-- render kind + params with the shop's display name. Never deleted; reads return the latest 50.
-- No table privilege for any API role (D16). Rollback before any row exists: drop the table.

create table public.partner_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  partner_id uuid not null references public.partners (id) on delete restrict,
  kind public.partner_notification_kind not null,
  params jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp()   -- ordered within one transaction too
);
comment on table public.partner_notifications is 'P1 §6.7 (P-12): per-user in-app notifications written by staff decision functions. params holds only {change_kind}. No personal data, no text.';
create index partner_notifications_user_idx on public.partner_notifications (user_id, partner_id, created_at desc);

alter table public.partner_notifications enable row level security;
revoke all on public.partner_notifications from public, anon, authenticated, service_role;

create function public.partner_notifications_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(new.params) <> 'object' or octet_length(new.params::text) > 512
     or exists (select 1 from jsonb_object_keys(new.params) k where k <> 'change_kind')
     or (new.params ? 'change_kind' and (jsonb_typeof(new.params -> 'change_kind') <> 'string'
         or not (new.params ->> 'change_kind' = any (enum_range(null::public.shop_change_kind)::text[])))) then
    raise exception 'invalid_field:params' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.user_id, new.partner_id, new.kind, new.params, new.created_at)
     is distinct from (old.user_id, old.partner_id, old.kind, old.params, old.created_at) then
    raise exception 'invalid_field:read_at' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function public.partner_notifications_validate() from public, anon, authenticated, service_role;
create trigger partner_notifications_validate before insert or update on public.partner_notifications
  for each row execute function public.partner_notifications_validate();
create trigger partner_notifications_no_delete before delete on public.partner_notifications
  for each row execute function public.reject_mutation();

create function public.partner_notify(p_partner uuid, p_kind public.partner_notification_kind, p_params jsonb default '{}'::jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.partner_notifications (user_id, partner_id, kind, params)
  select p.owner_user_id, p.id, p_kind, coalesce(p_params, '{}'::jsonb)
  from public.partners p where p.id = p_partner;
$$;
comment on function public.partner_notify(uuid, public.partner_notification_kind, jsonb) is 'P1 §8.7: writes one notification for the record''s owner. Internal.';
revoke execute on function public.partner_notify(uuid, public.partner_notification_kind, jsonb) from public, anon, authenticated, service_role;
