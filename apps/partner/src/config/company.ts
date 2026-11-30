/**
 * Company details for the partner site (docs/specs/partner-t5-screens.md §10). Values HCQ Care has
 * not confirmed start with TODO_HCQ: shown in development only and HIDDEN in production builds.
 * The review time on the landing page is static here (signed-out pages never read the database).
 */
export const PLACEHOLDER_PREFIX = "TODO_HCQ";

export const company = {
  legalName: "HCQ Care Private Limited",
  partnerSupport: {
    email: "TODO_HCQ: confirm partner support email",
    phone: "TODO_HCQ: confirm partner support phone number",
  },
  /** Static copy for the landing FAQ. Status pages read app_settings.partner_review_working_days. */
  reviewWorkingDays: 7, // TODO_HCQ: confirm the target review time
} as const;

export function isPlaceholder(value: string | null | undefined): boolean {
  return !value || value.startsWith(PLACEHOLDER_PREFIX);
}

/** A placeholder value only outside production; null when it must stay hidden. */
export function displayValue(
  value: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!isPlaceholder(value)) return value;
  return env.VERCEL_ENV === "production" ? null : value;
}
