import { beforeEach, describe, expect, it, vi } from "vitest";
import { allowedGroupsFor, resolvePartnerDestination } from "@acurexpress/core";
import { toGateInput, type MyPartnerState } from "@/features/gate/state";
import type { TeamState } from "@/features/gate/team";

/**
 * Guard tests (spec §11). The gate, the database client, the locale, redirect() and notFound() are
 * mocked; each control-flow call throws a tagged error so the test can see where the guard went.
 */
type Gate =
  | { kind: "unavailable" }
  | { kind: "signed_out" }
  | { kind: "signed_in"; user: { id: string }; state: MyPartnerState; team: TeamState };

const h = vi.hoisted(() => ({
  gate: null as unknown,
  query: { data: { business_name: "My Real Shop" } as unknown, error: null as unknown },
  createClient: vi.fn(),
  shops: [] as unknown[],
  shopsError: false,
  rpc: { data: null as unknown, error: { message: "not_found" } as unknown },
  team: { hasTeam: false, memberships: [], invitations: [] } as TeamState,
}));

class GateUnavailableErrorMock extends Error {
  constructor() {
    super("GATE_UNAVAILABLE");
  }
}

vi.mock("@/features/gate/gate", () => {
  const gateInput = (g: Gate) =>
    g.kind === "unavailable"
      ? { ...toGateInput(null), signedIn: true, unavailable: true }
      : g.kind === "signed_out"
        ? { ...toGateInput(null), signedIn: false }
        : { ...toGateInput(g.state), teamMember: g.team.hasTeam };
  return {
    GateUnavailableError: GateUnavailableErrorMock,
    partnerGate: vi.fn(async () => h.gate),
    gateInput,
    requirePartnerState: vi.fn(async (group: string, path: string) => {
      const g = h.gate as Gate;
      if (g.kind === "unavailable") throw new GateUnavailableErrorMock();
      const input = gateInput(g);
      if (g.kind === "signed_in" && (allowedGroupsFor(input) as string[]).includes(group)) return g;
      throw new Error(`REDIRECT:${resolvePartnerDestination(input, path)}`);
    }),
  };
});
vi.mock("@acurexpress/db/server", () => ({ createClient: h.createClient }));
// P1 (docs/specs/shop-partner-p1.md §14.2): the caller's own shop records, listed without any supplied id.
vi.mock("./data/supabase-shop", () => ({
  myShopWorkspaces: vi.fn(async () => {
    if (h.shopsError) throw new Error("shop_workspaces_unavailable");
    return h.shops;
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/navigation", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`REDIRECT:${href}`);
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

const { getAuthorizedWorkspace, listWorkspaces } = await import("./guard");

const OWN = "11111111-1111-4111-8111-111111111111";
const FOREIGN = "22222222-2222-4222-8222-222222222222";
const SHOP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const shopRow = (over: Record<string, unknown> = {}) => ({
  workspace_id: SHOP,
  partner_type: "shop",
  application_id: OWN,
  display_name: "My Real Shop",
  reference: "SHP-ABCD23",
  effective_state: "draft",
  ...over,
});
/** A clinic partner (no shop records). */
const asClinic = (state: Partial<MyPartnerState> = {}) => {
  h.shops = [];
  return signedIn({
    application: {
      ...(signedIn() as { state: MyPartnerState }).state.application!,
      partner_type: "clinic",
    },
    ...state,
  });
};

function signedIn(state: Partial<MyPartnerState> = {}): Gate {
  return {
    kind: "signed_in",
    user: { id: "u1" },
    state: {
      has_account_profile: true,
      has_current_terms: true,
      needs_step_up: false,
      has_partner_role: true,
      onboarding_open: true,
      application: {
        id: OWN,
        status: "approved",
        partner_type: "shop",
        review_round: 1,
        submitted_at: null,
        reviewed_at: null,
        decision_reason: null,
        withdrawn: false,
      },
      ...state,
    },
    team: h.team,
  };
}

beforeEach(() => {
  h.team = { hasTeam: false, memberships: [], invitations: [] };
  vi.unstubAllEnvs();
  vi.stubEnv("VERCEL_ENV", "production");
  h.gate = signedIn();
  h.query = { data: { business_name: "My Real Shop" }, error: null };
  h.shops = [shopRow()];
  h.shopsError = false;
  h.createClient.mockReset();
  h.rpc = { data: null, error: { message: "not_found" } };
  h.createClient.mockImplementation(async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => h.query }) }) }),
    rpc: async () => h.rpc,
  }));
});

