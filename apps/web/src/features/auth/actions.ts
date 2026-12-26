"use server";

import { cookies, headers } from "next/headers";
import { getLocale } from "next-intl/server";
import {
  finishSignupInput,
  mapSupabaseAuthError,
  otpCodeSchema,
  safeReturnPath,
  sendEmailOtpInput,
  sendPhoneOtpInput,
  verifyOtpInput,
  type AuthErrorKey,
  type AuthMethodId,
  type SignInErrorKey,
} from "@acurexpress/core";
import { hasSupabaseEnv, type User } from "@acurexpress/db";
import {
  METHOD_COOKIE,
  clearSessionCookies as clearSharedSessionCookies,
  clientIp,
  endLocalSession as endSharedLocalSession,
  limiterKey,
  markRecentAuth,
  sessionIdFromToken,
  siteLimiterKey,
  requireRecentAuth,
  resetLimit,
  sendReverifyCode as sendSharedReverifyCode,
  sendSignInCode,
  sourceFor,
  startGoogleSignIn,
  verifyReverifyCode as verifySharedReverifyCode,
  verifySignInCode,
  within,
  type AuthFailure,
} from "@acurexpress/db/auth";
import { createClient } from "@acurexpress/db/server";
import { revokeSessionByToken } from "@acurexpress/db/session";
import { isMethodEnabled } from "@/config/auth-methods";
import { redirect } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { siteUrl } from "@/lib/site-url";
import { logAuthEvent, type AuthEvent } from "@/lib/log";
import {
  DISMISS_PROFILE_CARD_COOKIE,
  PROFILE_COOKIE,
} from "@/features/profiles/server/profile-cookie";
import { authState, type GateState } from "./server/auth-state";
import { profileGuard } from "./server/profile-guard";
import { emailChangeOutcome } from "./server/email-change-outcome";

/**
 * Sign-in server actions (docs/specs/auth.md Part B, Review Logs). Every action re-checks
 * AUTH_METHODS and its limits, validates with the core schemas and returns a closed result.
 * Sign-in results never tell an existing account from a new one.
 */

/** `restart`: an email change can no longer finish with these codes; send new ones (auth-email-change-two-codes.md). */
export type ActionError = AuthErrorKey | "invalid_input" | "restart";
export type SendResult = { ok: true } | { ok: false; error: ActionError; issue?: string };
export type StateResult =
  { ok: true; state: GateState } | { ok: false; error: ActionError; issue?: string };

async function locale(): Promise<Locale> {
  try {
    const value = await getLocale();
    return (routing.locales as readonly string[]).includes(value)
      ? (value as Locale)
      : routing.defaultLocale;
  } catch {
    return routing.defaultLocale;
  }
}

async function fail<T extends { ok: false; error: ActionError }>(
  event: AuthEvent,
  method: AuthMethodId | "none",
  error: ActionError,
  issue?: string,
): Promise<T> {
  logAuthEvent(event, { method, outcome: error, locale: await locale() });
  return (issue ? { ok: false, error, issue } : { ok: false, error }) as T;
}

function guard(method: AuthMethodId): SignInErrorKey | null {
  if (!isMethodEnabled(method)) return "method_disabled";
  if (!hasSupabaseEnv()) return "unavailable";
  return null;
}

/** Logs a shared-code failure (with provider_limited when Supabase refused the send). */
async function failShared<T extends { ok: false; error: ActionError }>(
  event: AuthEvent,
  method: AuthMethodId | "none",
  result: AuthFailure,
): Promise<T> {
  if (result.providerLimited)
    logAuthEvent(event, { method, outcome: "provider_limited", locale: await locale() });
  return fail<T>(event, method, result.error);
}

