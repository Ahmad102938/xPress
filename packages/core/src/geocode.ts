import { z } from "zod";

/**
 * Google Geocoding for India (docs/specs/listing-l1-public-directory.md §5.1, §16.1). Pure: the caller
 * passes the server key and fetch; nothing here reads the environment or logs. A PIN uses the postal_code
 * component and must come back as a postal code (no partial match); a free address is the admin pin
 * suggestion. Results outside India's bounding box are refused.
 *
 * Returns the point, or "no_result" (Google found nothing usable). Throws on transport errors and on
 * Google errors (quota, denied, unknown), so callers that cache never cache a failure.
 */
const response = z.object({
  status: z.string(),
  results: z.array(
    z.object({
      types: z.array(z.string()).optional(),
      partial_match: z.boolean().optional(),
      geometry: z.object({ location: z.object({ lat: z.number(), lng: z.number() }) }),
    }),
  ),
});

export type GeocodeInput = { pin: string } | { address: string };

export class GeocodeError extends Error {}

export async function geocodeIndia(
  input: GeocodeInput,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ lat: number; lng: number } | "no_result"> {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  if ("pin" in input) {
    if (!/^[1-9][0-9]{5}$/.test(input.pin)) return "no_result";
    url.searchParams.set("components", `country:IN|postal_code:${input.pin}`);
  } else {
    url.searchParams.set("address", input.address);
    url.searchParams.set("components", "country:IN");
  }
  url.searchParams.set("region", "in");
  url.searchParams.set("key", key);

  let body: unknown;
  try {
    const res = await fetchImpl(url.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new GeocodeError(`http_${res.status}`);
    body = await res.json();
  } catch (error) {
    throw error instanceof GeocodeError ? error : new GeocodeError("transport");
  }
  const parsed = response.safeParse(body);
  if (!parsed.success) throw new GeocodeError("shape");
  if (parsed.data.status === "ZERO_RESULTS") return "no_result";
  if (parsed.data.status !== "OK") throw new GeocodeError(parsed.data.status.toLowerCase());
  const first = parsed.data.results[0];
  if (!first) return "no_result";
  if ("pin" in input && (first.partial_match || !(first.types ?? []).includes("postal_code")))
    return "no_result";
  const { lat, lng } = first.geometry.location;
  if (lat < 6 || lat > 37.6 || lng < 68 || lng > 97.5) return "no_result";
  return { lat, lng };
}
