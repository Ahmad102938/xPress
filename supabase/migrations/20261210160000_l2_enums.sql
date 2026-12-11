-- L2 M1 (docs/specs/listing-l2-partner-pins.md §2.3, §8): notice kinds for location change decisions.
-- Own migration: a new enum value cannot be used in the transaction that adds it. Rollback: none needed.
alter type public.partner_notification_kind add value if not exists 'location_approved';
alter type public.partner_notification_kind add value if not exists 'location_rejected';
