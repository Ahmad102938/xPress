-- P3 M4 (docs/specs/partner-p3-document-verification.md §8): switch the approval gate on. From now on an
-- application moves from submitted or under_review to approved only when every live document is verified
-- (documents_unverified otherwise). Ship only after the admin app with the Verify buttons is deployed.
-- Rollback: a new migration setting the value back to 0.
update public.app_settings set int_value = 1, updated_at = now()
where key = 'partner_require_verified_documents';
