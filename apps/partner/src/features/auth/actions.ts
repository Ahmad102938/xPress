"use server";

import { cookies } from "next/headers";
import {
  finishSignupInput,
  maskEmail,
  otpCodeSchema,
  safePartnerReturnPath,
  sendEmailOtpInput,
  sendPhoneOtpInput,
  verifyOtpInput,
  type AuthErrorKey,
  type AuthMethodId,
} from "@acurexpress/core";
import { hasSupabaseEnv } from "@acurexpress/db";
import {
  METHOD_COOKIE,
  endLocalSession,
  sendReverifyCode as sendSharedReverifyCode,
  sendSignInCode,
  sourceFor,
  startGoogleSignIn,
  verifyReverifyCode as verifySharedReverifyCode,
  verifySignInCode,
  type AuthFailure,
} from "@acurexpress/db/auth";
import { createClient } from "@acurexpress/db/server";
import type { StepUpOptions } from "@acurexpress/ui/auth";
import { isMethodEnabled } from "@/config/auth-methods";
import { partnerLog } from "@/lib/log";
import { siteUrl } from "@/lib/site-url";

/**
 * Partner sign-in server actions (docs/specs/partner-t5-screens.md §6): thin wrappers over
 * @acurexpress/db/auth with site "partner". They never redirect; the page decides where to go from
 * the gate. Results never tell an existing account from a new one.
 */

export type ActionError = AuthErrorKey | "invalid_input";
export type ActionResult = { ok: true } | { ok: false; error: ActionError; issue?: string };

function failed(
  event: Parameters<typeof partnerLog>[0],
  method: string,
  result: AuthFailure,
): ActionResult {
  if (result.providerLimited) partnerLog(event, { method, outcome: "provider_limited" });
  partnerLog(event, { method, outcome: result.error });
  return { ok: false, error: result.error };
}

function blocked(method: AuthMethodId): ActionResult | null {
  if (!isMethodEnabled(method)) return { ok: false, error: "method_disabled" };
  if (!hasSupabaseEnv()) return { ok: false, error: "unavailable" };
  return null;
}

export async function sendEmailCode(input: {
  email: string;
  captchaToken?: string;
}): Promise<ActionResult> {
  const stop = blocked("email");
  if (stop) return stop;
  const parsed = sendEmailOtpInput.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "invalid_input", issue: parsed.error.issues[0]?.message };
  const result = await sendSignInCode({
    site: "partner",
    method: "email",
    destination: parsed.data.email,
    captchaToken: parsed.data.captchaToken,
    shouldCreateUser: true,
  });
  if (!result.ok) return failed("auth.otp_send", "email", result);
  partnerLog("auth.otp_send", { method: "email", outcome: "ok" });
  return { ok: true };
}

export async function sendPhoneCode(input: {
  phone: string;
  captchaToken?: string;
}): Promise<ActionResult> {
  const stop = blocked("phone");
  if (stop) return stop;
  const parsed = sendPhoneOtpInput.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "invalid_input", issue: parsed.error.issues[0]?.message };
  const result = await sendSignInCode({
    site: "partner",
    method: "phone",
    destination: parsed.data.phone,
    captchaToken: parsed.data.captchaToken,
    shouldCreateUser: true,
  });
  if (!result.ok) return failed("auth.otp_send", "phone", result);
  partnerLog("auth.otp_send", { method: "phone", outcome: "ok" });
  return { ok: true };
}

export async function verifyCode(input: {
  channel: "phone" | "email";
  destination: string;
  code: string;
}): Promise<ActionResult> {
  const stop = blocked(input.channel);
  if (stop) return stop;
  const parsed = verifyOtpInput.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "invalid_input", issue: parsed.error.issues[0]?.message };
  const result = await verifySignInCode({
    site: "partner",
    method: input.channel,
    destination: parsed.data.destination,
    code: parsed.data.code,
  });
  if (!result.ok) return failed("auth.otp_verify", input.channel, result);
  partnerLog("auth.otp_verify", { method: input.channel, outcome: "ok" });
  return { ok: true };
}

export async function startGoogle(input: {
  next?: string;
}): Promise<{ ok: true; url: string } | ActionResult> {
  const stop = blocked("google");
  if (stop) return stop;
  const result = await startGoogleSignIn({
    siteUrl: siteUrl(),
    safeNext: safePartnerReturnPath(input.next),
  });
  if (!result.ok) return failed("auth.oauth_callback", "google", result);
  return result;
}

