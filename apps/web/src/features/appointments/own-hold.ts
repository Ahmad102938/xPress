import type { ServerClient } from "@/features/auth/server/profile-guard";
import type { OwnHold } from "./booking/slots";

/** DP3: the account's live hold, read with its own session. null on any failure: a hold is only a convenience. */
export async function loadOwnHold(supabase: ServerClient): Promise<OwnHold | null> {
  try {
    const { data, error } = await supabase.rpc("my_slot_hold");
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return null;
    const { clinic_reference: clinic, doctor_reference: doctor, starts_at, expires_at } = data;
    return typeof clinic === "string" &&
      typeof doctor === "string" &&
      typeof starts_at === "string" &&
      typeof expires_at === "string"
      ? { clinic, doctor, startsAt: starts_at, expiresAt: expires_at }
      : null;
  } catch {
    return null;
  }
}
