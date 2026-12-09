import { describe, expect, it } from "vitest";
import type { ShopProfileReal } from "@/portal/data";
import { initialValues, normalisePhone, proposedFor } from "./change-request-panel";
import { fromDbError } from "./result";

const real: ShopProfileReal = {
  reference: "SHP-ABCD23",
  profile: { state: "approved", reason: null, verifiedOn: null, canSubmit: false },
  changes: [],
  limits: { maxPendingChanges: 5 },
  address: {
    address_line1: "12 Test Street",
    address_line2: null,
    landmark: null,
    city: "Bhopal",
    state_code: "MP",
    pincode: "462001",
  },
  licences: [
    {
      kind: "drug_licence",
      number: "TEST-1",
      issuingAuthority: "Test",
      issuedOn: null,
      expiresOn: "2027-01-01",
    },
  ],
};
const current = { name: "Test Shop", primaryPhone: "+919800000001", real };

describe("change request fields per kind (§14.4)", () => {
  it.each([
    ["display_name", { display_name: "Test Shop" }],
    ["primary_phone", { primary_phone: "+919800000001" }],
    ["logo", {}],
    [
      "address",
      {
        address_line1: "12 Test Street",
        address_line2: "",
        landmark: "",
        city: "Bhopal",
        state_code: "MP",
        pincode: "462001",
      },
    ],
    [
      "drug_licence",
      { number: "TEST-1", issuing_authority: "Test", issued_on: "", expires_on: "2027-01-01" },
    ],
    ["shop_registration", { number: "", issuing_authority: "", issued_on: "", expires_on: "" }],
  ] as const)("%s is pre-filled from the current values", (kind, expected) => {
    expect(initialValues(kind, current)).toEqual(expected);
  });
  it("sends exactly the kind's keys, with empty optional values as null", () => {
    expect(proposedFor("address", initialValues("address", current))).toEqual({
      address_line1: "12 Test Street",
      address_line2: null,
      landmark: null,
      city: "Bhopal",
      state_code: "MP",
      pincode: "462001",
    });
    expect(proposedFor("logo", {})).toEqual({});
    expect(proposedFor("shop_registration", initialValues("shop_registration", current))).toEqual({
      number: null,
      issuing_authority: null,
      issued_on: null,
      expires_on: null,
    });
    expect(proposedFor("display_name", { display_name: "  " })).toEqual({ display_name: "" });
  });
  it("puts phones in the +91 form", () => {
    expect(normalisePhone("98111 11111")).toBe("+919811111111");
    expect(normalisePhone("+91 98111 11111")).toBe("+919811111111");
    expect(normalisePhone("12345")).toBe("12345");
  });
});

describe("action errors (§8.9)", () => {
  it("maps keys, fields and checklist steps without values", () => {
    expect(fromDbError({ message: "already_pending" })).toEqual({
      ok: false,
      error: "already_pending",
    });
    expect(fromDbError({ message: "invalid_field:alternate_phone" })).toEqual({
      ok: false,
      error: "invalid_field",
      field: "alternate_phone",
    });
    expect(fromDbError({ message: "checklist_incomplete", details: "hours,documents" })).toEqual({
      ok: false,
      error: "checklist_incomplete",
      steps: ["hours", "documents"],
    });
    expect(fromDbError({ message: "permission denied for table partners" })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});
