import { TYPE_DETAILS_KEYS } from "./config";
import type { PartnerType } from "./config";

/**
 * Field-level reasons an application can't be submitted yet, mirroring the database check
 * public.partner_missing_sections() (20261127090300_partner_applications.sql). The database stays
 * the authority at submit; this lets the form and the review page say exactly which field to fix
 * ("Description: add at least 20 characters") instead of a whole section.
 */
export const DESCRIPTION_MIN = 20;

export type SubmitIssueKind = "missing" | "too_short" | "expired";

export interface SubmitIssue {
  section: "business" | "pan" | "gstin" | "address" | "contact" | "type_details";
  field: string;
  kind: SubmitIssueKind;
  min?: number;
  have?: number;
}

export interface SubmitIssueInput {
  partner_type: PartnerType | string;
  business_name: string | null;
  description: string | null;
  pan_last4: string | null;
  gstin_last4: string | null;
  address_line1: string | null;
  city: string | null;
  state_code: string | null;
  pincode: string | null;
  contact_name: string | null;
  contact_designation: string | null;
  business_mobile: string | null;
  business_email: string | null;
  type_details: unknown;
}

const blank = (v: unknown) =>
  v === null ||
  v === undefined ||
  (typeof v === "string" && v.trim() === "") ||
  (Array.isArray(v) && v.length === 0);

/** The DOM id the onboarding form gives a field, so links can jump straight to it. */
export function partnerFieldId(section: SubmitIssue["section"], field: string): string {
  return `field-${section}-${field}`;
}

export function partnerSubmitIssues(
  app: SubmitIssueInput,
  opts: { gstinRequired?: boolean; today?: string } = {},
): SubmitIssue[] {
  const out: SubmitIssue[] = [];
  const need = (section: SubmitIssue["section"], field: string, value: unknown) => {
    if (blank(value)) out.push({ section, field, kind: "missing" });
  };
  need("business", "business_name", app.business_name);
  const description = (app.description ?? "").trim();
  if (!description) out.push({ section: "business", field: "description", kind: "missing" });
  else if (description.length < DESCRIPTION_MIN)
    out.push({
      section: "business",
      field: "description",
      kind: "too_short",
      min: DESCRIPTION_MIN,
      have: description.length,
    });
  need("pan", "pan", app.pan_last4);
  if (opts.gstinRequired) need("gstin", "gstin", app.gstin_last4);
  need("address", "address_line1", app.address_line1);
  need("address", "city", app.city);
  need("address", "state_code", app.state_code);
  need("address", "pincode", app.pincode);
  need("contact", "contact_name", app.contact_name);
  need("contact", "contact_designation", app.contact_designation);
  need("contact", "business_mobile", app.business_mobile);
  need("contact", "business_email", app.business_email);
  const keys = TYPE_DETAILS_KEYS[app.partner_type as PartnerType];
  const details = (
    app.type_details && typeof app.type_details === "object" ? app.type_details : {}
  ) as Record<string, unknown>;
  if (keys) {
    for (const key of keys.required) need("type_details", key, details[key]);
    const expiry = details.drug_licence_expiry;
    if (
      app.partner_type === "shop" &&
      typeof expiry === "string" &&
      expiry &&
      opts.today &&
      expiry <= opts.today
    )
      out.push({ section: "type_details", field: "drug_licence_expiry", kind: "expired" });
  }
  return out;
}
