-- C11a (docs/specs/clinic-c11-tags-and-photos.md §6.1): enum values only. A new enum value cannot be used in the
-- transaction that adds it, so the tables and functions that use these values are in 20261228090100_c11b.
alter type public.shop_file_purpose add value if not exists 'clinic_photo';
alter type public.partner_notification_kind add value if not exists 'clinic_photo_hidden';
alter type public.partner_notification_kind add value if not exists 'clinic_custom_tag_removed';
