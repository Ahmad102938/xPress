"use server";

import { revalidatePath } from "next/cache";
import { getFlags } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { adminLog } from "@/lib/log";

/**
 * C7a: the Super Admin opens or closes clinic booking (settings.manage, audited in the database).
 * BP0a B10.2: opening is refused while this app's clinicBooking flag is off; closing is always allowed.
 */
export async function setBookingOpen(input: {
  open: boolean;
}): Promise<{ ok: true } | { ok: false; error?: "flag_off" }> {
  if (typeof input.open !== "boolean") return { ok: false };
  if (input.open && !getFlags().clinicBooking) return { ok: false, error: "flag_off" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_clinic_booking_open", { p_open: input.open });
  adminLog("admin.action", { outcome: error ? "unavailable" : "ok" });
  if (error) return { ok: false };
  revalidatePath("/clinics/appointments");
  return { ok: true };
}
