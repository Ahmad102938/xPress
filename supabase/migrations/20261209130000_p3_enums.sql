-- P3 M1: partner notice kinds for licence decisions (docs/specs/partner-p3-document-verification.md §3.5).
-- Own migration: a new enum value cannot be used in the transaction that adds it.
-- Rollback: none needed (unused values are harmless; Postgres cannot drop enum values).
alter type public.partner_notification_kind add value if not exists 'licence_verified';
alter type public.partner_notification_kind add value if not exists 'licence_rejected';
