type Env = Record<string, string | undefined>;

/**
 * Hosts a call page must reach (signalling over wss, region lookup over https), from LIVEKIT_URL, which is an address and not
 * a secret. LiveKit Cloud moves a call to a regional host, so its whole domain is allowed. Nothing set or not a URL: none.
 */
export function videoConnectSources(env: Env = process.env): string[] {
  let url: URL;
  try {
    url = new URL(env.LIVEKIT_URL ?? "");
  } catch {
    return [];
  }
  if (!/^(wss?|https?):$/.test(url.protocol)) return [];
  if (url.hostname.endsWith(".livekit.cloud"))
    return ["wss://*.livekit.cloud", "https://*.livekit.cloud"];
  const secure = url.protocol === "wss:" || url.protocol === "https:";
  return secure
    ? [`wss://${url.host}`, `https://${url.host}`]
    : [`ws://${url.host}`, `http://${url.host}`];
}
