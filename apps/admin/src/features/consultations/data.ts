import { createClient } from "@acurexpress/db/server";

/** VID1 (docs/specs/consult-video-livekit.md §5.4): what HCQ sees of an online consultation. Times and results, no names. */
export interface AdminConsultation {
  id: string;
  reference: string;
  doctorId: string;
  doctorReference: string;
  startsAt: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  connectedSeconds: number | null;
  videoSeconds: number | null;
  audioSeconds: number | null;
  result: string | null;
  needsReview: boolean;
  reviewReasons: string[];
}

export const CONSULTATION_FILTERS = ["all", "live", "review"] as const;
export type ConsultationFilter = (typeof CONSULTATION_FILTERS)[number];

export function parseConsultationFilter(raw: unknown): ConsultationFilter {
  return CONSULTATION_FILTERS.find((f) => f === raw) ?? "all";
}

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : null);

export function parseConsultations(raw: unknown): AdminConsultation[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): AdminConsultation[] => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const id = str(r.id);
    const doctorId = str(r.doctor_id);
    const startsAt = str(r.starts_at);
    const status = str(r.status);
    if (!id || !doctorId || !startsAt || !status) return [];
    return [
      {
        id,
        reference: str(r.reference) ?? "",
        doctorId,
        doctorReference: str(r.doctor_reference) ?? "",
        startsAt,
        status,
        startedAt: str(r.started_at),
        endedAt: str(r.ended_at),
        connectedSeconds: num(r.connected_seconds),
        videoSeconds: num(r.video_seconds),
        audioSeconds: num(r.audio_seconds),
        result: str(r.result),
        needsReview: r.needs_review === true,
        reviewReasons: Array.isArray(r.review_reasons)
          ? r.review_reasons.filter((v): v is string => typeof v === "string")
          : [],
      },
    ];
  });
}

/** The latest 200, or null when they could not be read. */
export async function consultationList(
  filter: ConsultationFilter,
): Promise<AdminConsultation[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_consultation_list", { p_filter: filter });
  return error ? null : parseConsultations(data);
}

/** 754 -> "12:34". Null (not worked out yet) -> a dash. */
export function clock(seconds: number | null): string {
  if (seconds === null) return "–";
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
