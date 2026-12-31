import { REVIEW_REPORT_CODES } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";

/**
 * DP4 (docs/specs/doctor-dp4-saved-and-reviews.md): reviews for HCQ to decide. The database never sends the patient's
 * identity or the booking, only the name the public would see.
 */
export const REVIEW_TABS = ["pending", "reported", "approved", "rejected"] as const;
export type ReviewTab = (typeof REVIEW_TABS)[number];
export type ReportCode = (typeof REVIEW_REPORT_CODES)[number];
export interface ReviewRow {
  id: string;
  version: number;
  status: "pending" | "approved" | "rejected";
  name: string | null;
  body: string;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  rejectReason: string | null;
  rejections: number;
  reportState: "open" | "kept" | "upheld" | null;
  reportCode: ReportCode | null;
  reportedAt: string | null;
  doctor: { id: string; reference: string; name: string };
  ownRecord: boolean;
}

export const REVIEW_ERROR_KEYS = [
  "stale_request",
  "own_record",
  "reason_required",
  "rate_limited",
  "not_found",
  "not_authorised",
] as const;
export type ReviewErrorKey = (typeof REVIEW_ERROR_KEYS)[number] | "unavailable";
export const toReviewError = (message: unknown): ReviewErrorKey =>
  REVIEW_ERROR_KEYS.find((k) => k === message) ?? "unavailable";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  list.find((x) => x === v) ?? null;

export const parseTab = (v: unknown): ReviewTab => oneOf(REVIEW_TABS, v) ?? "pending";
export const parsePage = (v: unknown): number => {
  const n = typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : 1;
  return Math.max(1, n);
};

export function parseReviewRows(raw: unknown): ReviewRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): ReviewRow[] => {
    const r = obj(x);
    const d = obj(r.doctor);
    const id = str(r.id);
    const status = oneOf(["pending", "approved", "rejected"] as const, r.status);
    const body = str(r.body);
    const doctorId = str(d.id);
    if (!id || typeof r.version !== "number" || !status || !body || !doctorId) return [];
    return [
      {
        id,
        version: r.version,
        status,
        name: str(r.name),
        body,
        submittedAt: str(r.submitted_at),
        decidedAt: str(r.decided_at),
        decidedBy: str(r.decided_by),
        rejectReason: str(r.reject_reason),
        rejections: typeof r.rejections === "number" ? r.rejections : 0,
        reportState: oneOf(["open", "kept", "upheld"] as const, r.report_state),
        reportCode: oneOf(REVIEW_REPORT_CODES, r.report_code),
        reportedAt: str(r.reported_at),
        doctor: { id: doctorId, reference: str(d.reference) ?? "", name: str(d.name) ?? "" },
        // Not known counts as own: the buttons stay away and the database would refuse anyway.
        ownRecord: r.own_record !== false,
      },
    ];
  });
}

/** null: the list could not be read. */
export async function reviewList(
  tab: ReviewTab,
  page: number,
): Promise<{ rows: ReviewRow[]; more: boolean } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_reviews", { p_tab: tab, p_page: page });
  if (error) return null;
  const r = obj(data);
  return { rows: parseReviewRows(r.rows), more: r.more === true };
}

export async function reviewCounts(): Promise<{ pending: number; reported: number } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_review_counts");
  const r = obj(data);
  if (error || typeof r.pending !== "number" || typeof r.reported !== "number") return null;
  return { pending: r.pending, reported: r.reported };
}
