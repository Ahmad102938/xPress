import type { ServerClient } from "@/features/auth/server/profile-guard";

/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md): the account's own reviews, read with its own session. */
export type ReviewState = "none" | "pending" | "approved" | "rejected";
export interface PatientReview {
  appointmentId: string;
  state: ReviewState;
  body: string | null;
  rejectReason: string | null;
  submittedAt: string | null;
  /** The first name the public sees; null: "Patient". */
  shownName: string | null;
  until: string;
  canWrite: boolean;
  canDelete: boolean;
}
/** What a list needs: never the text. */
export type ReviewSummary = Pick<PatientReview, "state" | "canWrite">;

const STATES = new Set<string>(["none", "pending", "approved", "rejected"]);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function parseReviews(raw: unknown): PatientReview[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): PatientReview[] => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const id = str(r.appointment_id);
    const until = str(r.until);
    if (!id || !until || typeof r.state !== "string" || !STATES.has(r.state)) return [];
    return [
      {
        appointmentId: id,
        state: r.state as ReviewState,
        body: str(r.body),
        rejectReason: str(r.reject_reason),
        submittedAt: str(r.submitted_at),
        shownName: str(r.shown_name),
        until,
        canWrite: r.can_write === true,
        canDelete: r.can_delete === true,
      },
    ];
  });
}

/** One visit's review, or all of them. [] on any failure: the visit pages work without it. */
export async function loadReviews(
  supabase: ServerClient,
  appointmentId?: string,
): Promise<PatientReview[]> {
  try {
    const { data, error } = await supabase.rpc(
      "my_reviews",
      appointmentId ? { p_appointment: appointmentId } : {},
    );
    return error ? [] : parseReviews(data);
  } catch {
    return [];
  }
}

export const reviewSummaries = (reviews: PatientReview[]): Record<string, ReviewSummary> =>
  Object.fromEntries(
    reviews.map((r) => [r.appointmentId, { state: r.state, canWrite: r.canWrite }]),
  );
