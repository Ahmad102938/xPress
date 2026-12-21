-- C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): notice kinds for an ownership transfer.
-- Own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.partner_notification_kind add value if not exists 'owner_transfer_proposed';
alter type public.partner_notification_kind add value if not exists 'owner_transfer_done';
alter type public.partner_notification_kind add value if not exists 'owner_transfer_declined';
