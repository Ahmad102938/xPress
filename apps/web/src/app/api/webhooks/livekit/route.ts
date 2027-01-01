import { recordConsultationEvent } from "@acurexpress/db/admin";
import { handleVideoWebhook, videoProvider } from "@acurexpress/video/server";
import { logAuthEvent } from "@/lib/log";

/**
 * VID1 (docs/specs/consult-video-livekit.md §9): LiveKit tells us who joined and left. No session and no cookies: the proxy
 * skips /api, and the signature over the raw body is the only way in.
 */
export async function POST(request: Request) {
  return handleVideoWebhook(request, {
    provider: videoProvider(),
    record: recordConsultationEvent,
    log: (outcome) => logAuthEvent("video.webhook", { outcome }),
  });
}
