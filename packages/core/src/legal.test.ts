import { describe, expect, it } from "vitest";
import {
  blocksSignInForDraftLegal,
  hasPlaceholderLegalVersions,
  isPlaceholderLegalVersion,
  isStagingDeploy,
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

describe("staging deploy and the draft-legal sign-in block", () => {
  const prod = { VERCEL_ENV: "production" };
  const staging = {
    ...prod,
    NEXT_PUBLIC_APP_ENV: "staging",
    NEXT_PUBLIC_SITE_URL: "https://acure.flucks.in",
  };

  it("blocks sign-in on a Vercel production build while legal versions are drafts", () => {
    expect(blocksSignInForDraftLegal(prod)).toBe(true);
    expect(blocksSignInForDraftLegal(prod, PARTNER_LEGAL_DOCUMENTS)).toBe(true);
  });

  it("never blocks outside a Vercel production build", () => {
    expect(blocksSignInForDraftLegal({})).toBe(false);
    expect(blocksSignInForDraftLegal({ VERCEL_ENV: "preview" })).toBe(false);
  });

  it("opens sign-in on a staging deploy off the production domain", () => {
    expect(isStagingDeploy(staging)).toBe(true);
    expect(blocksSignInForDraftLegal(staging)).toBe(false);
    expect(blocksSignInForDraftLegal(staging, PARTNER_LEGAL_DOCUMENTS)).toBe(false);
  });

  it("refuses the staging opening on acurexpress.com and its subdomains", () => {
    for (const site of [
      "https://acurexpress.com",
      "https://www.acurexpress.com",
      "https://partners.acurexpress.com",
      "https://ADMIN.ACUREXPRESS.COM",
    ]) {
      const env = { ...staging, NEXT_PUBLIC_SITE_URL: site };
      expect(isStagingDeploy(env)).toBe(false);
      expect(blocksSignInForDraftLegal(env)).toBe(true);
    }
  });

  it("fails closed on a missing or wrong app env or site URL", () => {
    for (const env of [
      { ...staging, NEXT_PUBLIC_APP_ENV: undefined },
      { ...staging, NEXT_PUBLIC_APP_ENV: "production" },
      { ...staging, NEXT_PUBLIC_APP_ENV: "Staging-ish" },
      { ...staging, NEXT_PUBLIC_SITE_URL: undefined },
      { ...staging, NEXT_PUBLIC_SITE_URL: "not a url" },
    ]) {
      expect(isStagingDeploy(env)).toBe(false);
      expect(blocksSignInForDraftLegal(env)).toBe(true);
    }
  });

  it("does not count a look-alike host as the production domain", () => {
    expect(
      isStagingDeploy({ ...staging, NEXT_PUBLIC_SITE_URL: "https://notacurexpress.com" }),
    ).toBe(true);
  });
});
