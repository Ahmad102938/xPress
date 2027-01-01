import { timingSafeEqual } from "node:crypto";
import { hasSupabaseEnv } from "@acurexpress/db";
import { consultationRoomsToClose, markConsultationRoomClosed } from "@acurexpress/db/admin";
import { closeLeftoverRooms, videoProvider } from "@acurexpress/video/server";
import { logAuthEvent } from "@/lib/log";

/**
 * VID1 (docs/specs/consult-video-livekit.md §8): ends the provider rooms of calls our database already closed, called with
 * `Authorization: Bearer <CRON_SECRET>`. The database closes the calls themselves every minute; this only tidies up at the
 * provider. Safe to call as often as the hosting plan allows. Responses carry counts only.
 */
function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization")))
    return Response.json({ ok: false }, { status: 401 });
  const provider = videoProvider();
  // Video is not set up on this site: nothing to do, and not a failure.
  if (!provider) return Response.json({ ok: true, closed: 0, failed: 0 }, noStore);
  if (!hasSupabaseEnv()) return Response.json({ ok: false }, { status: 503 });
  try {
    const { closed, failed } = await closeLeftoverRooms({
      provider,
      list: () => consultationRoomsToClose(50),
      mark: markConsultationRoomClosed,
    });
    logAuthEvent("video.cleanup", { outcome: failed ? "partial" : "ok", count: closed });
    return Response.json({ ok: true, closed, failed }, noStore);
  } catch {
    logAuthEvent("video.cleanup", { outcome: "failed" });
    return Response.json({ ok: false }, { status: 500, ...noStore });
  }
}