/** Sends a code through the shared limiter and sender (docs/specs/partner-t2-shared-auth.md §6.2). */
async function sendCode(
  method: "phone" | "email",
  destination: string,
  captchaToken: string | undefined,
  shouldCreateUser: boolean,
): Promise<SendResult> {
  const result = await sendSignInCode({
    site: "web",
    method,
    destination,
    captchaToken,
    shouldCreateUser,
  });
  if (!result.ok) return failShared("auth.otp_send", method, result);
  logAuthEvent("auth.otp_send", { method, outcome: "ok", locale: await locale() });
  return { ok: true };
}

async function verifyCode(
  method: "phone" | "email",
  destination: string,
  code: string,
): Promise<StateResult> {
  const result = await verifySignInCode({ site: "web", method, destination, code });
  if (!result.ok) return fail("auth.otp_verify", method, result.error);
  const auth = await authState(result.client);
  logAuthEvent("auth.otp_verify", { method, outcome: "ok", locale: await locale() });
  return { ok: true, state: auth.state };
}

export async function sendPhoneOtp(input: {
  phone: string;
  captchaToken?: string;
}): Promise<SendResult> {
  const blocked = guard("phone");
  if (blocked) return fail("auth.otp_send", "phone", blocked);
  const parsed = sendPhoneOtpInput.safeParse(input);
  if (!parsed.success)
    return fail("auth.otp_send", "phone", "invalid_input", parsed.error.issues[0]?.message);
  return sendCode("phone", parsed.data.phone, parsed.data.captchaToken, true);
}

export async function sendEmailOtp(input: {
  email: string;
  captchaToken?: string;
}): Promise<SendResult> {
  const blocked = guard("email");
  if (blocked) return fail("auth.otp_send", "email", blocked);
  const parsed = sendEmailOtpInput.safeParse(input);
  if (!parsed.success)
    return fail("auth.otp_send", "email", "invalid_input", parsed.error.issues[0]?.message);
  return sendCode("email", parsed.data.email, parsed.data.captchaToken, true);
}

export async function verifyOtp(input: {
  channel: "phone" | "email";
  destination: string;
  code: string;
}): Promise<StateResult> {
  const method = input.channel === "phone" ? "phone" : "email";
  const blocked = guard(method);
  if (blocked) return fail("auth.otp_verify", method, blocked);
  const parsed = verifyOtpInput.safeParse(input);
  if (!parsed.success)
    return fail("auth.otp_verify", method, "invalid_input", parsed.error.issues[0]?.message);
  return verifyCode(method, parsed.data.destination, parsed.data.code);
}

export async function finishSignup(input: {
  fullName: string;
  marketing: boolean;
  acceptTerms: boolean;
}): Promise<StateResult> {
  if (!hasSupabaseEnv()) return fail("auth.finish_signup", "none", "unavailable");
  const parsed = finishSignupInput.safeParse(input);
  if (!parsed.success)
    return fail("auth.finish_signup", "none", "invalid_input", parsed.error.issues[0]?.message);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return fail("auth.finish_signup", "none", "unavailable");

  const source = sourceFor(data.user, (await cookies()).get(METHOD_COOKIE)?.value);
  if (!source) return fail("auth.finish_signup", "none", "unavailable");

  const { error } = await supabase.rpc("finish_signup", {
    p_full_name: parsed.data.fullName,
    p_marketing: parsed.data.marketing,
    p_source: source,
  });
  if (error) {
    // Error code only (e.g. PGRST202 = function missing: wrong Supabase project or migrations not
    // applied). Never the name, contacts or user id.
    console.error(`[auth] finish_signup failed (${error.code ?? "unknown"})`);
    return fail("auth.finish_signup", source, "unavailable");
  }

  const auth = await authState(supabase);
  logAuthEvent("auth.finish_signup", { method: source, outcome: "ok", locale: await locale() });
  return { ok: true, state: auth.state };
}

