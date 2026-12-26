import { createReadOnlyClient } from "@acurexpress/db/server";
import { logoNotFound } from "@acurexpress/db/storage";
import { shopLogoResponse } from "@/features/shops/logo-response";
import { SHOP_PAGE_SIZE } from "@/features/shops/data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHOP_REF = /^SHP-[A-Z0-9]{4,12}$/;

/**
 * The approved logo of the shop an application became, for the applications queue (by application id; the
 * queue rows carry no shop id). Staff session only, every step checked by the database: admin_listing_status
 * (the listing reference), admin_shop_list (the shop record) and admin_shop_logo. Only approved shop rows
 * ask for it. Never cached; anything else is a bare 404 and the row keeps its letter tile.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return logoNotFound();
  try {
    const supabase = await createReadOnlyClient();
    const rpc = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: unknown }>;
    const status = await rpc.call(supabase, "admin_listing_status", { p_application: id });
    const reference = (status.data as { reference?: unknown } | null)?.reference;
    if (status.error || typeof reference !== "string" || !SHOP_REF.test(reference))
      return logoNotFound();
    const list = await rpc.call(supabase, "admin_shop_list", {
      p_view: "all",
      p_limit: SHOP_PAGE_SIZE,
      p_search: reference,
    });
    const rows = (list.data as { rows?: { id?: unknown; reference?: unknown }[] } | null)?.rows;
    const shopId = rows?.find((row) => row.reference === reference)?.id;
    if (list.error || typeof shopId !== "string" || !UUID.test(shopId)) return logoNotFound();
    return await shopLogoResponse(supabase, shopId);
  } catch {
    return logoNotFound();
  }
}
