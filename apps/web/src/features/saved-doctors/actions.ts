"use server";

import { doctorReferenceInput } from "@acurexpress/core";
import { profileGuard } from "@/features/auth/server/profile-guard";

/** DP4: the account's private list of doctors. Every rule is the database's. */
export type SaveError = "not_found" | "limit_reached" | "unavailable";
type Result = { ok: true } | { ok: false; error: SaveError };

const toError = (message: unknown): SaveError =>
  message === "not_found" || message === "limit_reached" ? message : "unavailable";

export async function saveDoctor(reference: unknown): Promise<Result> {
  return change("save_doctor", reference);
}

export async function unsaveDoctor(reference: unknown): Promise<Result> {
  return change("unsave_doctor", reference);
}

async function change(fn: "save_doctor" | "unsave_doctor", reference: unknown): Promise<Result> {
  const p = doctorReferenceInput.safeParse(reference);
  if (!p.success) return { ok: false, error: "not_found" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { error } = await guard.supabase.rpc(fn, { p_reference: p.data });
  return error ? { ok: false, error: toError(error.message) } : { ok: true };
}

/** Whether the signed-in account saved this doctor; null when that is not known. */
export async function isDoctorSaved(reference: unknown): Promise<boolean | null> {
  const p = doctorReferenceInput.safeParse(reference);
  if (!p.success) return null;
  const guard = await profileGuard();
  if (!guard.ok) return null;
  const { data, error } = await guard.supabase.rpc("doctor_saved", { p_reference: p.data });
  return error || typeof data !== "boolean" ? null : data;
}