/** Clears step-up for a Google session or the phone-only "Yes, this is my account" choice. */
export async function completeStepUp(): Promise<StateResult> {
  if (!hasSupabaseEnv()) return fail("auth.step_up", "none", "unavailable");
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_step_up");
  if (error) return fail("auth.step_up", "none", "unavailable");
  const auth = await authState(supabase);
  logAuthEvent("auth.step_up", { outcome: "ok", locale: await locale() });
  return { ok: true, state: auth.state };
}

/** Sends a code to the signed-in account's own email (step-up second factor). */
export async function sendStepUpEmailOtp(): Promise<SendResult> {
  const blocked = guard("email");
  if (blocked) return fail("auth.step_up", "email", blocked);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!email) return fail("auth.step_up", "email", "unavailable");
  return sendCode("email", email, undefined, false);
}

/** Verifies the step-up email code; the address comes from the session, never from the browser. */
export async function verifyStepUpEmail(input: { code: string }): Promise<StateResult> {
  const blocked = guard("email");
  if (blocked) return fail("auth.step_up", "email", blocked);
  const code = otpCodeSchema.safeParse(input.code);
  if (!code.success)
    return fail("auth.step_up", "email", "invalid_input", code.error.issues[0]?.message);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email_confirmed_at ? data.user.email : undefined;
  if (!email) return fail("auth.step_up", "email", "unavailable");
  return verifyCode("email", email, code.data);
}

/** Patient-site cookies that belong to a signed-in session and must not outlive it. */
const PATIENT_SESSION_COOKIES = [PROFILE_COOKIE, DISMISS_PROFILE_CARD_COOKIE];

async function clearSessionCookies() {
  await clearSharedSessionCookies(PATIENT_SESSION_COOKIES);
}

async function endLocalSession(): Promise<boolean> {
  const ok = await endSharedLocalSession(PATIENT_SESSION_COOKIES);
  logAuthEvent("auth.sign_out", { outcome: ok ? "ok" : "failed", locale: await locale() });
  return ok;
}

/**
 * Ends the session on this device only (N4) and goes to Home or Contact us. POST by nature.
 * Kept for forms without JavaScript; with JavaScript, useSignOut() calls signOutAction() instead so
 * it can clear client state and load a fresh document (docs/specs/signed-in-home.md item 31).
 */
export async function signOut(destination: "/" | "/contact" = "/"): Promise<never> {
  const target = destination === "/contact" ? "/contact" : "/";
  await endLocalSession();
  return redirect({ href: target, locale: await locale() });
}

/** Same as signOut, but returns a result; the caller clears client state and navigates. */
export async function signOutAction(): Promise<{ ok: boolean }> {
  return { ok: await endLocalSession() };
}

/** What the step-up screen may offer this account (masked email, Google), for the signed-in user. */
export async function stepUpOptions(): Promise<{ maskedEmail: string | null; google: boolean }> {
  if (!hasSupabaseEnv()) return { maskedEmail: null, google: false };
  const auth = await authState();
  return auth.state === "step_up" ? auth.stepUp : { maskedEmail: null, google: false };
}

// ---- Google (Milestone 5) --------------------------------------------------------------------

export type RedirectResult = { ok: true; url: string } | { ok: false; error: ActionError };

/**
 * Starts Google sign-in with PKCE on the cookie client (the verifier cookie is set here) and
 * returns Google's URL for the browser to follow. `next` is sanitised again in the callback.
 */
export async function startGoogle(input: { next?: string }): Promise<RedirectResult> {
  const blocked = guard("google");
  if (blocked) return fail("auth.oauth_callback", "google", blocked);
  const result = await startGoogleSignIn({
    siteUrl: siteUrl(),
    safeNext: safeReturnPath(input.next, routing.locales),
  });
  if (!result.ok) return fail("auth.oauth_callback", "google", result.error);
  return result;
}

// ---- Profile: contacts, Google, marketing (Milestone 6, Part C) ------------------------------

