/**
 * The partner site's own origin, from NEXT_PUBLIC_SITE_URL, never from the Host header. OAuth
 * redirectTo URLs are built from it. Locally it falls back to http://localhost:3001.
 */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) {
    if (env.VERCEL === "1") throw new Error("NEXT_PUBLIC_SITE_URL is missing.");
    return "http://localhost:3001";
  }
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SITE_URL must be http(s).");
  }
  return url.origin;
}
