import { randomUUID } from "node:crypto";
import { headers } from "next/headers";

/**
 * Request id for log lines and audit rows (docs/specs/partner-t2-shared-auth.md §8, T2-10). The
 * patient site's proxy sets x-request-id to a random UUID. Paths the proxy skips (for example /api)
 * can carry a client-set value, so only a UUID is accepted and the database treats it as an untrusted
 * correlation id. Anything else gets a fresh UUID.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function requestIdFrom(value: string | null | undefined): string {
  return value && UUID.test(value) ? value : randomUUID();
}

/** The current request's id, or a fresh UUID outside a request. Never throws. */
export async function currentRequestId(): Promise<string> {
  try {
    return requestIdFrom((await headers()).get("x-request-id"));
  } catch {
    return randomUUID();
  }
}
