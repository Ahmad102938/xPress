"use server";

import { after } from "next/server";
import { emailSchema, otpCodeSchema, sanitizeNextPath } from "@acurexpress/core";
import { hasSupabaseEnv } from "@acurexpress/db";
import {
  checkStaffLogin,
  endLocalSession,
  registerStaffSession,
  sendReverifyCode,
  sendSignInCode,
  verifyReverifyCode,
  verifySignInCode,
} from "@acurexpress/db/auth";
import { createClient } from "@acurexpress/db/server";
import { isEmailSignInEnabled } from "@/config/auth-methods";
import { parseStaffState } from "@/features/gate/state";
import { adminLog } from "@/lib/log";
import { SEND_MIN_MS } from "./timing";

/**
 * Admin sign-in server actions (docs/specs/admin-foundation.md §9.1-9.2). Email code only (S2).
 * The send action never reveals whether an email belongs to staff: every email-dependent outcome
 * returns the same `{ status: "sent" }` after the same minimum time; only an IP limit differs.
 */

export type SendResult = { status: "sent" | "rate_limited" | "invalid_email" | "unavailable" };
export type VerifyResult = { ok: true; next: "/" | "/welcome" } | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function padTo(started: number): Promise<void> {
  const left = SEND_MIN_MS - (Date.now() - started);
  if (left > 0) await sleep(left);
}

export async function sendStaffCode(input: {
  email: string;
  captchaToken?: string;
}): Promise<SendResult> {
  const started = Date.now();
  if (!isEmailSignInEnabled() || !hasSupabaseEnv()) return { status: "unavailable" };
  const parsed = emailSchema.safeParse(String(input.email ?? ""));
  if (!parsed.success) return { status: "invalid_email" };
  const email = parsed.data;

  const check = await checkStaffLogin(email);
  if (check === "ip_limited") {
    adminLog("admin.login_send", { method: "email", outcome: "ip_limited" });
    await padTo(started);
    return { status: "rate_limited" };
  }
  if (check === "allowed") {
    // Sent after the response, so the response time does not depend on the send (TD8).
    after(async () => {
      const result = await sendSignInCode({
        site: "admin",
        method: "email",
        destination: email,
        captchaToken: input.captchaToken,
        shouldCreateUser: true,
      });
      adminLog("admin.login_send", {
        method: "email",
        outcome: result.ok ? "sent" : "send_failed",
      });
    });
  } else {
    adminLog("admin.login_send", {
      method: "email",
      outcome:
        check === "suppressed"
          ? "suppressed"
          : check === "email_limited"
            ? "email_limited"
            : "unavailable",
    });
  }
  await padTo(started);
  return { status: "sent" };
}

/** Verifies the code, records the staff session, then routes by my_staff_state(). */
export async function verifyStaffCode(input: {
  email: string;
  code: string;
}): Promise<VerifyResult> {
  if (!isEmailSignInEnabled() || !hasSupabaseEnv()) return { ok: false, error: "unavailable" };
  const parsed = emailSchema.safeParse(String(input.email ?? ""));
  const code = otpCodeSchema.safeParse(input.code);
  if (!parsed.success || !code.success) return { ok: false, error: "invalid_code" };
  const email = parsed.data;

  const result = await verifySignInCode({
    site: "admin",
    method: "email",
    destination: email,
    code: code.data,
  });
  if (!result.ok) {
    adminLog("auth.otp_verify", { method: "email", outcome: result.error });
    return { ok: false, error: result.error };
  }
  const registered = await registerStaffSession(result.userId, result.sessionId);
  if (registered !== "registered") {
    adminLog("auth.otp_verify", { method: "email", outcome: registered });
    await endLocalSession();
    return { ok: false, error: "invalid_or_expired" };
  }
  const { data } = await result.client.rpc("my_staff_state");
  const state = parseStaffState(data);
  adminLog("admin.gate", { outcome: state.state });
  if (state.state === "invited") return { ok: true, next: "/welcome" };
  if (state.state === "active" || state.state === "mfa_required") return { ok: true, next: "/" };
  await endLocalSession();
  return { ok: false, error: "invalid_or_expired" };
}

/** First sign-in of an invitee: display name, then the database accepts the invitation. */
export async function acceptInvitation(input: { displayName: string }): Promise<SimpleResult> {
  const name = String(input.displayName ?? "").trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: "invalid_name" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_staff_invitation", { p_display_name: name });
  if (error)
    return { ok: false, error: error.message === "invalid_input" ? "invalid_name" : "unavailable" };
  if (data === "accepted" || data === "already_staff") {
    adminLog("admin.action", { outcome: "ok" });
    return { ok: true };
  }
  return { ok: false, error: "no_invitation" };
}

export async function signOut(): Promise<SimpleResult> {
  await endLocalSession();
  adminLog("auth.sign_out", { outcome: "ok" });
  return { ok: true };
}

async function signedInEmail() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  return user?.email ? { supabase, userId: user.id, email: user.email.toLowerCase() } : null;
}

/** Re-verify (§9.2): a code to the staff member's own email. */
export async function sendStaffReverifyCode(input: {
  captchaToken?: string;
}): Promise<SimpleResult> {
  const me = await signedInEmail();
  if (!me) return { ok: false, error: "unavailable" };
  const result = await sendReverifyCode({
    site: "admin",
    userId: me.userId,
    channel: "email",
    destination: me.email,
    captchaToken: input.captchaToken,
  });
  adminLog("auth.reverify", { method: "email", outcome: result.ok ? "sent" : result.error });
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

/** Checks the code, then records the new session as a staff session chained to the old one. */
export async function verifyStaffReverifyCode(input: {
  code: string;
  next?: string;
}): Promise<{ ok: true; next: string } | { ok: false; error: string }> {
  const me = await signedInEmail();
  const code = otpCodeSchema.safeParse(input.code);
  if (!me) return { ok: false, error: "unavailable" };
  if (!code.success) return { ok: false, error: "invalid_code" };
  const result = await verifyReverifyCode({
    site: "admin",
    client: me.supabase,
    userId: me.userId,
    channel: "email",
    destination: me.email,
    code: code.data,
  });
  if (!result.ok) return { ok: false, error: result.error };
  const registered = await registerStaffSession(
    me.userId,
    result.sessionId,
    result.previousSessionId,
  );
  if (registered !== "registered") {
    adminLog("auth.reverify", { method: "email", outcome: registered });
    await endLocalSession();
    return { ok: false, error: "mismatch" };
  }
  adminLog("auth.reverify", { method: "email", outcome: "ok" });
  return { ok: true, next: sanitizeNextPath(input.next ?? "/", []) };
}
