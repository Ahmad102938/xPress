import { describe, expect, it } from "vitest";
import {
  allowedGroupsFor,
  pageGroupForPath,
  resolvePartnerDestination,
  type PartnerGateInput,
} from "./gate";

const base: PartnerGateInput = {
  signedIn: true,
  unavailable: false,
  needsStepUp: false,
  hasAccountProfile: true,
  hasCurrentTerms: true,
  onboardingOpen: true,
  hasPartnerRole: false,
  applicationStatus: null,
};
const s = (patch: Partial<PartnerGateInput>) => ({ ...base, ...patch });

describe("resolvePartnerDestination (rules top to bottom)", () => {
  it.each([
    ["unavailable", s({ unavailable: true }), "/onboarding", "/error"],
    [
      "signed out on a private path",
      s({ signedIn: false }),
      "/onboarding",
      "/login?next=%2Fonboarding",
    ],
    ["signed out on a public path", s({ signedIn: false }), "/signup", "/signup"],
    ["step-up", s({ needsStepUp: true }), "/dashboard", "/login?step=step_up&next=%2Fdashboard"],
    [
      "no profile, closed",
      s({ hasAccountProfile: false, onboardingOpen: false }),
      "/onboarding",
      "/paused",
    ],
    ["no profile", s({ hasAccountProfile: false }), "/onboarding", "/signup/finish"],
    ["old Terms", s({ hasCurrentTerms: false }), "/onboarding", "/signup/finish"],
    ["no application, closed", s({ onboardingOpen: false }), "/dashboard", "/paused"],
    ["no application", s({}), "/dashboard", "/onboarding/start"],
    ["draft", s({ applicationStatus: "draft" }), "/dashboard", "/onboarding"],
    ["needs changes", s({ applicationStatus: "needs_changes" }), "/dashboard", "/onboarding"],
    ["submitted", s({ applicationStatus: "submitted" }), "/onboarding", "/onboarding/status"],
    ["under review", s({ applicationStatus: "under_review" }), "/onboarding", "/onboarding/status"],
    ["rejected", s({ applicationStatus: "rejected" }), "/onboarding", "/onboarding/status"],
    ["suspended", s({ applicationStatus: "suspended" }), "/dashboard", "/onboarding/status"],
    [
      "approved with the role",
      s({ applicationStatus: "approved", hasPartnerRole: true }),
      "/onboarding",
      "/dashboard",
    ],
    [
      "approved without the role (restore race)",
      s({ applicationStatus: "approved" }),
      "/dashboard",
      "/onboarding/status",
    ],
  ])("%s", (_name, input, path, expected) => {
    expect(resolvePartnerDestination(input, path)).toBe(expected);
  });
});

describe("allowedGroupsFor", () => {
  it("allows exactly the destination's group, plus start for a rejected application while open", () => {
    expect(allowedGroupsFor(s({ applicationStatus: "draft" }))).toEqual(["onboarding_edit"]);
    expect(allowedGroupsFor(s({ applicationStatus: "rejected" }))).toEqual([
      "onboarding_status",
      "onboarding_start",
    ]);
    expect(allowedGroupsFor(s({ applicationStatus: "rejected", onboardingOpen: false }))).toEqual([
      "onboarding_status",
    ]);
    expect(allowedGroupsFor(s({ applicationStatus: "approved", hasPartnerRole: true }))).toEqual([
      "dashboard",
    ]);
    expect(allowedGroupsFor(s({ signedIn: false }))).toEqual([]);
    expect(allowedGroupsFor(s({ unavailable: true }))).toEqual([]);
    expect(allowedGroupsFor(s({ needsStepUp: true }))).toEqual([]);
  });

  it("agrees with the destination for every state", () => {
    const statuses = [
      null,
      "draft",
      "needs_changes",
      "submitted",
      "under_review",
      "approved",
      "rejected",
      "suspended",
    ];
    for (const status of statuses) {
      for (const role of [true, false]) {
        const input = s({ applicationStatus: status, hasPartnerRole: role });
        const group = pageGroupForPath(resolvePartnerDestination(input, "/x"));
        expect(group && allowedGroupsFor(input).includes(group)).toBe(true);
      }
    }
  });
});

describe("pageGroupForPath", () => {
  it("maps every private path and ignores public ones", () => {
    expect(pageGroupForPath("/onboarding/documents")).toBe("onboarding_edit");
    expect(pageGroupForPath("/onboarding/review/")).toBe("onboarding_edit");
    expect(pageGroupForPath("/onboarding/start")).toBe("onboarding_start");
    expect(pageGroupForPath("/signup/finish")).toBe("signup_finish");
    expect(pageGroupForPath("/signup")).toBeNull();
    expect(pageGroupForPath("/")).toBeNull();
  });
});

describe("clinic team members (C2a §6.6)", () => {
  const member = { ...s({ applicationStatus: null }), teamMember: true };
  it("a member without an application of their own reaches the portal", () => {
    expect(allowedGroupsFor(member)).toContain("dashboard");
    expect(resolvePartnerDestination(member, "/dashboard")).toBe("/dashboard");
  });
  it("an invitee may finish sign-up even when onboarding is closed", () => {
    const fresh = { ...member, hasAccountProfile: false, onboardingOpen: false };
    expect(allowedGroupsFor(fresh)).toEqual(["signup_finish"]);
    expect(resolvePartnerDestination(fresh, "/dashboard")).toBe("/signup/finish");
  });
  it("team first, while the member's own application pages stay open", () => {
    const drafting = { ...s({ applicationStatus: "draft" }), teamMember: true };
    expect(allowedGroupsFor(drafting)).toEqual(["onboarding_edit", "dashboard"]);
    expect(resolvePartnerDestination(drafting, "/dashboard")).toBe("/dashboard");
  });
  it("without the flag nothing changes", () => {
    expect(allowedGroupsFor(s({ applicationStatus: null }))).not.toContain("dashboard");
    expect(resolvePartnerDestination(s({ applicationStatus: null }), "/dashboard")).toBe(
      "/onboarding/start",
    );
  });
  it("step-up and signed-out rules still come first", () => {
    expect(allowedGroupsFor({ ...member, needsStepUp: true })).toEqual([]);
    expect(resolvePartnerDestination({ ...member, signedIn: false }, "/dashboard")).toBe(
      "/login?next=%2Fdashboard",
    );
  });
});
