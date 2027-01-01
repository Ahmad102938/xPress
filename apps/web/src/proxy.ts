import { createHash } from "node:crypto";
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { updateSessionWithClaims, type SessionHint } from "@acurexpress/db/middleware";
import { videoConnectSources } from "@acurexpress/video/csp";
import { routing } from "@/i18n/routing";
import { EMERGENCY_BAR_SCRIPT } from "@/components/layout/inline-scripts";
import { buildCsp, createNonce } from "@/security/csp";
import {
  applyPrivateHeaders,
  applyPublicHeaders,
  buildRequestHeaders,
  finalizeResponse,
  isRedirect,
} from "@/security/rewrite";
import { isCallPath, isDirectoryPath, routeClass, stripLocalePrefix } from "@/security/route-class";

const intl = createMiddleware(routing);

// L1: directory pages carry a nonce CSP, but the shared public layout renders the emergency-bar script
// without the nonce (it stays prerendered), so that one script is allowed by its hash.
const EMERGENCY_BAR_HASH = createHash("sha256").update(EMERGENCY_BAR_SCRIPT).digest("base64");

/**
 * The request pipeline (docs/specs/signed-in-home.md, Technical Plan "Request flow"):
 *   1. Locale negotiation (next-intl), skipped for /auth/*. Its redirects are returned as they are.
 *   2. Session refresh with getClaims() only when a session cookie exists. The result is a routing
 *      hint: none | valid | invalid (sb-* cookies deleted) | unknown (cookies kept).
 *   3. Route class: public | private | home | auth.
 *   4. "/" with a valid (or unknown) session is rewritten to /{locale}/home; the URL stays "/".
 *      A direct /home request goes back to "/".
 *   5. Headers: private pages and the rewritten home get the nonce CSP, no-store and noindex;
 *      everything else gets the public-level CSP.
 * Authorisation is never decided here: every private page, action and route calls getUser().
 */
export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const cls = routeClass(pathname, routing.locales);
  const { locale: prefix, path } = stripLocalePrefix(pathname, routing.locales);

  // The internal signed-in home is only reachable through the "/" rewrite.
  if (path === "/home" || path === "/home/") {
    const target = new URL(prefix ? `/${prefix}` : "/", request.url);
    return applyPrivateHeaders(NextResponse.redirect(target, 307), {
      csp: buildCsp({ level: "public" }),
    });
  }

  const intlResponse = cls === "auth" ? NextResponse.next() : intl(request);
  const { session } = await updateSessionWithClaims(request, intlResponse);

  if (isRedirect(intlResponse)) {
    return cls === "private"
      ? applyPrivateHeaders(intlResponse, { csp: buildCsp({ level: "public" }) })
      : applyPublicHeaders(intlResponse, { csp: buildCsp({ level: "public" }) });
  }

  const signedInHome = cls === "home" && hasSessionHint(session);
  const isPrivate = cls === "private" || signedInHome;
  // L1: directory pages render per request with a nonce CSP that allows Google Maps.
  const directory = !isPrivate && isDirectoryPath(pathname, routing.locales);
  const nonce = isPrivate || directory ? createNonce() : undefined;
  const requestHeaders = buildRequestHeaders(request, {
    requestId: crypto.randomUUID(),
    ...(nonce ? { nonce } : {}),
  });

  const locale = prefix ?? routing.defaultLocale;
  const response = finalizeResponse(
    request,
    intlResponse,
    requestHeaders,
    signedInHome ? `/${locale}/home` : undefined,
  );

  return isPrivate
    ? applyPrivateHeaders(response, {
        // L2 §4.3: the signed-in Home also shows the shops map.
        csp: buildCsp({
          level: "private",
          maps: signedInHome,
          ...(isCallPath(pathname, routing.locales) ? { video: videoConnectSources() } : {}),
          ...(nonce ? { nonce } : {}),
        }),
      })
    : directory
      ? applyPublicHeaders(response, {
          csp: buildCsp({
            level: "private",
            maps: true,
            scriptHashes: [EMERGENCY_BAR_HASH],
            ...(nonce ? { nonce } : {}),
          }),
        })
      : applyPublicHeaders(response, {
          // L2 §4.3: the public Home shows the shops map (host allow-list at the public level).
          csp: buildCsp({ level: "public", maps: cls === "home" }),
        });
}

/** A cookie that verified, or one we could not check (outage): let the page decide with getUser(). */
function hasSessionHint(session: SessionHint): boolean {
  return session === "valid" || session === "unknown";
}

export const config = {
  // Skip Next internals, API routes and files with an extension (images, icons, etc.).
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
