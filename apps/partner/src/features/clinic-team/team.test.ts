import { describe, expect, it, vi } from "vitest";
import { clinicInviteInput, clinicProfileInput } from "@acurexpress/core";
import { parseTeamState } from "@/features/gate/team";
import { resolveLanding } from "@/portal/resolve";

vi.mock("@acurexpress/db/server", () => ({ createClient: vi.fn() }));
vi.mock("@/features/gate/gate", () => ({ GateUnavailableError: class extends Error {} }));
const { parseClinicProfile, parseClinicTeam } = await import("./data");

const WS = "11111111-1111-4111-8111-111111111111";
const INV = "33333333-3333-4333-8333-333333333333";

describe("team state (C2a §6.4)", () => {
  it("keeps well-formed memberships and invitations only", () => {
    const s = parseTeamState({
      has_team: true,
      memberships: [
        { workspace_id: WS, reference: "CLN-ABC234", name: "Clinic", role: "clinic_admin" },
        { workspace_id: "nope", reference: "CLN-ABC234", role: "owner" },
        { workspace_id: WS, reference: "SHP-ABC234", role: "owner" },
        { workspace_id: WS, reference: "CLN-ABC234", role: "superuser" },
      ],
      invitations: [{ id: INV, reference: "CLN-XYZ789", name: null, role: "clinic_admin" }],
    });
    expect(s.memberships).toHaveLength(1);
    expect(s.invitations).toHaveLength(1);
    expect(s.hasTeam).toBe(true);
  });
  it("fails closed on anything else", () => {
    expect(parseTeamState(null)).toEqual({ hasTeam: false, memberships: [], invitations: [] });
    expect(parseTeamState({ has_team: true }).hasTeam).toBe(false);
  });
});

describe("landing with a clinic team (C2a §6.6)", () => {
  const gate = {
    signedIn: true,
    unavailable: false,
    needsStepUp: false,
    hasAccountProfile: true,
    hasCurrentTerms: true,
    onboardingOpen: true,
    hasPartnerRole: false,
    applicationStatus: null,
    teamMember: true,
  };
  it("a member without the partner role lands on the clinic", () => {
    expect(resolveLanding({ gate, application: null, memberships: [{ workspaceId: WS }] })).toEqual(
      { kind: "workspace", id: WS, type: "clinic" },
    );
  });
  it("only invitations: the chooser", () => {
    expect(resolveLanding({ gate, application: null, invitations: 1 })).toEqual({
      kind: "chooser",
      ids: [],
    });
  });
  it("the owner's own clinic appears once", () => {
    expect(
      resolveLanding({
        gate: { ...gate, hasPartnerRole: true, applicationStatus: "approved" },
        application: { id: WS, partnerType: "clinic", status: "approved", withdrawn: false },
        memberships: [{ workspaceId: WS }],
      }),
    ).toEqual({ kind: "workspace", id: WS, type: "clinic" });
  });
});

describe("team and profile reads (C2a §6.4)", () => {
  it("parses team rows and drops unknown statuses", () => {
    const vm = parseClinicTeam({
      can_manage: true,
      rows: [
        { id: "a", name: "Owner", email: null, role: "owner", status: "active", is_me: true },
        { id: "b", name: null, email: "x@example.test", role: "clinic_admin", status: "invited" },
        { id: "c", role: "clinic_admin", status: "hacked" },
      ],
    });
    expect(vm.canManage).toBe(true);
    expect(vm.rows.map((r) => r.id)).toEqual(["a", "b"]);
  });
  it("parses the profile with safe defaults", () => {
    expect(parseClinicProfile({ reference: "CLN-ABC234", role: "owner" })).toMatchObject({
      description: "",
      facilities: [],
    });
    expect(parseClinicProfile({ reference: "CLN-ABC234", role: "boss" })).toBeNull();
  });
});

describe("action inputs (core schemas)", () => {
  it("normalises an invitation email", () => {
    expect(clinicInviteInput.parse({ workspaceId: WS, email: " A@B.Example " }).email).toBe(
      "a@b.example",
    );
    expect(clinicInviteInput.safeParse({ workspaceId: WS, email: "nope" }).success).toBe(false);
  });
  it("profile: empty text clears, unknown facilities are refused", () => {
    const ok = clinicProfileInput.parse({
      workspaceId: WS,
      description: "  ",
      appointmentInstructions: "",
      email: "",
      facilities: ["parking"],
      accessibility: [],
    });
    expect(ok).toMatchObject({ description: null, email: null });
    expect(
      clinicProfileInput.safeParse({
        workspaceId: WS,
        description: "",
        appointmentInstructions: "",
        email: "",
        facilities: ["spa"],
        accessibility: [],
      }).success,
    ).toBe(false);
  });
});
