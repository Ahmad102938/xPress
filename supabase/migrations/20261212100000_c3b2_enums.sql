-- C3b-2 M1: doctor file purposes (docs/specs/doctor-c3b2-credential-changes-and-agreement.md §3).
-- Own migration: a new enum value cannot be used in the transaction that adds it.
-- Rollback: none needed (unused values are harmless; Postgres cannot drop enum values).
alter type public.shop_file_purpose add value if not exists 'credential_proof';
alter type public.shop_file_purpose add value if not exists 'agreement';
