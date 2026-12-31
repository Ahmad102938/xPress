"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";
import { toReviewError, type ReviewErrorKey } from "./data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = ["approve", "reject", "keep"] as const;
export type ReviewDecision = (typeof DECISIONS)[number];

/** DP4: decide one version of a review. The database checks the permission and the version, and writes the audit entry. */
export async function decideReview(input: {
  id: string;
  version: number;
  decision: ReviewDecision;
  reason?: string;
}): Promise<{ ok: true } | { ok: false; error: ReviewErrorKey }> {
  const reason = String(input?.reason ?? "").trim();
  if (
    !UUID.test(String(input?.id ?? "")) ||
    !Number.isInteger(input.version) ||
    !DECISIONS.includes(input.decision) ||
    reason.length > 500
  )
    return { ok: false, error: "unavailable" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_review", {
    p_id: input.id,
    p_version: input.version,
    p_decision: input.decision,
    ...(input.decision === "reject" ? { p_reason: reason } : {}),
  });
  const key = error ? toReviewError(error.message) : null;
  adminLog("admin.action", { outcome: key ?? "ok" });
  if (key) return { ok: false, error: key };
  revalidatePath("/reviews");
  return { ok: true };
}
