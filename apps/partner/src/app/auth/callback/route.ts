import { NextResponse, type NextRequest } from "next/server";
import { exchangeGoogleCode } from "@acurexpress/db/auth";
import { hasSupabaseEnv } from "@acurexpress/db";
import { postSignInPath } from "@/features/gate/continue";
import { partnerLog } from "@/lib/log";
import { siteUrl } from "@/lib/site-url";

/**
 * Google sign-in callback for the partner site: exchange the PKCE code (shared), then run the gate.
 * A Google session clears its own 90-day step-up. Redirects are built from NEXT_PUBLIC_SITE_URL.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const to = (path: string) => NextResponse.redirect(new URL(path, siteUrl()), { status: 303 });
  const code = params.get("code");
  if (params.get("error") || !code || !hasSupabaseEnv()) {
    partnerLog("auth.oauth_callback", {
      method: "google",
      outcome: params.get("error") === "access_denied" ? "cancelled" : "unavailable",
    });
    return to("/login");
  }
  const exchanged = await exchangeGoogleCode({ code, link: false });
  if (!exchanged.ok) {
    partnerLog("auth.oauth_callback", { method: "google", outcome: exchanged.error });
    return to("/login");
  }
  await exchanged.client.rpc("complete_step_up");
  partnerLog("auth.oauth_callback", { method: "google", outcome: "ok" });
  return to(await postSignInPath(params.get("next")));
}
