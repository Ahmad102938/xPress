"use server";

import {
  detectFileType,
  shopFileFinalizeInput,
  shopFileIdInput,
  shopFileStartInput,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import {
  PARTNER_DOCUMENTS_BUCKET,
  createPartnerUploadUrl,
  readFileHead,
} from "@acurexpress/db/storage";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";
import { fromDbError, type ShopActionResult } from "./result";

/**
 * Shop file uploads (docs/specs/shop-partner-p1.md §8.3, §14.4), reusing the T4 flow: start (the database
 * records a pending file and its path), a signed upload link, the browser uploads straight to Storage,
 * then finalise (the database checks the stored object's type and size). The 16-byte type check after
 * finalising is UX feedback; a failure discards the file. No file bytes pass through here.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message?: string; details?: string } | null;
}>;

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  return { supabase, ...(await (supabase.rpc as unknown as Rpc)(fn, args)) };
}

export async function startShopFile(
  input: unknown,
): Promise<ShopActionResult<{ fileId: string; path: string; token: string }>> {
  const parsed = shopFileStartInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_file" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const v = parsed.data;
  const { supabase, data, error } = await rpc("start_shop_file", {
    p_partner: v.shopId,
    p_purpose: v.purpose,
    p_mime: v.mime,
    p_size: v.size,
  });
  if (error || !data) {
    const result = fromDbError(error);
    partnerLog("partner.shop_file", { outcome: result.error });
    return result;
  }
  const started = data as { id: string; storage_path: string };
  const link = await createPartnerUploadUrl(supabase, started.storage_path);
  if (!link) {
    partnerLog("partner.shop_file", { outcome: "unavailable" });
    return { ok: false, error: "unavailable" };
  }
  partnerLog("partner.shop_file", { outcome: "ok" });
  return { ok: true, fileId: started.id, path: started.storage_path, token: link.token };
}

export async function finalizeShopFile(input: unknown): Promise<ShopActionResult> {
  const parsed = shopFileFinalizeInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { fileId, mime } = parsed.data;
  const { supabase, error } = await rpc("finalize_shop_file", { p_id: fileId });
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.shop_file", { outcome: result.error });
    return result;
  }
  // UX check: the first bytes must look like the type. The path follows the database's fixed shape
  // <owner>/<file id>.<ext>, read through the owner's own storage policy; a wrong value just fails.
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg";
  const path = `${allowed.gate.user.id}/${fileId}.${ext}`;
  const head = await readFileHead(supabase, PARTNER_DOCUMENTS_BUCKET, path, 16);
  if (!head || detectFileType(head) !== mime) {
    await (supabase.rpc as unknown as Rpc)("discard_shop_file", { p_id: fileId });
    partnerLog("partner.shop_file", { outcome: "check_failed" });
    return { ok: false, error: "invalid_file" };
  }
  partnerLog("partner.shop_file", { outcome: "ok" });
  return { ok: true };
}

export async function discardShopFile(input: unknown): Promise<ShopActionResult> {
  const parsed = shopFileIdInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const { error } = await rpc("discard_shop_file", { p_id: parsed.data.fileId });
  if (error) {
    const result = fromDbError(error);
    partnerLog("partner.shop_file", { outcome: result.error });
    return result;
  }
  partnerLog("partner.shop_file", { outcome: "ok" });
  return { ok: true };
}
