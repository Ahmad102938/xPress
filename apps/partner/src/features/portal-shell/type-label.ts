import type { ConsultMode, WorkspaceType } from "@/portal/types";

type LabelKey = `types.${WorkspaceType}` | `doctorType.${ConsultMode}`;

/**
 * BP0a B2: the one workspace type label. A doctor reads by how they consult ("Doctor · Online and at a clinic");
 * shops and clinics keep their type name. `t` is the `portal` translator.
 */
export function workspaceTypeLabel(
  t: (key: LabelKey) => string,
  ws: { type: WorkspaceType; consultMode: ConsultMode | null },
): string {
  if (ws.type === "doctor") return t(`doctorType.${ws.consultMode ?? "both"}`);
  return t(`types.${ws.type}`);
}
