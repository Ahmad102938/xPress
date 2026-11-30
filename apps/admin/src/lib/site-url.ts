/**
 * The admin site's own origin, from NEXT_PUBLIC_SITE_URL, never from the Host header. Locally it
 * falls back to http://localhost:3002.
 */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) {
    if (env.VERCEL === "1") throw new Error("NEXT_PUBLIC_SITE_URL is missing.");
    return "http://localhost:3002";
  }
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SITE_URL must be http(s).");
  }
  return url.origin;
}

/** The amber "Staging" tag shows everywhere except an explicit production build (§9.6). */
export function isProductionEnv(env: Record<string, string | undefined> = process.env): boolean {
  return env.NEXT_PUBLIC_APP_ENV === "production";
}
