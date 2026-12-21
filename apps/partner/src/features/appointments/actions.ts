"use server";

import { revalidatePath } from "next/cache";
import { appointmentStatusInput } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";

/** C7a: the clinic or the doctor marks arrival, completion, no-show, or cancels with a reason code. */
export async function setAppointmentStatus(
  side: "clinic" | "doctor",
  input: unknown,
): Promise<ShopActionResult> {
  const p = appointmentStatusInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ error: { message?: string; details?: string } | null }>
  ).bind(supabase)(
    side === "clinic" ? "set_clinic_appointment_status" : "set_doctor_appointment_status",
    {
      p_workspace: p.data.workspaceId,
      p_id: p.data.id,
      p_status: p.data.status,
      p_code: p.data.code,
    },
  );
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.appointments", { outcome: result.error });
    return result;
  }
  partnerLog("partner.appointments", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}

/** C7b-2: mark this workspace's booking notices read (all of them). */
export async function markWorkspaceNoticesRead(input: {
  workspaceId: string;
}): Promise<ShopActionResult> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  if (!/^[0-9a-f-]{36}$/i.test(String(input.workspaceId ?? "")))
    return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ error: { message?: string; details?: string } | null }>
  ).bind(supabase)("mark_workspace_notifications_read", {
    p_workspace: input.workspaceId,
    p_ids: null,
  });
  if (error) return fromDbError(error);
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}
