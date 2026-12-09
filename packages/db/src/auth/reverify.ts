import type { AuthSite } from "@acurexpress/core";
import type { createClient } from "../server";
import { revokeSessionByToken } from "../session";
import { toPublicAuthError } from "./errors";
import { within } from "./limiter";
import { sendSignInCode, type AuthFailure, type CodeChannel, type SendCodeResult } from "./otp";
import { siteLimiterKey } from "./rate-limit";
import { markRecentAuth, sessionIdFromToken } from "./recent-auth";
import { clearSessionCookies } from "./session";

/**
 * Re-verify: a code to the signed-in account's OWN phone or email, used before sensitive actions
 * (docs/specs/signed-in-home.md Part C; shared per docs/specs/partner-t2-shared-auth.md T2-13).
 * The caller has already checked that the user is signed in and picked one of their own contacts.
 */

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export async function sendReverifyCode(input: {
  site: AuthSite;
  userId: string;
  channel: CodeChannel;
  destination: string;
  captchaToken?: string | undefined;
}): Promise<SendCodeResult> {
  const allowed = await within([
    { limit: "reverifyPerUser", key: siteLimiterKey(input.site, "reverifyPerUser", input.userId) },
  ]);
  if (allowed === "error") return { ok: false, error: "unavailable" };
  if (!allowed) return { ok: false, error: "rate_limited" };
  return sendSignInCode({
    site: input.site,
    method: input.channel,
    destination: input.destination,
    captchaToken: input.captchaToken,
    shouldCreateUser: false,
  });
}

/**
 * Checks the re-verify code. The new session must belong to the same user (else sign out and fail
 * closed with "mismatch"); the session it replaced is revoked; the recent sign-in proof is issued
 * for the new one. Returns the new and the replaced session ids. `extraCookies` are the app's own session cookies, cleared on a mismatch.
 */
export async function verifyReverifyCode(input: {
  site: AuthSite;
  client: ServerClient;
  userId: string;
  channel: CodeChannel;
  destination: string;
  code: string;
  extraCookies?: readonly string[];
}): Promise<
  { ok: true; sessionId: string | null; previousSessionId: string | null } | AuthFailure
> {
  const allowed = await within([
    {
      limit: "verifyPerDestination",
      key: siteLimiterKey(input.site, "verifyPerDestination", input.destination),
    },
  ]);
  if (allowed === "error") return { ok: false, error: "unavailable" };
  if (!allowed) return { ok: false, error: "too_many_attempts" };

  // The replaced session's token, used only to revoke that session afterwards.
  const { data: before } = await input.client.auth.getSession();
  const oldToken = before.session?.access_token;

  const { data, error } =
    input.channel === "phone"
      ? await input.client.auth.verifyOtp({
          phone: input.destination,
          token: input.code,
          type: "sms",
        })
      : await input.client.auth.verifyOtp({
          email: input.destination,
          token: input.code,
          type: "email",
        });
  if (error || !data.session || !data.user) {
    return { ok: false, error: error ? toPublicAuthError(error, "verify") : "invalid_or_expired" };
  }
  if (data.user.id !== input.userId) {
    await input.client.auth.signOut({ scope: "local" });
    await clearSessionCookies(input.extraCookies);
    return { ok: false, error: "mismatch" };
  }
  if (oldToken && oldToken !== data.session.access_token) await revokeSessionByToken(oldToken);
  const sessionId = sessionIdFromToken(data.session.access_token);
  await markRecentAuth(input.client, sessionId);
  // The admin site registers the new session as a staff session, chained to the replaced one
  // (docs/specs/admin-foundation.md §9.2). Other sites ignore these ids.
  return { ok: true, sessionId, previousSessionId: sessionIdFromToken(oldToken) };
}
