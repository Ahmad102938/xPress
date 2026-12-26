/**
 * Database call timing (performance pass 2026-12-25). Wraps the fetch every Supabase client uses and
 * logs one line per call: what was called, how long it took, the HTTP status and a short request id.
 *
 * Privacy: the label is only the RPC/table/auth endpoint name or the storage bucket. Query strings,
 * filter values, object paths, bodies and headers are never read, so no ids, personal data or health
 * data can reach the log (CLAUDE.md hard rule).
 *
 * Volume: every call in development; in production only calls slower than SLOW_MS, as warnings.
 */
export const SLOW_MS = 800;

/** "rpc:my_shop_dashboard", "table:profiles GET", "auth:user", "storage:shop-files", or "other". */
export function dbCallLabel(input: string | URL | Request, method = "GET"): string {
  let path: string;
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    path = new URL(raw).pathname;
  } catch {
    return "other";
  }
  const seg = path.split("/").filter(Boolean);
  const safe = (s: string | undefined) => (s && /^[a-z0-9_-]{1,63}$/i.test(s) ? s : "?");
  if (seg[0] === "rest" && seg[2] === "rpc") return `rpc:${safe(seg[3])}`;
  if (seg[0] === "rest") return `table:${safe(seg[2])} ${method.toUpperCase()}`;
  if (seg[0] === "auth") return `auth:${safe(seg[2])}`;
  if (seg[0] === "storage") {
    // /storage/v1/object/{sign|public|authenticated?}/<bucket>/<path...>: bucket only, never the path.
    const rest = seg.slice(3);
    const bucket = ["sign", "public", "authenticated", "upload", "info"].includes(rest[0] ?? "")
      ? rest[1]
      : rest[0];
    return `storage:${safe(bucket)}`;
  }
  return "other";
}

type Log = (line: string) => void;

/** A fetch that times each call. `production` and the loggers are injectable for tests. */
export function timedFetch(
  requestId: string | undefined,
  opts: {
    base?: typeof fetch;
    production?: boolean;
    now?: () => number;
    info?: Log;
    warn?: Log;
  } = {},
): typeof fetch {
  const base = opts.base ?? fetch;
  const production = opts.production ?? process.env.NODE_ENV === "production";
  const now = opts.now ?? (() => performance.now());
  // Development-only timing lines (production logs only slow calls, through warn).
  // eslint-disable-next-line no-console
  const info = opts.info ?? ((line: string) => console.info(line));
  const warn = opts.warn ?? ((line: string) => console.warn(line));
  const rid = requestId ? ` req=${requestId.slice(0, 8)}` : "";
  return async (input, init) => {
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const label = dbCallLabel(input as string | URL | Request, method);
    const started = now();
    try {
      const res = await base(input, init);
      const ms = Math.round(now() - started);
      if (ms >= SLOW_MS) warn(`[db] slow ${label} ${ms}ms ${res.status}${rid}`);
      else if (!production) info(`[db] ${label} ${ms}ms ${res.status}${rid}`);
      return res;
    } catch (error) {
      const ms = Math.round(now() - started);
      // Network failure: always worth a line, in every environment (no error text: it can echo URLs).
      warn(`[db] failed ${label} ${ms}ms${rid}`);
      throw error;
    }
  };
}
