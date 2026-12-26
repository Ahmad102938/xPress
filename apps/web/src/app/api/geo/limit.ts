import { headers } from "next/headers";
import { clientIp, limiterKey, within } from "@acurexpress/db/auth";

/**
 * Per-visitor limit for the location lookups (geoLookupPerIp). Fails closed: if the limiter itself is
 * down we answer "unavailable" rather than pass unlimited traffic to the outside services.
 * Returns the refusal response, or null when the lookup may go ahead.
 */
export async function geoLimited(): Promise<Response | null> {
  const allowed = await within([
    { limit: "geoLookupPerIp", key: limiterKey("geoLookupPerIp", clientIp(await headers())) },
  ]);
  if (allowed === true) return null;
  return Response.json(
    { error: allowed === false ? "rate_limited" : "unavailable" },
    {
      status: allowed === false ? 429 : 503,
      headers: {
        "Cache-Control": "no-store",
        ...(allowed === false ? { "Retry-After": "600" } : {}),
      },
    },
  );
}
