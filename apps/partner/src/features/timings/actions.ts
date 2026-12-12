"use server";

import { revalidatePath } from "next/cache";
import {
  clinicVisitsInput,
  doctorFeeInput,
  slotPreviewInput,
  leaveInput,
  leaveRemoveInput,
  onlineScheduleInput,
  proposeScheduleInput,
  respondScheduleInput,
  scheduleVersionInput,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";
import { parseSlots, type SlotPreview } from "./data";

/**
 * C5a (docs/specs/clinic-c5a-doctor-timings.md §7): doctor timings, clinic proposals and leave. The result
 * carries the database DETAIL for an overlap ('online', a clinic reference, or 'other_place') or the weekday
 * outside clinic hours, so the page can name it.
 */
export type TimingResult = ShopActionResult & { detail?: string };
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string; details?: string } | null }>;

async function call(fn: string, args: Record<string, unknown>): Promise<TimingResult> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await (supabase.rpc as unknown as Rpc).bind(supabase)(fn, args);
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.timings", { outcome: result.error });
    const detail =
      error.details && /^[A-Za-z0-9_-]{1,40}$/.test(error.details) ? error.details : undefined;
    return detail ? { ...result, detail } : result;
  }
  partnerLog("partner.timings", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}

const invalid = (): TimingResult => {
  partnerLog("partner.timings", { outcome: "invalid_input" });
  return { ok: false, error: "invalid_input" };
};

export async function saveOnlineSchedule(input: unknown): Promise<TimingResult> {
  const p = onlineScheduleInput.safeParse(input);
  if (!p.success) return invalid();
  return call("save_doctor_online_schedule", {
    p_workspace: p.data.workspaceId,
    p_week: p.data.week,
    p_slot_minutes: p.data.slotMinutes,
    p_effective_from: p.data.effectiveFrom,
  });
}

export async function proposeSchedule(input: unknown): Promise<TimingResult> {
  const p = proposeScheduleInput.safeParse(input);
  if (!p.success) return invalid();
  return call("propose_doctor_schedule", {
    p_workspace: p.data.workspaceId,
    p_link: p.data.linkId,
    p_week: p.data.week,
    p_slot_minutes: p.data.slotMinutes,
    p_effective_from: p.data.effectiveFrom,
  });
}

export async function respondSchedule(input: unknown): Promise<TimingResult> {
  const p = respondScheduleInput.safeParse(input);
  if (!p.success) return invalid();
  return call("respond_doctor_schedule", {
    p_workspace: p.data.workspaceId,
    p_version: p.data.versionId,
    p_accept: p.data.accept,
    p_reason: p.data.reason,
  });
}

export async function withdrawSchedule(input: unknown): Promise<TimingResult> {
  const p = scheduleVersionInput.safeParse(input);
  if (!p.success) return invalid();
  return call("withdraw_doctor_schedule", {
    p_workspace: p.data.workspaceId,
    p_version: p.data.versionId,
  });
}

export async function addLeave(input: unknown): Promise<TimingResult> {
  const p = leaveInput.safeParse(input);
  if (!p.success) return invalid();
  return call("add_doctor_leave", {
    p_workspace: p.data.workspaceId,
    p_starts_on: p.data.startsOn,
    p_ends_on: p.data.endsOn,
  });
}

export async function removeLeave(input: unknown): Promise<TimingResult> {
  const p = leaveRemoveInput.safeParse(input);
  if (!p.success) return invalid();
  return call("remove_doctor_leave", { p_workspace: p.data.workspaceId, p_id: p.data.id });
}

/** C5b: the doctor sets a fee (whole rupees) for online (linkId null) or a clinic link. */
export async function setFee(input: unknown): Promise<TimingResult> {
  const p = doctorFeeInput.safeParse(input);
  if (!p.success) return invalid();
  return call("set_doctor_fee", {
    p_workspace: p.data.workspaceId,
    p_link: p.data.linkId,
    p_amount_paise: p.data.amountRupees * 100,
  });
}

/** C5b: the clinic switches visits at the clinic off or on for one linked doctor. */
export async function setVisits(input: unknown): Promise<TimingResult> {
  const p = clinicVisitsInput.safeParse(input);
  if (!p.success) return invalid();
  return call("set_clinic_doctor_visits", {
    p_workspace: p.data.workspaceId,
    p_link: p.data.linkId,
    p_off: p.data.off,
  });
}

/** C5b: a read-only slot preview for the doctor or the clinic. */
export async function loadSlotPreview(
  input: unknown,
): Promise<{ ok: true; preview: SlotPreview } | { ok: false; error: string }> {
  const p = slotPreviewInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  if (p.data.side === "clinic" && !p.data.linkId) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc).bind(supabase)(
    p.data.side === "doctor" ? "my_doctor_slots" : "my_clinic_doctor_slots",
    {
      p_workspace: p.data.workspaceId,
      p_link: p.data.linkId,
      p_from: p.data.from,
      p_days: p.data.days,
    },
  );
  if (error) return { ok: false, error: fromDbError(error).error };
  return { ok: true, preview: parseSlots(data) };
}
