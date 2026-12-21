import { getFlags } from "@acurexpress/core";
import { directoryLogo, directoryLogoAllowed, LOGO_REFERENCE } from "@acurexpress/db/directory";

/**
 * C2b-3c (docs/specs/clinic-c2b3c-logo.md §5), S-UI1c (docs/specs/shop-logo-everywhere.md §3.2): the approved
 * logo of a listed clinic or shop. Only CLN-/SHP- references (shops only while the shop network is on); its own per-IP limit (429), 503 when the limiter is down; bytes from the private bucket
 * with the declared type, never a redirect to storage.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ reference: string }> },
): Promise<Response> {
  const { reference } = await params;
  if (!LOGO_REFERENCE.test(reference) || (reference.startsWith("SHP-") && !getFlags().shopNetwork))
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const allowed = await directoryLogoAllowed(request.headers);
  if (allowed === "error") return new Response(null, { status: 503 });
  if (!allowed) return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
  const logo = await directoryLogo(reference);
  if (!logo) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(logo.bytes, {
    status: 200,
    headers: {
      "Content-Type": logo.mime,
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=300",
    },
  });
}