describe("getAuthorizedWorkspace (spec §6.2)", () => {
  it("returns the caller's own shop record as the shop workspace (P1)", async () => {
    const ws = await getAuthorizedWorkspace(SHOP, "shop");
    expect(ws).toMatchObject({
      id: SHOP,
      type: "shop",
      businessName: "My Real Shop",
      reference: "SHP-ABCD23",
      sample: false,
      state: "active",
    });
    expect(h.createClient).not.toHaveBeenCalled();
  });

  it("returns the caller's own approved clinic workspace (short reference while no status is readable)", async () => {
    h.gate = asClinic();
    h.query = { data: { business_name: "My Real Clinic" }, error: null };
    expect(await getAuthorizedWorkspace(OWN, "clinic")).toMatchObject({
      id: OWN,
      type: "clinic",
      businessName: "My Real Clinic",
      reference: "11111111",
    });
  });

  it("the own shop application id redirects to the shop record's home (P1)", async () => {
    await expect(getAuthorizedWorkspace(OWN, "shop")).rejects.toThrow(`REDIRECT:/w/${SHOP}/shop`);
  });

  it("an approved shop without a record is unavailable, never sample data (P1)", async () => {
    h.shops = [];
    await expect(getAuthorizedWorkspace(OWN)).rejects.toThrow("GATE_UNAVAILABLE");
  });

  it("a suspended shop record looks like any unknown id (P1)", async () => {
    h.shops = [shopRow({ effective_state: "suspended" })];
    await expect(getAuthorizedWorkspace(SHOP)).rejects.toThrow("NOT_FOUND");
  });

  it("the shop list failing is a gate error, never a workspace", async () => {
    h.shopsError = true;
    await expect(getAuthorizedWorkspace(SHOP)).rejects.toThrow("shop_workspaces_unavailable");
  });

  it.each([
    ["foreign uuid", FOREIGN],
    ["unknown uuid", "33333333-3333-4333-8333-333333333333"],
    ["not a uuid", "not-a-uuid"],
    ["sql-looking id", "1' or '1'='1"],
  ])("%s → the same notFound, and no database query", async (_name, id) => {
    await expect(getAuthorizedWorkspace(id)).rejects.toThrow("NOT_FOUND");
    expect(h.createClient).not.toHaveBeenCalled();
  });

  it("wrong type segment → redirect to the workspace's own dashboard", async () => {
    await expect(getAuthorizedWorkspace(SHOP, "clinic")).rejects.toThrow(
      `REDIRECT:/w/${SHOP}/shop`,
    );
  });

  it.each([
    ["online", "online_only", "online"],
    ["at_clinic", null, "at_clinic"],
    ["both", null, "both"],
    [undefined, null, "both"],
  ])(
    "a doctor registered as %s gets mode label %s and consult mode %s (C1, BP0a B2)",
    async (mode, label, consult) => {
      h.shops = [];
      h.gate = signedIn({
        application: {
          ...(signedIn() as { state: MyPartnerState }).state.application!,
          partner_type: "independent_doctor",
        },
      });
      h.query = {
        data: { business_name: "Dr Real", type_details: mode ? { consult_mode: mode } : {} },
        error: null,
      };
      expect(await getAuthorizedWorkspace(OWN, "doctor")).toMatchObject({
        type: "doctor",
        doctorMode: label,
        consultMode: consult,
      });
    },
  );

  it("a clinic admin opens the clinic through the membership alone (C2a)", async () => {
    h.shops = [];
    h.team = {
      hasTeam: true,
      memberships: [
        { workspaceId: OWN, reference: "CLN-ABC234", name: "Team Clinic", role: "clinic_admin" },
      ],
      invitations: [],
    };
    h.gate = signedIn({ application: null, has_partner_role: false });
    expect(await getAuthorizedWorkspace(OWN, "clinic")).toMatchObject({
      id: OWN,
      type: "clinic",
      role: "clinic_admin",
      reference: "CLN-ABC234",
      businessName: "Team Clinic",
    });
  });

  it("a membership never opens another id (C2a)", async () => {
    h.shops = [];
    h.team = {
      hasTeam: true,
      memberships: [
        { workspaceId: OWN, reference: "CLN-ABC234", name: "Team Clinic", role: "clinic_admin" },
      ],
      invitations: [],
    };
    h.gate = signedIn({ application: null, has_partner_role: false });
    await expect(
      getAuthorizedWorkspace("22222222-2222-4222-8222-222222222222", "clinic"),
    ).rejects.toThrow("NOT_FOUND");
  });

  it("a real clinic shows its public CLN- reference when the status read answers (C1)", async () => {
    h.gate = asClinic();
    h.rpc = {
      data: { reference: "CLN-ABC234", type: "clinic", listed: true, reasons: [], on_map: true },
      error: null,
    };
    expect(await getAuthorizedWorkspace(OWN, "clinic")).toMatchObject({ reference: "CLN-ABC234" });
  });

  it("signed out → login with next=/dashboard (never the same /w path)", async () => {
    h.gate = { kind: "signed_out" };
    await expect(getAuthorizedWorkspace(OWN)).rejects.toThrow("REDIRECT:/login?next=%2Fdashboard");
  });

  it("valid claims but getUser fails (gate signed_out) → login, not a self-redirect", async () => {
    h.gate = { kind: "signed_out" };
    const err = await getAuthorizedWorkspace(`${OWN}`, "shop").catch((e: Error) => e.message);
    expect(err).toBe("REDIRECT:/login?next=%2Fdashboard");
    expect(err).not.toContain("/w/");
  });

  it("gate unavailable → GateUnavailableError", async () => {
    h.gate = { kind: "unavailable" };
    await expect(getAuthorizedWorkspace(OWN)).rejects.toThrow("GATE_UNAVAILABLE");
  });

  it("business_name query error → GateUnavailableError", async () => {
    h.gate = asClinic();
    h.query = { data: null, error: { code: "XX000" } };
    await expect(getAuthorizedWorkspace(OWN)).rejects.toThrow("GATE_UNAVAILABLE");
  });

  it.each([
    [
      "suspended",
      {
        application: {
          ...(signedIn() as { state: MyPartnerState }).state.application!,
          status: "suspended",
        },
        has_partner_role: false,
      },
      "REDIRECT:/onboarding/status",
    ],
    ["approved without role", { has_partner_role: false }, "REDIRECT:/onboarding/status"],
    [
      "under review",
      {
        application: {
          ...(signedIn() as { state: MyPartnerState }).state.application!,
          status: "under_review",
        },
      },
      "REDIRECT:/onboarding/status",
    ],
    [
      "draft",
      {
        application: {
          ...(signedIn() as { state: MyPartnerState }).state.application!,
          status: "draft",
        },
      },
      "REDIRECT:/onboarding",
    ],
    ["step-up", { needs_step_up: true }, "REDIRECT:/login?step=step_up&next=%2Fdashboard"],
  ])("%s → the existing gate destination", async (_name, state, expected) => {
    h.gate = signedIn(state as Partial<MyPartnerState>);
    await expect(getAuthorizedWorkspace(OWN)).rejects.toThrow(expected);
  });
});

