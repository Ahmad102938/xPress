"use server";

import { revalidatePath } from "next/cache";
import {
  JPEG_HEAD_BYTES,
  detectFileType,
  doctorAgreementInput,
  doctorChangeInput,
  doctorChangeWithdrawInput,
  doctorFileInput,
  doctorFileStartInput,
  doctorPhotoRemoveInput,
  photoHeaderOk,
  readJpegHeader,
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
  const { workspaceId, fileId, mime, photo } = parsed.data;
  const { supabase, error } = await rpc("finalize_doctor_file", {
    p_workspace: workspaceId,
    p_file: fileId,
  });
  if (error) return failed(error);
  const path = `${allowed.gate.user.id}/${fileId}.${EXT[mime]}`;
  const head = await readFileHead(
    supabase,
    PARTNER_DOCUMENTS_BUCKET,
    path,
    photo ? JPEG_HEAD_BYTES : 16,
  );
  // DP1: a photo will be public, so it must also carry no location data and be at most 4000 px a side.
  if (!head || detectFileType(head) !== mime || (photo && !photoHeaderOk(readJpegHeader(head)))) {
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
        ? {
            registration_number: v.registrationNumber,
            state_council: v.stateCouncil,
            ...(v.registrationYear ? { registration_year: v.registrationYear } : {}),
          }
        : v.kind === "qualifications"
          ? { qualifications: v.qualifications, speciality: v.speciality }
          : v.kind === "education"
            ? {
                entries: v.entries.map((e) => ({
                  degree: e.degree,
                  institution: e.institution,
                  start_year: e.startYear,
                  end_year: e.endYear,
                })),
              }
            : v.kind === "photo"
              ? {}
              : { consult_mode: v.consultMode };
  const { error } = await rpc("request_doctor_change", {
    p_workspace: v.workspaceId,
    p_kind: v.kind,
    p_proposed: proposed,
    p_file: v.kind === "consult_mode" ? null : v.fileId,
  });
  return error ? failed(error) : ok();
}

/** DP1: takes the doctor's photo down at once and withdraws a pending one; the purge job deletes the files. */
export async function removeDoctorPhoto(input: unknown): Promise<ShopActionResult> {
  const parsed = doctorPhotoRemoveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { error } = await rpc("remove_doctor_photo", { p_workspace: parsed.data.workspaceId });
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
