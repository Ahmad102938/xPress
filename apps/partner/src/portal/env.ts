/**
 * Sample-data switch (docs/specs/partner-portal-seed1.md §9.1). Fails closed: only a Vercel preview or
 * development deploy, or `next dev` without VERCEL_ENV, counts as non-production. Stricter than
 * config/company.ts on purpose: placeholders hide only on a Vercel production deploy, samples show
 * only where we are sure we are not in production.
 */
export function isSampleEnv(env: Record<string, string | undefined> = process.env): boolean {
  const vercel = env.VERCEL_ENV;
  if (vercel === "preview" || vercel === "development") return true;
  if (vercel === undefined || vercel === "") return env.NODE_ENV === "development";
  return false;
}
