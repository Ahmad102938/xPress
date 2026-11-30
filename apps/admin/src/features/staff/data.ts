import { createClient } from "@acurexpress/db/server";
import type { Database } from "@acurexpress/db";

/**
 * Read functions for the staff pages (docs/specs/admin-foundation.md §8.5). Each database function
 * checks the permission itself; these only shape the rows.
 */
type Fn<N extends keyof Database["public"]["Functions"]> =
  Database["public"]["Functions"][N]["Returns"];

export type StaffListRow = Fn<"admin_staff_list">[number];
export type StaffDetail = Fn<"admin_staff_get">[number];
export type InvitationRow = Fn<"admin_staff_invitations">[number];
export type QueueCountRow = Fn<"admin_queue_counts">[number];
export type AuditRow = Fn<"admin_audit_page">[number];

export type RoleCatalog = {
  roles: {
    key: string;
    label: string;
    description: string;
    is_powerful: boolean;
    permissions: string[];
  }[];
  permissions: { key: string; description: string }[];
};

export type RoleChip = { key: string; label: string };
export function roleChips(value: unknown): RoleChip[] {
  return Array.isArray(value)
    ? value.flatMap((r) =>
        r && typeof r === "object" && "key" in r
          ? [{ key: String(r.key), label: String((r as RoleChip).label ?? r.key) }]
          : [],
      )
    : [];
}

export async function listStaff(search?: string, status?: "active" | "deactivated") {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_staff_list", {
    ...(search ? { p_search: search } : {}),
    ...(status ? { p_status: status } : {}),
  });
  if (error) throw new Error("staff_list_unavailable");
  return data ?? [];
}

export async function getStaff(userId: string): Promise<StaffDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_staff_get", { p_user_id: userId });
  if (error) {
    if (error.message === "not_found") return null;
    throw new Error("staff_get_unavailable");
  }
  return data?.[0] ?? null;
}

export async function listInvitations() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_staff_invitations");
  if (error) throw new Error("invitations_unavailable");
  return data ?? [];
}

export async function roleCatalog(): Promise<RoleCatalog> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_role_catalog");
  if (error || !data || typeof data !== "object") throw new Error("catalog_unavailable");
  return data as unknown as RoleCatalog;
}

export async function queueCounts() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_queue_counts");
  if (error) throw new Error("queue_counts_unavailable");
  return data ?? [];
}

export type AuditFilters = { action?: string; actor?: string; from?: string; to?: string };

export async function auditPage(filters: AuditFilters, cursor?: { at: string; id: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_audit_page", {
    p_limit: 50,
    ...(cursor ? { p_before_at: cursor.at, p_before_id: cursor.id } : {}),
    ...(filters.action ? { p_action: filters.action } : {}),
    ...(filters.actor ? { p_actor: filters.actor } : {}),
    ...(filters.from ? { p_from: filters.from } : {}),
    ...(filters.to ? { p_to: filters.to } : {}),
  });
  if (error)
    throw new Error(error.message === "invalid_input" ? "invalid_filter" : "audit_unavailable");
  return data ?? [];
}