/**
 * `emailChange` (verifyAddEmail only): "done" once the stored email is the new one, "waiting" while
 * Supabase Secure email change still needs the other address's code.
 */
export type ProfileResult =
  | { ok: true; emailChange?: "done" | "waiting" }
  | { ok: false; error: ActionError; issue?: string };
export type LinkResult = { ok: true; url: string } | { ok: false; error: ActionError };

async function profileLimits(userId: string): Promise<ActionError | null> {
  const ip = clientIp(await headers());
  const allowed = await within([
    { limit: "profileAddPerUser", key: limiterKey("profileAddPerUser", userId) },
    { limit: "profileAddPerIp", key: limiterKey("profileAddPerIp", ip) },
  ]);
  if (allowed === "error") return "unavailable";
  return allowed ? null : "rate_limited";
}

/** Add phone (CUJ 6): "already in use" shows before any code (accepted Supabase order). */
export async function addPhone(input: { phone: string }): Promise<ProfileResult> {
  const parsed = sendPhoneOtpInput.safeParse({ phone: input.phone });
  if (!parsed.success)
    return fail("auth.contact_change", "phone", "invalid_input", parsed.error.issues[0]?.message);
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.contact_change", "phone", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.contact_change", "phone", "reauth_required");
  const limited = await profileLimits(ctx.userId);
  if (limited) return fail("auth.contact_change", "phone", limited);

  const { error } = await ctx.supabase.auth.updateUser({ phone: parsed.data.phone });
  if (error) return fail("auth.contact_change", "phone", mapSupabaseAuthError(error, "profile"));
  try {
    await resetLimit(siteLimiterKey("web", "verifyPerDestination", parsed.data.phone));
  } catch {
    // expires on its own
  }
  logAuthEvent("auth.contact_change", { method: "phone", outcome: "ok", locale: await locale() });
  return { ok: true };
}

/** Confirms the pending phone (type phone_change). A raced or expired code never attaches it (CUJ 9). */
export async function verifyAddPhone(input: {
  phone: string;
  code: string;
}): Promise<ProfileResult> {
  const parsed = verifyOtpInput.safeParse({
    channel: "phone",
    destination: input.phone,
    code: input.code,
  });
  if (!parsed.success)
    return fail("auth.contact_change", "phone", "invalid_input", parsed.error.issues[0]?.message);
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.contact_change", "phone", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.contact_change", "phone", "reauth_required");
  const allowed = await within([
    {
      limit: "verifyPerDestination",
      key: siteLimiterKey("web", "verifyPerDestination", parsed.data.destination),
    },
  ]);
  if (allowed === "error") return fail("auth.contact_change", "phone", "unavailable");
  if (!allowed) return fail("auth.contact_change", "phone", "too_many_attempts");

  const { error } = await ctx.supabase.auth.verifyOtp({
    phone: parsed.data.destination,
    token: parsed.data.code,
    type: "phone_change",
  });
  if (error) return fail("auth.contact_change", "phone", mapSupabaseAuthError(error, "profile"));
  logAuthEvent("auth.contact_change", { method: "phone", outcome: "ok", locale: await locale() });
  return { ok: true };
}

/** The account's confirmed current email, read on the server (never from the browser). */
function confirmedEmail(user: User): string | null {
  return user.email && user.email_confirmed_at ? user.email.trim().toLowerCase() : null;
}

/**
 * Add email (CUJ 7) or change it (CUJ 7b, docs/specs/auth-email-change-two-codes.md): Supabase sends
 * the code(s). With Secure email change an existing account also gets a code at its current address.
 */
