import { createReadOnlyClient } from "@acurexpress/db/server";
import { downloadLogoImage, logoImageResponse, logoNotFound } from "@acurexpress/db/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * S-UI1c (docs/specs/shop-logo-everywhere.md §3.4, D-3): a shop's current, HCQ-approved logo shown inline to
 * staff. The staff session is the only credential: admin_shop_logo refuses non-staff, a missing permission and
 * (with MFA required) an aal1 session, and the storage policy shop_logo_read_staff allows only that object.
 * Real PNG/JPEG bytes only (magic bytes), never cached (admin-foundation §9.7), never indexed. Pending logos
 * and every other file stay behind the audited "Open". Anything else: a bare 404.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return logoNotFound();
  try {
    const supabase = await createReadOnlyClient();
    const { data, error } = await supabase.rpc("admin_shop_logo", { p_partner: id });
    if (error || !data || typeof data !== "object") return logoNotFound();
    const path = (data as { path?: unknown }).path;
    if (typeof path !== "string") return logoNotFound();
    const logo = await downloadLogoImage(supabase, path);
    if (!logo) return logoNotFound();
    const res = logoImageResponse(logo, "private, no-store");
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  } catch {
    return logoNotFound();
  }
}
