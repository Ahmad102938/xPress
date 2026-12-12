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

/**
 * A placeholder value only outside production; null when it must stay hidden. C1: inside a real clinic
 * or doctor workspace (`realWorkspace`) a placeholder is never shown, in any environment.
 */
export function displayValue(
  value: string,
  env: Record<string, string | undefined> = process.env,
  opts: { realWorkspace?: boolean } = {},
): string | null {
  if (!isPlaceholder(value)) return value;
  if (opts.realWorkspace) return null;
  return env.VERCEL_ENV === "production" ? null : value;
}

/** C1 (S6): real clinic and doctor workspaces hide support placeholders; shops keep the T5 rule. */
export function hidesPlaceholders(ws: { sample: boolean; type: string }): boolean {
  return !ws.sample && ws.type !== "shop";
}
