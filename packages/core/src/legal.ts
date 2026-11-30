/**
 * Current legal document versions. Must equal the rows in public.legal_versions (migrations
 * 20261123113135_foundation.sql and 20261127090200_partner_shared_functions.sql); tests on both
 * sides pin the values.
 *
 * TODO(HCQ): placeholders until HCQ supplies the real Terms, Privacy, partner agreement and listing
 * consent documents. While a document an app needs is a placeholder, production hides that app's
 * sign-in (docs/specs/auth.md R1-B5, R2-M5; docs/specs/partner-t3-applications.md §6.2).
 */
export const LEGAL_VERSIONS = {
  terms_privacy: "draft-2026-11",
  marketing: "draft-2026-11",
  partner_agreement: "draft-2026-11",
  partner_listing: "draft-2026-11",
} as const;

export type LegalDocument = keyof typeof LEGAL_VERSIONS;

/** The documents the patient site needs. */
export const PATIENT_LEGAL_DOCUMENTS: readonly LegalDocument[] = ["terms_privacy", "marketing"];

/** The documents the partner site needs. */
export const PARTNER_LEGAL_DOCUMENTS: readonly LegalDocument[] = [
  "terms_privacy",
  "partner_agreement",
  "partner_listing",
];

/** A version is a placeholder while it starts with "draft-". */
export function isPlaceholderLegalVersion(version: string): boolean {
  return version.startsWith("draft-");
}

/**
 * True while any of the given documents is a placeholder. The default is the patient list, so a
 * draft partner agreement never hides patient sign-in.
 */
export function hasPlaceholderLegalVersions(
  documents: readonly LegalDocument[] = PATIENT_LEGAL_DOCUMENTS,
  versions: Readonly<Record<LegalDocument, string>> = LEGAL_VERSIONS,
): boolean {
  return documents.some((document) => isPlaceholderLegalVersion(versions[document]));
}
