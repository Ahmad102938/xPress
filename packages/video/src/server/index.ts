/** SERVER ONLY. Holds the LiveKit secret; a client component must never import it (import-boundary.test.ts, ESLint). */
export { videoConfigFromEnv, type VideoConfig } from "./config";
export { createLiveKitProvider, type RoomApi } from "./livekit";
export {
  handleConsultation,
  parseConsultationList,
  parseConsultationState,
  toConsultationError,
  type ConsultationDeps,
  type Rpc,
} from "./consultations";
export { closeLeftoverRooms, handleVideoWebhook, type WebhookDeps } from "./webhook";

import { videoConfigFromEnv } from "./config";
import { createLiveKitProvider } from "./livekit";
import type { VideoProvider } from "..";

/** The provider for this server, or null when it is not configured. */
export function videoProvider(
  env: Record<string, string | undefined> = process.env,
): VideoProvider | null {
  const config = videoConfigFromEnv(env);
  return config ? createLiveKitProvider(config) : null;
}