describe("sample workspaces (spec §6.2 step 2)", () => {
  it("are notFound in production, before any other work", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(getAuthorizedWorkspace("sample-shop")).rejects.toThrow("NOT_FOUND");
    expect(h.createClient).not.toHaveBeenCalled();
  });

  it("are notFound under next start without VERCEL_ENV", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    await expect(getAuthorizedWorkspace("sample-clinic")).rejects.toThrow("NOT_FOUND");
  });

  it("are allowed in preview for any signed-in user, with no database read", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    h.gate = signedIn({ has_partner_role: false, application: null });
    expect(await getAuthorizedWorkspace("sample-doctor-linked", "doctor")).toMatchObject({
      sample: true,
      doctorMode: "clinic_linked",
    });
    expect(h.createClient).not.toHaveBeenCalled();
  });

  it("unknown sample id → notFound in preview", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect(getAuthorizedWorkspace("sample-nope")).rejects.toThrow("NOT_FOUND");
  });

  it("still require a session and finished sign-up", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    h.gate = { kind: "signed_out" };
    await expect(getAuthorizedWorkspace("sample-shop")).rejects.toThrow(
      "REDIRECT:/login?next=%2Fdashboard",
    );
    h.gate = signedIn({ has_current_terms: false });
    await expect(getAuthorizedWorkspace("sample-shop")).rejects.toThrow("REDIRECT:/signup/finish");
  });
});

describe("listWorkspaces (spec §6.3)", () => {
  it("production: only the caller's real workspace (the shop record), no samples", async () => {
    const lists = await listWorkspaces();
    expect(lists.real.map((w) => w.id)).toEqual([SHOP]);
    expect(lists.samples).toEqual([]);
  });

  it("a clinic keeps its application workspace; suspended shop records are left out (P1)", async () => {
    h.gate = asClinic();
    h.shops = [shopRow({ effective_state: "suspended" })];
    expect((await listWorkspaces()).real.map((w) => w.id)).toEqual([OWN]);
  });

  it("preview: real first, then samples", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const lists = await listWorkspaces();
    expect(lists.real.map((w) => w.id)).toEqual([SHOP]);
    expect(lists.samples.map((w) => w.id)).toEqual([
      "sample-shop",
      "sample-clinic",
      "sample-doctor",
      "sample-doctor-linked",
      "sample-suspended",
    ]);
  });

  it("preview: an applicant sees samples only", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    h.gate = signedIn({
      has_partner_role: false,
      application: {
        ...(signedIn() as { state: MyPartnerState }).state.application!,
        status: "submitted",
      },
    });
    const lists = await listWorkspaces();
    expect(lists.real).toEqual([]);
    expect(lists.samples.length).toBeGreaterThan(0);
  });

  it("production: a non-approved user is sent to the existing gate destination", async () => {
    h.gate = signedIn({ has_partner_role: false, application: null });
    await expect(listWorkspaces()).rejects.toThrow("REDIRECT:/onboarding/start");
  });
});
