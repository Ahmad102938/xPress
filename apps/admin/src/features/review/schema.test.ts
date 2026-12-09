import { describe, expect, it } from "vitest";
import { detailFixture } from "./detail.fixture";
import { parseApplicant, parseApplicationDetail } from "./schema";

describe("parseApplicationDetail (A2 §8.5)", () => {
  it("accepts the specified payload", () => {
    expect(parseApplicationDetail(detailFixture)?.application.business_name).toBe("Alpha Pharma");
  });
  it.each(["pan", "gstin", "owner_user_id"])("rejects an application carrying %s", (key) => {
    expect(
      parseApplicationDetail({
        ...detailFixture,
        application: { ...detailFixture.application, [key]: "x" },
      }),
    ).toBeNull();
  });
  it("rejects an unknown top-level key", () => {
    expect(parseApplicationDetail({ ...detailFixture, storage_paths: [] })).toBeNull();
  });
});

describe("parseApplicant (A2 §8.5a)", () => {
  const applicant = {
    account: {
      full_name: "Test Applicant",
      email: "applicant@example.test",
      email_verified: true,
      phone: null,
      phone_verified: false,
      preferred_language: "en",
      sign_in_methods: ["email"],
      account_created_at: "2026-11-20T10:00:00Z",
      last_sign_in_at: null,
    },
    consents: [
      {
        consent_type: "terms_privacy",
        document_version: "v1",
        granted: true,
        source: "email",
        recorded_at: "2026-11-20T10:00:00Z",
      },
    ],
    journey: [
      { action: "partner_application.submitted", created_at: "2026-11-30T10:00:00Z", metadata: {} },
    ],
    other_applications: [],
  };
  it("accepts the specified payload", () => {
    expect(parseApplicant(applicant)?.account.email).toBe("applicant@example.test");
  });
  it.each(["user_id", "id", "roles"])("rejects an account carrying %s", (key) => {
    expect(
      parseApplicant({ ...applicant, account: { ...applicant.account, [key]: "x" } }),
    ).toBeNull();
  });
});
