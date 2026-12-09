import { describe, expect, it } from "vitest";
import { partnerFieldId, partnerSubmitIssues, type SubmitIssueInput } from "./submit-issues";

const complete: SubmitIssueInput = {
  partner_type: "clinic",
  business_name: "Sample Clinic",
  description: "A sample clinic used only in tests here.",
  pan_last4: "234F",
  gstin_last4: null,
  address_line1: "Line 1",
  city: "Bhopal",
  state_code: "MP",
  pincode: "462001",
  contact_name: "Sample",
  contact_designation: "Owner",
  business_mobile: "9000000000",
  business_email: "a@example.com",
  type_details: {
    clinic_registration_number: "SAMPLE-1",
    owner_admin_name: "Sample",
    applicant_is_owner: true,
  },
};

describe("partnerSubmitIssues (mirrors partner_missing_sections)", () => {
  it("returns nothing for a complete application", () => {
    expect(partnerSubmitIssues(complete)).toEqual([]);
  });

  it("flags a description under 20 characters with the count", () => {
    expect(partnerSubmitIssues({ ...complete, description: "Short one" })).toEqual([
      { section: "business", field: "description", kind: "too_short", min: 20, have: 9 },
    ]);
  });

  it("flags missing fields one by one, including type details", () => {
    const issues = partnerSubmitIssues({
      ...complete,
      business_name: null,
      city: " ",
      type_details: { applicant_is_owner: false },
    });
    expect(issues.map((i) => `${i.section}.${i.field}:${i.kind}`)).toEqual([
      "business.business_name:missing",
      "address.city:missing",
      "type_details.clinic_registration_number:missing",
      "type_details.owner_admin_name:missing",
    ]);
  });

  it("treats a false boolean as answered, and checks GSTIN only when required", () => {
    expect(
      partnerSubmitIssues({
        ...complete,
        type_details: { ...(complete.type_details as object), applicant_is_owner: false },
      }),
    ).toEqual([]);
    expect(partnerSubmitIssues(complete, { gstinRequired: true })).toEqual([
      { section: "gstin", field: "gstin", kind: "missing" },
    ]);
  });

  it("flags an expired drug licence for shops", () => {
    const shop = {
      ...complete,
      partner_type: "shop",
      type_details: {
        shop_kind: "pharmacy",
        owner_name: "A",
        drug_licence_number: "X",
        drug_licence_issuing_authority: "Y",
        drug_licence_expiry: "2026-01-01",
        pharmacist_name: "B",
        pharmacist_registration_number: "Z",
      },
    };
    expect(partnerSubmitIssues(shop, { today: "2026-12-02" })).toEqual([
      { section: "type_details", field: "drug_licence_expiry", kind: "expired" },
    ]);
  });

  it("builds stable field ids", () => {
    expect(partnerFieldId("business", "description")).toBe("field-business-description");
  });
});
