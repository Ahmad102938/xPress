import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { timedFetch } from "./timing";
import type { Database } from "./database.types";
import { getSupabasePublicEnv } from "./env";

/**
 * SERVER-ONLY service-role client (`@acurexpress/db/admin`). It bypasses RLS, so it has exactly
 * these permitted uses (docs/specs/auth.md, Build decisions; docs/specs/admin-foundation.md §9.4):
 *   1. the rate limiter (rateLimitHit, rateLimitReset),
 *   2. the daily cleanup job (rateLimitsCleanup, slotHoldsCleanup, deleteAuthUser),
 *   3. the unconfirmed-user lookup (unconfirmedUsersOlderThan),
 *   4. server confirmation of an email-code step-up (completeStepUpServer),
 *   5. admin staff sign-in (staffLoginAllowed: the send gate, which anon must not call or it would
 *      reveal staff emails; registerStaffSession: the attestation that a session came from an
 *      admin-site email code, which a user must not be able to make for themselves).
 *   6. the public directory reads (directory_search, directory_entry, directory_cities), which are
 *      granted to service_role only so browsers cannot scrape them (docs/specs/listing-l1-public-directory.md
 *      L-8); reached only through @acurexpress/db/directory, behind a per-visitor limit.
 *   7. the daily clinic photo purge (claimClinicPhotoPurge, removePhotoObjects, completeClinicPhotoPurge;
 *      docs/specs/clinic-c11-tags-and-photos.md §6.2): deletes the bytes of removed or "hidden and deleted"
 *      photos, only at the paths the database's lease returns; DP1 adds unneeded doctor photos. It belongs to the patient site's cron job.
 *   8. the video call record (recordConsultationEvent, consultationRoomsToClose, markConsultationRoomClosed;
 *      docs/specs/consult-video-livekit.md §5.3): events the provider signed, and the rooms of closed calls. Only the
 *      patient site's webhook and cron job.
 * Never use it to serve a signed-in user's own data (docs/SUPABASE.md §8 rule 9).
 * Uses 1, 4 and 5 are reached only through @acurexpress/db/auth (src/auth/limiter.ts,
 * src/auth/step-up.ts and src/auth/staff-login.ts, docs/specs/partner-t2-shared-auth.md §7); the
 * partner and admin apps may not import this module at all (ESLint ban). Uses 2 and 3 belong to the patient site's cron job.
 * Test helpers (apps/web/e2e-auth) also use it against the LOCAL stack only.
 */
export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("The admin client is server-only.");
  }
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing (server env only).");
  }
  const { url } = getSupabasePublicEnv();
  return createSupabaseClient<Database>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: timedFetch(undefined) },
  });
}

/** Counts one hit; true while the key is within `max` hits in its window. Throws on failure. */
export async function rateLimitHit(keyHash: string, windowSeconds: number, max: number) {
  const { data, error } = await createAdminClient().rpc("rate_limit_hit", {
    p_key_hash: keyHash,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) throw new Error("rate_limit_hit failed");
  return data === true;
}

/** Clears one key (used after a successful send, for that destination's verify key only). */
export async function rateLimitReset(keyHash: string) {
  const { error } = await createAdminClient().rpc("rate_limit_reset", { p_key_hash: keyHash });
  if (error) throw new Error("rate_limit_reset failed");
}

/** Deletes counters older than one day; returns how many were removed. */
export async function rateLimitsCleanup() {
  const { data, error } = await createAdminClient().rpc("rate_limits_cleanup");
  if (error) throw new Error("rate_limits_cleanup failed");
  return data ?? 0;
}

/** DP3: deletes slot holds that ended; a live hold is never touched. Returns how many were removed. */
export async function slotHoldsCleanup() {
  const { data, error } = await createAdminClient().rpc("slot_holds_cleanup");
  if (error) throw new Error("slot_holds_cleanup failed");
  return data ?? 0;
}

/** Ids of users who never confirmed an email or phone, older than `hours` (minimum 1). */
export async function unconfirmedUsersOlderThan(hours: number) {
  const { data, error } = await createAdminClient().rpc("unconfirmed_users_older_than", {
    p_age: `${Math.max(1, Math.floor(hours))} hours`,
  });
  if (error) throw new Error("unconfirmed_users_older_than failed");
  return (data ?? []) as string[];
}

/** Deletes one auth user through the Auth admin API (cleanup job only). */
export async function deleteAuthUser(userId: string) {
  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) throw new Error("deleteUser failed");
}

