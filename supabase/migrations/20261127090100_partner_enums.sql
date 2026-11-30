-- T3 M1: enum values and types for partner onboarding (docs/specs/partner-t3-applications.md §6.1).
-- Values only. Later migrations use them, and a value added with "add value" cannot be used in the
-- transaction that adds it, so this file stands alone. Enum values can never be removed.

alter type public.app_role add value if not exists 'partner';
alter type public.app_role add value if not exists 'partner_reviewer';
alter type public.consent_type add value if not exists 'partner_agreement';
alter type public.consent_type add value if not exists 'partner_listing';
alter type public.consent_source add value if not exists 'partner_onboarding';

create type public.partner_type as enum ('shop', 'clinic', 'independent_doctor');
comment on type public.partner_type is 'Partner kinds that can apply: medical shop or pharmacy, clinic, independent doctor.';

create type public.partner_application_status as enum
  ('draft', 'submitted', 'under_review', 'needs_changes', 'approved', 'rejected', 'suspended');
comment on type public.partner_application_status is 'Partner application lifecycle. approved means "Registered"; the Verified badge is a separate later step. Changed only by definer functions.';

-- 'document' is accepted by the review function only once T4 adds partner documents.
create type public.partner_review_target as enum ('section', 'document');
comment on type public.partner_review_target is 'What a review item points at: a form section key, or (from T4) a document of the same application.';
