import { cookies, headers } from "next/headers";
import {
  isSilentSendSuccess,
  type AuthErrorKey,
  type AuthMethodId,
  type AuthSite,
} from "@acurexpress/core";
import { currentRequestId } from "../request-id";
import { createClient, createOtpSenderClient } from "../server";
import { isProviderLimited, toPublicAuthError } from "./errors";
import { within, resetLimit } from "./limiter";
import { methodCookie } from "./method-cookie";
import { clientIp, limiterKey, siteBudgetKey } from "./rate-limit";
import { markRecentAuth, sessionIdFromToken } from "./recent-auth";
import { attestEmailStepUp } from "./step-up";

/**
 * Code sign-in shared by every site (docs/specs/partner-t2-shared-auth.md §6.2). Plain server
 * functions, never "use server": each app wraps them in its own server actions, which log and
 * redirect. Results never tell an existing account from a new one.
 */

export type CodeChannel = "phone" | "email";
export type AuthFailure = { ok: false; error: AuthErrorKey; providerLimited?: boolean };
export type SendCodeResult = { ok: true } | AuthFailure;
type ServerClient = Awaited<ReturnType<typeof createClient>>;
export type VerifyCodeResult =
  { ok: true; client: ServerClient; userId: string; sessionId: string | null } | AuthFailure;

/** Remembers which method the latest sign-in used, for the consent source. */
export async function rememberMethod(method: AuthMethodId): Promise<void> {
  const cookie = methodCookie(method);
  (await cookies()).set(cookie.name, cookie.value, cookie.options);
}

/**
 * Sends a sign-in code. Limits, in order: per IP, per destination, resend cooldown, the site's
 * hourly budget. A new code restarts the destination's verify counter.
 */
export async function sendSignInCode(input: {
  site: AuthSite;
  method: CodeChannel;
  destination: string;
  captchaToken?: string | undefined;
  shouldCreateUser: boolean;
}): Promise<SendCodeResult> {
  const ip = clientIp(await headers());
  const allowed = await within([
    { limit: "sendPerIp", key: limiterKey("sendPerIp", ip) },
    { limit: "sendPerDestination", key: limiterKey("sendPerDestination", input.destination) },
    { limit: "resendCooldown", key: limiterKey("resendCooldown", input.destination) },
    { budget: input.site, key: siteBudgetKey(input.site) },
  ]);
  if (allowed === "error") return { ok: false, error: "unavailable" };
  if (!allowed) return { ok: false, error: "rate_limited" };

  const sender = createOtpSenderClient(await currentRequestId());
  const options = {
    shouldCreateUser: input.shouldCreateUser,
    ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
  };
  const { error } =
    input.method === "phone"
      ? await sender.auth.signInWithOtp({
          phone: input.destination,
          options: { ...options, channel: "sms" },
        })
      : await sender.auth.signInWithOtp({ email: input.destination, options });

  if (error && !isSilentSendSuccess(error)) {
    return {
      ok: false,
      error: toPublicAuthError(error, "send"),
      ...(isProviderLimited(error) ? { providerLimited: true } : {}),
    };
  }

  // A new code was sent: the verify-attempt counter for this destination starts again (R1-M8).
  await resetLimit(limiterKey("verifyPerDestination", input.destination));
  return { ok: true };
}

/**
 * Verifies a sign-in code. On success: remembers the method, issues the recent sign-in proof for the
 * new session, and for an email code attests the step-up (service-role call B). The caller then
 * runs its own site's gate with the returned client.
 */
export async function verifySignInCode(input: {
  method: CodeChannel;
  destination: string;
  code: string;
}): Promise<VerifyCodeResult> {
  const allowed = await within([
    { limit: "verifyPerDestination", key: limiterKey("verifyPerDestination", input.destination) },
  ]);
  if (allowed === "error") return { ok: false, error: "unavailable" };
  if (!allowed) return { ok: false, error: "too_many_attempts" };

  const client = await createClient();
  const { data, error } =
    input.method === "phone"
      ? await client.auth.verifyOtp({ phone: input.destination, token: input.code, type: "sms" })
      : await client.auth.verifyOtp({ email: input.destination, token: input.code, type: "email" });

  if (error || !data.session || !data.user) {
    return { ok: false, error: error ? toPublicAuthError(error, "verify") : "invalid_or_expired" };
  }

  await rememberMethod(input.method);
  const sessionId = sessionIdFromToken(data.session.access_token);
  // A real sign-in: the server issues its recent sign-in proof for this new session.
  await markRecentAuth(client, sessionId);
  // An email code proves the account's email: the server confirms step-up for this new session.
  if (input.method === "email") await attestEmailStepUp(data.user.id, sessionId);

  return { ok: true, client, userId: data.user.id, sessionId };
}
