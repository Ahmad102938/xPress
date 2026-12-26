"use server";

import { revalidatePath } from "next/cache";
import { appointmentStatusInput, withOneRetry } from "@acurexpress/core";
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
  // BP0a B5: one retry after a lost lock race (a status change locks the doctor and the visit).
  const { error } = await withOneRetry(() =>
    (
      supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ error: { message?: string; details?: string; code?: string } | null }>
    ).bind(supabase)(
      side === "clinic" ? "set_clinic_appointment_status" : "set_doctor_appointment_status",
      {
        p_workspace: p.data.workspaceId,
        p_id: p.data.id,
        p_status: p.data.status,
        p_code: p.data.code,
      },
    ),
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * C7c (docs/specs/clinic-c7c-appointment-detail.md §6.3): opening a visit marks the caller's unread notices for it
 * read. Called once from the page after it is shown (never during render, so link prefetching marks nothing).
 */
export async function markAppointmentNoticesRead(input: {
  workspaceId: unknown;
  ids: unknown;
}): Promise<ShopActionResult> {
  const ids = Array.isArray(input.ids) ? input.ids : [];
  if (
    typeof input.workspaceId !== "string" ||
    !UUID.test(input.workspaceId) ||
    ids.length === 0 ||
    ids.length > 100 ||
    !ids.every((id) => typeof id === "string" && UUID.test(id))
  )
    return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ error: { message?: string; details?: string } | null }>
  ).bind(supabase)("mark_workspace_notifications_read", {
    p_workspace: input.workspaceId,
    p_ids: ids,
  });
  if (error) return fromDbError(error);
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}
