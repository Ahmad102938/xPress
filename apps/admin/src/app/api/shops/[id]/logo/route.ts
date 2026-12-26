import { createReadOnlyClient } from "@acurexpress/db/server";
import { logoNotFound } from "@acurexpress/db/storage";
import { shopLogoResponse } from "@/features/shops/logo-response";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * S-UI1c (docs/specs/shop-logo-everywhere.md §3.4, D-3): a shop's current, HCQ-approved logo shown inline to
 * staff (see shopLogoResponse). Pending logos and every other file stay behind the audited "Open".
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return logoNotFound();
  try {
    return await shopLogoResponse(await createReadOnlyClient(), id);
  } catch {
    return logoNotFound();
  }
}
