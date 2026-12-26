"use server";

import { revalidatePath } from "next/cache";
import {
  clinicLinkRequestInput,
  doctorLinkRequestInput,
  linkEndInput,
  linkIdInput,
  linkRespondInput,
  withOneRetry,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";

/** C4 (docs/specs/clinic-c4-doctor-links.md §8): link requests and answers. Every rule is the database's. */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message?: string; details?: string; code?: string } | null;
}>;

async function call(fn: string, args: Record<string, unknown>): Promise<ShopActionResult> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  // BP0a B5: one retry after a lost lock race (ending a link locks the clinic and the doctor).
  const { data, error } = await withOneRetry(() =>
    (supabase.rpc as unknown as Rpc).bind(supabase)(fn, args),
  );
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.links", { outcome: result.error });
    return result;
  }
  // A failed doctor lookup is answered (not raised) so the database can count it.
  if (data && typeof data === "object" && (data as { error?: unknown }).error === "not_found") {
    partnerLog("partner.links", { outcome: "not_found" });
    return { ok: false, error: "not_found" };
  }
  partnerLog("partner.links", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true };
}

const invalid = (): ShopActionResult => {
  partnerLog("partner.links", { outcome: "invalid_input" });
  return { ok: false, error: "invalid_input" };
};

export async function requestDoctorLink(input: unknown): Promise<ShopActionResult> {
  const p = clinicLinkRequestInput.safeParse(input);
  if (!p.success) return invalid();
  return call("request_clinic_doctor_link", {
    p_workspace: p.data.workspaceId,
    p_doctor_reference: p.data.doctorReference,
    p_registration_number: p.data.registrationNumber,
  });
}

export async function requestClinicLink(input: unknown): Promise<ShopActionResult> {
  const p = doctorLinkRequestInput.safeParse(input);
  if (!p.success) return invalid();
  return call("request_doctor_clinic_link", {
    p_workspace: p.data.workspaceId,
    p_clinic_reference: p.data.clinicReference,
  });
}

export async function respondLink(input: unknown): Promise<ShopActionResult> {
  const p = linkRespondInput.safeParse(input);
  if (!p.success) return invalid();
  return call("respond_clinic_doctor_link", {
    p_workspace: p.data.workspaceId,
    p_id: p.data.id,
    p_accept: p.data.accept,
  });
}

export async function withdrawLink(input: unknown): Promise<ShopActionResult> {
  const p = linkIdInput.safeParse(input);
  if (!p.success) return invalid();
  return call("withdraw_clinic_doctor_link", { p_workspace: p.data.workspaceId, p_id: p.data.id });
}

export async function endLink(input: unknown): Promise<ShopActionResult> {
  const p = linkEndInput.safeParse(input);
  if (!p.success) return invalid();
  return call("end_clinic_doctor_link", {
    p_workspace: p.data.workspaceId,
    p_id: p.data.id,
    p_reason: p.data.reason,
  });
}
