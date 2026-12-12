import { directoryLogo, directoryLogoAllowed } from "@acurexpress/db/directory";

/**
 * C2b-3c (docs/specs/clinic-c2b3c-logo.md §5): the approved logo of a listed clinic. Only references of the
 * form CLN-XXXXXX; its own per-IP limit (429), 503 when the limiter is down; bytes from the private bucket
 * with the declared type, never a redirect to storage.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ reference: string }> },
): Promise<Response> {
  const { reference } = await params;
  if (!/^CLN-[A-Z2-9]{6}$/.test(reference)) return new Response(null, { status: 404 });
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
