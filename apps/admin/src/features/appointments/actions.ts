"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";

/** C7a: the Super Admin opens or closes clinic booking (settings.manage, audited in the database). */
export async function setBookingOpen(input: { open: boolean }): Promise<{ ok: boolean }> {
  if (typeof input.open !== "boolean") return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_clinic_booking_open", { p_open: input.open });
  adminLog("admin.action", { outcome: error ? "unavailable" : "ok" });
  if (error) return { ok: false };
  revalidatePath("/clinics/appointments");
  return { ok: true };
}
