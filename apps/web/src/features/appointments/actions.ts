"use server";

import { revalidatePath } from "next/cache";
import {
  appointmentIdInput,
  clinicBookInput,
  getFlags,
  rescheduleInput,
  visitTimeInput,
} from "@acurexpress/core";
import { profileGuard } from "@/features/auth/server/profile-guard";
import { isBusy, withOneRetry, type RpcResult } from "./retry";

/**
 * C7a (docs/specs/clinic-c7a-at-clinic-booking.md §6): book and cancel with the patient's own session; every
 * rule (switch, profile access, free slot, fee, caps, double booking) is the database's.
 */
export type BookingError =
  | "booking_closed"
  | "not_found"
  | "not_bookable"
  | "fee_changed"
  | "slot_taken"
  | "already_booked"
  | "overlaps_own"
  | "limit_reached"
  | "rate_limited"
  | "too_late"
  | "already_decided"
  | "no_change"
  | "invalid_input"
  | "busy"
  | "unavailable";
const KNOWN = new Set<string>([
  "booking_closed",
  "not_found",
  "not_bookable",
  "fee_changed",
  "slot_taken",
  "already_booked",
  "overlaps_own",
  "limit_reached",
  "rate_limited",
  "too_late",
  "already_decided",
  "no_change",
]);
/** BP0a B5: a lock race still lost after the retry is "busy" (try again); raw database text never reaches a page. */
const toError = (error: RpcResult["error"]): BookingError => {
  if (isBusy(error)) return "busy";
  const message = error?.message;
  return typeof message === "string" && KNOWN.has(message)
    ? (message as BookingError)
    : typeof message === "string" && message.startsWith("invalid_field:")
      ? "invalid_input"
      : "unavailable";
};

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;

export async function bookAppointment(
  input: unknown,
): Promise<{ ok: true; reference: string; id: string } | { ok: false; error: BookingError }> {
  if (!getFlags().clinicBooking) return { ok: false, error: "booking_closed" };
  const p = clinicBookInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { data, error } = await withOneRetry(() =>
    (guard.supabase.rpc as unknown as Rpc).bind(guard.supabase)("book_clinic_appointment", {
      p_profile: p.data.profileId,
      p_clinic_reference: p.data.clinicReference,
      p_doctor_reference: p.data.doctorReference,
      p_starts_at: p.data.startsAt,
      p_expected_fee_paise: p.data.expectedFeePaise,
    }),
  );
  if (error) return { ok: false, error: toError(error) };
  const r = (data ?? {}) as { id?: unknown; reference?: unknown };
  if (typeof r.id !== "string" || typeof r.reference !== "string")
    return { ok: false, error: "unavailable" };
  revalidatePath("/[locale]/appointments", "page");
  return { ok: true, reference: r.reference, id: r.id };
}

/**
 * DP3: keep a time for a few minutes while the person checks the details. `heldUntil: null` means go on without a hold
 * (too many holds, or a database without them): confirming never needs one.
 */
export async function holdVisitTime(
  input: unknown,
): Promise<{ ok: true; heldUntil: string | null } | { ok: false; error: BookingError }> {
  if (!getFlags().clinicBooking) return { ok: false, error: "booking_closed" };
  const p = visitTimeInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { data, error } = await withOneRetry(() =>
    (guard.supabase.rpc as unknown as Rpc).bind(guard.supabase)("hold_clinic_slot", {
      p_clinic_reference: p.data.clinicReference,
      p_doctor_reference: p.data.doctorReference,
      p_starts_at: p.data.startsAt,
    }),
  );
  if (error)
    return (error as { code?: unknown }).code === "PGRST202" // no such function yet
      ? { ok: true, heldUntil: null }
      : { ok: false, error: toError(error) };
  const r = (data ?? {}) as { refused?: unknown; expires_at?: unknown };
  if (r.refused === "rate_limited") return { ok: true, heldUntil: null };
  if (typeof r.refused === "string") return { ok: false, error: toError({ message: r.refused }) };
  return typeof r.expires_at === "string"
    ? { ok: true, heldUntil: r.expires_at }
    : { ok: false, error: "unavailable" };
}

export async function cancelAppointment(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: BookingError }> {
  const p = appointmentIdInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { error } = await withOneRetry(() =>
    (guard.supabase.rpc as unknown as Rpc).bind(guard.supabase)("cancel_my_appointment", {
      p_id: p.data.id,
    }),
  );
  if (error) return { ok: false, error: toError(error) };
  revalidatePath("/[locale]/appointments", "page");
  return { ok: true };
}

/** C7b-1: move a booked visit to another free time with the same doctor at the same clinic (all or nothing). */
export async function rescheduleAppointment(
  input: unknown,
): Promise<{ ok: true; reference: string; id: string } | { ok: false; error: BookingError }> {
  if (!getFlags().clinicBooking) return { ok: false, error: "booking_closed" };
  const p = rescheduleInput.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid_input" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { data, error } = await withOneRetry(() =>
    (guard.supabase.rpc as unknown as Rpc).bind(guard.supabase)("reschedule_my_appointment", {
      p_id: p.data.id,
      p_new_starts_at: p.data.startsAt,
      p_expected_fee_paise: p.data.expectedFeePaise,
    }),
  );
  if (error) return { ok: false, error: toError(error) };
  const r = (data ?? {}) as { id?: unknown; reference?: unknown };
  if (typeof r.id !== "string" || typeof r.reference !== "string")
    return { ok: false, error: "unavailable" };
  // No revalidation: the appointments page renders per request, and refreshing this page would re-check
  // the (now moved) visit and show "not found".
  return { ok: true, reference: r.reference, id: r.id };
}

/** C7b-2: mark the account's notices read. */
export async function markNoticesRead(): Promise<{ ok: boolean }> {
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false };
  const { error } = await (guard.supabase.rpc as unknown as Rpc).bind(guard.supabase)(
    "mark_patient_notifications_read",
    { p_ids: null },
  );
  return { ok: !error };
}
