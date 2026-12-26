import { cache } from "react";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { resolvePartnerDestination } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import {
  GateUnavailableError,
  gateInput,
  partnerGate,
  requirePartnerState,
} from "@/features/gate/gate";
import { redirect } from "@/i18n/navigation";
import { myShopWorkspaces } from "./data/supabase-shop";
import type { ShopWorkspaceRow as WorkspaceRow } from "@acurexpress/core";
import { isSampleEnv } from "./env";
import {
  applicationReference,
  consultModeFrom,
  doctorModeFrom,
  workspaceTypeOf,
  type Workspace,
  type WorkspaceType,
} from "./types";
import { workspaceHref } from "./nav";
import { myListingStatus } from "./listing-status";

/**
 * The workspace guard (docs/specs/partner-portal-seed1.md §6.2). Server only. Every layout and page
 * under /w/[workspaceId] calls getAuthorizedWorkspace(). Access comes only from the cached gate
 * (my_partner_state); a user-supplied id is compared with the gate's application id BEFORE any query,
 * so a foreign id, an unknown id and a malformed id all take the same path to notFound().
 */

/** Gate paths use /dashboard so a redirect can never point back at a /w path (spec §6.2 step 1). */
const LANDING = "/dashboard";

async function go(href: string): Promise<never> {
  const locale = await getLocale();
  return redirect({ href, locale });
}

/** Any signed-in user with a profile and current terms may view the design samples (spec §6.2 2b). */
export async function requireSampleViewer(): Promise<void> {
  const gate = await partnerGate();
  if (gate.kind === "unavailable") throw new GateUnavailableError();
  if (gate.kind === "signed_out") return go(`/login?next=${encodeURIComponent(LANDING)}`);
  const input = gateInput(gate);
  if (input.needsStepUp || !input.hasAccountProfile || !input.hasCurrentTerms) {
    return go(resolvePartnerDestination(input, LANDING));
  }
}

/** A P1 shop record as a workspace (docs/specs/shop-partner-p1.md §14.2). */
function shopWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.workspace_id,
    type: "shop",
    doctorMode: null,
    consultMode: null,
    businessName: row.display_name || null,
    reference: row.reference,
    state: "active",
    role: "owner",
    sample: false,
  };
}

/** The caller's usable shop records: never suspended ones, and only with the partner role. */
async function usableShops(hasPartnerRole: boolean): Promise<WorkspaceRow[]> {
  if (!hasPartnerRole) return [];
  return (await myShopWorkspaces()).filter((row) => row.effective_state !== "suspended");
}

/** The caller's real workspace from the gate, or null (no lookup on any supplied id). */
async function realWorkspaceFor(id: string): Promise<Workspace | null> {
  const gate = await requirePartnerState("dashboard", LANDING);
  const app = gate.state.application;
  // P1 (§14.2): shop workspaces are shop records. The id is compared with the caller's own list; an
  // own application id redirects to its record's home; anything else takes the not-found path.
  const shops = await usableShops(gate.state.has_partner_role === true);
  const shop = shops.find((row) => row.workspace_id === id);
  if (shop) return shopWorkspace(shop);
  const legacy = shops.find((row) => row.application_id === id);
  if (legacy) return go(workspaceHref(legacy.workspace_id, "shop"));
  // C2a: a clinic the caller belongs to (owner or clinic admin), from my_team_state.
  const member = gate.team.memberships.find((m) => m.workspaceId === id.toLowerCase());
  if (member) {
    return {
      id: member.workspaceId,
      type: "clinic",
      doctorMode: null,
      consultMode: null,
      businessName: member.name,
      reference: member.reference,
      state: "active",
      role: member.role,
      sample: false,
    };
  }
  if (!app || app.id !== id) return null;
  if (app.partner_type === "shop") {
    // An approved shop without a record is a deploy sequencing accident: "try again", never samples.
    if (app.status === "approved" && !app.withdrawn) throw new GateUnavailableError();
    return null;
  }
  if (app.status !== "approved" || app.withdrawn || gate.state.has_partner_role !== true)
    return null;
  const type = workspaceTypeOf(app.partner_type);
  if (!type) throw new GateUnavailableError();
  const supabase = await createClient();
  const [{ data, error }, listing] = await Promise.all([
    supabase
      .from("partner_applications")
      .select("business_name, type_details")
      .eq("id", app.id)
      .maybeSingle(),
    myListingStatus(app.id),
  ]);
  if (error) throw new GateUnavailableError();
  return {
    id: app.id,
    type,
    doctorMode: type === "doctor" ? doctorModeFrom(data?.type_details) : null,
    consultMode: type === "doctor" ? consultModeFrom(data?.type_details) : null,
    businessName: data?.business_name ?? null,
    // C1: the public CLN-/DOC- reference; the short id only while no listing status is readable.
    reference: listing?.reference ?? applicationReference(app.id),
    state: "active",
    role: "owner",
    sample: false,
  };
}

/** Access check, cached per request and keyed by id only (spec §6.2). */
export const loadWorkspace = cache(async (workspaceId: string): Promise<Workspace> => {
  const gate = await partnerGate();
  if (gate.kind === "unavailable") throw new GateUnavailableError();
  if (gate.kind === "signed_out") return go(`/login?next=${encodeURIComponent(LANDING)}`);

  if (workspaceId.startsWith("sample-")) {
    if (!isSampleEnv()) notFound();
    await requireSampleViewer();
    const { sampleWorkspace } = await import("./data/sample");
    return sampleWorkspace(workspaceId) ?? notFound();
  }

  return (await realWorkspaceFor(workspaceId)) ?? notFound();
});

export async function getAuthorizedWorkspace(
  workspaceId: string,
  expectedType?: WorkspaceType,
): Promise<Workspace> {
  const ws = await loadWorkspace(workspaceId);
  if (expectedType && ws.type !== expectedType) return go(workspaceHref(ws.id, ws.type));
  return ws;
}

/** Workspaces for the chooser and the switcher: real (from the gate) first, then samples. */
export async function listWorkspaces(): Promise<{ real: Workspace[]; samples: Workspace[] }> {
  const sampleEnv = isSampleEnv();
  if (sampleEnv) {
    await requireSampleViewer();
  } else {
    await requirePartnerState("dashboard", LANDING);
  }
  const gate = await partnerGate();
  const app = gate.kind === "signed_in" ? gate.state.application : null;
  const hasRole = gate.kind === "signed_in" && gate.state.has_partner_role === true;
  // P1: shop workspaces are the caller's shop records; clinic and doctor keep the application path.
  const shops = (await usableShops(hasRole)).map(shopWorkspace);
  const other =
    app && app.partner_type !== "shop" && app.status === "approved" && !app.withdrawn && hasRole
      ? [await loadWorkspace(app.id)]
      : [];
  // C2a: clinic memberships (the owner's own clinic appears once).
  const team = gate.kind === "signed_in" ? gate.team.memberships : [];
  const seen = new Set([...shops, ...other].map((w) => w.id));
  const members = await Promise.all(
    team.filter((m) => !seen.has(m.workspaceId)).map((m) => loadWorkspace(m.workspaceId)),
  );
  const real = [...shops, ...other, ...members];
  const samples = sampleEnv ? [...(await import("./data/sample")).SAMPLE_WORKSPACES] : [];
  return { real, samples };
}
