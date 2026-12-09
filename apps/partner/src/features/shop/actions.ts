"use server";

import { revalidatePath } from "next/cache";
import {
  shopChangeIdInput,
  shopChangeInput,
  shopClosureInput,
  shopDetailsInput,
  shopHoursInput,
  shopIdInput,
  shopRemoveSpecialDayInput,
  shopSpecialDayInput,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { requireActionState } from "@/features/gate/gate";
import { partnerLog, type PartnerEvent } from "@/lib/log";
import { fromDbError, type ShopActionResult } from "./result";

/**
 * P1 shop owner actions (docs/specs/shop-partner-p1.md §8.3, §14.4). One action per owner write; each
 * parses its input, checks the portal gate, calls exactly one database function with the signed-in
 * user's own session (never the server-only key), logs one outcome and revalidates the workspace pages.
 * The database decides every rule; these never echo a value.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message?: string; details?: string } | null;
}>;

async function call<T extends object = object>(
  event: PartnerEvent,
  fn: string,
  args: Record<string, unknown>,
  shape?: (data: unknown) => T,
): Promise<ShopActionResult<T>> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc)(fn, args);
  if (error) {
    const result = fromDbError(error);
    partnerLog(event, { outcome: result.error });
    return result;
  }
  partnerLog(event, { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  return { ok: true, ...(shape ? shape(data) : ({} as T)) };
}

function invalid(event: PartnerEvent): ShopActionResult<never> {
  partnerLog(event, { outcome: "invalid_input" });
  return { ok: false, error: "invalid_input" };
}

export async function updateShopDetails(input: unknown): Promise<ShopActionResult> {
  const parsed = shopDetailsInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_save");
  const v = parsed.data;
  return call("partner.shop_save", "update_shop_details", {
    p_partner: v.shopId,
    p_description: v.description,
    p_alternate_phone: v.alternatePhone,
    p_business_email: v.email,
  });
}

export async function saveShopHours(input: unknown): Promise<ShopActionResult> {
  const parsed = shopHoursInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_save");
  const v = parsed.data;
  return call("partner.shop_save", "save_shop_hours", {
    p_partner: v.shopId,
    p_week: v.week,
    p_closure: v.closure,
  });
}

export async function saveShopSpecialDay(
  input: unknown,
): Promise<ShopActionResult<{ id: string }>> {
  const parsed = shopSpecialDayInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_save");
  const v = parsed.data;
  return call(
    "partner.shop_save",
    "save_shop_special_day",
    {
      p_partner: v.shopId,
      p_id: v.id,
      p_date: v.date,
      p_label: v.label,
      p_closed: v.closed,
      p_intervals: v.closed ? [] : v.intervals,
    },
    (data) => ({ id: String(data) }),
  );
}

export async function removeShopSpecialDay(input: unknown): Promise<ShopActionResult> {
  const parsed = shopRemoveSpecialDayInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_save");
  return call("partner.shop_save", "remove_shop_special_day", {
    p_partner: parsed.data.shopId,
    p_id: parsed.data.id,
  });
}

/** The dashboard "Temporarily closed today" switch: on = closed for `date` only; off = end it. */
export async function setTodayClosure(input: unknown): Promise<ShopActionResult> {
  const parsed = shopClosureInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_save");
  const v = parsed.data;
  return v.on
    ? call("partner.shop_save", "set_shop_closure", {
        p_partner: v.shopId,
        p_starts_on: v.date,
        p_ends_on: v.date,
        p_note: null,
      })
    : call("partner.shop_save", "end_shop_closure", { p_partner: v.shopId });
}

export async function requestShopChange(input: unknown): Promise<ShopActionResult<{ id: string }>> {
  const parsed = shopChangeInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_change");
  const v = parsed.data;
  return call(
    "partner.shop_change",
    "request_shop_change",
    {
      p_partner: v.shopId,
      p_kind: v.kind,
      p_proposed: v.proposed,
      p_reason: v.reason,
      p_file: v.fileId,
    },
    (data) => ({ id: String(data) }),
  );
}

export async function withdrawShopChange(input: unknown): Promise<ShopActionResult> {
  const parsed = shopChangeIdInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_change");
  return call("partner.shop_change", "withdraw_shop_change", { p_id: parsed.data.requestId });
}

export async function submitShopProfile(input: unknown): Promise<ShopActionResult> {
  const parsed = shopIdInput.safeParse(input);
  if (!parsed.success) return invalid("partner.shop_submit");
  return call("partner.shop_submit", "submit_shop_profile", { p_partner: parsed.data.shopId });
}
