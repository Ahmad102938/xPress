import { createClient } from "@acurexpress/db/server";
import type { Database } from "@acurexpress/db";

/**
 * Staff alerts (docs/specs/shop-partner-p2-staff-alerts-escalation.md §4.5, E6): derived from open shop work
 * the caller can act on, never copied per person. The database decides who sees what.
 */
type Fn<N extends keyof Database["public"]["Functions"]> =
  Database["public"]["Functions"][N]["Returns"];
export type AlertRow = Fn<"my_staff_alerts">[number];
export {
  ALERT_KINDS,
  alertHref,
  bellNumber,
  hasAlerts,
  isAlertKind,
  type AlertKind,
} from "./format";
import { isAlertKind } from "./format";

/** The bell numbers, or null when they cannot be loaded (the bell then shows no number). */
export async function alertCounts(): Promise<{ open: number; fresh: number } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_staff_alert_counts");
  const row = data?.[0];
  if (error || !row) return null;
  return { open: Number(row.open_count ?? 0), fresh: Number(row.new_count ?? 0) };
}

export async function alertList(): Promise<AlertRow[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_staff_alerts", { p_limit: 200 });
  if (error) return null;
  return (data ?? []).filter((row) => isAlertKind(row.kind));
}
