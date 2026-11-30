-- A2 M1: staff-only internal notes on partner applications, and the A2 settings
-- (docs/specs/admin-a2-review-queues.md §7). Append-only. No direct grants: notes are read and written
-- only through the A2 definer functions (M2, M3).

create table public.partner_review_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.partner_applications (id) on delete restrict,
  -- on delete restrict: blocks deleting a user who has written notes (same rule as partner_documents.owner_user_id).
  author_id uuid not null references auth.users (id) on delete restrict,
  -- Set when the note was saved together with a decision (review_partner_application p_internal_note).
  decision_id uuid references public.partner_decisions (id) on delete restrict,
  body text not null check (char_length(body) between 1 and 2000 and body = btrim(body)),
  created_at timestamptz not null default now()
);
alter table public.partner_review_notes enable row level security;
comment on table public.partner_review_notes is 'Staff-only internal notes on a partner application. Never shown to the applicant. Append-only (no updated_at, like audit_log). Read and written only by the A2 definer functions; no policies and no grants.';
comment on column public.partner_review_notes.body is 'Trimmed staff text, 1-2000 characters. Must never contain patient details.';

revoke all on table public.partner_review_notes from public, anon, authenticated, service_role;

create index partner_review_notes_application_created_idx on public.partner_review_notes (application_id, created_at desc);
create index partner_review_notes_author_idx on public.partner_review_notes (author_id, created_at desc);
create index partner_review_notes_decision_idx on public.partner_review_notes (decision_id);

create trigger partner_review_notes_append_only
  before update or delete on public.partner_review_notes
  for each row execute function public.reject_mutation();
create trigger partner_review_notes_no_truncate
  before truncate on public.partner_review_notes
  for each statement execute function public.reject_mutation();

insert into public.app_settings (key, int_value, is_public) values
  ('staff_reveals_per_hour', 30, false),
  ('staff_document_opens_per_hour', 120, false),
  ('staff_notes_per_hour', 60, false),
  ('partner_view_audit_minutes', 60, false);
