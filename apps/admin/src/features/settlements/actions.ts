"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";

/** C8a: issue a week's statements and mark one settled (settings.manage; rules in the database). */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN = ["too_soon", "fee_changed", "already_decided", "not_found", "not_authorised"];
const key = (m?: string) =>
  m && KNOWN.includes(m) ? m : m?.startsWith("invalid_field:") ? m.slice(14) : "unavailable";

export async function issueWeek(input: { weekStart: string; feeBps: number }) {
  if (!DATE.test(String(input.weekStart)) || !Number.isInteger(input.feeBps))
    return { ok: false as const, error: "invalid" };
  const supabase = await createClient();
  const { data, error } = await (supabase.rpc as unknown as Rpc).bind(supabase)(
    "admin_issue_settlements",
    {
      p_week_start: input.weekStart,
      p_expected_fee_bps: input.feeBps,
    },
  );
  adminLog("admin.action", { outcome: error ? "unavailable" : "ok" });
  if (error) return { ok: false as const, error: key(error.message) };
  revalidatePath("/settlements");
  return { ok: true as const, issued: Number((data as { issued?: number } | null)?.issued ?? 0) };
}

export async function settleStatement(input: { id: string; settledOn: string; reference: string }) {
  if (!UUID.test(String(input.id)) || !DATE.test(String(input.settledOn)))
    return { ok: false as const, error: "invalid" };
  const supabase = await createClient();
  const { error } = await (supabase.rpc as unknown as Rpc).bind(supabase)(
    "admin_settle_statement",
    {
      p_id: input.id,
      p_settled_on: input.settledOn,
      p_reference: String(input.reference ?? "").trim(),
    },
  );
  adminLog("admin.action", { outcome: error ? "unavailable" : "ok" });
  if (error) return { ok: false as const, error: key(error.message) };
  revalidatePath("/settlements");
  return { ok: true as const };
}
