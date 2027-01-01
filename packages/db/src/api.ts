import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getSupabasePublicEnv } from "./env";
import { createClient } from "./server";
import { timedFetch } from "./timing";

/**
 * Who is calling an /api/v1 route (docs/specs/payments-and-mobile-rules.md): the mobile app sends its access token as
 * `Authorization: Bearer`, the websites send their session cookie. Either way the client acts as that person, so RLS and
 * auth.uid() apply. A Bearer header always wins: a request never falls back from a bad token to a cookie.
 * This only builds the client. The caller must still check the person with `supabase.auth.getUser(token)`.
 */
export type ApiClient = Awaited<ReturnType<typeof createClient>>;

/** The token of a Bearer header; "" for a header that is present but unusable; null without a header. */
export function bearerToken(headers: Pick<Headers, "get">): string | null {
  const header = headers.get("authorization");
  if (header === null) return null;
  return /^Bearer ([A-Za-z0-9._~+/=-]{1,8192})$/i.exec(header.trim())?.[1] ?? "";
}

export async function apiClient(
  request: Request,
): Promise<{ supabase: ApiClient; token: string | undefined; cookie: boolean }> {
  const token = bearerToken(request.headers);
  if (token === null) return { supabase: await createClient(), token: undefined, cookie: true };
  const { url, anonKey } = getSupabasePublicEnv();
  const supabase = createSupabaseClient<Database>(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` }, fetch: timedFetch(undefined) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { supabase, token, cookie: false };
}
