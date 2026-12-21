-- C10a (docs/specs/clinic-c10a-pause-close-offboarding.md §6): notice kinds for HCQ lifecycle actions on a clinic.
-- Own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.partner_notification_kind add value if not exists 'clinic_paused';
alter type public.partner_notification_kind add value if not exists 'clinic_resumed';
alter type public.partner_notification_kind add value if not exists 'clinic_closed';
alter type public.partner_notification_kind add value if not exists 'clinic_reopened';
