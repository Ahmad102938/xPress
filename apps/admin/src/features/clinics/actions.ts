"use server";

import { revalidatePath } from "next/cache";
import { withOneRetry } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { PARTNER_DOCUMENTS_BUCKET, createSignedFileUrl } from "@acurexpress/db/storage";
import { adminLog } from "@/lib/log";
import { toClinicError, type ClinicErrorKey } from "./data";

/** C2b-2 staff decisions on clinics (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md §3). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: true } | { ok: false; error: ClinicErrorKey };

function fail(error: ClinicErrorKey): Result {
  adminLog("admin.action", { outcome: error });
  return { ok: false, error };
}

export async function decideClinicChange(input: {
  clinicId: string;
  requestId: string;
  decision: string;
  reason?: string;
}): Promise<Result> {
  const requestId = String(input.requestId ?? "");
  const decision = String(input.decision ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(requestId) || !UUID.test(String(input.clinicId ?? "")) || reason.length > 500)
    return fail("invalid_input");
  if (decision !== "approve" && decision !== "reject") return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_clinic_change", {
    p_id: requestId,
    p_decision: decision,
    p_reason: reason,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${input.clinicId}`);
  return { ok: true };
}

export async function verifyClinicLicence(input: { clinicId: string }): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  if (!UUID.test(clinicId)) return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_verify_clinic_licence", { p_partner: clinicId });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C2b-3b: approve a clinic profile in review, or ask for changes with a reason. */
export async function decideClinicProfile(input: {
  clinicId: string;
  decision: string;
  reason?: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const decision = String(input.decision ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(clinicId) ||
    (decision !== "approve" && decision !== "changes") ||
    reason.length > 500
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_clinic_profile", {
    p_partner: clinicId,
    p_decision: decision,
    p_reason: reason,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C10b: propose an active clinic admin as the clinic's owner, with a reason. */
export async function proposeClinicOwner(input: {
  clinicId: string;
  userId: string;
  oldOwnerStays: boolean;
  reason?: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const userId = String(input.userId ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(clinicId) ||
    !UUID.test(userId) ||
    typeof input.oldOwnerStays !== "boolean" ||
    reason.length > 500
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_propose_clinic_owner", {
    p_partner: clinicId,
    p_user: userId,
    p_old_owner_stays: input.oldOwnerStays,
    p_reason: reason,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C10b: withdraw an open ownership proposal, with a reason. */
export async function withdrawClinicOwner(input: {
  clinicId: string;
  transferId: string;
  reason?: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const transferId = String(input.transferId ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(clinicId) || !UUID.test(transferId) || reason.length > 500)
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_withdraw_clinic_owner", {
    p_id: transferId,
    p_reason: reason,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C10a: pause, resume, close or reopen a clinic with a reason (rules in admin_clinic_lifecycle). */
export async function setClinicLifecycle(input: {
  clinicId: string;
  action: string;
  reason?: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const action = String(input.action ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(clinicId) ||
    !["pause", "resume", "close", "reopen"].includes(action) ||
    reason.length > 500
  )
    return fail("invalid_input");
  const supabase = await createClient();
  // BP0a B5: one retry after a lost lock race (pause and close lock the clinic and its doctors).
  const { error } = await withOneRetry(() =>
    supabase.rpc("admin_clinic_lifecycle", {
      p_partner: clinicId,
      p_action: action,
      p_reason: reason,
    }),
  );
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C2b-3c: an audited open of a clinic logo request's image; a 60-second link for a new tab. */
export async function openClinicLogo(input: {
  requestId: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: ClinicErrorKey }> {
  const requestId = String(input.requestId ?? "");
  if (!UUID.test(requestId)) return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_open_clinic_logo", { p_request: requestId });
  if (error || typeof data !== "string") {
    adminLog("admin.action", { outcome: error ? toClinicError(error) : "unavailable" });
    return { ok: false, error: error ? toClinicError(error) : "unavailable" };
  }
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, data);
  if (!url) return { ok: false, error: "unavailable" };
  adminLog("admin.action", { outcome: "ok" });
  return { ok: true, url };
}

/** C11 §6.2 (Q1 b): an audited open of one clinic photo; a 60-second link for a new tab. */
export async function openClinicPhoto(input: {
  photoId: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: ClinicErrorKey }> {
  const photoId = String(input.photoId ?? "");
  if (!UUID.test(photoId)) return { ok: false, error: "invalid_input" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_open_clinic_photo", { p_photo: photoId });
  if (error || typeof data !== "string") {
    adminLog("admin.action", { outcome: error ? toClinicError(error) : "unavailable" });
    return { ok: false, error: error ? toClinicError(error) : "unavailable" };
  }
  const url = await createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, data);
  if (!url) return { ok: false, error: "unavailable" };
  adminLog("admin.action", { outcome: "ok" });
  return { ok: true, url };
}

/** C11 §6.6: mark the listed photos of one clinic as looked at (clears its staff alert). */
export async function markClinicPhotosReviewed(input: {
  clinicId: string;
  photoIds: string[];
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const ids = Array.isArray(input.photoIds) ? input.photoIds.map(String) : [];
  if (!UUID.test(clinicId) || ids.length < 1 || ids.length > 50 || !ids.every((x) => UUID.test(x)))
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_mark_clinic_photos_reviewed", {
    p_partner: clinicId,
    p_ids: ids,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C11 §6.2: hide a photo with a reason the clinic sees; with `deleteBytes` its file is also purged. */
export async function hideClinicPhoto(input: {
  clinicId: string;
  photoId: string;
  reason: string;
  deleteBytes: boolean;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const photoId = String(input.photoId ?? "");
  const reason = String(input.reason ?? "").trim();
  if (!UUID.test(clinicId) || !UUID.test(photoId) || reason.length > 500)
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_hide_clinic_photo", {
    p_photo: photoId,
    p_reason: reason,
    p_delete: input.deleteBytes === true,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C11 §6.2: show a hidden photo again (not once it is marked for deletion). */
export async function unhideClinicPhoto(input: {
  clinicId: string;
  photoId: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const photoId = String(input.photoId ?? "");
  if (!UUID.test(clinicId) || !UUID.test(photoId)) return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_unhide_clinic_photo", { p_photo: photoId });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}

/** C11 §5.5: remove one of the clinic's own tags (by its exact text) with a reason the clinic sees. */
export async function removeClinicCustomTag(input: {
  clinicId: string;
  group: string;
  tag: string;
  reason: string;
}): Promise<Result> {
  const clinicId = String(input.clinicId ?? "");
  const group = String(input.group ?? "");
  const tag = String(input.tag ?? "");
  const reason = String(input.reason ?? "").trim();
  if (
    !UUID.test(clinicId) ||
    (group !== "facilities" && group !== "accessibility") ||
    tag.length < 1 ||
    tag.length > 60 ||
    reason.length > 500
  )
    return fail("invalid_input");
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_remove_clinic_custom_tag", {
    p_partner: clinicId,
    p_group: group,
    p_tag: tag,
    p_reason: reason,
  });
  if (error) return fail(toClinicError(error));
  adminLog("admin.action", { outcome: "ok" });
  revalidatePath(`/clinics/${clinicId}`);
  return { ok: true };
}
