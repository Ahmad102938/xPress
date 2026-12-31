import { cacheLife, cacheTag } from "next/cache";
import { headers } from "next/headers";
import { geocodeIndia } from "@acurexpress/core";
import {
  directoryCities,
  directoryRequestAllowed,
  getDirectoryEntry,
  getDirectoryPlaces,
  getDoctorReviews,
  getFreeSlots,
  getSimilarDoctors,
  getSiteOffers,
  nearestDirectory,
  onlineDoctors,
  searchDirectory,
  type DirectoryEntry,
  type DirectoryQuery,
  type DirectoryType,
} from "@acurexpress/db/directory";
import { doctorReviewsTag } from "@/features/reviews/tag";
import { REFERENCE_PREFIX } from "./links";

/**
 * Directory reads for the patient site (docs/specs/listing-l1-public-directory.md §6.2): cached for 60
 * seconds (L-10), so a hide, pause or suspension disappears within a minute. The rate limit is counted
 * per request outside the cache (L-8). Server-only.
 */
const LIFE = { stale: 60, revalidate: 60, expire: 300 } as const;

export async function cachedSearch(q: DirectoryQuery) {
  "use cache";
  cacheLife(LIFE);
  return searchDirectory(q);
}

export async function cachedEntry(reference: string) {
  "use cache";
  cacheLife(LIFE);
  return getDirectoryEntry(reference);
}

/** The entry for a reference on this page's type, "missing", or null (directory unavailable). */
export async function entryFor(
  type: DirectoryType,
  reference: string,
): Promise<DirectoryEntry | "missing" | null> {
  if (!reference.startsWith(REFERENCE_PREFIX[type])) return "missing";
  return cachedEntry(reference);
}

/** C6: a clinic's doctors or a doctor's places (null when unavailable: the section is then hidden). */
export async function cachedPlaces(reference: string) {
  "use cache";
  cacheLife(LIFE);
  return getDirectoryPlaces(reference);
}

/** DP2: up to 3 similar doctors; [] when none or unavailable (the section is then hidden). */
export async function cachedSimilarDoctors(reference: string) {
  "use cache";
  cacheLife(LIFE);
  return getSimilarDoctors(reference);
}

/** OF1: offers shown on the site, for everyone (null) or one doctor. Whoever calls it checks the flags first. */
export async function cachedSiteOffers(doctor: string | null) {
  "use cache";
  cacheLife(LIFE);
  return getSiteOffers(doctor);
}

/** DP4 §11.4: approved reviews. A shorter life than the rest: one taken down is gone within about a minute. */
export async function cachedDoctorReviews(reference: string) {
  "use cache";
  cacheLife({ stale: 30, revalidate: 30, expire: 60 });
  cacheTag(doctorReviewsTag(reference));
  return getDoctorReviews(reference);
}

/** DP2: the starts of a doctor's free times at a clinic in the next two weeks, soonest first; [] on failure. */
export async function cachedVisitTimes(clinic: string, doctor: string, from: string) {
  "use cache";
  cacheLife(LIFE);
  const free = await getFreeSlots(clinic, doctor, from, 14);
  return free?.bookable
    ? {
        starts: free.slots.map((s) => s.starts_at).sort(),
        states: free.days ?? [],
        cancelMinutes: free.cancel_notice_minutes,
      }
    : { starts: [], states: [] };
}

export async function cachedCities(type: DirectoryType) {
  "use cache";
  cacheLife(LIFE);
  return directoryCities(type);
}

/** Counts this request against the visitor's limit: "ok", "limited" or "error" (limiter down). */
export async function directoryGate(): Promise<"ok" | "limited" | "error"> {
  const result = await directoryRequestAllowed(await headers());
  return result === true ? "ok" : result === false ? "limited" : "error";
}

/**
 * L1.1 §16.1: a searched PIN's coordinates (the place the visitor typed or saved, never their device),
 * cached up to 30 days (Google's caching limit). Throws when Google is unavailable or finds nothing, so a
 * failure is never cached; null only when no server key is configured.
 */
async function cachedPinOrigin(pin: string): Promise<{ lat: number; lng: number } | null> {
  "use cache";
  cacheLife({ stale: 3600, revalidate: 604_800, expire: 2_592_000 });
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  if (!key) return null;
  const point = await geocodeIndia({ pin }, key);
  if (point === "no_result") throw new Error("geocode_no_result");
  return point;
}

export async function pinOrigin(pin: string | null): Promise<{ lat: number; lng: number } | null> {
  if (!pin || !/^[1-9][0-9]{5}$/.test(pin)) return null;
  try {
    return await cachedPinOrigin(pin);
  } catch {
    return null;
  }
}

export async function cachedNearest(type: "shop" | "clinic", lat: number, lng: number) {
  "use cache";
  cacheLife(LIFE);
  return nearestDirectory(type, { lat, lng });
}

export async function cachedOnlineDoctors(query: string | null) {
  "use cache";
  cacheLife(LIFE);
  return onlineDoctors(query);
}

/** Nearest listed shops or clinics to a PIN, or [] (no PIN, no key, no result or any failure). */
export async function nearestTo(type: DirectoryType, pin: string | null) {
  if (type === "independent_doctor") return [];
  const origin = await pinOrigin(pin);
  if (!origin) return [];
  return (await cachedNearest(type, origin.lat, origin.lng)) ?? [];
}
