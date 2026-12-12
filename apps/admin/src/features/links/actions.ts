"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";
import { toLinkError, type LinkErrorKey } from "./data";

/** C4 staff decisions on doctor-clinic links. Rules are the database's. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: true } | { ok: false; error: LinkErrorKey };

function finish(error: { message?: string } | null): Result {
  if (error) {
    const key = toLinkError(error);
    adminLog("admin.action", { outcome: key });
    return { ok: false, error: key };
  }
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath("/clinics", "layout");
  revalidatePath("/doctors", "layout");
  return { ok: true };
}

export async function decideLink(input: {
  id: string;
  decision: "approve" | "reject";
  reason: string;
}): Promise<Result> {
  const id = String(input.id ?? "");
  const decision = String(input.decision ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(id) || (decision !== "approve" && decision !== "reject") || reason.length > 500)
    return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_clinic_doctor_link", {
    p_id: id,
    p_decision: decision,
    p_reason: reason,
  });
  return finish(error);
}

export async function endLinkAsStaff(input: { id: string; reason: string }): Promise<Result> {
  const id = String(input.id ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(id) || reason.length > 500) return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_end_clinic_doctor_link", {
    p_id: id,
    p_reason: reason,
  });
  return finish(error);
}
