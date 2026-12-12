"use server";

import { clinicLogoFileInput, clinicLogoStartInput, detectFileType } from "@acurexpress/core";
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
 * C2b-3c clinic logo upload (docs/specs/clinic-c2b3c-logo.md §5): start (signed upload link to the private
 * bucket), finalize (database checks + first-bytes signature check), discard. Membership and limits are
 * the database's.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string; details?: string } | null }>;

export async function startClinicLogo(
  input: unknown,
): Promise<ShopActionResult<{ fileId: string; path: string; token: string }>> {
  const parsed = clinicLogoStartInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_file" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)("start_clinic_logo", {
    p_workspace: parsed.data.workspaceId,
    p_mime: parsed.data.mime,
    p_size: parsed.data.size,
  });
  if (error || !data) {
    const result = fromDbError(error);
    partnerLog("partner.clinic_profile", { outcome: result.error });
    return result;
  }
  const started = data as { id: string; storage_path: string };
  const link = await createPartnerUploadUrl(supabase, started.storage_path);
  if (!link) return { ok: false, error: "unavailable" };
  partnerLog("partner.clinic_profile", { outcome: "ok" });
  return { ok: true, fileId: started.id, path: started.storage_path, token: link.token };
}

export async function finalizeClinicLogo(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicLogoFileInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { workspaceId, fileId, mime } = parsed.data;
  const supabase = await createClient();
  const rpc = (supabase.rpc as unknown as Rpc).bind(supabase);
  const { error } = await rpc("finalize_clinic_logo", { p_workspace: workspaceId, p_file: fileId });
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.clinic_profile", { outcome: result.error });
    return result;
  }
  // The first bytes must really be a JPEG or PNG (read through the uploader's own storage policy).
  const path = `${allowed.gate.user.id}/${fileId}.${mime === "image/png" ? "png" : "jpg"}`;
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, path, 16);
  if (!head || detectFileType(head) !== mime) {
    await rpc("discard_clinic_logo", { p_workspace: workspaceId, p_file: fileId });
    partnerLog("partner.clinic_profile", { outcome: "check_failed" });
    return { ok: false, error: "invalid_file" };
  }
  partnerLog("partner.clinic_profile", { outcome: "ok" });
  return { ok: true };
}
