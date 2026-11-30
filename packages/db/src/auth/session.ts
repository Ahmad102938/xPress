import { cookies } from "next/headers";
// Through the package entry, so a test mock of @acurexpress/db applies here too.
import { hasSupabaseEnv } from "../index";
import { createClient } from "../server";
import { METHOD_COOKIE } from "./method-cookie";
import { RECENT_COOKIE } from "./recent-auth";

/**
 * Ends the session on this device only (scope local) and deletes the cookies that belong to it:
 * the shared sign-in cookies plus the app's own (`extraCookies`). Returns false when Supabase
 * reported an error; the cookies are cleared either way.
 */
export async function endLocalSession(extraCookies: readonly string[] = []): Promise<boolean> {
  let ok = true;
  if (hasSupabaseEnv()) {
    const client = await createClient();
    const { error } = await client.auth.signOut({ scope: "local" });
    ok = !error;
  }
  await clearSessionCookies(extraCookies);
  return ok;
}

/** Deletes the sign-in cookies and the app's own session-bound cookies. */
export async function clearSessionCookies(extraCookies: readonly string[] = []): Promise<void> {
  const jar = await cookies();
  for (const name of [METHOD_COOKIE, RECENT_COOKIE, ...extraCookies]) jar.delete(name);
}
