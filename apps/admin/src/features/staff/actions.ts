"use server";

import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";
import { toStaffError, type StaffErrorKey } from "./errors";

/**
 * Staff management server actions (docs/specs/admin-foundation.md §8.3). Each is one database call:
 * the function checks the permission, the recent staff sign-in, the hourly cap and the guard rails
 * itself. The action only maps the closed error key; `reauth_required` sends the UI to /reverify.
 */
export type StaffActionResult = { ok: true; id?: string } | { ok: false; error: StaffErrorKey };

async function call(fn: string, args: Record<string, unknown>): Promise<StaffActionResult> {
  const supabase = await createClient();
  // The function names are fixed below; args are typed by each wrapper.
  const { data, error } = await (
    supabase.rpc as unknown as (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message?: string } | null }>
  )(fn, args);
  if (error) {
    const key = toStaffError(error);
    adminLog("admin.action", { outcome: key });
    return { ok: false, error: key };
  }
  adminLog("admin.action", { outcome: "ok" });
  return typeof data === "string" ? { ok: true, id: data } : { ok: true };
}

export async function inviteStaff(input: { email: string; roleKeys: string[] }) {
  return call("invite_staff", {
    p_email: String(input.email ?? ""),
    p_role_keys: input.roleKeys ?? [],
  });
}

export async function revokeInvitation(input: { id: string }) {
  return call("revoke_staff_invitation", { p_id: input.id });
}

export async function grantRole(input: { userId: string; roleKey: string }) {
  return call("grant_staff_role", { p_user_id: input.userId, p_role_key: input.roleKey });
}

export async function revokeRole(input: { userId: string; roleKey: string; reason: string }) {
  return call("revoke_staff_role", {
    p_user_id: input.userId,
    p_role_key: input.roleKey,
    p_reason: String(input.reason ?? ""),
  });
}

export async function deactivateStaff(input: { userId: string; reason: string }) {
  return call("deactivate_staff", {
    p_user_id: input.userId,
    p_reason: String(input.reason ?? ""),
  });
}

export async function reactivateStaff(input: { userId: string; reason: string }) {
  return call("reactivate_staff", {
    p_user_id: input.userId,
    p_reason: String(input.reason ?? ""),
  });
}
