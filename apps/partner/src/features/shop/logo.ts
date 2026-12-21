import "server-only";
import { cache } from "react";
import { createClient } from "@acurexpress/db/server";

export interface ShopLogoPreviews {
  current: string | null;
  pending: string | null;
}

type Entry = { file_id?: unknown } | null | undefined;

const version = (entry: Entry) =>
  entry && typeof entry.file_id === "string" ? entry.file_id.slice(0, 8) : null;

const loadFiles = cache(
  async (type: "shop" | "clinic", id: string): Promise<Record<string, Entry> | null> => {
    try {
      const supabase = await createClient();
      const { data, error } =
        type === "shop"
          ? await supabase.rpc("my_shop_logo_files", { p_partner: id })
          : await supabase.rpc("my_clinic_logo_files", { p_workspace: id });
      return error || !data || typeof data !== "object" ? null : (data as Record<string, Entry>);
    } catch {
      return null;
    }
  },
);

/**
 * S-UI1b/S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): the shop's current and pending logo as URLs of the
 * partner logo route (same origin, versioned by file id, so the CSP needs nothing extra and nothing expires).
 * Null when there is none, or the caller may not read it. Cached per request; never "use cache" (cookies).
 */
export async function loadShopLogoPreviews(shopId: string): Promise<ShopLogoPreviews> {
  const files = await loadFiles("shop", shopId);
  const current = version(files?.current);
  const pending = version(files?.pending);
  return {
    current: current ? `/api/logo/shop/${shopId}?v=${current}` : null,
    pending: pending ? `/api/logo/shop/${shopId}?kind=pending&v=${pending}` : null,
  };
}

/** S-UI1c: the current logo URL of a shop or clinic workspace for its tile, or null. */
export async function loadWorkspaceLogoUrl(
  type: "shop" | "clinic",
  id: string,
): Promise<string | null> {
  const v = version((await loadFiles(type, id))?.current);
  return v ? `/api/logo/${type}/${id}?v=${v}` : null;
}
