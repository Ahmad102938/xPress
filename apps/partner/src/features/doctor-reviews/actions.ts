"use server";

import { revalidatePath } from "next/cache";
import { reviewReportInput } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";

const KNOWN = ["stale_request", "already_reported", "not_found"] as const;
export type ReportError = (typeof KNOWN)[number] | "unavailable";

/** DP4: ask HCQ to look at a published review. A doctor can never change or remove one. */
export async function reportReview(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: ReportError }> {
  const p = reviewReportInput.safeParse(input);
  if (!p.success) return { ok: false, error: "unavailable" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: "unavailable" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_doctor_review", {
    p_workspace: p.data.workspaceId,
    p_id: p.data.id,
    p_version: p.data.version,
    p_code: p.data.code,
  });
  const key = error ? (KNOWN.find((k) => k === error.message) ?? "unavailable") : null;
  partnerLog("partner.reviews", { outcome: key ?? "ok" });
  if (key) return { ok: false, error: key };
  revalidatePath("/[locale]/w/[workspaceId]/doctor/reviews", "page");
  return { ok: true };
}
