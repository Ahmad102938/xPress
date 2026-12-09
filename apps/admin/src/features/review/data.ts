import { createClient } from "@acurexpress/db/server";
import type { Database } from "@acurexpress/db";
import {
  parseApplicant,
  parseApplicationDetail,
  type ApplicantAccount,
  type ApplicationDetail,
} from "./schema";
import { toReviewError, type ReviewErrorKey } from "./errors";

/**
 * Read wrappers for the A2 review pages (docs/specs/admin-a2-review-queues.md §8.3-§8.5). Each
 * database function checks the staff session and the per-type permission itself; these only call
 * and shape. Always the signed-in staff member's own session client (RLS applies).
 */
type Fn<N extends keyof Database["public"]["Functions"]> =
  Database["public"]["Functions"][N]["Returns"];
export type PartnerType = Database["public"]["Enums"]["partner_type"];
export type QueueRow = Fn<"admin_partner_queue">[number];
export type QueueSummaryRow = Fn<"admin_partner_queue_summary">[number];

export const QUEUE_VIEWS = ["hcq", "applicant", "approved", "rejected", "suspended"] as const;
export type QueueView = (typeof QUEUE_VIEWS)[number];
export const QUEUE_PAGE_SIZE = 25;

export function parseView(value: unknown): QueueView {
  return typeof value === "string" && (QUEUE_VIEWS as readonly string[]).includes(value)
    ? (value as QueueView)
    : "hcq";
}

/** The search text when it is 2-100 characters after trimming, else null (§9.1). */
export function parseSearch(value: unknown): { q: string | null; tooShort: boolean } {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw.length === 0) return { q: null, tooShort: false };
  if (raw.length < 2) return { q: null, tooShort: true };
  return { q: raw.slice(0, 100), tooShort: false };
}

export async function queueSummary(type: PartnerType): Promise<QueueSummaryRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_partner_queue_summary", { p_type: type });
  if (error) throw new Error("queue_summary_unavailable");
  return data ?? [];
}

/** One page plus a look-ahead row: returns `rows` (at most 25) and `hasMore`. */
export async function queuePage(
  type: PartnerType,
  view: QueueView,
  q: string | null,
  after?: { at: string; id: string },
): Promise<{ rows: QueueRow[]; hasMore: boolean } | { error: ReviewErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_partner_queue", {
    p_type: type,
    p_view: view,
    p_limit: QUEUE_PAGE_SIZE + 1,
    ...(q ? { p_search: q } : {}),
    ...(after ? { p_after_at: after.at, p_after_id: after.id } : {}),
  });
  if (error) return { error: toReviewError(error) };
  const rows = data ?? [];
  return { rows: rows.slice(0, QUEUE_PAGE_SIZE), hasMore: rows.length > QUEUE_PAGE_SIZE };
}

/** The application, `"not_found"` (shown as no access), or throws for anything else. */
export async function applicationDetail(id: string): Promise<ApplicationDetail | "not_found"> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_partner_application", { p_id: id });
  if (error) {
    if (toReviewError(error) === "not_found") return "not_found";
    throw new Error("application_unavailable");
  }
  const parsed = parseApplicationDetail(data);
  if (!parsed) throw new Error("application_unparsable");
  return parsed;
}

/** The applicant account (§8.5a), or null when it cannot be loaded (the page still renders). */
export async function applicantAccount(id: string): Promise<ApplicantAccount | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_partner_applicant", { p_id: id });
  if (error) return null;
  return parseApplicant(data);
}

/**
 * P3 (docs/specs/partner-p3-document-verification.md §3.2-§3.3): which live documents are verified,
 * and whether approval currently needs all of them. The database decides both; null when the
 * functions are not available (the page then shows the A2 card without verification controls).
 */
export type DocumentChecks = {
  gateOn: boolean;
  byId: Record<string, { verified: boolean; needsReplacement: boolean }>;
  unverified: string[];
};

export async function documentChecks(applicationId: string): Promise<DocumentChecks | null> {
  const supabase = await createClient();
  const [docs, gate] = await Promise.all([
    supabase.rpc("admin_application_documents", { p_application: applicationId }),
    supabase.rpc("admin_documents_gate_on"),
  ]);
  if (docs.error || gate.error) return null;
  const byId: DocumentChecks["byId"] = {};
  const unverified = new Set<string>();
  for (const row of docs.data ?? []) {
    byId[row.document_id] = { verified: row.verified, needsReplacement: row.needs_replacement };
    if (!row.verified) unverified.add(row.doc_type);
  }
  return { gateOn: gate.data === true, byId, unverified: [...unverified].sort() };
}
