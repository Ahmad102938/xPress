import { timingSafeEqual } from "node:crypto";
import { hasSupabaseEnv } from "@acurexpress/db";
import {
  claimClinicPhotoPurge,
  claimDoctorPhotoPurge,
  completeClinicPhotoPurge,
  completeDoctorPhotoPurge,
  removePhotoObjects,
} from "@acurexpress/db/admin";
import { logAuthEvent } from "@/lib/log";
import { runPhotoPurge } from "./purge";

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.2): the daily clinic photo purge, called by Vercel cron with
 * `Authorization: Bearer <CRON_SECRET>`. Deletes only the files the database leases (removed photos, and photos HCQ
 * hid and deleted; DP1: doctor photos nobody needs any more). Responses carry counts only.
 */
function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) {
    return Response.json({ ok: false }, { status: 401 });
  }
  if (!hasSupabaseEnv()) return Response.json({ ok: false }, { status: 503 });
  try {
    // Each kind has its own lease; one failing must not stop the other.
    const runs = await Promise.allSettled([
      runPhotoPurge({
        claim: claimClinicPhotoPurge,
        remove: removePhotoObjects,
        complete: completeClinicPhotoPurge,
      }),
      runPhotoPurge({
        claim: claimDoctorPhotoPurge,
        remove: removePhotoObjects,
        complete: completeDoctorPhotoPurge,
      }),
    ]);
    const done = runs.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const purged = done.reduce((n, r) => n + r.purged, 0);
    const failed = done.reduce((n, r) => n + r.failed, 0);
    if (done.length < runs.length) throw new Error("a purge could not start");
    logAuthEvent("photo.purge", { outcome: failed ? "partial" : "ok", count: purged });
    return Response.json(
      { ok: true, purged, failed },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    logAuthEvent("photo.purge", { outcome: "failed" });
    return Response.json({ ok: false }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
