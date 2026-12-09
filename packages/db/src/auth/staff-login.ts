import { headers } from "next/headers";
import {
  registerStaffSession as registerStaffSessionRpc,
  staffLoginAllowed,
  type StaffSessionStatus,
} from "../admin";
import { within } from "./limiter";
import { clientIp, siteLimiterKey } from "./rate-limit";

/**
 * Service-role call C (docs/specs/admin-foundation.md §9.1, §9.4): admin staff sign-in. A plain
 * server module, never "use server". Internal callers are the admin app's own server actions.
 *
 * checkStaffLogin counts the admin login limits ONCE for every submitted email, before the staff
 * check (TD8), so an allowed email and a refused one move the same counters. Only `ip_limited`
 * depends on nothing but the caller's IP; the app shows every other result as the same "sent".
 */
export type StaffLoginCheck =
  "allowed" | "suppressed" | "email_limited" | "ip_limited" | "unavailable";

export async function checkStaffLogin(email: string): Promise<StaffLoginCheck> {
  const ip = clientIp(await headers());
  const ipOk = await within([
    { limit: "adminLoginPerIp", key: siteLimiterKey("admin", "adminLoginPerIp", ip) },
  ]);
  if (ipOk === "error") return "unavailable";
  if (!ipOk) return "ip_limited";
  const emailOk = await within([
    { limit: "adminLoginPerEmail", key: siteLimiterKey("admin", "adminLoginPerEmail", email) },
  ]);
  if (emailOk === "error") return "unavailable";
  if (!emailOk) return "email_limited";
  try {
    return (await staffLoginAllowed(email)) ? "allowed" : "suppressed";
  } catch {
    return "unavailable";
  }
}

/**
 * Records the session as a staff session, right after an admin-site EMAIL code was verified
 * (sign-in, or a re-verify with the replaced session's id). Never throws: a failure is "stale",
 * and the caller signs the user out.
 */
export async function registerStaffSession(
  userId: string,
  sessionId: string | null,
  previousSessionId?: string | null,
): Promise<StaffSessionStatus> {
  if (!sessionId) return "stale";
  try {
    return await registerStaffSessionRpc(userId, sessionId, previousSessionId);
  } catch {
    return "stale";
  }
}

export type { StaffSessionStatus };
