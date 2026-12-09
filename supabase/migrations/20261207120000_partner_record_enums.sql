-- P1 M1: enums for shop records (docs/specs/shop-partner-p1.md §6.1). Additive only: no value is added to
-- any existing enum. shop_files.state reuses the existing partner_document_state.
-- Rollback (before any shop record exists, after M2-M7 are rolled back): drop these types.

create type public.partner_profile_state as enum ('draft', 'in_review', 'changes_requested', 'approved', 'paused');
comment on type public.partner_profile_state is 'P1 §7.1: review state of a partner record''s business profile. "approved" means HCQ reviewed it; it says nothing about visibility.';

create type public.partner_effective_state as enum
  ('draft', 'in_review', 'changes_requested', 'approved', 'paused', 'suspended');
comment on type public.partner_effective_state is 'P1 §7.1: output of partner_effective_state(): the profile state, or suspended when the application is not approved.';

create type public.shop_licence_kind as enum ('drug_licence', 'shop_registration');
comment on type public.shop_licence_kind is 'P1 §6.3: licences tracked per shop record.';

create type public.shop_change_kind as enum
  ('display_name', 'primary_phone', 'logo', 'address', 'drug_licence', 'shop_registration');
comment on type public.shop_change_kind is 'P1 §6.5: reviewed fields that change only through an approved change request.';

create type public.shop_change_status as enum ('pending', 'approved', 'rejected', 'withdrawn');
comment on type public.shop_change_status is 'P1 §7.2: change request state. approved, rejected and withdrawn are final.';

create type public.shop_file_purpose as enum ('logo', 'licence', 'address_proof');
comment on type public.shop_file_purpose is 'P1 §6.6: why a shop file exists.';

create type public.partner_notification_kind as enum (
  'profile_approved', 'profile_changes_requested', 'profile_paused', 'profile_resumed',
  'change_approved', 'change_rejected'
);
comment on type public.partner_notification_kind is 'P1 §6.7: in-app notification events. Rows hold no text; the app renders kind + params.';
