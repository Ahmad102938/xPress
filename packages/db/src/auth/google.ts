import { createClient } from "../server";
import { toPublicAuthError } from "./errors";
import type { AuthFailure } from "./otp";
import { rememberMethod } from "./otp";
import { markRecentAuth, sessionIdFromToken } from "./recent-auth";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Starts Google sign-in with PKCE on the cookie client (the verifier cookie is set here) and returns
 * Google's URL for the browser to follow. `safeNext` must already be sanitised by the calling app;
 * the callback sanitises it again. `siteUrl` is the app's NEXT_PUBLIC_SITE_URL, never the Host header.
 */
export async function startGoogleSignIn(input: {
  siteUrl: string;
  safeNext: string;
}): Promise<{ ok: true; url: string } | AuthFailure> {
  const callback = new URL("/auth/callback", input.siteUrl);
  callback.searchParams.set("next", input.safeNext);
  const client = await createClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), skipBrowserRedirect: true },
  });
  if (error || !data.url) {
    return { ok: false, error: error ? toPublicAuthError(error, "oauth") : "unavailable" };
  }
  return { ok: true, url: data.url };
}

/**
 * Exchanges the Google PKCE code. For a sign-in (not `link`), remembers the method and issues the
 * recent sign-in proof for the new session. The caller runs its own gate with the returned client.
 */
export async function exchangeGoogleCode(input: {
  code: string;
  link: boolean;
}): Promise<{ ok: true; client: ServerClient } | AuthFailure> {
  const client = await createClient();
  const { data, error } = await client.auth.exchangeCodeForSession(input.code);
  if (error)
    return { ok: false, error: toPublicAuthError(error, input.link ? "profile" : "oauth") };
  if (!input.link) {
    await rememberMethod("google");
    // A real Google sign-in (not link mode): issue the recent sign-in proof for this new session.
    await markRecentAuth(client, sessionIdFromToken(data.session?.access_token));
  }
  return { ok: true, client };
}
