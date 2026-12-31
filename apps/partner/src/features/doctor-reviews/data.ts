import { createClient } from "@acurexpress/db/server";

/** DP4 (docs/specs/doctor-dp4-saved-and-reviews.md): the doctor's own published reviews. Never who wrote them. */
export interface DoctorReviewRow {
  id: string;
  version: number;
  name: string | null;
  /** "YYYY-MM" */
  month: string;
  body: string;
  reportState: "open" | "kept" | "upheld" | null;
}
const STATES = ["open", "kept", "upheld"] as const;

export function parseDoctorReviews(raw: unknown): DoctorReviewRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): DoctorReviewRow[] => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (
      typeof r.id !== "string" ||
      typeof r.version !== "number" ||
      typeof r.body !== "string" ||
      typeof r.month !== "string" ||
      !/^\d{4}-\d{2}$/.test(r.month)
    )
      return [];
    return [
      {
        id: r.id,
        version: r.version,
        name: typeof r.name === "string" ? r.name : null,
        month: r.month,
        body: r.body,
        reportState: STATES.find((s) => s === r.report_state) ?? null,
      },
    ];
  });
}

/** null: the list could not be read. */
export async function loadDoctorReviews(workspaceId: string): Promise<DoctorReviewRow[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_doctor_reviews", { p_workspace: workspaceId });
  return error ? null : parseDoctorReviews(data);
}
