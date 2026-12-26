import { createClient } from "@acurexpress/db/server";
import type { Database, Json } from "@acurexpress/db";
import { SHOP_LIMITS, toShopError, type ShopErrorKey } from "./errors";
import {
  CHANGE_KINDS,
  SHOP_VIEWS,
  parseChangeListPage,
  parseHistoryPage,
  parseShopDetail,
  parseShopListPage,
  type ChangeKind,
  type ChangeListPage,
  type HistoryPage,
  type ShopCursor,
  type ShopDetail,
  type ShopListPage,
  type ShopView,
  type TimeCursor,
} from "./schema";

/**
 * Read wrappers for the P1 staff shop pages (docs/specs/shop-partner-p1.md §8.6, §13.2). Each database
 * function checks the staff session and partner.shop.read itself; these only call and shape. Always the
 * signed-in staff member's own session client.
 */
type Fn<N extends keyof Database["public"]["Functions"]> =
  Database["public"]["Functions"][N]["Returns"];
export type ShopCountRow = Fn<"admin_shop_counts">[number];

export const SHOP_PAGE_SIZE = 25;
export const HISTORY_PAGE_SIZE = 50;

export function parseShopView(value: unknown): ShopView {
  return typeof value === "string" && (SHOP_VIEWS as readonly string[]).includes(value)
    ? (value as ShopView)
    : "in_review";
}

export type ChangeStatusView = "pending" | "escalated" | "decided";

export function parseChangeStatus(value: unknown): ChangeStatusView {
  return value === "decided" || value === "escalated" ? value : "pending";
}

export function parseChangeKind(value: unknown): ChangeKind | null {
  return typeof value === "string" && (CHANGE_KINDS as readonly string[]).includes(value)
    ? (value as ChangeKind)
    : null;
}

/** The search text when it is 2-60 characters after trimming, else null (admin_shop_list). */
export function parseShopSearch(value: unknown): { q: string | null; invalid: boolean } {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw.length === 0) return { q: null, invalid: false };
  if (raw.length < SHOP_LIMITS.searchMin || raw.length > SHOP_LIMITS.searchMax)
    return { q: null, invalid: true };
  return { q: raw, invalid: false };
}

export async function shopCounts(): Promise<ShopCountRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_counts");
  if (error) throw new Error("shop_counts_unavailable");
  return data ?? [];
}

export async function shopList(
  view: ShopView,
  q: string | null,
  after?: ShopCursor,
): Promise<ShopListPage | { error: ShopErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_list", {
    p_view: view,
    p_limit: SHOP_PAGE_SIZE,
    ...(q ? { p_search: q } : {}),
    ...(after ? { p_after: after as unknown as Json } : {}),
  });
  if (error) return { error: toShopError(error) };
  return parseShopListPage(data) ?? { error: "unavailable" };
}

export async function changeList(
  status: ChangeStatusView,
  kind: ChangeKind | null,
  after?: TimeCursor,
): Promise<ChangeListPage | { error: ShopErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_change_requests", {
    p_status: status,
    p_limit: SHOP_PAGE_SIZE,
    ...(kind ? { p_kind: kind } : {}),
    ...(after ? { p_after: after as unknown as Json } : {}),
  });
  if (error) return { error: toShopError(error) };
  return parseChangeListPage(data) ?? { error: "unavailable" };
}

/** The shop record, `"not_found"` (shown as no access), or throws for anything else. */
export async function shopDetail(id: string): Promise<ShopDetail | "not_found"> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_get", { p_partner: id });
  if (error) {
    if (toShopError(error) === "not_found") return "not_found";
    throw new Error("shop_unavailable");
  }
  const parsed = parseShopDetail(data);
  if (!parsed) throw new Error("shop_unparsable");
  return parsed;
}

export async function shopHistory(
  id: string,
  before?: TimeCursor,
): Promise<HistoryPage | { error: ShopErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_shop_history", {
    p_partner: id,
    p_limit: HISTORY_PAGE_SIZE,
    ...(before ? { p_before: before as unknown as Json } : {}),
  });
  if (error) return { error: toShopError(error) };
  return parseHistoryPage(data) ?? { error: "unavailable" };
}

/**
 * The shop record an approved shop application became, found through its listing reference (SHP-…)
 * and the staff shop search; null when there is none or the caller may not read it. Used only to show
 * the shop's logo on the application page (no database change: the application rows carry no shop id).
 */
export async function shopIdForReference(reference: string | undefined): Promise<string | null> {
  if (!reference || !/^SHP-[A-Z0-9]{4,12}$/.test(reference)) return null;
  const page = await shopList("all", reference);
  if ("error" in page) return null;
  return page.rows.find((row) => row.reference === reference)?.id ?? null;
}
