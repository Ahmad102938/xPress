import { describe, expect, it } from "vitest";
import {
  INDIAN_STATE_CODES,
  PARTNER_APPLICATION_COLUMNS,
  PARTNER_APPLICATION_SELECT,
  PARTNER_SECTION_KEYS,
  TYPE_DETAILS_KEYS,
  businessMobileSchema,
  descriptionSchema,
  gstinCheckCharacter,
  gstinMatchesPan,
  gstinSchema,
  isValidGstin,
  panSchema,
  parsePartnerError,
  pincodeSchema,
  shopDetailsSchema,
  clinicDetailsSchema,
  isoDateSchema,
} from "./index";

/*
 * These literals are the same ones written in supabase/tests/07_partner_applications.test.sql and in
 * the migration 20261127090300_partner_applications.sql. Change both sides together.
 */
const SQL_SECTION_KEYS = ["business", "gstin", "pan", "address", "contact", "type_details"];
const SQL_SELECT_COLUMNS = [
  "address_line1",
  "address_line2",
  "business_email",
  "business_mobile",
  "business_name",
  "city",
  "contact_designation",
  "contact_name",
  "created_at",
  "decision_reason",
  "description",
  "gstin_last4",
  "id",
  "landmark",
  "location_confirmed_at",
  "location_lat",
  "location_lng",
  "owner_user_id",
  "pan_last4",
  "partner_type",
  "pincode",
  "requested_capabilities",
  "review_round",
  "reviewed_at",
  "state_code",
  "status",
  "submitted_at",
  "type_details",
  "updated_at",
  "website",
];
const SQL_STATE_CODES = [
  "AN",
  "AP",
  "AR",
  "AS",
  "BR",
  "CH",
  "CT",
  "DN",
  "DL",
  "GA",
  "GJ",
  "HR",
  "HP",
  "JK",
  "JH",
  "KA",
  "KL",
  "LA",
  "LD",
  "MP",
  "MH",
  "MN",
  "ML",
  "MZ",
  "NL",
  "OR",
  "PY",
  "PB",
  "RJ",
  "SK",
  "TN",
  "TG",
  "TR",
  "UP",
  "UT",
  "WB",
];
const SQL_SHOP_KEYS = [
  "shop_kind",
  "owner_name",
  "drug_licence_number",
  "drug_licence_issuing_authority",
  "drug_licence_expiry",
  "pharmacist_name",
  "pharmacist_registration_number",
];
const SQL_CLINIC_KEYS = [
  "clinic_registration_number",
  "owner_admin_name",
  "applicant_is_owner",
  "specialities",
];
const SQL_DOCTOR_KEYS = [
  "full_name",
  "qualifications",
  "speciality",
  "medical_registration_number",
  "state_medical_council",
  "years_experience",
  "consult_mode",
  "languages",
];

// The same vectors as the SQL tests (generated once from gstinCheckCharacter).
const VALID_GSTINS = ["23ABCDE1234F1Z8", "07AAACZ9999Q1ZW", "29XYZAB0001K2ZL", "27AAPFU0939F1ZV"];

describe("database mirrors", () => {
  it("section keys match the SQL list", () => {
    expect(PARTNER_SECTION_KEYS).toEqual(SQL_SECTION_KEYS);
  });
  it("selectable columns match the column grants", () => {
    expect([...PARTNER_APPLICATION_COLUMNS].sort()).toEqual(SQL_SELECT_COLUMNS);
    expect(PARTNER_APPLICATION_COLUMNS).not.toContain("pan");
    expect(PARTNER_APPLICATION_COLUMNS).not.toContain("gstin");
  });
  it("the select literal equals the column list", () => {
    expect(PARTNER_APPLICATION_SELECT).toBe(PARTNER_APPLICATION_COLUMNS.join(","));
  });
  it("state codes match the trigger list", () => {
    expect([...INDIAN_STATE_CODES]).toEqual(SQL_STATE_CODES);
    expect(INDIAN_STATE_CODES).toHaveLength(36);
  });
  it("type_details keys match the SQL validator", () => {
    expect([...TYPE_DETAILS_KEYS.shop.allowed]).toEqual(SQL_SHOP_KEYS);
    expect([...TYPE_DETAILS_KEYS.clinic.allowed]).toEqual(SQL_CLINIC_KEYS);
    expect([...TYPE_DETAILS_KEYS.independent_doctor.allowed]).toEqual(SQL_DOCTOR_KEYS);
  });
});

