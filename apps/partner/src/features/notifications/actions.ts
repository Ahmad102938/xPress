"use server";

import { revalidatePath } from "next/cache";
import { shopNotificationsReadInput } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";

/** "Mark all as read" on a real shop's notifications (docs/specs/shop-partner-p1.md §8.3, §14.4). */
export async function markNotificationsRead(input: unknown): Promise<ShopActionResult> {
  const parsed = shopNotificationsReadInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_partner_notifications_read", {
    p_partner: parsed.data.shopId,
    ...(parsed.data.ids ? { p_ids: parsed.data.ids } : {}),
  });
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.notifications_read", { outcome: result.error });
    return result;
  }
  partnerLog("partner.notifications_read", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}
