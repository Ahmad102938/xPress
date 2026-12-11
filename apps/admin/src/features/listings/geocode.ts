import { geocodeIndia } from "@acurexpress/core";

/**
 * Server-only pin suggestion (L1 §5.1): the shared geocodeIndia() with the admin's server key
 * (GOOGLE_MAPS_SERVER_KEY, never NEXT_PUBLIC_). Called only after admin_listing_pin_request has checked
 * permission, counted the hourly cap and audited the request. Never logs the address.
 */
export async function geocodeAddress(
  address: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; lat: number; lng: number }
  | { ok: false; error: "geocode_failed" | "maps_not_configured" }
> {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  if (!key) return { ok: false, error: "maps_not_configured" };
  try {
    const point = await geocodeIndia({ address }, key, fetchImpl);
    return point === "no_result" ? { ok: false, error: "geocode_failed" } : { ok: true, ...point };
  } catch {
    return { ok: false, error: "geocode_failed" };
  }
}
