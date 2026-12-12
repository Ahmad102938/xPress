import { resolvePartnerDestination, type PartnerGateInput } from "@acurexpress/core";
import { workspaceTypeOf, type WorkspaceType } from "./types";

/**
 * The /dashboard landing resolver as one pure function (docs/specs/partner-portal-seed1.md §5).
 * Rules read top to bottom; the first match wins; anything unexpected fails closed.
 */
export interface GateApplication {
  id: string;
  partnerType: string;
  status: string;
  withdrawn: boolean;
}

export interface LandingInput {
  gate: PartnerGateInput;
  /** From my_partner_state(): the active application, else the latest rejected one. */
  application: GateApplication | null;
  /** Always empty in Seed 1 (one live application per account); lets tests cover 2+. */
  extraApplications?: readonly GateApplication[];
  /**
   * P1 (docs/specs/shop-partner-p1.md §14.2): the caller's shop records from my_partner_workspaces(),
   * suspended ones already left out. Shop workspaces come only from here, never from applications.
   */
  shopWorkspaces?: readonly ShopWorkspaceInput[];
  /** C2a: clinic workspaces the user belongs to (owner or clinic admin), by application id. */
  memberships?: readonly { workspaceId: string }[];
  /** C2a: open clinic invitations; with no workspace they send the user to the chooser. */
  invitations?: number;
}

export interface ShopWorkspaceInput {
  id: string;
  applicationId: string;
  name: string;
  reference: string;
}

export type LandingDestination =
  | { kind: "redirect"; href: string }
  | { kind: "workspace"; id: string; type: WorkspaceType }
  | { kind: "chooser"; ids: string[] }
  | { kind: "unavailable" };

const LANDING = "/dashboard";

export function approvedWorkspaces(input: LandingInput): { id: string; type: WorkspaceType }[] {
  const own = ownWorkspaces(input);
  // C2a: clinic memberships (no partner role needed); the owner's own clinic appears once.
  const seen = new Set(own.map((w) => w.id));
  for (const m of input.memberships ?? []) {
    if (seen.has(m.workspaceId)) continue;
    seen.add(m.workspaceId);
    own.push({ id: m.workspaceId, type: "clinic" });
  }
  return own;
}

function ownWorkspaces(input: LandingInput): { id: string; type: WorkspaceType }[] {
  if (!input.gate.hasPartnerRole) return [];
  const all = [
    ...(input.application ? [input.application] : []),
    ...(input.extraApplications ?? []),
  ];
  const seen = new Set<string>();
  const out: { id: string; type: WorkspaceType }[] = [];
  for (const shop of input.shopWorkspaces ?? []) {
    if (seen.has(shop.id)) continue;
    seen.add(shop.id);
    out.push({ id: shop.id, type: "shop" });
  }
  for (const app of all) {
    const type = workspaceTypeOf(app.partnerType);
    // P1: a shop application is never a workspace itself; its shop record is (listed above).
    if (app.status !== "approved" || app.withdrawn || !type || type === "shop" || seen.has(app.id))
      continue;
    seen.add(app.id);
    out.push({ id: app.id, type });
  }
  return out;
}

export function resolveLanding(input: LandingInput): LandingDestination {
  // 1. Every pre-portal state stays exactly as the existing gate decides it.
  const destination = resolvePartnerDestination(input.gate, LANDING);
  if (destination !== LANDING) return { kind: "redirect", href: destination };
  // 2-5. The gate says "portal": count the approved workspaces.
  const workspaces = approvedWorkspaces(input);
  if (workspaces.length === 0)
    return (input.invitations ?? 0) > 0 ? { kind: "chooser", ids: [] } : { kind: "unavailable" };
  if (workspaces.length === 1) return { kind: "workspace", ...workspaces[0]! };
  return { kind: "chooser", ids: workspaces.map((w) => w.id) };
}
