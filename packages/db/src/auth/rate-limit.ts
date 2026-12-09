import { createHmac } from "node:crypto";
import { LIMITS, SITE_SEND_BUDGET, type AuthSite, type LimitName } from "@acurexpress/core";

/**
 * Rate-limit keys and checks (docs/specs/partner-t2-shared-auth.md §6.1, T2-4). Keys are
 * HMAC-SHA256 hex of "<kind>:<value>", so the database never sees a phone, email or IP. The kind
 * comes from the limit itself, so a call site cannot pick another limit's counter.
 */

type Env = Record<string, string | undefined>;

/** The shared limiter secret. Same value in every site's project (T2-6). */
export function hmacSecret(env: Env = process.env): string {
  const secret = env.RATE_LIMIT_HMAC_SECRET;
  if (secret) return secret;
  if (env.VERCEL === "1") throw new Error("RATE_LIMIT_HMAC_SECRET is missing.");
  return "local-development-only-not-a-secret";
}

function hmacKey(kind: string, value: string, env: Env): string {
  return createHmac("sha256", hmacSecret(env)).update(`${kind}:${value}`).digest("hex");
}

/** The key for one limit and one value (a destination, an IP, a user id). */
export function limiterKey(limit: LimitName, value: string, env: Env = process.env): string {
  return hmacKey(LIMITS[limit].kind, value, env);
}

/**
 * The key for one SIGN-IN limit on one site: the site is part of the counted value, so the patient,
 * partner and admin sites never share a counter (owner decision 2026-12-02).
 */
export function siteLimiterKey(
  site: AuthSite,
  limit: LimitName,
  value: string,
  env: Env = process.env,
): string {
  return hmacKey(LIMITS[limit].kind, `${site}:${value}`, env);
}

/** The key of a site's hourly send budget. */
export function siteBudgetKey(site: AuthSite, env: Env = process.env): string {
  return hmacKey(SITE_SEND_BUDGET[site].kind, site, env);
}

/**
 * Client IP for rate limiting. Deployed: the first x-forwarded-for value (set by Vercel), or the
 * shared "unknown" bucket when missing (fail closed). Locally and in CI: "local".
 */
export function clientIp(headers: Pick<Headers, "get">, env: Env = process.env): string {
  if (env.VERCEL !== "1") return "local";
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "unknown";
}

export interface Limiter {
  hit(keyHash: string, windowSeconds: number, max: number): Promise<boolean>;
  reset(keyHash: string): Promise<void>;
}

export type LimitCheck = { limit: LimitName; key: string } | { budget: AuthSite; key: string };

/** Which check refused: a limit name, or "budget" for the site's hourly send budget. */
export type Blocked = LimitName | "budget";

/**
 * Counts the checks in order and STOPS at the first one that refuses, returning it (null when all
 * allow). A refused attempt therefore never spends the later limits: pressing "resend" during the
 * 30 s wait no longer uses up the email's hourly sends. Put the most specific check first.
 */
export async function firstBlocked(
  limiter: Limiter,
  checks: ReadonlyArray<LimitCheck>,
): Promise<Blocked | null> {
  for (const check of checks) {
    const { windowSeconds, max } =
      "limit" in check ? LIMITS[check.limit] : SITE_SEND_BUDGET[check.budget];
    if (!(await limiter.hit(check.key, windowSeconds, max)))
      return "limit" in check ? check.limit : "budget";
  }
  return null;
}

/** True when every check allows this request (stops counting at the first refusal). */
export async function allow(limiter: Limiter, checks: ReadonlyArray<LimitCheck>): Promise<boolean> {
  return (await firstBlocked(limiter, checks)) === null;
}
