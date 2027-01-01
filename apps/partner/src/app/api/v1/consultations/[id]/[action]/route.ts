import { getFlags } from "@acurexpress/core";
import { limiterKey, within } from "@acurexpress/db/auth";
import { createClient } from "@acurexpress/db/server";
import { handleConsultation, videoProvider, type Rpc } from "@acurexpress/video/server";
import { partnerGate, requireActionState } from "@/features/gate/gate";
import { partnerLog } from "@/lib/log";

/**
 * VID1 (docs/specs/consult-video-livekit.md §7.2, §8): the doctor's side of an online consultation. The side is fixed
 * here; whose consultation it is, the time and the doctor's standing are the database's decision.
 */
async function handler(
  request: Request,
  { params }: RouteContext<"/api/v1/consultations/[id]/[action]">,
) {
  return handleConsultation(request, await params, {
    side: "doctor",
    enabled: getFlags().onlineConsultation,
    auth: async () => {
      if ((await partnerGate()).kind === "signed_out") return null;
      const allowed = await requireActionState(["dashboard"]);
      if (!allowed.ok) {
        if (allowed.error === "unavailable") throw new Error("partner gate unavailable");
        return null;
      }
      const db = (await createClient()) as unknown as { rpc: Rpc };
      return {
        userId: allowed.gate.user.id,
        rpc: (fn, args) => db.rpc(fn, args),
        cookie: true,
      };
    },
    limit: (userId) =>
      within([{ limit: "consultationPerUser", key: limiterKey("consultationPerUser", userId) }]),
    provider: videoProvider(),
    log: (_action, outcome) => partnerLog("partner.consultation", { outcome }),
  });
}

export { handler as GET, handler as POST };
