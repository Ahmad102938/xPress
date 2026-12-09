-- P3 M2: data for document verification (docs/specs/partner-p3-document-verification.md §3.1, §3.3, §3.5).
-- Additive: new nullable columns, one setting (inserted OFF), one new trigger on partner_documents and
-- re-created validators (same signatures). Rollback: a new migration; the columns can stay unused.

-- §3.1 Verified documents --------------------------------------------------------------------------
alter table public.partner_documents add column verified_at timestamptz;
comment on column public.partner_documents.verified_at is 'P3 §3.1: when HCQ staff verified this file. Verified = live, review_state uploaded and verified_at set. Who verified it is in the audit trail only. Cleared only when the partner edits the details behind it (§3.4).';

create function public.partner_documents_verified_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.verified_at is not null then
      raise exception 'invalid_field:verified_at' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.verified_at is not distinct from old.verified_at then
    return new;
  end if;
  -- null -> value: only on a live uploaded file. value -> null: the §3.4 reset. value -> other value: never.
  if old.verified_at is null then
    if new.deleted_at is not null or new.review_state <> 'uploaded' then
      raise exception 'invalid_field:verified_at' using errcode = '22023';
    end if;
  elsif new.verified_at is not null then
    raise exception 'invalid_field:verified_at' using errcode = '22023';
  end if;
  return new;
end;
$$;
comment on function public.partner_documents_verified_rules() is 'Trigger (P3 §3.1): verified_at starts null, is set only on a live uploaded document, may be cleared (§3.4) and is never changed from one time to another. Other writers never touch it.';
revoke execute on function public.partner_documents_verified_rules() from public, anon, authenticated, service_role;
create trigger partner_documents_verified_rules
  before insert or update of verified_at on public.partner_documents
  for each row execute function public.partner_documents_verified_rules();

-- §3.3 Approval gate setting: ships OFF; a later migration (M4, own approval) switches it on once the
-- admin app with the Verify buttons is deployed (§8).
insert into public.app_settings (key, int_value, is_public)
values ('partner_require_verified_documents', 0, false)
on conflict (key) do nothing;

-- §3.5 Licence rejection ---------------------------------------------------------------------------
alter table public.shop_licences add column rejected_at timestamptz;
alter table public.shop_licences add column rejection_reason text;
comment on column public.shop_licences.rejected_at is 'P3 §3.5: set when HCQ staff ask for a renewed licence; cleared by verify or an approved renewal.';
comment on column public.shop_licences.rejection_reason is 'P3 §3.5: the staff reason, written for the partner (1-500 characters). Set exactly when rejected_at is set.';

create or replace function public.shop_licences_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_col text;
begin
  if tg_op = 'UPDATE' and (new.partner_id <> old.partner_id or new.kind <> old.kind) then
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  -- Validated on UPDATE only: the creator copies HCQ-reviewed values (§8.1).
  -- P3: and only when a value column changes, so verifying or rejecting a licence with copied
  -- legacy values never fails on them.
  if tg_op = 'UPDATE' and (new.number, new.issuing_authority, new.issued_on, new.expires_on)
     is distinct from (old.number, old.issuing_authority, old.issued_on, old.expires_on) then
    v_col := public.shop_licence_value_error(new.kind, new.number, new.issuing_authority, new.issued_on, new.expires_on);
    if v_col is not null then
      raise exception 'invalid_field:%', v_col using errcode = '22023';
    end if;
  end if;
  -- P3: rejection pair.
  if (new.rejected_at is null) <> (new.rejection_reason is null)
     or (new.rejection_reason is not null and char_length(btrim(new.rejection_reason)) not between 1 and 500) then
    raise exception 'invalid_field:rejection_reason' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- P2 body plus the licence_rejected kind (from/to null, reason required).
create or replace function public.partner_record_events_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind not in ('state_changed', 'reverified', 'escalated', 'sent_back', 'licence_rejected') then
    raise exception 'invalid_field:kind' using errcode = '22023';
  end if;
  if new.kind = 'state_changed' and (new.from_state is null or new.to_state is null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind <> 'state_changed' and (new.from_state is not null or new.to_state is not null) then
    raise exception 'invalid_field:to_state' using errcode = '22023';
  end if;
  if new.kind in ('escalated', 'sent_back', 'licence_rejected') and (new.reason is null or char_length(btrim(new.reason)) = 0) then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  if new.reason is not null and char_length(new.reason) > 500 then
    raise exception 'invalid_field:reason' using errcode = '22023';
  end if;
  return new;
end;
$$;
