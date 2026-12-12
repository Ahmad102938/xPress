import { createClient } from "@acurexpress/db/server";

/** C4 admin link list (docs/specs/clinic-c4-doctor-links.md §8): typed reads; permissions in the database. */
export const LINK_ERROR_KEYS = [
  "not_authorised",
  "not_found",
  "invalid_input",
  "own_record",
  "rate_limited",
  "already_decided",
  "not_editable",
  "stale_request",
  "reason_required",
  "unavailable",
] as const;
export type LinkErrorKey = (typeof LINK_ERROR_KEYS)[number];

export function toLinkError(error: { message?: string } | null): LinkErrorKey {
  const m = error?.message ?? "";
  return (LINK_ERROR_KEYS as readonly string[]).includes(m) ? (m as LinkErrorKey) : "unavailable";
}

export const LINK_STATES = [
  "pending_hcq",
  "pending_party",
  "active",
  "declined",
  "withdrawn",
  "rejected",
  "ended",
  "expired",
] as const;
export type LinkState = (typeof LINK_STATES)[number];

export interface AdminLink {
  id: string;
  state: LinkState;
  clinic: { id: string; reference: string; name: string };
  doctor: { id: string; reference: string; name: string; speciality: string | null };
  requestedSide: "clinic" | "doctor";
  requestedBy: string | null;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  endedSide: string | null;
  endedBy: string | null;
  endedAt: string | null;
  endReason: string | null;
  live: boolean;
  canDecide: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function parseAdminLinks(data: unknown): AdminLink[] {
  return (Array.isArray(data) ? data : []).flatMap((x): AdminLink[] => {
    const r = obj(x);
    const c = obj(r.clinic);
    const d = obj(r.doctor);
    if (typeof r.id !== "string" || !(LINK_STATES as readonly unknown[]).includes(r.state))
      return [];
    if (typeof c.id !== "string" || typeof d.id !== "string") return [];
    return [
      {
        id: r.id,
        state: r.state as LinkState,
        clinic: { id: c.id, reference: str(c.reference) ?? "", name: str(c.name) ?? "" },
        doctor: {
          id: d.id,
          reference: str(d.reference) ?? "",
          name: str(d.name) ?? "",
          speciality: str(d.speciality),
        },
        requestedSide: r.requested_side === "doctor" ? "doctor" : "clinic",
        requestedBy: str(r.requested_by),
        requestedAt: str(r.requested_at) ?? "",
        decidedBy: str(r.decided_by),
        decidedAt: str(r.decided_at),
        decisionReason: str(r.decision_reason),
        endedSide: str(r.ended_side),
        endedBy: str(r.ended_by),
        endedAt: str(r.ended_at),
        endReason: str(r.end_reason),
        live: r.live === true,
        canDecide: r.can_decide === true,
      },
    ];
  });
}

export async function linkList(
  state: LinkState | null,
  partner: string | null,
): Promise<AdminLink[] | { error: LinkErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_link_list", {
    ...(state ? { p_state: state } : {}),
    ...(partner ? { p_partner: partner } : {}),
  });
  if (error) return { error: toLinkError(error) };
  return parseAdminLinks(data);
}
