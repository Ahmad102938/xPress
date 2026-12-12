"use server";

import { revalidatePath } from "next/cache";
import {
  detectFileType,
  doctorAgreementInput,
  doctorChangeInput,
  doctorChangeWithdrawInput,
  doctorFileInput,
  doctorFileStartInput,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import {
  PARTNER_DOCUMENTS_BUCKET,
  createPartnerUploadUrl,
  readFileHead,
} from "@acurexpress/db/storage";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog } from "@/lib/log";

/**
 * C3b-2 (docs/specs/doctor-c3b2-credential-changes-and-agreement.md §10): the doctor uploads proofs and the
 * signed agreement, asks for reviewed changes and withdraws them. Every rule is the database's.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string; details?: string } | null }>;

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  return { supabase, ...(await (supabase.rpc as unknown as Rpc).bind(supabase)(fn, args)) };
}

function failed(error: { message?: string; details?: string } | null) {
  const result = fromDbError(error);
  partnerLog("partner.doctor_profile", { outcome: result.error });
  return result;
}

function ok<T extends object>(extra?: T): ShopActionResult<T> {
  partnerLog("partner.doctor_profile", { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true, ...(extra ?? ({} as T)) };
}

export async function startDoctorFile(
  input: unknown,
): Promise<ShopActionResult<{ fileId: string; path: string; token: string }>> {
  const parsed = doctorFileStartInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_file" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { supabase, data, error } = await rpc("start_doctor_file", {
    p_workspace: parsed.data.workspaceId,
    p_purpose: parsed.data.purpose,
    p_mime: parsed.data.mime,
    p_size: parsed.data.size,
  });
  if (error || !data) return failed(error);
  const started = data as { id: string; storage_path: string };
  const link = await createPartnerUploadUrl(supabase, started.storage_path);
  if (!link) return { ok: false, error: "unavailable" };
  partnerLog("partner.doctor_profile", { outcome: "ok" });
  return { ok: true, fileId: started.id, path: started.storage_path, token: link.token };
}

/** Database checks, then the first bytes must really be the declared type; a mismatch is discarded. */
export async function finalizeDoctorFile(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorFileInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { workspaceId, fileId, mime } = parsed.data;
  const { supabase, error } = await rpc("finalize_doctor_file", {
    p_workspace: workspaceId,
    p_file: fileId,
  });
  if (error) return failed(error);
  const path = `${allowed.gate.user.id}/${fileId}.${EXT[mime]}`;
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, path, 16);
  if (!head || detectFileType(head) !== mime) {
    await (supabase.rpc as unknown as Rpc).bind(supabase)("discard_doctor_file", {
      p_workspace: workspaceId,
      p_file: fileId,
    });
    partnerLog("partner.doctor_profile", { outcome: "check_failed" });
    return { ok: false, error: "invalid_file" };
  }
  partnerLog("partner.doctor_profile", { outcome: "ok" });
  return { ok: true };
}

export async function submitDoctorAgreement(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorAgreementInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { error } = await rpc("submit_doctor_agreement", {
    p_workspace: parsed.data.workspaceId,
    p_file: parsed.data.fileId,
  });
  return error ? failed(error) : ok();
}

export async function requestDoctorChange(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorChangeInput.safeParse(input);
  if (!parsed.success) {
    partnerLog("partner.doctor_profile", { outcome: "invalid_input" });
    return { ok: false, error: "invalid_input" };
  }
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const v = parsed.data;
  const proposed =
    v.kind === "name"
      ? { full_name: v.fullName }
      : v.kind === "registration"
        ? { registration_number: v.registrationNumber, state_council: v.stateCouncil }
        : v.kind === "qualifications"
          ? { qualifications: v.qualifications, speciality: v.speciality }
          : { consult_mode: v.consultMode };
  const { error } = await rpc("request_doctor_change", {
    p_workspace: v.workspaceId,
    p_kind: v.kind,
    p_proposed: proposed,
    p_file: v.kind === "consult_mode" ? null : v.fileId,
  });
  return error ? failed(error) : ok();
}

export async function withdrawDoctorChange(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorChangeWithdrawInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { error } = await rpc("withdraw_doctor_change", {
    p_workspace: parsed.data.workspaceId,
    p_id: parsed.data.id,
  });
  return error ? failed(error) : ok();
}
