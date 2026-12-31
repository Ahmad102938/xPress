"use server";

import { revalidatePath, updateTag } from "next/cache";
import { appointmentIdInput, doctorReferenceInput, reviewInput } from "@acurexpress/core";
import { profileGuard } from "@/features/auth/server/profile-guard";
import { doctorReviewsTag } from "./tag";

/** DP4: send, change or delete the account's own review. Every rule is the database's; the text is never logged. */
const KNOWN = [
  "contact_details",
  "already_reviewed",
  "review_closed",
  "not_completed",
  "own_record",
  "deletion_requested",
  "rate_limited",
  "not_found",
] as const;
export type ReviewError = (typeof KNOWN)[number] | "body" | "unavailable";
type Result = { ok: true } | { ok: false; error: ReviewError };

const toError = (message: unknown): ReviewError =>
  message === "invalid_field:body" ? "body" : (KNOWN.find((k) => k === message) ?? "unavailable");

export async function sendReview(input: unknown): Promise<Result> {
  const p = reviewInput.safeParse(input);
  if (!p.success) return { ok: false, error: "body" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { error } = await guard.supabase.rpc("save_doctor_review", {
    p_appointment: p.data.id,
    p_body: p.data.body,
  });
  if (error) return { ok: false, error: toError(error.message) };
  revalidatePath("/[locale]/appointments", "layout");
  return { ok: true };
}

export async function deleteReview(input: {
  id: string;
  doctorReference: string;
}): Promise<Result> {
  const p = appointmentIdInput.safeParse({ id: input?.id });
  if (!p.success) return { ok: false, error: "not_found" };
  const guard = await profileGuard();
  if (!guard.ok) return { ok: false, error: "unavailable" };
  const { error } = await guard.supabase.rpc("delete_doctor_review", { p_appointment: p.data.id });
  if (error) return { ok: false, error: toError(error.message) };
  // Only refreshes a public page's cache, so the reference needs no more than its shape checked.
  const doctor = doctorReferenceInput.safeParse(input.doctorReference);
  if (doctor.success) updateTag(doctorReviewsTag(doctor.data));
  revalidatePath("/[locale]/appointments", "layout");
  return { ok: true };
}
