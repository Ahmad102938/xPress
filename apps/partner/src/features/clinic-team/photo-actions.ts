"use server";

import { revalidatePath } from "next/cache";
import {
  clinicPhotoFileInput,
  clinicPhotoInput,
  clinicPhotoMoveInput,
  clinicPhotoStartInput,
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
import { JPEG_HEAD_BYTES, photoHeaderOk, readJpegHeader } from "./jpeg-header";

/**
 * C11 clinic photos (docs/specs/clinic-c11-tags-and-photos.md §6.2-§6.4): start (signed upload link to the
 * private bucket, after the content confirmation), finish (database checks, then the server's own byte check,
 * then the photo becomes visible), move and remove. Membership, slots and limits are the database's.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message?: string; details?: string; code?: string } | null;
}>;

const EVENT = "partner.clinic_profile" as const;

function done(): void {
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
}

export async function startClinicPhoto(
  input: unknown,
): Promise<ShopActionResult<{ fileId: string; path: string; token: string }>> {
  const parsed = clinicPhotoStartInput.safeParse(input);
  if (!parsed.success) {
    const confirmed = (input as { confirmed?: unknown } | null)?.confirmed;
    return { ok: false, error: confirmed === true ? "invalid_file" : "confirm_required" };
  }
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("start_clinic_photo", {
    p_workspace: parsed.data.workspaceId,
    p_size: parsed.data.size,
    p_confirmed: true,
  });
  if (error || !data) {
    const result = fromDbError(error);
    partnerLog(EVENT, { outcome: result.error });
    return result;
  }
  const started = data as { id: string; storage_path: string };
  const link = await createPartnerUploadUrl(supabase, started.storage_path);
  if (!link) return { ok: false, error: "unavailable" };
  partnerLog(EVENT, { outcome: "ok" });
  return { ok: true, fileId: started.id, path: started.storage_path, token: link.token };
}

/**
 * After the browser upload: the database confirms the object, then this server reads its first bytes (the
 * uploader's own storage policy) and requires a real JPEG, at most 4000 px a side, with no Exif segment. Only
 * then does add_clinic_photo make it visible. Any failure discards the file.
 */
export async function finishClinicPhoto(
  input: unknown,
): Promise<ShopActionResult<{ photoId: string }>> {
  const parsed = clinicPhotoFileInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { workspaceId, fileId } = parsed.data;
  const supabase = await createClient();
  const rpc = (supabase.rpc as unknown as Rpc).bind(supabase);
  const discard = () => rpc("discard_clinic_photo", { p_workspace: workspaceId, p_file: fileId });

  const finalized = await rpc("finalize_clinic_photo", {
    p_workspace: workspaceId,
    p_file: fileId,
  });
  if (finalized.error) {
    const result = fromDbError(finalized.error);
    partnerLog(EVENT, { outcome: result.error });
    return result;
  }
  const path = `${allowed.gate.user.id}/${fileId}.jpg`;
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, path, JPEG_HEAD_BYTES);
  if (!head || !photoHeaderOk(readJpegHeader(head))) {
    await discard();
    partnerLog(EVENT, { outcome: "check_failed" });
    return { ok: false, error: "invalid_file" };
  }
  const added = await rpc("add_clinic_photo", { p_workspace: workspaceId, p_file: fileId });
  if (added.error || typeof added.data !== "string") {
    const result = fromDbError(added.error);
    await discard();
    partnerLog(EVENT, { outcome: result.error });
    return result;
  }
  partnerLog(EVENT, { outcome: "ok" });
  done();
  return { ok: true, photoId: added.data };
}

async function photoCall(fn: string, args: Record<string, unknown>): Promise<ShopActionResult> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { error } = await (supabase.rpc as unknown as Rpc)(fn, args);
  if (error) {
    const result = fromDbError(error);
    partnerLog(EVENT, { outcome: result.error });
    return result;
  }
  partnerLog(EVENT, { outcome: "ok" });
  done();
  return { ok: true };
}

export async function removeClinicPhoto(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicPhotoInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  return photoCall("remove_clinic_photo", {
    p_workspace: parsed.data.workspaceId,
    p_photo: parsed.data.photoId,
  });
}

export async function moveClinicPhoto(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicPhotoMoveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  return photoCall("move_clinic_photo", {
    p_workspace: parsed.data.workspaceId,
    p_photo: parsed.data.photoId,
    p_direction: parsed.data.direction,
  });
}
