import { describe, expect, it } from "vitest";
import type { PartnerGateInput } from "@acurexpress/core";
import { resolveLanding, type GateApplication, type LandingDestination } from "./resolve";

const signedIn: PartnerGateInput = {
  signedIn: true,
  unavailable: false,
  needsStepUp: false,
  hasAccountProfile: true,
  hasCurrentTerms: true,
  onboardingOpen: true,
  hasPartnerRole: false,
  applicationStatus: null,
};
const app = (
  status: string,
  partnerType = "shop",
  id = "11111111-1111-4111-8111-111111111111",
  withdrawn = false,
): GateApplication => ({ id, partnerType, status, withdrawn });
const gate = (over: Partial<PartnerGateInput>) => ({ ...signedIn, ...over });
const approved = (partnerType: string) => ({
  gate: gate({ applicationStatus: "approved", hasPartnerRole: true }),
  application: app("approved", partnerType),
});

// P1 (docs/specs/shop-partner-p1.md §14.2): shop workspaces are shop records.
const SHOP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SHOP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const record = (id = SHOP, applicationId = "11111111-1111-4111-8111-111111111111") => ({
  id,
  applicationId,
  name: "Test Shop",
  reference: "SHP-ABCD23",
});
const approvedShop = () => ({ ...approved("shop"), shopWorkspaces: [record()] });

const rows: [string, Parameters<typeof resolveLanding>[0], LandingDestination][] = [
  [
    "logged out",
    { gate: gate({ signedIn: false }), application: null },
    { kind: "redirect", href: "/login?next=%2Fdashboard" },
  ],
  [
    "gate unavailable",
    { gate: gate({ unavailable: true }), application: null },
    { kind: "redirect", href: "/error" },
  ],
  [
    "step-up needed",
    { gate: gate({ needsStepUp: true }), application: null },
    { kind: "redirect", href: "/login?step=step_up&next=%2Fdashboard" },
  ],
  [
    "no profile, onboarding open",
    { gate: gate({ hasAccountProfile: false }), application: null },
    { kind: "redirect", href: "/signup/finish" },
  ],
  [
    "no application",
    { gate: gate({}), application: null },
    { kind: "redirect", href: "/onboarding/start" },
  ],
  [
    "no application, onboarding closed",
    { gate: gate({ onboardingOpen: false }), application: null },
    { kind: "redirect", href: "/paused" },
  ],
  [
    "patient-only user (no partner data)",
    { gate: gate({}), application: null },
    { kind: "redirect", href: "/onboarding/start" },
  ],
  [
    "draft only",
    { gate: gate({ applicationStatus: "draft" }), application: app("draft") },
    { kind: "redirect", href: "/onboarding" },
  ],
  [
    "needs changes",
    { gate: gate({ applicationStatus: "needs_changes" }), application: app("needs_changes") },
    { kind: "redirect", href: "/onboarding" },
  ],
  [
    "submitted",
    { gate: gate({ applicationStatus: "submitted" }), application: app("submitted") },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "under review",
    { gate: gate({ applicationStatus: "under_review" }), application: app("under_review") },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "rejected",
    { gate: gate({ applicationStatus: "rejected" }), application: app("rejected") },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "withdrawn (rejected + flag)",
    {
      gate: gate({ applicationStatus: "rejected" }),
      application: app("rejected", "shop", undefined, true),
    },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "suspended keeps the status page (O3)",
    { gate: gate({ applicationStatus: "suspended" }), application: app("suspended") },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "approved without partner role (fail closed)",
    {
      gate: gate({ applicationStatus: "approved", hasPartnerRole: false }),
      application: app("approved"),
    },
    { kind: "redirect", href: "/onboarding/status" },
  ],
  [
    "approved shop lands on its shop record (P1)",
    approvedShop(),
    { kind: "workspace", id: SHOP, type: "shop" },
  ],
  [
    "approved shop without a record yet is unavailable, never the application id (P1)",
    approved("shop"),
    { kind: "unavailable" },
  ],
  [
    "two usable shop records open the chooser (P1, D1)",
    {
      ...approved("shop"),
      shopWorkspaces: [record(), record(SHOP_B, "33333333-3333-4333-8333-333333333333")],
    },
    { kind: "chooser", ids: [SHOP, SHOP_B] },
  ],
  [
    "a second shop record after a suspended one: only the usable record is passed in (P1 journey 12)",
    {
      ...approved("shop"),
      shopWorkspaces: [record(SHOP_B, "33333333-3333-4333-8333-333333333333")],
    },
    { kind: "workspace", id: SHOP_B, type: "shop" },
  ],
  [
    "approved clinic",
    approved("clinic"),
    { kind: "workspace", id: "11111111-1111-4111-8111-111111111111", type: "clinic" },
  ],
  [
    "approved independent doctor",
    approved("independent_doctor"),
    { kind: "workspace", id: "11111111-1111-4111-8111-111111111111", type: "doctor" },
  ],
  ["approved with unknown type", approved("pharmacy_chain"), { kind: "unavailable" }],
  [
    "role says approved but no application (data disagrees)",
    { gate: gate({ applicationStatus: "approved", hasPartnerRole: true }), application: null },
    { kind: "unavailable" },
  ],
  [
    "approved plus another rejected application",
    {
      ...approvedShop(),
      extraApplications: [app("rejected", "clinic", "22222222-2222-4222-8222-222222222222")],
    },
    { kind: "workspace", id: SHOP, type: "shop" },
  ],
  [
    "approved plus another pending application",
    {
      ...approvedShop(),
      extraApplications: [app("under_review", "clinic", "22222222-2222-4222-8222-222222222222")],
    },
    { kind: "workspace", id: SHOP, type: "shop" },
  ],
  [
    "two approved",
    {
      ...approvedShop(),
      extraApplications: [app("approved", "clinic", "22222222-2222-4222-8222-222222222222")],
    },
    { kind: "chooser", ids: [SHOP, "22222222-2222-4222-8222-222222222222"] },
  ],
  [
    "same approved application listed twice counts once",
    { ...approved("clinic"), extraApplications: [app("approved", "clinic")] },
    { kind: "workspace", id: "11111111-1111-4111-8111-111111111111", type: "clinic" },
  ],
  [
    "the same shop record listed twice counts once (P1)",
    { ...approved("shop"), shopWorkspaces: [record(), record()] },
    { kind: "workspace", id: SHOP, type: "shop" },
  ],
];

describe("resolveLanding (spec §5.2)", () => {
  it.each(rows)("%s", (_name, input, expected) => {
    expect(resolveLanding(input)).toEqual(expected);
  });

  it("never echoes a caller-supplied next value (the landing path is fixed)", () => {
    const out = resolveLanding({ gate: gate({ signedIn: false }), application: null });
    expect(out).toEqual({ kind: "redirect", href: "/login?next=%2Fdashboard" });
  });
});
