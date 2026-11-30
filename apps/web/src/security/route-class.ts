import { routeClass as sharedRouteClass, type RouteClass } from "@acurexpress/db/security";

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
  "/home",
] as const;

export function routeClass(pathname: string, locales: readonly string[]): RouteClass {
  return sharedRouteClass(pathname, locales, PRIVATE_PREFIXES);
}
