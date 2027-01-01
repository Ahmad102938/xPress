import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { allowedGroupsFor, pageGroupForPath, resolvePartnerDestination } from "@acurexpress/core";
import { proxyRpc, updateSessionWithClaims } from "@acurexpress/db/middleware";
import {
  applyPrivateHeaders,
  applyPublicHeaders,
  buildCsp,
  buildRequestHeaders,
  createNonce,
  finalizeResponse,
  isRedirect,
  routeClass,
  stripLocalePrefix,
} from "@acurexpress/db/security";
import { videoConnectSources } from "@acurexpress/video/csp";
import { toGateInput, type MyPartnerState } from "@/features/gate/state";
import { routing } from "@/i18n/routing";

const intl = createMiddleware(routing);

/** Signed-in-only paths, without the locale prefix (docs/specs/partner-t5-screens.md §5). */
export const PARTNER_PRIVATE_PREFIXES = [
  "/signup/finish",
  "/onboarding",
  "/dashboard",
  // The partner portal (docs/specs/partner-portal-seed1.md §7.1): no page group, so the proxy only
  // checks the session and sets private headers; the page guard decides access.
  "/w",
  "/workspaces",
] as const;

/** Server actions and prefetches never run the gate here (§4 "Where the gate runs"). */
function isDocumentGet(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  const h = request.headers;
  return !h.has("next-action") && !h.has("next-router-prefetch") && h.get("purpose") !== "prefetch";
}

/**
 * The partner request pipeline:
 *   1. locale (next-intl), skipped for /auth/*;
 *   2. session refresh (getClaims);
 *   3. route class from the partner prefixes;
 *   4. for a private GET document only: the gate (my_partner_state) and a redirect to the user's
 *      destination when this page isn't allowed. An unavailable gate lets the request through: the
 *      page checks again and shows its error state. Authorisation is never decided here alone;
 *   5. headers: private pages get the nonce CSP, private no-store and noindex; others the public CSP.
 */
export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const cls = routeClass(pathname, routing.locales, PARTNER_PRIVATE_PREFIXES);
  const { locale: prefix, path } = stripLocalePrefix(pathname, routing.locales);

  const intlResponse = cls === "auth" ? NextResponse.next() : intl(request);
  const { session } = await updateSessionWithClaims(request, intlResponse);

  if (isRedirect(intlResponse)) {
    return cls === "private"
      ? applyPrivateHeaders(intlResponse, { csp: buildCsp({ level: "public" }) })
      : applyPublicHeaders(intlResponse, { csp: buildCsp({ level: "public" }) });
  }

  if (cls === "private" && isDocumentGet(request)) {
    const group = pageGroupForPath(path);
    const localePath = (href: string) => (prefix ? `/${prefix}${href === "/" ? "" : href}` : href);
    if (session === "none" || session === "invalid") {
      const target = new URL(localePath(`/login?next=${encodeURIComponent(path)}`), request.url);
      return applyPrivateHeaders(NextResponse.redirect(target, 307), {
        csp: buildCsp({ level: "public" }),
      });
    }
    // Only grouped paths are gated here; the portal's page guard reads the state itself.
    const result = group ? await proxyRpc<MyPartnerState>(request, "my_partner_state") : null;
    if (result?.ok && group) {
      let input = toGateInput(result.data);
      if (!allowedGroupsFor(input).includes(group)) {
        // C2a: only when the partner state alone would redirect, ask whether the user is on a clinic team.
        const team = await proxyRpc<{ has_team?: boolean }>(request, "my_team_state");
        if (team.ok) input = { ...input, teamMember: team.data?.has_team === true };
      }
      if (!allowedGroupsFor(input).includes(group)) {
        const target = new URL(localePath(resolvePartnerDestination(input, path)), request.url);
        return applyPrivateHeaders(NextResponse.redirect(target, 307), {
          csp: buildCsp({ level: "public" }),
        });
      }
    }
  }

  const isPrivate = cls === "private";
  const nonce = isPrivate ? createNonce() : undefined;
  const requestHeaders = buildRequestHeaders(request, {
    requestId: crypto.randomUUID(),
    ...(nonce ? { nonce } : {}),
  });
  const response = finalizeResponse(request, intlResponse, requestHeaders);
  return isPrivate
    ? applyPrivateHeaders(response, {
        csp: buildCsp({
          level: "private",
          maps: isPartnerMapPath(path),
          storageImages: isLogoPreviewPath(path),
          ...(isCallPath(path) ? { video: videoConnectSources() } : {}),
          ...(nonce ? { nonce } : {}),
        }),
      })
    : applyPublicHeaders(response, { csp: buildCsp({ level: "public" }) });
}

/**
 * L2 (docs/specs/listing-l2-partner-pins.md §8): pages that show a Google map: registration (pin step and
 * status page) and a real shop's profile (location change). Path without the locale prefix.
 */
/** C2b-3c: the clinic profile previews logo uploads through 60 s signed storage links. */
/**
 * The one page that shows 60 s signed logo previews from Supabase storage (C2b-3c clinic profile). Shop logos
 * load from the same-origin /api/logo route (S-UI1c), so every other private page keeps storage images out.
 */
export function isLogoPreviewPath(path: string): boolean {
  return /^\/w\/[^/]+\/clinic\/profile\/?$/.test(path);
}

export function isPartnerMapPath(path: string): boolean {
  return (
    path === "/onboarding" ||
    path.startsWith("/onboarding/") ||
    /^\/w\/[^/]+\/(shop|clinic)\/profile\/?$/.test(path)
  );
}

/** VID1: the doctor's call page, the only page that may use the camera and reach the video provider. */
export function isCallPath(path: string): boolean {
  return /^\/w\/[^/]+\/doctor\/consultations\/online\/[^/]+\/?$/.test(path);
}

export const config = {
  // Skip Next internals, API routes and files with an extension.
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
