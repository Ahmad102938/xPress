import { getFlags } from "@acurexpress/core";
import { apiClient } from "@acurexpress/db/api";
import { limiterKey, within } from "@acurexpress/db/auth";
import { handleConsultation, videoProvider, type Rpc } from "@acurexpress/video/server";
import { authState } from "@/features/auth/server/auth-state";
import { logAuthEvent, type AuthEvent } from "@/lib/log";

/**
 * VID1 (docs/specs/consult-video-livekit.md §7.2, §8): one patient's online consultation, for this site (cookie) and the
 * mobile app (Bearer). The rules are in the database; @acurexpress/video/server holds the steps both sites share.
 */
const EVENTS: Record<string, AuthEvent> = {
  state: "consultation.state",
  join: "consultation.join",
  "check-in": "consultation.check_in",
  send: "consultation.send",
};

async function handler(
  request: Request,
  { params }: RouteContext<"/api/v1/consultations/[id]/[action]">,
) {
  return handleConsultation(request, await params, {
    side: "patient",
    enabled: getFlags().onlineConsultation,
    auth: async () => {
      const { supabase, token, cookie } = await apiClient(request);
      if (token === "") return null;
      const auth = await authState(supabase, token);
      if (auth.state === "unavailable") throw new Error("auth gate unavailable");
      // The same gate as every signed-in page: a half-finished or stale sign-in may not join.
      if (auth.state !== "signed_in" || !auth.user) return null;
      const db = supabase as unknown as { rpc: Rpc };
      return { userId: auth.user.id, rpc: (fn, args) => db.rpc(fn, args), cookie };
    },
    limit: (userId) =>
      within([{ limit: "consultationPerUser", key: limiterKey("consultationPerUser", userId) }]),
    provider: videoProvider(),
    log: (action, outcome) => {
      const event = EVENTS[action];
      if (event) logAuthEvent(event, { outcome });
    },
  });
}

export { handler as GET, handler as POST };
