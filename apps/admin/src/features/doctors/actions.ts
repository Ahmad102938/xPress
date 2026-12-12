"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@acurexpress/db/server";
import { PARTNER_DOCUMENTS_BUCKET, createSignedFileUrl } from "@acurexpress/db/storage";
import { adminLog } from "@/lib/log";
import { toDoctorError, type DoctorErrorKey } from "./data";

/** C3b-1 staff actions on doctors (docs/specs/doctor-c3b1-verification.md §6). Rules are the database's. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Result = { ok: true } | { ok: false; error: DoctorErrorKey; detail?: string };

async function done(
  id: string,
  error: { message?: string; details?: string } | null,
): Promise<Result> {
  if (error) {
    const key = toDoctorError(error);
    adminLog("admin.action", { outcome: key });
    return { ok: false, error: key, ...(error.details ? { detail: error.details } : {}) };
  }
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/doctors/${id}`);
  return { ok: true };
}

export async function verifyDoctor(input: {
  doctorId: string;
  version: string;
  signedOn: string;
}): Promise<Result> {
  const id = String(input.doctorId ?? "");
  const version = String(input.version ?? "").trim();
  const signedOn = String(input.signedOn ?? "");
  if (!UUID.test(id) || version.length < 1 || version.length > 40 || !DATE.test(signedOn))
    return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_verify_doctor", {
    p_partner: id,
    p_agreement_version: version,
    p_signed_on: signedOn,
  });
  return done(id, error);
}

export async function revokeDoctorVerification(input: {
  doctorId: string;
  reason: string;
}): Promise<Result> {
  const id = String(input.doctorId ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(id) || reason.length > 500) return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revoke_doctor_verification", {
    p_partner: id,
    p_reason: reason,
  });
  return done(id, error);
}

export async function setDoctorBooking(input: {
  doctorId: string;
  enabled: boolean;
}): Promise<Result> {
  const id = String(input.doctorId ?? "");
  if (!UUID.test(id) || typeof input.enabled !== "boolean")
    return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_doctor_booking", {
    p_partner: id,
    p_enabled: input.enabled,
  });
  return done(id, error);
}

/** C3b-2: approve or reject a doctor's change request (reason required to reject). */
export async function decideDoctorChange(input: {
  doctorId: string;
  requestId: string;
  decision: "approve" | "reject";
  reason: string;
}): Promise<Result> {
  const id = String(input.doctorId ?? "");
  const requestId = String(input.requestId ?? "");
  const decision = String(input.decision ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(id) ||
    !UUID.test(requestId) ||
    (decision !== "approve" && decision !== "reject") ||
    reason.length > 500
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_doctor_change", {
    p_id: requestId,
    p_decision: decision,
    p_reason: reason,
  });
  return done(id, error);
}

/** C3b-2: an audited open of a doctor's proof or agreement; a 60-second link for a new tab. */
export async function openDoctorFile(input: {
  fileId: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: DoctorErrorKey }> {
  const fileId = String(input.fileId ?? "");
  if (!UUID.test(fileId)) return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_open_doctor_file", { p_file: fileId });
  if (error || typeof data !== "string") {
    const key = error ? toDoctorError(error) : "unavailable";
    adminLog("admin.action", { outcome: key });
    return { ok: false, error: key };
  }
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, data);
  if (!url) return { ok: false, error: "unavailable" };
  adminLog("admin.action", { outcome: "ok" });
  return { ok: true, url };
}