export async function addEmail(input: { email: string }): Promise<ProfileResult> {
  const parsed = sendEmailOtpInput.safeParse({ email: input.email });
  if (!parsed.success)
    return fail("auth.contact_change", "email", "invalid_input", parsed.error.issues[0]?.message);
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.contact_change", "email", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.contact_change", "email", "reauth_required");
  if (confirmedEmail(ctx.user) === parsed.data.email)
    return fail("auth.contact_change", "email", "invalid_input", "same_email");
  const limited = await profileLimits(ctx.userId);
  if (limited) return fail("auth.contact_change", "email", limited);

  const { error } = await ctx.supabase.auth.updateUser({ email: parsed.data.email });
  if (error) {
    // Supabase's 30-second wait between codes reads as "please wait", not "service busy".
    const asSend = mapSupabaseAuthError(error, "send");
    return fail(
      "auth.contact_change",
      "email",
      asSend === "resend_cooldown" ? asSend : mapSupabaseAuthError(error, "profile"),
    );
  }
  // Only the NEW address's verify counter starts fresh. The current address's counter is shared with
  // sign-in and re-verify and is never reset here (a stolen session must not earn fresh guesses).
  try {
    await resetLimit(siteLimiterKey("web", "verifyPerDestination", parsed.data.email));
  } catch {
    // expires on its own
  }
  logAuthEvent("auth.contact_change", { method: "email", outcome: "ok", locale: await locale() });
  return { ok: true };
}

/**
 * Confirms one email code. `email` is always the NEW address. `address` says which code this is: the
 * one sent to the new address (default) or, for a change, the one sent to the current address. Every
 * address verified against is read on the server.
 */
export async function verifyAddEmail(input: {
  email: string;
  code: string;
  address?: "new" | "current";
}): Promise<ProfileResult> {
  const address = input.address ?? "new";
  if (address !== "new" && address !== "current")
    return fail("auth.contact_change", "email", "invalid_input");
  const parsed = verifyOtpInput.safeParse({
    channel: "email",
    destination: input.email,
    code: input.code,
  });
  if (!parsed.success)
    return fail("auth.contact_change", "email", "invalid_input", parsed.error.issues[0]?.message);
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.contact_change", "email", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.contact_change", "email", "reauth_required");

  const typed = parsed.data.destination;
  const current = confirmedEmail(ctx.user);
  const pending = ctx.user.new_email?.trim().toLowerCase() || null;
  let target: string;
  if (current) {
    // Change: Supabase must still be waiting for exactly this address.
    if (!pending) return fail("auth.contact_change", "email", "restart");
    if (pending !== typed) return fail("auth.contact_change", "email", "invalid_input");
    target = address === "new" ? pending : current;
  } else {
    if (address === "current") return fail("auth.contact_change", "email", "invalid_input");
    target = typed;
  }

  const allowed = await within([
    { limit: "verifyPerDestination", key: siteLimiterKey("web", "verifyPerDestination", target) },
  ]);
  if (allowed === "error") return fail("auth.contact_change", "email", "unavailable");
  if (!allowed) return fail("auth.contact_change", "email", "too_many_attempts");

  const { data: before } = await ctx.supabase.auth.getSession();
  const oldToken = before.session?.access_token;
  const { data, error } = await ctx.supabase.auth.verifyOtp({
    email: target,
    token: parsed.data.code,
    type: "email_change",
  });
  if (error) {
    const key = mapSupabaseAuthError(error, "profile");
    // A wrong or expired code stays on its field. Anything else during a change (Supabase answers a
    // raced, taken address with a bare 500) means these codes can't finish it.
    if (current && key !== "invalid_or_expired")
      return fail("auth.contact_change", "email", "restart");
    return fail("auth.contact_change", "email", key);
  }

  const { data: fresh, error: readError } = await ctx.supabase.auth.getUser();
  if (readError || !fresh.user) return fail("auth.contact_change", "email", "unavailable");
  const outcome = emailChangeOutcome({
    storedEmail: fresh.user.email,
    pendingEmail: fresh.user.new_email,
    newEmail: current ? (pending ?? typed) : typed,
  });
  if (outcome === "failed") return fail("auth.contact_change", "email", "restart");
  if (outcome === "waiting") {
    logAuthEvent("auth.contact_change", {
      method: "email",
      outcome: "partial",
      locale: await locale(),
    });
    return { ok: true, emailChange: "waiting" };
  }

  // Done. Supabase issued a new session and left the old one valid: close the old one. After a change
  // (both mailboxes proven inside a recent sign-in) the new session keeps the recent sign-in proof.
  const newToken = data.session?.access_token;
  if (oldToken && newToken && oldToken !== newToken) await revokeSessionByToken(oldToken);
  if (current && newToken) await markRecentAuth(ctx.supabase, sessionIdFromToken(newToken));
  logAuthEvent("auth.contact_change", { method: "email", outcome: "ok", locale: await locale() });
  return { ok: true, emailChange: "done" };
}

