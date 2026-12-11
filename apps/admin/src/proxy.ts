import { NextResponse, type NextRequest } from "next/server";
import { updateSessionWithClaims } from "@acurexpress/db/middleware";
import {
  applyPrivateHeaders,
  buildCsp,
  buildRequestHeaders,
  createNonce,
  finalizeResponse,
} from "@acurexpress/db/security";

/**
 * The admin request pipeline (docs/specs/admin-foundation.md §9.3, §9.7):
 *   1. session refresh (getClaims);
 *   2. a signed-out document GET to a staff page goes to /login (the page gate decides the rest);
 *   3. EVERY response gets the private headers: nonce CSP with frame-ancestors 'none', no-store,
 *      noindex. Turnstile is allowed only on /login and /reverify; Google never.
 * Authorisation is never decided here: each page and each database function checks again.
 */

/** Route classes: public pages need no session; everything else is a staff page. */
export const ADMIN_PUBLIC_PATHS = ["/login", "/robots.txt"] as const;
export const ADMIN_TURNSTILE_PATHS = ["/login", "/reverify"] as const;

export function isPublicPath(path: string): boolean {
  return (ADMIN_PUBLIC_PATHS as readonly string[]).includes(path) || path.startsWith("/auth/");
}

function isDocumentGet(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  const h = request.headers;
  return !h.has("next-action") && !h.has("next-router-prefetch") && h.get("purpose") !== "prefetch";
}

/**
 * Pages that load Google Maps: the L1 pin editor (/listings) and, since L2, an application page
 * (/queues/<type>/<id>: the partner's map pin). docs/specs/listing-l2-partner-pins.md §8.
 */
export function isMapPath(path: string): boolean {
  return (
    path === "/listings" ||
    path.startsWith("/listings/") ||
    /^\/queues\/[a-z]+\/[0-9a-f-]{36}\/?$/i.test(path)
  );
}

export function adminCsp(path: string, nonce: string): string {
  return buildCsp({
    level: "private",
    nonce,
    turnstile: (ADMIN_TURNSTILE_PATHS as readonly string[]).includes(path),
    google: false,
    maps: isMapPath(path),
  });
}

export default async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const base = NextResponse.next();
  const { session } = await updateSessionWithClaims(request, base);
  const nonce = createNonce();

  if (
    !isPublicPath(path) &&
    isDocumentGet(request) &&
    (session === "none" || session === "invalid")
  ) {
    return applyPrivateHeaders(NextResponse.redirect(new URL("/login", request.url), 307), {
      csp: adminCsp(path, nonce),
    });
  }

  const requestHeaders = buildRequestHeaders(request, { requestId: crypto.randomUUID(), nonce });
  const response = finalizeResponse(request, base, requestHeaders);
  return applyPrivateHeaders(response, { csp: adminCsp(path, nonce) });
}

export const config = {
  // Skip Next internals, API routes and files with an extension.
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