/** Server attestation after an email code was verified for this user and session. */
export async function completeStepUpServer(userId: string, sessionId: string) {
  const { error } = await createAdminClient().rpc("complete_step_up_server", {
    p_user_id: userId,
    p_session_id: sessionId,
  });
  if (error) throw new Error("complete_step_up_server failed");
}

/** Admin send gate (service role only): a usable staff record or an open invitation for the email. */
export async function staffLoginAllowed(email: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("staff_login_allowed", { p_email: email });
  if (error) throw new Error("staff_login_allowed failed");
  return data === true;
}

export type StaffSessionStatus = "registered" | "stale" | "not_staff";

/** Records a session as a staff session right after an admin-site email code (service role only). */
export async function registerStaffSession(
  userId: string,
  sessionId: string,
  previousSessionId?: string | null,
): Promise<StaffSessionStatus> {
  const { data, error } = await createAdminClient().rpc("register_staff_session", {
    p_user_id: userId,
    p_session_id: sessionId,
    ...(previousSessionId ? { p_previous_session_id: previousSessionId } : {}),
  });
  if (error) throw new Error("register_staff_session failed");
  return data === "registered" || data === "not_staff" ? data : "stale";
}

/** C11: lease up to `limit` photos whose bytes must be deleted (5 minutes); their storage paths. Throws on failure. */
export async function claimClinicPhotoPurge(limit: number) {
  const { data, error } = await createAdminClient().rpc("claim_clinic_photo_purge", {
    p_limit: Math.max(1, Math.min(200, Math.floor(limit))),
  });
  if (error) throw new Error("claim_clinic_photo_purge failed");
  return (data ?? []).map((r) => ({ photoId: r.photo_id, path: r.storage_path }));
}

/** C11: delete these objects from the private bucket. Throws on failure (the lease then expires and a later run retries). */
export async function removePhotoObjects(paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await createAdminClient().storage.from("partner-documents").remove(paths);
  if (error) throw new Error("storage remove failed");
}

/** C11: record that a photo's bytes are gone (bytes_deleted_at, the file soft-deleted, audit shop_file.purged). */
export async function completeClinicPhotoPurge(photoId: string) {
  const { error } = await createAdminClient().rpc("complete_clinic_photo_purge", {
    p_photo: photoId,
  });
  if (error) throw new Error("complete_clinic_photo_purge failed");
}

/** DP1 (docs/specs/doctor-dp1-profile-details.md §13): lease doctor photos nobody needs any more (removed, replaced,
 * rejected, withdrawn or abandoned). Same job and rules as the clinic photos above. */
export async function claimDoctorPhotoPurge(limit: number) {
  const { data, error } = await createAdminClient().rpc("claim_doctor_photo_purge", {
    p_limit: Math.max(1, Math.min(200, Math.floor(limit))),
  });
  if (error) throw new Error("claim_doctor_photo_purge failed");
  return (data ?? []).map((r) => ({ photoId: r.file_id, path: r.storage_path }));
}

/** DP1: record that a leased doctor photo's bytes are gone (audit shop_file.purged). */
export async function completeDoctorPhotoPurge(fileId: string) {
  const { error } = await createAdminClient().rpc("complete_doctor_photo_purge", {
    p_file: fileId,
  });
  if (error) throw new Error("complete_doctor_photo_purge failed");
}

/** VID1: stores one event the video provider signed. Throws on failure, so the provider sends it again. */
export async function recordConsultationEvent(event: {
  id: string;
  type: string;
  room: string;
  identity: string | null;
  connection: string | null;
  at: string;
}): Promise<{ outcome: string; closeRoom: boolean }> {
  const { data, error } = await createAdminClient().rpc("record_consultation_event", {
    p_provider_event_id: event.id,
    p_type: event.type,
    p_room: event.room,
    // The function takes null for room events; the generated types cannot say so.
    p_identity: event.identity as string,
    p_connection: event.connection as string,
    p_occurred_at: event.at,
  });
  if (error) throw new Error("record_consultation_event failed");
  const r = (data ?? {}) as { outcome?: string; close_room?: boolean };
  return { outcome: r.outcome ?? "unknown", closeRoom: r.close_room === true };
}

/** VID1: provider rooms of closed calls that may still be open. */
export async function consultationRoomsToClose(limit: number): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc("consultation_rooms_to_close", {
    p_limit: limit,
  });
  if (error) throw new Error("consultation_rooms_to_close failed");
  return data ?? [];
}

export async function markConsultationRoomClosed(room: string): Promise<void> {
  const { error } = await createAdminClient().rpc("mark_consultation_room_closed", {
    p_room: room,
  });
  if (error) throw new Error("mark_consultation_room_closed failed");
}