/** Connect Google (CUJ 8): manual linking; the callback runs in link mode and returns to Profile. */
export async function connectGoogle(): Promise<LinkResult> {
  if (!isMethodEnabled("google")) return fail("auth.link_identity", "google", "method_disabled");
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.link_identity", "google", ctx.error);
  // Adding a sign-in method needs a recent sign-in, like adding a phone or email.
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.link_identity", "google", "reauth_required");
  const current = await locale();
  const callback = new URL("/auth/callback", siteUrl());
  callback.searchParams.set("flow", "link");
  callback.searchParams.set(
    "next",
    current === routing.defaultLocale ? "/account" : `/${current}/account`,
  );

  const { data, error } = await ctx.supabase.auth.linkIdentity({
    provider: "google",
    options: { redirectTo: callback.toString(), skipBrowserRedirect: true },
  });
  if (error || !data?.url) {
    return fail(
      "auth.link_identity",
      "google",
      error ? mapSupabaseAuthError(error, "profile") : "unavailable",
    );
  }
  return { ok: true, url: data.url };
}

/** Marketing choice from Profile: a new consent row only when it changes (record_consent). */
export async function setMarketing(input: { granted: boolean }): Promise<ProfileResult> {
  if (typeof input.granted !== "boolean") return { ok: false, error: "invalid_input" };
  const ctx = await profileGuard();
  if (!ctx.ok) return ctx;
  const { error } = await ctx.supabase.rpc("record_consent", { p_granted: input.granted });
  if (error) return { ok: false, error: "unavailable" };
  return { ok: true };
}

// ---- Recent sign-in, re-verify, sign out everywhere, deletion request (signed-in-home Part C) --

export type ReverifyChannel = "phone" | "email";
export type ReverifyOptions =
  | { ok: true; channels: Array<{ channel: ReverifyChannel; masked: string }> }
  | { ok: false; error: ActionError };

/** The account's own confirmed contacts, phone first. Never taken from the browser. */
function ownContacts(user: User): Array<{ channel: ReverifyChannel; destination: string }> {
  const contacts: Array<{ channel: ReverifyChannel; destination: string }> = [];
  if (user.phone && user.phone_confirmed_at)
    contacts.push({ channel: "phone", destination: `+${user.phone.replace(/^\+/, "")}` });
  if (user.email && user.email_confirmed_at)
    contacts.push({ channel: "email", destination: user.email });
  return contacts;
}

/** Which ways this account can confirm it is them (masked). Google re-verify is not offered (Step 0). */
export async function reverifyOptions(): Promise<ReverifyOptions> {
  const ctx = await profileGuard();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  const { maskPhone, maskEmail } = await import("@acurexpress/core");
  return {
    ok: true,
    channels: ownContacts(ctx.user)
      .filter(({ channel }) => isMethodEnabled(channel))
      .map(({ channel, destination }) => ({
        channel,
        masked: channel === "phone" ? maskPhone(destination) : maskEmail(destination),
      })),
  };
}

function pickContact(user: User, channel: ReverifyChannel | undefined) {
  const contacts = ownContacts(user).filter((contact) => isMethodEnabled(contact.channel));
  return (channel ? contacts.find((contact) => contact.channel === channel) : contacts[0]) ?? null;
}

