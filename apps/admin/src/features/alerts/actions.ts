"use server";

import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";

/** Opening the alert list marks it seen ("new since you last looked", §4.5). */
export async function markAlertsSeen(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_staff_alerts_seen");
  adminLog("admin.action", { outcome: error ? "unavailable" : "ok" });
  return { ok: !error };
}
