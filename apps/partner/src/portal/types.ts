/** Portal workspace types (docs/specs/partner-portal-seed1.md §6.1). */
export const WORKSPACE_TYPES = ["shop", "clinic", "doctor"] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];
export type DoctorMode = "online_only" | "clinic_linked";

export interface Workspace {
  /** Opaque: the approved application uuid, or a sample id. Never a name. */
  id: string;
  type: WorkspaceType;
  /** Doctor only. Real workspaces are online_only in Seed 1 (no clinic links exist yet). */
  doctorMode: DoctorMode | null;
  /** Real business name, or null when the application has none (UI shows a fallback). */
  businessName: string | null;
  /** The application reference (first 8 characters of the id); samples use SAMPLE-0n. */
  reference: string;
  /** restricted only for the sample-suspended preview (owner decision O3). */
  state: "active" | "restricted";
  /** Seed 1 has exactly one member role (D3). */
  role: "owner";
  sample: boolean;
}

export function isWorkspaceType(value: string): value is WorkspaceType {
  return (WORKSPACE_TYPES as readonly string[]).includes(value);
}

/** Maps a partner_type enum value to a workspace type; unknown values are never a workspace. */
export function workspaceTypeOf(partnerType: string): WorkspaceType | null {
  if (partnerType === "shop") return "shop";
  if (partnerType === "clinic") return "clinic";
  if (partnerType === "independent_doctor") return "doctor";
  return null;
}

/** The visible application reference (same rule as the status page). */
export function applicationReference(id: string): string {
  return id.slice(0, 8).toUpperCase();
}
