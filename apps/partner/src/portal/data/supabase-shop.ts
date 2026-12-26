import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@acurexpress/db/server";
import type { Workspace } from "../types";
import {
  shopDashboardSchema as dashboardRaw,
  shopHoursSchema as hoursRaw,
  shopNotificationRowsSchema as notificationRows,
  shopProfileSchema as profileRaw,
  shopShellSchema as shellRaw,
  shopWorkspaceRowSchema as workspaceRow,
  type ShopWorkspaceRow as WorkspaceRow,
} from "@acurexpress/core";
import {
  completenessOf,
  parseRaw,
  toDocuments,
  toHours,
  toNotification,
  toShellSummary,
  toShopDashboard,
  toShopProfile,
  type Translate,
} from "./translate-shop";
import type {
  DocumentsVM,
  HoursVM,
  NotificationItem,
  ShellSummary,
  ShopDashboardVM,
  ShopProfileVM,
} from "./types";

/**
 * P1 real shop data (docs/specs/shop-partner-p1.md §14.1): one owner function call per method, with the
 * signed-in user's own session (never the server-only key). The database checks that the caller owns the
 * shop; a foreign or suspended id raises not_found, which surfaces as the page's load-error state.
 */
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const supabase = await createClient();
  // The owner functions are typed by `pnpm db:types`; the payloads are jsonb and parsed with zod.
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message?: string } | null }>
  )(name, args);
  if (error) throw new Error("shop_data_unavailable");
  return data;
}

/** The caller's shop records (my_partner_workspaces), once per request. */
export const myShopWorkspaces = cache(async (): Promise<WorkspaceRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_partner_workspaces");
  if (error) throw new Error("shop_workspaces_unavailable");
  return (data ?? []).map((row) => parseRaw(workspaceRow, row));
});

async function translator(): Promise<Translate> {
  const t = await getTranslations();
  return (key, values) => (t.has(key as never) ? t(key as never, values as never) : key);
}

async function stateNames(): Promise<(code: string) => string> {
  const t = await getTranslations("states");
  return (code) => (t.has(code as never) ? t(code as never) : code);
}

export async function shopShell(ws: Workspace): Promise<ShellSummary> {
  const raw = parseRaw(shellRaw, await rpc("my_shop_shell", { p_partner: ws.id }));
  return toShellSummary(raw.unread);
}

const dashboardFor = cache(async (id: string) =>
  parseRaw(dashboardRaw, await rpc("my_shop_dashboard", { p_partner: id })),
);
const profileFor = cache(async (id: string) =>
  parseRaw(profileRaw, await rpc("my_shop_profile", { p_partner: id })),
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Starts the dashboard read during the page's access check (PortalPage `preload`). my_shop_dashboard
 * refuses anything the caller does not own, so nothing leaks; the rejection is swallowed here and
 * raised again, from the same cached promise, only if the page goes on to use it.
 */
export function preloadShopDashboard(id: string): void {
  if (!UUID.test(id)) return;
  dashboardFor(id).catch(() => {});
}

export async function shopDashboard(ws: Workspace): Promise<ShopDashboardVM> {
  return toShopDashboard(await dashboardFor(ws.id), ws.businessName ?? "", await translator());
}

export async function shopProfile(ws: Workspace): Promise<ShopProfileVM> {
  const [raw, dash, names] = await Promise.all([
    profileFor(ws.id),
    dashboardFor(ws.id),
    stateNames(),
  ]);
  return toShopProfile(raw, names, completenessOf(dash.checklist));
}

export async function shopHours(ws: Workspace): Promise<HoursVM> {
  return toHours(parseRaw(hoursRaw, await rpc("my_shop_hours", { p_partner: ws.id })));
}

export async function shopDocuments(ws: Workspace): Promise<DocumentsVM> {
  return toDocuments(await profileFor(ws.id));
}

export async function shopNotifications(ws: Workspace): Promise<NotificationItem[]> {
  const rows = parseRaw(
    notificationRows,
    await rpc("my_partner_notifications", { p_partner: ws.id }),
  );
  const t = await translator();
  return rows.map((n) => toNotification(n, ws.businessName ?? "", t));
}
