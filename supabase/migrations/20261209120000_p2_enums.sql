-- P2 M1: partner notice kinds for escalation (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.1).
-- Own migration: a new enum value cannot be used in the transaction that adds it.
-- Rollback: none needed (unused values are harmless; Postgres cannot drop enum values).
alter type public.partner_notification_kind add value if not exists 'change_escalated';
alter type public.partner_notification_kind add value if not exists 'profile_escalated';