/** Partner Finish sign-up: name and Terms only, no marketing box (P17). */
export async function finishPartnerSignup(input: {
  fullName: string;
  acceptTerms: boolean;
}): Promise<ActionResult> {
  if (!hasSupabaseEnv()) return { ok: false, error: "unavailable" };
  const parsed = finishSignupInput.safeParse({ ...input, marketing: false });
  if (!parsed.success)
    return { ok: false, error: "invalid_input", issue: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, error: "unavailable" };
  const source = sourceFor(data.user, (await cookies()).get(METHOD_COOKIE)?.value);
  if (!source) return { ok: false, error: "unavailable" };
  const { error } = await supabase.rpc("finish_partner_signup", {
    p_full_name: parsed.data.fullName,
    p_source: source,
  });
  if (error) {
    partnerLog("auth.finish_signup", {
      method: source,
      outcome: error.message === "onboarding_closed" ? "onboarding_closed" : "unavailable",
    });
    return { ok: false, error: "unavailable" };
  }
  partnerLog("auth.finish_signup", { method: source, outcome: "ok" });
  return { ok: true };
}

/** Re-verify before submit: a code to the account's OWN confirmed email (§6, T5-9). */
export async function sendSubmitReverifyCode(): Promise<ActionResult> {
  const stop = blocked("email");
  if (stop) return stop;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!data.user || !email) return { ok: false, error: "unavailable" };
  const result = await sendSharedReverifyCode({
    site: "partner",
    userId: data.user.id,
    channel: "email",
    destination: email,
  });
  if (!result.ok) return failed("auth.reverify", "email", result);
  partnerLog("auth.reverify", { method: "email", outcome: "ok" });
  return { ok: true };
}

export async function verifySubmitReverifyCode(input: { code: string }): Promise<ActionResult> {
  const code = otpCodeSchema.safeParse(input.code);
  if (!code.success)
    return { ok: false, error: "invalid_input", issue: code.error.issues[0]?.message };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!data.user || !email) return { ok: false, error: "unavailable" };
  const result = await verifySharedReverifyCode({
    site: "partner",
    client: supabase,
    userId: data.user.id,
    channel: "email",
    destination: email,
    code: code.data,
  });
  if (!result.ok) return failed("auth.reverify", "email", result);
  return { ok: true };
}

/** Step-up options: the account's own email (masked) and whether Google is linked. */
export async function stepUpOptions(): Promise<StepUpOptions> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const email = user?.email_confirmed_at ? user.email : undefined;
  return {
    maskedEmail: email ? maskEmail(email) : null,
    google: (user?.identities ?? []).some((identity) => identity.provider === "google"),
    emailEnabled: isMethodEnabled("email"),
    googleEnabled: isMethodEnabled("google"),
  };
}

/** Step-up by email code: the address comes from the session, never from the browser. */
export async function sendStepUpEmailCode(): Promise<ActionResult> {
  const stop = blocked("email");
  if (stop) return stop;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!email) return { ok: false, error: "unavailable" };
  const result = await sendSignInCode({
    site: "partner",
    method: "email",
    destination: email,
    shouldCreateUser: false,
  });
  if (!result.ok) return failed("auth.step_up", "email", result);
  return { ok: true };
}

export async function verifyStepUpEmailCode(input: { code: string }): Promise<ActionResult> {
  const code = otpCodeSchema.safeParse(input.code);
  if (!code.success)
    return { ok: false, error: "invalid_input", issue: code.error.issues[0]?.message };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!email) return { ok: false, error: "unavailable" };
  // An email code proves the account's email: the shared verify attests the step-up (call B).
  const result = await verifySignInCode({
    site: "partner",
    method: "email",
    destination: email,
    code: code.data,
  });
  if (!result.ok) return failed("auth.step_up", "email", result);
  partnerLog("auth.step_up", { method: "email", outcome: "ok" });
  return { ok: true };
}

/** Step-up for a session idle for 90 days: a Google or phone-only session confirms itself. */
export async function completeStepUp(): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_step_up");
  partnerLog("auth.step_up", { outcome: error ? "unavailable" : "ok" });
  return error ? { ok: false, error: "unavailable" } : { ok: true };
}

export async function signOut(): Promise<{ ok: boolean }> {
  const ok = await endLocalSession();
  partnerLog("auth.sign_out", { outcome: ok ? "ok" : "failed" });
  return { ok };
}
