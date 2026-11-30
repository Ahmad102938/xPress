import { createHmac } from "node:crypto";
import { hmacSecret } from "./rate-limit";

/**
 * A non-secret fingerprint of the shared limiter secret (docs/specs/partner-t2-shared-auth.md
 * T2-14): the first 8 hex characters of HMAC(secret, "fingerprint"). Each site logs it at server
 * start, and the project owner compares the two values after setup. Never the secret itself.
 */
export function limiterSecretFingerprint(
  env: Record<string, string | undefined> = process.env,
): string {
  return createHmac("sha256", hmacSecret(env)).update("fingerprint").digest("hex").slice(0, 8);
}
