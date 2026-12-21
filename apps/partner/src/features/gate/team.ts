/**
 * C2a (docs/specs/clinic-c2a-record-and-team.md §6.4, §6.6): the caller's clinic memberships and open
 * invitations from my_team_state(). Parsed strictly; anything malformed is dropped (fails closed).
 */
export type TeamRole = "owner" | "clinic_admin" | "clinic_staff";

export interface TeamMembership {
  workspaceId: string;
  reference: string;
  name: string | null;
  role: TeamRole;
}

export interface TeamInvitation {
  id: string;
  reference: string;
  name: string | null;
  role: TeamRole;
  invitedAt: string | null;
}

export interface TeamState {
  hasTeam: boolean;
  memberships: TeamMembership[];
  invitations: TeamInvitation[];
}

export const EMPTY_TEAM: TeamState = { hasTeam: false, memberships: [], invitations: [] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF = /^CLN-[A-Z0-9]{6}$/;

function role(v: unknown): TeamRole | null {
  return v === "owner" || v === "clinic_admin" || v === "clinic_staff" ? v : null;
}

function rows(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v)
    ? v.filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    : [];
}

export function parseTeamState(raw: unknown): TeamState {
  if (!raw || typeof raw !== "object") return EMPTY_TEAM;
  const r = raw as Record<string, unknown>;
  const memberships: TeamMembership[] = [];
  for (const m of rows(r.memberships)) {
    const rl = role(m.role);
    if (typeof m.workspace_id !== "string" || !UUID.test(m.workspace_id)) continue;
    if (typeof m.reference !== "string" || !REF.test(m.reference) || !rl) continue;
    memberships.push({
      workspaceId: m.workspace_id.toLowerCase(),
      reference: m.reference,
      name: typeof m.name === "string" ? m.name : null,
      role: rl,
    });
  }
  const invitations: TeamInvitation[] = [];
  for (const i of rows(r.invitations)) {
    const rl = role(i.role);
    if (typeof i.id !== "string" || !UUID.test(i.id)) continue;
    if (typeof i.reference !== "string" || !REF.test(i.reference) || !rl) continue;
    invitations.push({
      id: i.id,
      reference: i.reference,
      name: typeof i.name === "string" ? i.name : null,
      role: rl,
      invitedAt: typeof i.invited_at === "string" ? i.invited_at : null,
    });
  }
  return {
    hasTeam: memberships.length > 0 || invitations.length > 0,
    memberships,
    invitations,
  };
}
