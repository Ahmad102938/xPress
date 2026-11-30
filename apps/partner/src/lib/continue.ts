/**
 * After sign-in or Finish sign-up the browser loads /auth/continue in full: it is a route handler
 * (not a page), so a client navigation can't reach it. It runs the gate and redirects. The locale
 * travels in `next` (docs/specs/partner-t5-screens.md §4).
 */
export function continueAfterSignIn(next: string, locale: string): void {
  const localised =
    locale === "hi" && !next.startsWith("/hi") ? `/hi${next === "/" ? "" : next}` : next;
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- route handler, needs a full load
  window.location.assign(`/auth/continue?next=${encodeURIComponent(localised)}`);
}
