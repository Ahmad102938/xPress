-- C7b-2 M1: partner notice kinds for appointments (docs/specs/clinic-c7b2-booking-notices.md §6).
-- Own migration: a new enum value cannot be used in the transaction that adds it.
-- Rollback: none needed (unused values are harmless; Postgres cannot drop enum values).
alter type public.partner_notification_kind add value if not exists 'appointment_booked';
alter type public.partner_notification_kind add value if not exists 'appointment_moved';
alter type public.partner_notification_kind add value if not exists 'appointment_cancelled';
alter type public.partner_notification_kind add value if not exists 'appointment_attention';
