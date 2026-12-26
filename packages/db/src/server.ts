import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { authCookieOptions, withSessionMaxAge } from "./cookies";
import type { Database } from "./database.types";
import { getSupabasePublicEnv } from "./env";
import { currentRequestId } from "./request-id";
import { timedFetch } from "./timing";

/**
 * Server Supabase client bound to the signed-in user's cookies, so RLS applies.
 * - Session cookies: httpOnly, secure when deployed, sameSite lax, 30 days (docs/specs/auth.md G8).
 * - PKCE flow (forced by @supabase/ssr): used for verifyOtp, Google start/link, the callback,
 *   getUser() and the user's own database calls.
 * Never use the service role for a user's own request (docs/SUPABASE.md §8 rule 9).
 *
 * One client per request: every call in a request shares it (keyed on the request's own cookie store,
 * which is dropped with the request), so the session is parsed once and at most one token refresh can
 * run; two clients refreshing at once would race on the single-use refresh token. If the cookie store
 * is ever a different object, the lookup simply misses and a new client is made, as before.
 */
const perRequest = new WeakMap<object, ReturnType<typeof buildClient>>();

export async function createClient() {
  const cookieStore = await cookies();
  const existing = perRequest.get(cookieStore);
  if (existing) return existing;
  const client = buildClient(cookieStore, await currentRequestId());
  perRequest.set(cookieStore, client);
  return client;
}

function buildClient(cookieStore: Awaited<ReturnType<typeof cookies>>, requestId: string) {
  const { url, anonKey } = getSupabasePublicEnv();
  return createServerClient<Database>(url, anonKey, {
    // T2-10: lets write_audit match audit rows to this request's log lines.
    global: { headers: { "x-request-id": requestId }, fetch: timedFetch(requestId) },
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, withSessionMaxAge(options)),
          );
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes
          // the session instead, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * S-UI1c (docs/specs/shop-logo-everywhere.md §3.3): the signed-in user's client for image routes. Reads the
 * session cookies but never writes them, so many images loading at once can never rotate the refresh token in
 * parallel; an expired session simply fails (the page proxy refreshes it on the next page load).
 */
export async function createReadOnlyClient() {
  const { url, anonKey } = getSupabasePublicEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(url, anonKey, {
    cookieOptions: authCookieOptions(),
    global: { fetch: timedFetch(undefined) },
    auth: { autoRefreshToken: false },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {
        // Read-only on purpose (see above).
      },
    },
  });
}

/**
 * Cookie-less client used ONLY to send one-time codes (sendPhoneOtp, sendEmailOtp,
 * sendStepUpEmailOtp). It never stores a session or a PKCE verifier, so a code send can never
 * overwrite the Google sign-in verifier cookie (R2-M1).
 */
export function createOtpSenderClient(requestId?: string) {
  const { url, anonKey } = getSupabasePublicEnv();
  return createSupabaseClient<Database>(url, anonKey, {
    ...(requestId ? { global: { headers: { "x-request-id": requestId } } } : {}),
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
