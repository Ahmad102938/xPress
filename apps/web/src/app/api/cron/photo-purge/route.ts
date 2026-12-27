import { timingSafeEqual } from "node:crypto";
import { hasSupabaseEnv } from "@acurexpress/db";
import {
  claimClinicPhotoPurge,
  completeClinicPhotoPurge,
  removePhotoObjects,
} from "@acurexpress/db/admin";
import { logAuthEvent } from "@/lib/log";
import { runPhotoPurge } from "./purge";

/**
 * C11 (docs/specs/clinic-c11-tags-and-photos.md §6.2): the daily clinic photo purge, called by Vercel cron with
 * `Authorization: Bearer <CRON_SECRET>`. Deletes only the files the database leases (removed photos, and photos HCQ
 * hid and deleted). Responses carry counts only.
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
    const { purged, failed } = await runPhotoPurge({
      claim: claimClinicPhotoPurge,
      remove: removePhotoObjects,
      complete: completeClinicPhotoPurge,
    });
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
