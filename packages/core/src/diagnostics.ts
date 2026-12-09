/**
 * Whether error screens may show technical details (error code, request id, digest) for developers
 * and testers. Fails closed: only `next dev`, or a Vercel preview or development deploy, and never
 * when an app marks itself production (admin uses NEXT_PUBLIC_APP_ENV). Real users never see them.
 */
export function showDevDiagnostics(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NEXT_PUBLIC_APP_ENV === "production") return false;
  const vercel = env.VERCEL_ENV;
  if (vercel === "production") return false;
  if (vercel === "preview" || vercel === "development") return true;
  if (vercel === undefined || vercel === "") return env.NODE_ENV === "development";
  return false;
}
