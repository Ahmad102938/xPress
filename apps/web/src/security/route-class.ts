import {
  routeClass as sharedRouteClass,
  stripLocalePrefix as stripLocalePrefixShared,
  type RouteClass,
} from "@acurexpress/db/security";

/**
 * The patient site's route classes (docs/specs/signed-in-home.md, Technical Plan "Route classes"):
 * the shared classifier (@acurexpress/db/security) with the patient private prefixes.
 */
export { stripLocalePrefix, type RouteClass } from "@acurexpress/db/security";

/** Signed-in-only paths, without the locale prefix. `/home` is the internal rewrite target. */
export const PRIVATE_PREFIXES = [
  "/appointments",
  "/profile",
  "/account",
  "/support",
  "/book",
  "/home",
  "/consultations",
] as const;

/** VID1: one online consultation, the only page that may use the camera and reach the video provider. */
export function isCallPath(pathname: string, locales: readonly string[]): boolean {
  return /^\/consultations\/[^/]+\/?$/.test(stripLocalePrefixShared(pathname, locales).path);
}

/**
 * Public directory paths (docs/specs/listing-l1-public-directory.md §8): rendered per request with a
 * nonce CSP that also allows Google Maps. Public otherwise (indexable details, normal cache rules).
 */
export const DIRECTORY_PREFIXES = ["/shops", "/clinics", "/doctors"] as const;

export function isDirectoryPath(pathname: string, locales: readonly string[]): boolean {
  const { path } = stripLocalePrefixShared(pathname, locales);
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return DIRECTORY_PREFIXES.some(
    (prefix) => trimmed === prefix || trimmed.startsWith(`${prefix}/`),
  );
}

export function routeClass(pathname: string, locales: readonly string[]): RouteClass {
  return sharedRouteClass(pathname, locales, PRIVATE_PREFIXES);
}
