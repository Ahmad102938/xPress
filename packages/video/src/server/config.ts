type Env = Record<string, string | undefined>;
export interface VideoConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
  /** Tests only: real tokens and signatures, but no call to a LiveKit server. */
  fake: boolean;
}

/** The server's video settings, or null when they are missing (joining then answers "unavailable"). */
export function videoConfigFromEnv(env: Env = process.env): VideoConfig | null {
  const url = env.LIVEKIT_URL?.trim();
  const apiKey = env.LIVEKIT_API_KEY?.trim();
  const apiSecret = env.LIVEKIT_API_SECRET?.trim();
  const fake = env.VIDEO_PROVIDER === "fake";
  // The stand-in must never run on a deployed site.
  if (fake && env.VERCEL === "1") return null;
  if (!url || !apiKey || !apiSecret || !/^(wss?|https?):\/\//.test(url)) return null;
  return { url, apiKey, apiSecret, fake };
}
