/**
 * Server start (docs/specs/partner-t2-shared-auth.md T2-14): log the non-secret fingerprint of the
 * shared limiter secret, so the project owner can compare it with the patient site's after setup.
 * Node.js runtime only.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ limiterSecretFingerprint }, { createLogger }] = await Promise.all([
    import("@acurexpress/db/auth"),
    import("@acurexpress/core"),
  ]);
  try {
    createLogger({ events: [] }).log("auth.config", { fingerprint: limiterSecretFingerprint() });
  } catch {
    // A missing secret on Vercel throws; the first sign-in attempt reports it as unavailable.
  }
}
