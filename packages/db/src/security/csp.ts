/**
 * Content-Security-Policy builder (docs/specs/signed-in-home.md item 20; Step 0 result R2).
 *
 * - private (signed-in pages, rendered per request): a fresh nonce with 'strict-dynamic', no
 *   'unsafe-inline' for scripts. Next.js stamps the nonce on its own scripts; InlineScript takes it.
 * - public (prerendered, CDN-cacheable pages): `script-src 'self' 'unsafe-inline'`, because a
 *   static page has no per-request nonce and Next's page-data scripts are inline (author-approved).
 * Everything else is the same strict list on both levels. Cloudflare Turnstile is the one
 * third-party script, allowed only when its site key is configured.
 * Self-contained (process.env only), because next.config.ts may load it.
 */

export type CspLevel = "public" | "private";
type Env = Record<string, string | undefined>;

const TURNSTILE = "https://challenges.cloudflare.com";

/**
 * Google Maps JavaScript API hosts (docs/specs/listing-l1-public-directory.md §8), added only with the
 * opt-in `maps` option on pages that show a map (web directory pages, admin /listings).
 */
export const MAPS_CSP = {
  script: ["https://maps.googleapis.com"],
  img: [
    "https://*.googleapis.com",
    "https://*.gstatic.com",
    "https://*.google.com",
    "https://*.ggpht.com",
    "https://*.googleusercontent.com",
  ],
  connect: ["https://*.googleapis.com", "https://*.google.com", "https://*.gstatic.com"],
  font: ["https://fonts.gstatic.com"],
  style: ["https://fonts.googleapis.com"],
  worker: ["blob:"],
} as const;
export const CSP_REPORT_PATH = "/api/csp-report";

function supabaseOrigin(env: Env): string | null {
  try {
    return env.NEXT_PUBLIC_SUPABASE_URL ? new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin : null;
  } catch {
    return null;
  }
}

export function buildCsp({
  level,
  nonce,
  env = process.env,
  turnstile: allowTurnstile = true,
  google = true,
  maps = false,
  storageImages = false,
  video = [],
  scriptHashes = [],
}: {
  level: CspLevel;
  nonce?: string;
  env?: Env;
  /** false drops the Turnstile hosts (the admin app allows them on /login and /reverify only). */
  turnstile?: boolean;
  /** false drops accounts.google.com from form-action (the admin app has no Google sign-in). */
  google?: boolean;
  /** true adds the Google Maps hosts (MAPS_CSP); only pages that show a map pass it. */
  maps?: boolean;
  /**
   * C2b-3c: true allows images from the Supabase origin (60 s signed links to private files) on the few
   * private pages that preview an uploaded image. Off everywhere else.
   */
  storageImages?: boolean;
  /** VID1: hosts of the video provider (videoConnectSources), on the two call pages only. */
  video?: readonly string[];
  /**
   * Base64 SHA-256 hashes of inline scripts that a nonce page renders without the nonce (a shared
   * prerendered layout cannot read it). Only used with the private (nonce) level.
   */
  scriptHashes?: readonly string[];
}): string {
  const dev = env.NODE_ENV === "development";
  const turnstile = allowTurnstile && Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const supabase = supabaseOrigin(env);

  const script =
    level === "private" && nonce
      ? ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]
      : ["'self'", "'unsafe-inline'"];
  if (turnstile) script.push(TURNSTILE);
  if (maps) script.push(...MAPS_CSP.script);
  if (level === "private" && nonce)
    for (const hash of scriptHashes) script.push(`'sha256-${hash}'`);
  if (dev) script.push("'unsafe-eval'");

  const connect = ["'self'", ...(supabase ? [supabase] : []), ...(turnstile ? [TURNSTILE] : [])];
  if (maps) connect.push(...MAPS_CSP.connect);
  if (level === "private") connect.push(...video);
  if (dev) connect.push("ws:");

  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", script],
    // React style attributes and Radix positioning need inline styles; styles cannot run script.
    ["style-src", ["'self'", "'unsafe-inline'", ...(maps ? MAPS_CSP.style : [])]],
    ["font-src", ["'self'", ...(maps ? MAPS_CSP.font : [])]],
    // Initials avatars only, so no remote image hosts (map tiles only with `maps`).
    [
      "img-src",
      [
        "'self'",
        "data:",
        "blob:",
        ...(maps ? MAPS_CSP.img : []),
        ...(storageImages && level === "private" && supabase ? [supabase] : []),
      ],
    ],
    ["connect-src", connect],
    ["frame-src", turnstile ? [TURNSTILE] : ["'none'"]],
    [
      "form-action",
      [
        "'self'",
        ...(supabase ? [supabase] : []),
        ...(google ? ["https://accounts.google.com"] : []),
      ],
    ],
    ...(maps
      ? ([["worker-src", ["'self'", ...MAPS_CSP.worker]]] as Array<[string, string[]]>)
      : []),
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ["report-uri", [CSP_REPORT_PATH]],
    ["report-to", ["csp"]],
  ];
  if (env.VERCEL === "1") directives.push(["upgrade-insecure-requests", []]);
  return directives.map(([name, values]) => [name, ...values].join(" ")).join("; ");
}

/** Pairs with `report-to csp`. */
export function reportingEndpointsHeader(): string {
  return `csp="${CSP_REPORT_PATH}"`;
}

/** A 128-bit random nonce, base64 encoded. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