describe("GSTIN", () => {
  it("accepts the shared valid vectors", () => {
    for (const gstin of VALID_GSTINS) expect(isValidGstin(gstin)).toBe(true);
  });
  it("rejects a one-character change", () => {
    for (const gstin of VALID_GSTINS) {
      const last = gstin.charAt(14);
      const changed = gstin.slice(0, 14) + (last === "0" ? "1" : "0");
      expect(isValidGstin(changed)).toBe(false);
    }
  });
  it("rejects lower case and wrong length", () => {
    expect(isValidGstin("23abcde1234f1z8")).toBe(false);
    expect(isValidGstin("23ABCDE1234F1Z")).toBe(false);
    expect(gstinCheckCharacter("short")).toBeNull();
  });
  it("normalises case in the schema and reports the checksum", () => {
    expect(gstinSchema.parse(" 23abcde1234f1z8 ")).toBe("23ABCDE1234F1Z8");
    const result = gstinSchema.safeParse("23ABCDE1234F1Z9");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("invalid_gstin_checksum");
  });
  it("checks the embedded PAN", () => {
    expect(gstinMatchesPan("23ABCDE1234F1Z8", "ABCDE1234F")).toBe(true);
    expect(gstinMatchesPan("07AAACZ9999Q1ZW", "ABCDE1234F")).toBe(false);
  });
});

describe("field schemas", () => {
  it("PAN", () => {
    expect(panSchema.parse("abcde1234f")).toBe("ABCDE1234F");
    expect(panSchema.safeParse("ABCD1234X").success).toBe(false);
  });
  it("pincode", () => {
    expect(pincodeSchema.safeParse("462001").success).toBe(true);
    expect(pincodeSchema.safeParse("062001").success).toBe(false);
    expect(pincodeSchema.safeParse("46200").success).toBe(false);
  });
  it("business mobile", () => {
    expect(businessMobileSchema.parse("90000 00101")).toBe("+919000000101");
    expect(businessMobileSchema.parse("+919000000101")).toBe("+919000000101");
    expect(businessMobileSchema.safeParse("5000000101").success).toBe(false);
  });
  it("description length", () => {
    expect(descriptionSchema.safeParse("x".repeat(500)).success).toBe(true);
    expect(descriptionSchema.safeParse("x".repeat(501)).success).toBe(false);
  });
  it("dates are real calendar dates", () => {
    expect(isoDateSchema.safeParse("2099-12-31").success).toBe(true);
    expect(isoDateSchema.safeParse("2026-02-30").success).toBe(false);
  });
  it("type_details refuses unknown keys", () => {
    expect(
      clinicDetailsSchema.safeParse({
        clinic_registration_number: "CL-1",
        owner_admin_name: "Test Admin",
        applicant_is_owner: true,
        extra: 1,
      }).success,
    ).toBe(false);
    expect(
      shopDetailsSchema.safeParse({
        shop_kind: "both",
        owner_name: "Asha Test",
        drug_licence_number: "DL-1",
        drug_licence_issuing_authority: "Test Authority",
        drug_licence_expiry: "2099-12-31",
        pharmacist_name: "Phil Test",
        pharmacist_registration_number: "PH-1",
      }).success,
    ).toBe(true);
  });
});

describe("parsePartnerError", () => {
  it("maps known keys and invalid_field", () => {
    expect(parsePartnerError("already_active")).toEqual({ key: "already_active" });
    expect(parsePartnerError("invalid_field:pan")).toEqual({ key: "invalid_field", field: "pan" });
    expect(parsePartnerError("permission denied for table x")).toEqual({ key: "unknown" });
    expect(parsePartnerError(null)).toEqual({ key: "unknown" });
  });

  it("maps the P1 shop record keys (shop-partner-p1 §8.9)", () => {
    for (const key of [
      "limit_reached",
      "too_many_pending",
      "already_pending",
      "already_decided",
      "no_change",
      "checklist_incomplete",
      "own_record",
      "stale_request",
      "file_required",
      "reference_unavailable",
    ] as const) {
      expect(parsePartnerError(key)).toEqual({ key });
    }
    expect(parsePartnerError("invalid_field:display_name")).toEqual({
      key: "invalid_field",
      field: "display_name",
    });
  });
});
