import type { PartnerType } from "./config";

/**
 * Partner document types (docs/specs/partner-t4-documents.md §5.1). The same table is written in
 * SQL (public.partner_doc_type_mimes and partner_documents_missing); both test suites pin it.
 */

export type DocumentMime = "application/pdf" | "image/jpeg" | "image/png";
const ANY: readonly DocumentMime[] = ["application/pdf", "image/jpeg", "image/png"];
const IMAGE: readonly DocumentMime[] = ["image/jpeg", "image/png"];

export interface PartnerDocType {
  /** Partner types that may upload it. */
  types: readonly PartnerType[];
  /** "always", "never", or the clinic rule for the authorisation letter. */
  required: "always" | "never" | "when_not_owner";
  mimes: readonly DocumentMime[];
}

const ALL: readonly PartnerType[] = ["shop", "clinic", "independent_doctor"];

export const PARTNER_DOC_TYPES = {
  id_proof: { types: ALL, required: "always", mimes: ANY },
  logo: { types: ALL, required: "always", mimes: IMAGE },
  gst_certificate: { types: ALL, required: "never", mimes: ANY },
  drug_licence: { types: ["shop"], required: "always", mimes: ANY },
  shop_registration: { types: ["shop"], required: "always", mimes: ANY },
  name_board_photo: { types: ["shop"], required: "always", mimes: IMAGE },
  clinic_registration_certificate: { types: ["clinic"], required: "always", mimes: ANY },
  authorisation_letter: { types: ["clinic"], required: "when_not_owner", mimes: ANY },
  medical_registration_certificate: {
    types: ["independent_doctor"],
    required: "always",
    mimes: ANY,
  },
  qualification_certificate: { types: ["independent_doctor"], required: "always", mimes: ANY },
} as const satisfies Record<string, PartnerDocType>;

export type PartnerDocTypeKey = keyof typeof PARTNER_DOC_TYPES;

/** Doc types a partner type may upload, in table order. */
export function docTypesFor(type: PartnerType): PartnerDocTypeKey[] {
  return (Object.keys(PARTNER_DOC_TYPES) as PartnerDocTypeKey[]).filter((key) =>
    (PARTNER_DOC_TYPES[key].types as readonly PartnerType[]).includes(type),
  );
}

/** Required doc types for an application, in the order submit reports them. */
export function requiredDocTypes(
  type: PartnerType,
  applicantIsOwner?: boolean,
): PartnerDocTypeKey[] {
  return docTypesFor(type).filter((key) => {
    const rule: PartnerDocType["required"] = PARTNER_DOC_TYPES[key].required;
    return rule === "always" || (rule === "when_not_owner" && applicantIsOwner === false);
  });
}

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

/**
 * File type from the first bytes (docs/specs/partner-t4-documents.md §5.7). A UX check in the partner
 * app, and the A2 staff file-type check before a document link is signed (admin-a2-review-queues TD4).
 */
export function detectFileType(bytes: Uint8Array): DocumentMime | null {
  const starts = (sig: number[]) => sig.every((value, index) => bytes[index] === value);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  return null;
}

/** Parses an `incomplete` detail key: a section, doc:<type>, replace:<type> or pending_uploads. */
export function parseIncompleteKey(
  key: string,
):
  | { kind: "section"; key: string }
  | { kind: "document"; docType: string }
  | { kind: "replace"; docType: string }
  | { kind: "pending_uploads" } {
  if (key === "pending_uploads") return { kind: "pending_uploads" };
  if (key.startsWith("doc:")) return { kind: "document", docType: key.slice(4) };
  if (key.startsWith("replace:")) return { kind: "replace", docType: key.slice(8) };
  return { kind: "section", key };
}
