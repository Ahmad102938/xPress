-- T4 M1: document state enum (docs/specs/partner-t4-documents.md §5.3). Its own migration because
-- M2 uses it.

create type public.partner_document_state as enum ('pending_check', 'uploaded', 'needs_replacement');
comment on type public.partner_document_state is 'Partner document lifecycle: pending_check (upload link issued, not finalised), uploaded (finalised by the owner), needs_replacement (flagged by a reviewer).';