/** Sends a re-verify code to the signed-in account's own phone (default) or email. */
export async function sendReverifyCode(input: {
  channel?: ReverifyChannel;
  captchaToken?: string;
}): Promise<SendResult> {
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.reverify", "none", ctx.error);
  const contact = pickContact(ctx.user, input.channel);
  if (!contact) return fail("auth.reverify", "none", "unavailable");
  const result = await sendSharedReverifyCode({
    site: "web",
    userId: ctx.userId,
    channel: contact.channel,
    destination: contact.destination,
    captchaToken: input.captchaToken,
  });
  if (!result.ok) return failShared("auth.reverify", contact.channel, result);
  logAuthEvent("auth.otp_send", { method: contact.channel, outcome: "ok", locale: await locale() });
  return { ok: true };
}

/**
 * Checks the re-verify code. The new session must belong to the same user (else sign out and fail
 * closed); the session it replaced is revoked; the recent sign-in proof is issued for the new one.
 */
export async function verifyReverifyCode(input: {
  channel?: ReverifyChannel;
  code: string;
}): Promise<ProfileResult> {
  const code = otpCodeSchema.safeParse(input.code);
  if (!code.success)
    return fail("auth.reverify", "none", "invalid_input", code.error.issues[0]?.message);
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.reverify", "none", ctx.error);
  const contact = pickContact(ctx.user, input.channel);
  if (!contact) return fail("auth.reverify", "none", "unavailable");
  const result = await verifySharedReverifyCode({
    site: "web",
    client: ctx.supabase,
    userId: ctx.userId,
    channel: contact.channel,
    destination: contact.destination,
    code: code.data,
    extraCookies: PATIENT_SESSION_COOKIES,
  });
  if (!result.ok) return fail("auth.reverify", contact.channel, result.error);
  logAuthEvent("auth.reverify", { method: contact.channel, outcome: "ok", locale: await locale() });
  return { ok: true };
}

/** Audits, then signs out every session of this account. The caller clears client state. */
export async function signOutEverywhere(): Promise<ProfileResult> {
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("auth.sign_out_all", "none", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok)
    return fail("auth.sign_out_all", "none", "reauth_required");
  const { error: auditError } = await ctx.supabase.rpc("record_sign_out_everywhere");
  if (auditError) return fail("auth.sign_out_all", "none", "unavailable");
  const { error } = await ctx.supabase.auth.signOut({ scope: "global" });
  await clearSessionCookies();
  if (error) return fail("auth.sign_out_all", "none", "unavailable");
  logAuthEvent("auth.sign_out_all", { outcome: "ok", locale: await locale() });
  return { ok: true };
}

/** Records a deletion request (nothing is deleted), then signs out everywhere. */
export async function requestAccountDeletion(): Promise<ProfileResult> {
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("account.deletion_request", "none", ctx.error);
  if (!(await requireRecentAuth(ctx.supabase)).ok) {
    return fail("account.deletion_request", "none", "reauth_required");
  }
  const { error } = await ctx.supabase.rpc("request_account_deletion");
  if (error) return fail("account.deletion_request", "none", "unavailable");
  logAuthEvent("account.deletion_request", { outcome: "ok", locale: await locale() });
  return signOutEverywhere();
}

/** Withdraws an open deletion request. Signed in is enough; no open request is not an error. */
export async function cancelAccountDeletion(): Promise<ProfileResult> {
  const ctx = await profileGuard();
  if (!ctx.ok) return fail("account.deletion_request", "none", ctx.error);
  const { error } = await ctx.supabase.rpc("cancel_account_deletion");
  if (error) return fail("account.deletion_request", "none", "unavailable");
  logAuthEvent("account.deletion_request", { outcome: "cancelled", locale: await locale() });
  return { ok: true };
}
