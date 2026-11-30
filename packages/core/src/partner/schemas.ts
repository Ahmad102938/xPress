import { z } from "zod";
import { INDIAN_STATE_CODES } from "./config";
import { GSTIN_PATTERN, isValidGstin, PAN_PATTERN, panOfGstin } from "./gstin";

/**
 * zod schemas for partner application fields (docs/specs/partner-t3-applications.md §6.3, §6.6).
 * They mirror the database trigger so the form can show messages; the database stays
 * authoritative. Issue messages are i18n keys.
 */

const trimmed = (min: number, max: number, message: string) =>
  z.string().trim().min(min, { message }).max(max, { message });

export const panSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(PAN_PATTERN, { message: "invalid_pan" }));

export const gstinSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .regex(GSTIN_PATTERN, { message: "invalid_gstin" })
      .refine(isValidGstin, { message: "invalid_gstin_checksum" }),
  );

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, { message: "invalid_pincode" });

export const businessMobileSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .transform((value) => (/^[6-9][0-9]{9}$/.test(value) ? `+91${value}` : value))
  .pipe(z.string().regex(/^\+91[6-9][0-9]{9}$/, { message: "invalid_mobile" }));

export const businessEmailSchema = z
  .string()
  .trim()
  .max(254, { message: "invalid_email" })
  .regex(/^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/, { message: "invalid_email" });

export const DESCRIPTION_MAX = 500;
export const DESCRIPTION_MIN_AT_SUBMIT = 20;
export const descriptionSchema = z
  .string()
  .max(DESCRIPTION_MAX, { message: "description_too_long" });

export const websiteSchema = z
  .string()
  .trim()
  .regex(/^https?:\/\/[^\s]{3,190}$/, { message: "invalid_website" });

export const businessSectionSchema = z.object({
  business_name: trimmed(2, 120, "invalid_business_name"),
  description: descriptionSchema,
  website: websiteSchema.nullable().optional(),
});

export const contactSectionSchema = z.object({
  contact_name: trimmed(2, 80, "invalid_contact_name"),
  contact_designation: trimmed(2, 80, "invalid_designation"),
  business_mobile: businessMobileSchema,
  business_email: businessEmailSchema,
});

export const addressSectionSchema = z.object({
  address_line1: trimmed(3, 120, "invalid_address"),
  address_line2: z.string().max(120).nullable().optional(),
  landmark: z.string().max(120).nullable().optional(),
  city: trimmed(2, 60, "invalid_city"),
  state_code: z.enum(INDIAN_STATE_CODES, { message: "invalid_state" }),
  pincode: pincodeSchema,
});

/** Real calendar date in YYYY-MM-DD form. */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "invalid_date" })
  .refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    },
    { message: "invalid_date" },
  );

const name = trimmed(2, 80, "invalid_name");
const registration = trimmed(3, 60, "invalid_registration");

export const shopDetailsSchema = z
  .object({
    shop_kind: z.enum(["medical_shop", "pharmacy", "both"], { message: "invalid_shop_kind" }),
    owner_name: name,
    drug_licence_number: registration,
    drug_licence_issuing_authority: trimmed(2, 120, "invalid_authority"),
    drug_licence_expiry: isoDateSchema,
    pharmacist_name: name,
    pharmacist_registration_number: registration,
  })
  .strict();

export const clinicDetailsSchema = z
  .object({
    clinic_registration_number: registration,
    owner_admin_name: name,
    applicant_is_owner: z.boolean(),
    specialities: z
      .array(trimmed(2, 60, "invalid_speciality"))
      .max(20)
      .optional(),
  })
  .strict();

export const doctorDetailsSchema = z
  .object({
    full_name: name,
    qualifications: trimmed(2, 200, "invalid_qualifications"),
    speciality: trimmed(2, 60, "invalid_speciality"),
    medical_registration_number: registration,
    state_medical_council: trimmed(2, 120, "invalid_council"),
    years_experience: z.number().int().min(0).max(70).optional(),
    consult_mode: z.enum(["online", "at_clinic", "both"]).optional(),
    languages: z
      .array(trimmed(2, 40, "invalid_language"))
      .max(10)
      .optional(),
  })
  .strict();

export const typeDetailsSchemas = {
  shop: shopDetailsSchema,
  clinic: clinicDetailsSchema,
  independent_doctor: doctorDetailsSchema,
} as const;

/** True when the GSTIN's embedded PAN equals the PAN (the database refuses a mismatch). */
export function gstinMatchesPan(gstin: string, pan: string): boolean {
  return panOfGstin(gstin) === pan;
}
