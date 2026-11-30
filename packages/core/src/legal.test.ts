import { describe, expect, it } from "vitest";
import {
  hasPlaceholderLegalVersions,
  isPlaceholderLegalVersion,
  LEGAL_VERSIONS,
  PARTNER_LEGAL_DOCUMENTS,
  PATIENT_LEGAL_DOCUMENTS,
} from "./legal";

const FINAL = "2027-01";

describe("LEGAL_VERSIONS", () => {
  it("matches the versions seeded in public.legal_versions", () => {
    expect(LEGAL_VERSIONS).toEqual({
      terms_privacy: "draft-2026-11",
      marketing: "draft-2026-11",
      partner_agreement: "draft-2026-11",
      partner_listing: "draft-2026-11",
    });
  });
});

describe("placeholder detection", () => {
  it("treats draft- versions as placeholders", () => {
    expect(isPlaceholderLegalVersion("draft-2026-11")).toBe(true);
    expect(isPlaceholderLegalVersion(FINAL)).toBe(false);
  });

  it("reports placeholders while any patient document is a draft (default list)", () => {
    expect(hasPlaceholderLegalVersions()).toBe(true);
    expect(
      hasPlaceholderLegalVersions(PATIENT_LEGAL_DOCUMENTS, {
        ...LEGAL_VERSIONS,
        terms_privacy: FINAL,
        marketing: "draft-1",
      }),
    ).toBe(true);
  });

  it("does not let a draft partner document hide patient sign-in", () => {
    const versions = {
      terms_privacy: FINAL,
      marketing: FINAL,
      partner_agreement: "draft-2026-11",
      partner_listing: "draft-2026-11",
    };
    expect(hasPlaceholderLegalVersions(undefined, versions)).toBe(false);
    expect(hasPlaceholderLegalVersions(PARTNER_LEGAL_DOCUMENTS, versions)).toBe(true);
  });

  it("clears the partner list only when all three partner documents are final", () => {
    const versions = {
      terms_privacy: FINAL,
      marketing: "draft-1",
      partner_agreement: FINAL,
      partner_listing: FINAL,
    };
    expect(hasPlaceholderLegalVersions(PARTNER_LEGAL_DOCUMENTS, versions)).toBe(false);
  });
});
