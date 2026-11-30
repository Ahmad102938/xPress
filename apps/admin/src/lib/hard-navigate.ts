/**
 * A full page load. Used after sign-in, sign-out and re-verify: the session cookies changed, so
 * every server component (and the proxy) must run again from scratch.
 */
export function hardNavigate(path: string): void {
  window.location.assign(path);
}
