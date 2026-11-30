import type { StaffPermission } from "@acurexpress/core";

/** my_staff_state() as the admin app reads it (docs/specs/admin-foundation.md §8.2). */
export type StaffRole = { key: string; label: string };

export type ActiveStaff = {
  state: "active";
  displayName: string;
  roles: StaffRole[];
  permissions: StaffPermission[];
  idleTimeoutMinutes: number;
  reasonMinChars: number;
};

export type StaffState =
  | { state: "signed_out" | "no_access" | "session_invalid" | "invited" }
  | { state: "mfa_required"; displayName: string }
  | ActiveStaff;

type Raw = Record<string, unknown> | null | undefined;

/** Parses the jsonb; anything unexpected is treated as no access (fails closed). */
export function parseStaffState(raw: unknown): StaffState {
  const data = (raw && typeof raw === "object" ? raw : null) as Raw;
  const state = data?.state;
  if (
    state === "signed_out" ||
    state === "no_access" ||
    state === "session_invalid" ||
    state === "invited"
  )
    return { state };
  if (state === "mfa_required")
    return { state, displayName: typeof data?.display_name === "string" ? data.display_name : "" };
  if (state === "active") {
    const roles = Array.isArray(data?.roles)
      ? (data.roles as unknown[]).flatMap((r) =>
          r && typeof r === "object" && typeof (r as StaffRole).key === "string"
            ? [
                {
                  key: (r as StaffRole).key,
                  label: String((r as StaffRole).label ?? (r as StaffRole).key),
                },
              ]
            : [],
        )
      : [];
    const permissions = Array.isArray(data?.permissions)
      ? (data.permissions as unknown[]).filter((p): p is StaffPermission => typeof p === "string")
      : [];
    return {
      state,
      displayName: typeof data?.display_name === "string" ? data.display_name : "",
      roles,
      permissions,
      idleTimeoutMinutes: Number(data?.idle_timeout_minutes) || 20,
      reasonMinChars: Number(data?.reason_min_chars) || 10,
    };
  }
  return { state: "no_access" };
}
