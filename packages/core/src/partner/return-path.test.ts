import { describe, expect, it } from "vitest";
import { partnerTypeParam, safePartnerReturnPath } from "./return-path";

describe("safePartnerReturnPath", () => {
  it.each([
    ["/onboarding", "/onboarding"],
    ["/hi/dashboard", "/hi/dashboard"],
    ["/onboarding/start?type=clinic", "/onboarding/start?type=clinic"],
    // searchParams.get() has already decoded the value once when it reaches this helper.
    ["/onboarding/start?type=shop", "/onboarding/start?type=shop"],
    ["/onboarding/start?type=hospital", "/onboarding/start"],
    ["/onboarding/review?x=1", "/onboarding/review"],
    ["/onboarding/", "/onboarding"],
    ["/appointments", "/"],
    ["https://evil.example/onboarding", "/"],
    ["//evil.example", "/"],
    ["/login?next=/dashboard", "/"],
    ["/auth/callback", "/"],
    [undefined, "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safePartnerReturnPath(input)).toBe(expected);
  });
});

describe("partnerTypeParam", () => {
  it("accepts only partner types", () => {
    expect(partnerTypeParam("shop")).toBe("shop");
    expect(partnerTypeParam("admin")).toBeNull();
    expect(partnerTypeParam(null)).toBeNull();
  });
});
