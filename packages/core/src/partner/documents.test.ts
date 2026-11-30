import { describe, expect, it } from "vitest";
import {
  PARTNER_DOC_TYPES,
  detectFileType,
  docTypesFor,
  parseIncompleteKey,
  parsePartnerError,
  requiredDocTypes,
} from "./index";

/* Same table as public.partner_doc_type_mimes / partner_documents_missing
   (supabase/migrations/20261127090500_partner_documents.sql). Change both together. */
const SQL_TABLE = {
  id_proof: ["all", "always", ["application/pdf", "image/jpeg", "image/png"]],
  logo: ["all", "always", ["image/jpeg", "image/png"]],
  gst_certificate: ["all", "never", ["application/pdf", "image/jpeg", "image/png"]],
  drug_licence: ["shop", "always", ["application/pdf", "image/jpeg", "image/png"]],
  shop_registration: ["shop", "always", ["application/pdf", "image/jpeg", "image/png"]],
  name_board_photo: ["shop", "always", ["image/jpeg", "image/png"]],
  clinic_registration_certificate: [
    "clinic",
    "always",
    ["application/pdf", "image/jpeg", "image/png"],
  ],
  authorisation_letter: [
    "clinic",
    "when_not_owner",
    ["application/pdf", "image/jpeg", "image/png"],
  ],
  medical_registration_certificate: [
    "independent_doctor",
    "always",
    ["application/pdf", "image/jpeg", "image/png"],
  ],
  qualification_certificate: [
    "independent_doctor",
    "always",
    ["application/pdf", "image/jpeg", "image/png"],
  ],
} as const;

describe("PARTNER_DOC_TYPES mirrors SQL", () => {
  it("has the same doc types, partner types, rules and MIME lists", () => {
    expect(Object.keys(PARTNER_DOC_TYPES)).toEqual(Object.keys(SQL_TABLE));
    for (const [key, [types, required, mimes]] of Object.entries(SQL_TABLE)) {
      const entry = PARTNER_DOC_TYPES[key as keyof typeof PARTNER_DOC_TYPES];
      expect(entry.types).toEqual(
        types === "all" ? ["shop", "clinic", "independent_doctor"] : [types],
      );
      expect(entry.required).toBe(required);
      expect(entry.mimes).toEqual(mimes);
    }
  });
  it("never offers an Aadhaar document type", () => {
    expect(Object.keys(PARTNER_DOC_TYPES).join(",")).not.toMatch(/aadhaar/i);
  });
});

describe("required documents (same order as submit's doc: keys)", () => {
  it("per partner type", () => {
    expect(requiredDocTypes("shop")).toEqual([
      "id_proof",
      "logo",
      "drug_licence",
      "shop_registration",
      "name_board_photo",
    ]);
    expect(requiredDocTypes("clinic", true)).toEqual([
      "id_proof",
      "logo",
      "clinic_registration_certificate",
    ]);
    expect(requiredDocTypes("clinic", false)).toEqual([
      "id_proof",
      "logo",
      "clinic_registration_certificate",
      "authorisation_letter",
    ]);
    expect(requiredDocTypes("independent_doctor")).toEqual([
      "id_proof",
      "logo",
      "medical_registration_certificate",
      "qualification_certificate",
    ]);
  });
  it("offers the optional GST certificate to every type", () => {
    for (const type of ["shop", "clinic", "independent_doctor"] as const)
      expect(docTypesFor(type)).toContain("gst_certificate");
  });
});

describe("detectFileType", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  it("recognises PDF, JPEG and PNG signatures", () => {
    expect(detectFileType(new TextEncoder().encode("%PDF-1.7\n"))).toBe("application/pdf");
    expect(detectFileType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00))).toBe(
      "image/png",
    );
  });
  it("rejects truncated, empty and renamed files", () => {
    expect(detectFileType(bytes(0x89, 0x50, 0x4e))).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
    expect(detectFileType(new TextEncoder().encode("<html>"))).toBeNull();
  });
});

describe("error and incomplete keys", () => {
  it("parses the document error keys", () => {
    for (const key of [
      "invalid_doc_type",
      "invalid_file",
      "upload_missing",
      "upload_expired",
      "too_many_files",
    ])
      expect(parsePartnerError(key)).toEqual({ key });
  });
  it("parses incomplete detail keys", () => {
    expect(parseIncompleteKey("pan")).toEqual({ kind: "section", key: "pan" });
    expect(parseIncompleteKey("doc:logo")).toEqual({ kind: "document", docType: "logo" });
    expect(parseIncompleteKey("replace:id_proof")).toEqual({
      kind: "replace",
      docType: "id_proof",
    });
    expect(parseIncompleteKey("pending_uploads")).toEqual({ kind: "pending_uploads" });
  });
});
