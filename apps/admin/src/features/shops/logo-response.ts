import { downloadLogoImage, logoImageResponse, logoNotFound } from "@acurexpress/db/storage";

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: unknown }>;
type Client = { rpc: unknown } & Parameters<typeof downloadLogoImage>[0];

/**
 * A shop's current, HCQ-approved logo as an image response for staff (S-UI1c D-3). The staff session is the
 * only credential: admin_shop_logo refuses non-staff, a missing permission and (with MFA required) aal1.
 * Real PNG/JPEG bytes only, never cached (admin-foundation §9.7), never indexed; anything else is a bare 404.
 */
export async function shopLogoResponse(supabase: Client, shopId: string): Promise<Response> {
  const rpc = supabase.rpc as Rpc;
  const { data, error } = await rpc.call(supabase, "admin_shop_logo", { p_partner: shopId });
  if (error || !data || typeof data !== "object") return logoNotFound();
  const path = (data as { path?: unknown }).path;
  if (typeof path !== "string") return logoNotFound();
  const logo = await downloadLogoImage(supabase, path);
  if (!logo) return logoNotFound();
  const res = logoImageResponse(logo, "private, no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}
