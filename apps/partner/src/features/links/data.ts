import { createClient } from "@acurexpress/db/server";
import { GateUnavailableError } from "@/features/gate/gate";

/** C4 (docs/specs/clinic-c4-doctor-links.md §8): the caller's doctor-clinic links, from the database only. */
export type LinkState =
  | "pending_party"
  | "pending_hcq"
  | "active"
  | "declined"
  | "withdrawn"
  | "rejected"
  | "ended"
  | "expired";
export interface PartnerLink {
  id: string;
  state: LinkState;
  sentByUs: boolean;
  other: { reference: string; name: string; detail: string | null };
  requestedAt: string;
  endedAt: string | null;
  endedSide: "clinic" | "doctor" | "hcq" | null;
  endReason: string | null;
  decisionReason: string | null;
  bookable: boolean;
  /** BP0a B1: active and bookable now (`appointment_bookable`); older databases omit it (false). */
  canTakeBookings: boolean;
}
export interface PartnerLinks {
  side: "clinic" | "doctor";
  links: PartnerLink[];
}

const STATES = new Set<string>([
  "pending_party",
  "pending_hcq",
  "active",
  "declined",
  "withdrawn",
  "rejected",
  "ended",
  "expired",
]);
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function parseLinks(raw: unknown): PartnerLinks | null {
  const r = obj(raw);
  if (r.side !== "clinic" && r.side !== "doctor") return null;
  const links = (Array.isArray(r.links) ? r.links : []).flatMap((x): PartnerLink[] => {
    const l = obj(x);
    if (typeof l.id !== "string" || typeof l.state !== "string" || !STATES.has(l.state)) return [];
    const o = obj(l.other);
    const ended = str(l.ended_side);
    return [
      {
        id: l.id,
        state: l.state as LinkState,
        sentByUs: l.sent_by_us === true,
        other: {
          reference: str(o.reference) ?? "",
          name: str(o.name) ?? str(o.reference) ?? "",
          detail: str(o.speciality) ?? str(o.city),
        },
        requestedAt: str(l.requested_at) ?? "",
        endedAt: str(l.ended_at),
        endedSide: ended === "clinic" || ended === "doctor" || ended === "hcq" ? ended : null,
        endReason: str(l.end_reason),
        decisionReason: str(l.decision_reason),
        bookable: l.bookable === true,
        canTakeBookings: l.can_take_bookings === true,
      },
    ];
  });
  return { side: r.side, links };
}

export async function loadLinks(workspaceId: string): Promise<PartnerLinks | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )("my_clinic_doctor_links", { p_workspace: workspaceId });
  if (error) {
    if (error.message === "not_found") return null;
    throw new GateUnavailableError();
  }
  return parseLinks(data);
}
