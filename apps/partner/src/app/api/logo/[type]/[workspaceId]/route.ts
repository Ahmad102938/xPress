import { createReadOnlyClient } from "@acurexpress/db/server";
import { downloadLogoImage, logoImageResponse, logoNotFound } from "@acurexpress/db/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): the logo of one of the caller's own workspaces as bytes
 * (shop: current or ?kind=pending; clinic: current). The database function's not_found is the only access
 * check; the page gate (step-up, terms) is bypassed on purpose for an image. The caller's own session reads
 * the object (shop_files_read_own, clinic_logo_read_member); never the service role. URLs carry ?v=<file id>,
 * so a new logo is a new URL and the bytes can be cached privately for a day. Anything else: 404, no-store.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ type: string; workspaceId: string }> },
): Promise<Response> {
  const { type, workspaceId } = await params;
  const kind = new URL(request.url).searchParams.get("kind");
  if (
    (type !== "shop" && type !== "clinic") ||
    !UUID.test(workspaceId) ||
    (kind !== null && !(kind === "pending" && type === "shop"))
  )
    return logoNotFound();
  try {
    const supabase = await createReadOnlyClient();
    const { data, error } =
      type === "shop"
        ? await supabase.rpc("my_shop_logo_files", { p_partner: workspaceId })
        : await supabase.rpc("my_clinic_logo_files", { p_workspace: workspaceId });
    if (error || !data || typeof data !== "object") return logoNotFound();
    const entry = (data as Record<string, { path?: unknown } | null | undefined>)[
      kind === "pending" ? "pending" : "current"
    ];
    if (!entry || typeof entry.path !== "string") return logoNotFound();
    const logo = await downloadLogoImage(supabase, entry.path);
    return logo ? logoImageResponse(logo, "private, max-age=86400") : logoNotFound();
  } catch {
    return logoNotFound();
  }
}
