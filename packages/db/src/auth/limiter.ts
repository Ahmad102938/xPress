import { rateLimitHit, rateLimitReset } from "../admin";
import { allow, firstBlocked, type Blocked, type LimitCheck, type Limiter } from "./rate-limit";

/**
 * Service-role call A (docs/specs/partner-t2-shared-auth.md §7): the shared limiter. A plain server
 * module, not a "use server" file, so it can never be called as an endpoint. It calls
 * rate_limit_hit / rate_limit_reset with HMAC keys through the server-only admin client, because
 * code sends happen before sign-in (no user token). It touches no user rows.
 */
const limiter: Limiter = { hit: rateLimitHit, reset: rateLimitReset };

/** Counts the given limits; a limiter failure fails closed as "error". */
export async function within(checks: ReadonlyArray<LimitCheck>): Promise<boolean | "error"> {
  try {
    return await allow(limiter, checks);
  } catch {
    return "error";
  }
}

/** Like within(), but says which check refused (null = allowed). A limiter failure is "error". */
export async function blockedBy(
  checks: ReadonlyArray<LimitCheck>,
): Promise<Blocked | null | "error"> {
  try {
    return await firstBlocked(limiter, checks);
  } catch {
    return "error";
  }
}

/** Clears one counter (the verify counter after a new code was sent). Never throws. */
export async function resetLimit(keyHash: string): Promise<void> {
  try {
    await limiter.reset(keyHash);
  } catch {
    // The counter expires on its own.
  }
}
